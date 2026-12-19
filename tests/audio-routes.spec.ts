import { test, expect, button, connected, setup, direct, user, guests, type Page } from './fixtures'

async function listen(p: Page) {
  await button(p, 'Settings').click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Done').click()
  await expect(p.locator('dialog')).not.toBeVisible()
  const number = p.locator('.your-number span:not(.icon)')
  await expect(number).toHaveText(/^\d{6}$/)
  await p.getByLabel('Their six-digit code').fill(await number.innerText())
  await button(p, 'Dial').click()
  await expect(button(p, 'Answer')).toBeVisible()
}

test('repeated mute releases mic capture and keeps the connection, camera and players live', async ({
  browser,
}) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(a, 1)
    await button(a, 'Microphone').click()
    await button(a, 'Camera').click()
    const remote = b.locator('.tile:not(.local)')
    await expect(remote).toHaveClass(/live/)
    const times = () =>
      remote.evaluate((tile) =>
        ['audio', 'video'].map((k) => (tile.querySelector(k) as HTMLMediaElement).currentTime),
      )
    await expect.poll(async () => Math.min(...(await times()))).toBeGreaterThan(0)
    await remote.evaluate((tile) => {
      for (const node of tile.querySelectorAll('audio,video'))
        node.addEventListener('emptied', () => {
          ;(node as HTMLElement).dataset.reset = 'yes'
        })
    })
    const before = await times()
    const original = await a.evaluateHandle(() =>
      window.pcs[0].getSenders().map((s) => ({ sender: s, track: s.track })),
    )
    for (let i = 0; i < 3; i++) {
      await button(a, 'Mute').click()
      await expect(
        remote.getByRole('button', { name: 'Mute River for me' }).locator('.icon'),
      ).toBeVisible()
      expect(
        await a.evaluate(() =>
          window.sources
            .filter((t) => t.kind === 'audio')
            .every((t) => !t.enabled && t.readyState === 'ended'),
        ),
      ).toBe(true)
      if (i === 1) await remote.locator('audio').evaluate((el) => (el as HTMLAudioElement).pause())
      await button(a, 'Unmute').click()
      await expect
        .poll(() => remote.locator('audio').evaluate((el) => !(el as HTMLAudioElement).paused), {
          timeout: 1700,
        })
        .toBe(true)
      await expect(remote.locator('.tag .icon')).toHaveCount(0)
    }
    expect(
      await original.evaluate((tracks) =>
        window.pcs[0]
          .getSenders()
          .every(
            (s, i) =>
              s === tracks[i].sender && (s.track?.kind === 'audio' || s.track === tracks[i].track),
          ),
      ),
    ).toBe(true)
    expect(await a.evaluate(() => window.sources.filter((t) => t.readyState === 'live').length)).toBe(2)
    await expect
      .poll(async () => {
        const t = await times()
        return t.every((v, i) => v > before[i])
      })
      .toBe(true)
    await a.evaluate(() => {
      for (const t of window.sources) {
        Object.defineProperty(t, 'muted', { configurable: true, value: true })
        t.dispatchEvent(new Event('mute'))
      }
    })
    await expect(remote.locator('.status')).toContainText('paused')
    await a.evaluate(() => {
      for (const t of window.sources) {
        Reflect.deleteProperty(t, 'muted')
        t.dispatchEvent(new Event('unmute'))
      }
    })
    await expect(remote.locator('.status')).toHaveCount(0)
    await expect(remote.locator('[data-reset]')).toHaveCount(0)
    const audio = remote.locator('audio')
    await audio.evaluate((el) => (el as HTMLAudioElement).pause())
    await expect.poll(() => audio.evaluate((el) => (el as HTMLAudioElement).paused)).toBe(false)
    const start = (await times())[0]
    await button(a, 'Camera').click()
    await expect(remote).not.toHaveClass(/live/)
    await button(a, 'Camera').click()
    await expect(remote).toHaveClass(/live/)
    await expect.poll(async () => (await times())[0]).toBeGreaterThan(start)
    expect(await audio.getAttribute('data-reset')).toBeNull()
    expect(await a.evaluate(() => window.offers.filter(Boolean).length)).toBe(0)
    await button(a, 'Mute').click()
    await button(a, 'End call').click()
    expect(await a.evaluate(() => window.sources.every((s) => s.readyState === 'ended'))).toBe(true)
  } finally {
    await a.close()
    await b.close()
  }
})

async function routeFixture(page: Page) {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 688 })
  await page.addInitScript(() => {
    let available = true
    Object.defineProperty(HTMLMediaElement.prototype, 'setSinkId', {
      configurable: true,
      value: async function (id: string) {
        Object.defineProperty(this, 'sinkId', { configurable: true, value: id })
      },
    })
    Object.defineProperty(AudioContext.prototype, 'setSinkId', {
      configurable: true,
      value: async () => {},
    })
    Object.defineProperty(navigator.mediaDevices, 'selectAudioOutput', {
      configurable: true,
      value: undefined,
    })
    navigator.mediaDevices.enumerateDevices = async () => {
      const result: MediaDeviceInfo[] = []
      for (const kind of ['audioinput', 'audiooutput'] as const) {
        const device = (deviceId: string, label: string, groupId: string) =>
          ({ deviceId, kind, label, groupId }) as MediaDeviceInfo
        if (available)
          result.push(
            device('default', 'Default - AirPods Max 2', 'headset'),
            device(kind + '-pods', 'AirPods Max 2', 'headset'),
          )
        result.push(
          device(
            kind + '-local',
            kind === 'audioinput' ? 'iPhone microphone' : 'iPhone speaker',
            'local',
          ),
        )
      }
      return result
    }
    if (!navigator.mediaDevices.addEventListener) {
      const target = new EventTarget()
      Object.assign(navigator.mediaDevices, {
        addEventListener: target.addEventListener.bind(target),
        removeEventListener: target.removeEventListener.bind(target),
        dispatchEvent: target.dispatchEvent.bind(target),
      })
    }
    window.addEventListener('unplug', () => {
      available = false
      navigator.mediaDevices.dispatchEvent(new Event('devicechange'))
    })
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const id = ((constraints?.audio as MediaTrackConstraints)?.deviceId as { exact?: string })?.exact
      if (!available && id?.endsWith('pods')) throw new DOMException('Missing', 'OverconstrainedError')
      const stream = await capture({ audio: true })
      const input = stream.getAudioTracks()[0]
      const actual = id || (available ? 'audioinput-pods' : 'audioinput-local')
      input.getSettings = () => ({ deviceId: actual })
      document.body.dataset.mic = actual
      return stream
    }
  })
  await page.goto('/?view=preview')
}
test('Audio expands from the handset, merges aliases and remembers explicit choices without opening a device', async ({
  page,
}) => {
  await routeFixture(page)
  await listen(page)
  const trigger = button(page, 'Audio devices')
  const source = await trigger.locator('i').boundingBox()
  await trigger.click()
  const menu = page.getByRole('dialog', { name: 'Audio devices' })
  await expect(menu).toBeVisible()
  const animation = await menu.evaluate((el) =>
    el.getAnimations().map((anim) => (anim.effect as KeyframeEffect).getKeyframes()[0].transform),
  )
  expect(animation.some((transform) => String(transform).includes('translate'))).toBe(true)
  expect(source!.height).toBeGreaterThan(40)
  const section = (name: string) => menu.getByRole('group', { name })
  const active = (name: string) => section(name).locator('button[aria-pressed=true]')
  for (const name of ['Speaker', 'Microphone']) {
    await expect(section(name).locator('[aria-pressed]')).toHaveCount(2)
    await expect(active(name)).toHaveText('AirPods Max 2')
    await expect(active(name).locator('.route-check')).toBeVisible()
  }
  await button(page, 'iPhone microphone').click()
  await button(page, 'iPhone speaker').click()
  await expect(active('Microphone')).toHaveText('iPhone microphone')
  await expect(active('Speaker')).toHaveText('iPhone speaker')
  expect(await page.evaluate(() => window.sources.length)).toBe(0)
  await button(page, 'Done').click()
  await button(page, 'Decline').click()
  await page.reload()
  await listen(page)
  await trigger.click()
  await expect(active('Microphone')).toHaveText('iPhone microphone')
  await expect(active('Speaker')).toHaveText('iPhone speaker')
  expect(await page.evaluate(() => window.sources.length)).toBe(0)
  await button(page, 'Done').click()
  await button(page, 'Unmute').click()
  await expect(page.locator('body')).toHaveAttribute('data-mic', 'audioinput-local')
  await button(page, 'Mute').click()
  await trigger.click()
  await section('Microphone').getByRole('button', { name: 'AirPods Max 2' }).click()
  await expect(button(page, 'Unmute microphone')).toBeVisible()
  expect(await page.evaluate(() => window.sources.length)).toBe(1)
  await button(page, 'Done').click()
  await button(page, 'Decline').click()
  expect(await page.evaluate(() => window.sources.every((t) => t.readyState === 'ended'))).toBe(true)
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('AirPods')
})
test('a failed live microphone change can be retried and an unplugged speaker falls back', async ({
  page,
}) => {
  await routeFixture(page)
  await listen(page)
  await button(page, 'Unmute').click()
  await expect(page.locator('body')).toHaveAttribute('data-mic', 'audioinput-pods')
  await page.evaluate(() => {
    let first = true
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (first) {
        first = false
        throw new DOMException('Busy', 'NotReadableError')
      }
      return get(c)
    }
  })
  await button(page, 'Audio devices').click()
  await button(page, 'iPhone microphone').click()
  await expect(page.getByText(/Could not switch microphone/)).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-mic', 'audioinput-pods')
  await button(page, 'iPhone microphone').click()
  await expect(page.locator('body')).toHaveAttribute('data-mic', 'audioinput-local', { timeout: 1500 })
  const output = page.getByRole('group', { name: 'Speaker', exact: true })
  await output.getByRole('button', { name: 'AirPods Max 2' }).click()
  await page.evaluate(() => window.dispatchEvent(new Event('unplug')))
  await expect(output.getByRole('button', { name: 'iPhone speaker' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(output.getByRole('button', { name: 'AirPods Max 2' })).toHaveCount(0)
  await button(page, 'Done').click()
  await button(page, 'Decline').click()
  expect(await page.evaluate(() => window.sources.every((s) => s.readyState === 'ended'))).toBe(true)
})
test('a delayed saved output cannot leak call audio to the default speaker', async ({
  browser,
  page: p,
}) => {
  await setup(p)
  await p.addInitScript(() => {
    localStorage.setItem('ripple:audio:v1', JSON.stringify({ speaker: 'pods', mic: '' }))
    navigator.mediaDevices.enumerateDevices = async () => [
      { deviceId: 'pods', label: 'Headphones', kind: 'audiooutput', groupId: 'one' } as MediaDeviceInfo,
    ]
    localStorage.setItem('ripple:sounds:v1', JSON.stringify({ ring: false, effects: false }))
    Object.defineProperty(HTMLMediaElement.prototype, 'setSinkId', {
      configurable: true,
      value: async function (id: string) {
        if (id !== 'pods') return
        this.dataset.waiting = 'true'
        await new Promise((resolve) => window.addEventListener('route-ready', resolve, { once: true }))
        Object.defineProperty(this, 'sinkId', { configurable: true, value: id })
        this.dataset.waiting = 'false'
      },
    })
  })
  await p.goto('/?view=preview')
  const peer = await user(await guests(browser), 'Moon')
  try {
    await button(peer, 'Microphone').click()
    await button(p, 'Create invite').click()
    await direct(p, peer)
    await connected(p, 1)
    const audio = p.locator('.tile:not(.local) audio')
    await expect(audio).toHaveAttribute('data-waiting', 'true', { timeout: 1600 })
    await expect.poll(() => audio.evaluate((el) => !!(el as HTMLMediaElement).srcObject)).toBe(true)
    expect(await audio.evaluate((el) => (el as HTMLAudioElement).muted)).toBe(true)
    await p.evaluate(() => dispatchEvent(new Event('route-ready')))
    await expect.poll(() => audio.evaluate((el) => !(el as HTMLAudioElement).muted)).toBe(true)
    await expect
      .poll(() => audio.evaluate((el) => (el as HTMLAudioElement).currentTime))
      .toBeGreaterThan(0)
  } finally {
    await peer.close()
  }
})
test('muting before decline releases the preview mic and one tap enables it again', async ({
  page: p,
}) => {
  await setup(p)
  await p.goto('/?view=preview')
  await button(p, 'Unmute').click()
  await expect(p.locator('.local')).toBeVisible()
  await listen(p)
  await button(p, 'Mute').click()
  await button(p, 'Decline').click()
  await expect(p.locator('.phone-screen')).toHaveCount(0)
  expect(await p.evaluate(() => window.sources[0].readyState)).toBe('ended')
  await button(p, 'Unmute').click()
  await expect(button(p, 'Mute')).toBeVisible()
  await button(p, 'Mute').click()
  expect(await p.evaluate(() => window.sources.every((t) => t.readyState === 'ended'))).toBe(true)
})

test('closing the audio menu discards a late browser speaker choice', async ({ page }) => {
  await routeFixture(page)
  await page.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, 'selectAudioOutput', {
      configurable: true,
      value: () =>
        new Promise((resolve) =>
          window.addEventListener(
            'late-choice',
            () =>
              resolve({
                deviceId: 'audiooutput-pods',
                kind: 'audiooutput',
                label: 'AirPods Max 2',
                groupId: 'headset',
              }),
            { once: true },
          ),
        ),
    })
  })
  await button(page, 'Settings').click()
  await button(page, 'Audio devices').click()
  await button(page, 'Choose audio output').click()
  await button(page, 'Back').click()
  await button(page, 'Audio devices').click()
  await button(page, 'iPhone speaker').click()
  const route = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('ripple:audio:v1') ?? '{}').speaker)
  expect(await route()).toBe('audiooutput-local')
  await page.evaluate(() => window.dispatchEvent(new Event('late-choice')))
  expect(await route()).toBe('audiooutput-local')
  await expect(button(page, 'iPhone speaker')).toHaveAttribute('aria-pressed', 'true')
})

test('a live input change updates a consenting recording without reacquiring a muted mic', async ({
  page,
  browser,
}) => {
  await routeFixture(page)
  const peer = await user(await guests(browser), 'Moon')
  try {
    await button(page, 'Unmute').click()
    await button(page, 'Create invite').click()
    await direct(page, peer)
    await connected(page, 1)
    await page.evaluate(() => {
      const make = AudioContext.prototype.createMediaStreamSource
      AudioContext.prototype.createMediaStreamSource = function (media) {
        const input = media.getAudioTracks()[0]
        if (window.sources.includes(input))
          document.body.dataset.recordInput = input.getSettings().deviceId
        return make.call(this, media)
      }
    })
    await button(page, 'Call options').click()
    await button(page, 'Record call').click()
    await button(page, 'Ask everyone to record').click()
    await button(peer, 'Allow recording').click()
    await expect(page.locator('body')).toHaveAttribute('data-record-input', 'audioinput-pods')
    if (await page.locator('dialog[open]').count()) await button(page, 'Close').click()
    await button(page, 'Settings').click()
    await button(page, 'Audio devices').click()
    await button(page, 'iPhone microphone').click()
    await expect(page.locator('body')).toHaveAttribute('data-record-input', 'audioinput-local')
    await button(page, 'Done').click()
    await button(page, 'Recording').click()
    await button(page, 'Stop recording').click()
    await button(page, 'Discard recording').click()
    await expect(button(page, 'Ask everyone to record')).toBeVisible()
    await button(page, 'Close').click()
    await button(page, 'End call').click()
    expect(await page.evaluate(() => window.sources.every((t) => t.readyState === 'ended'))).toBe(true)
  } finally {
    await peer.close()
  }
})

test('slide text shimmers at rest and the mic icon animates through both states', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await setup(page)
  await page.goto('/?view=preview')
  await listen(page)
  const shimmer = button(page, 'Answer').getByText('slide to answer')
  await expect(shimmer).toHaveCSS('animation-name', 'answer-shimmer')
  const stops = await shimmer.evaluate((el) => {
    const frames = (el.getAnimations()[0].effect as KeyframeEffect).getKeyframes()
    return frames.map((f) => parseFloat(String(f.backgroundPositionX ?? f.backgroundPosition)))
  })
  expect(stops.length).toBeGreaterThan(1)
  expect(
    stops.every((n) => n >= 0 && n <= 100),
    JSON.stringify(stops),
  ).toBe(true)
  const mic = page.locator('.phone-actions .mic-icon')
  for (const action of ['Unmute', 'Mute']) {
    // Listen before tapping. Reversing a transition on its first frame can
    // finish it before the test process can sample it.
    const transition = await mic.evaluateHandle((el) => {
      const result = new Promise<string>((resolve) => {
        el.addEventListener('transitionrun', (e) => {
          if ((e.target as SVGElement).classList.contains('mic-slash'))
            resolve((e as TransitionEvent).propertyName)
        })
      })
      return { result }
    })
    await button(page, action).click()
    expect(
      await transition.evaluate(({ result }) =>
        Promise.race([result, new Promise((resolve) => setTimeout(() => resolve('missing'), 1500))]),
      ),
    ).toMatch(/stroke-dashoffset|opacity/)
    await expect(mic.locator('.mic-slash')).toHaveCSS('opacity', action === 'Mute' ? '1' : '0')
    await mic.evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))),
    )
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(shimmer).toHaveCSS('animation-name', 'none')
  await button(page, 'Decline').click()
  expect(await page.evaluate(() => window.sources.every((t) => t.readyState === 'ended'))).toBe(true)
})
