import { test, expect, button, connected, guests, setup, type Page } from './fixtures'
import { tones, defaultTone } from '../src/sounds'

declare global {
  interface Window {
    audioEvents: {
      duration: number
      loop: boolean
      stopped: boolean
      hash: number
      peak: number
      rms: number
      edge: number
    }[]
    lastTone: AudioBuffer
    toneContext?: AudioContext
    toneOutput?: HTMLAudioElement
    toneTrack?: MediaStreamTrack
  }
}

async function start(p: Page) {
  await setup(p)
  await p.addInitScript(() => {
    window.audioEvents = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = new Proxy(start, {
      apply(fn, source: AudioBufferSourceNode, args) {
        const b = source.buffer!
        if (b && source.context instanceof AudioContext) {
          window.toneContext = source.context
          window.lastTone = b
          let peak = 0,
            sum = 0,
            hash = 1,
            edge = 0
          for (let i = 0; i < b.numberOfChannels; i++) {
            const samples = b.getChannelData(i)
            edge = Math.max(edge, Math.abs(samples[0]), Math.abs(samples.at(-1)!))
            for (const s of samples) {
              peak = Math.max(peak, Math.abs(s))
              sum += s * s
              hash = (Math.imul(31, hash) + ((s * 32768) | 0)) | 0
            }
          }
          const item = {
            duration: b.duration,
            loop: source.loop,
            stopped: false,
            peak,
            rms: Math.sqrt(sum / (b.length * b.numberOfChannels)),
            hash,
            edge,
          }
          window.audioEvents.push(item)
          source.addEventListener('ended', () => (item.stopped = true))
        }
        return Reflect.apply(fn, source, args)
      },
    })
  })
  await p.goto('/?view=preview')
}
async function panel(p: Page) {
  await button(p, 'Settings').click()
  await button(p, 'Sounds').click()
  await expect(p.getByRole('group', { name: 'Ringtones' })).toBeVisible()
}
async function listen(p: Page) {
  await button(p, 'Settings').click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Close').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  const code = p.locator('.your-number span:not(.icon)')
  await expect(code).toHaveText(/^\d{6}$/)
  return code.innerText()
}
async function dial(p: Page, code: string) {
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await p.getByLabel('Their six-digit code').fill(code)
  await button(p, 'Dial').click()
}
async function loops(p: Page, count: number) {
  await expect
    .poll(() => p.evaluate(() => window.audioEvents.filter((e) => e.loop && !e.stopped).length))
    .toBe(count)
}
test('ten distinct playable ringtones, clean loop endpoints, preview and persistent settings', async ({
  page: p,
}) => {
  await start(p)
  await p.setViewportSize({ width: 320, height: 568 })
  await panel(p)
  expect(tones).toHaveLength(10)
  await expect(button(p, defaultTone.name)).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('.tone-list .tone-choice')).toHaveCount(tones.length)
  await expect
    .poll(() => p.locator('dialog').evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1)
  for (const [i, tone] of tones.entries()) {
    await button(p, 'Preview ' + tone.name).click()
    await expect.poll(() => p.evaluate(() => window.audioEvents.length)).toBe(i + 1)
    await expect(button(p, 'Stop preview of ' + tone.name)).toBeVisible()
    await expect(button(p, defaultTone.name)).toHaveAttribute('aria-pressed', 'true')
  }
  const samples = await p.evaluate(() => window.audioEvents)
  expect(samples[0].duration).toBeCloseTo((64 * 60) / 110, 1)
  expect(samples.every((song) => song.duration > 22 && song.duration < 40)).toBe(true)
  for (const [i, sample] of samples.entries())
    expect(Math.abs(sample.duration - tones[i].duration)).toBeLessThan(0.15)
  expect(new Set(samples.map((s) => s.hash)).size).toBe(tones.length)
  for (const sample of samples) {
    expect(sample.peak).toBeLessThan(0.95)
    expect(sample.rms).toBeGreaterThan(0.02)
    expect(sample.edge).toBeLessThan(0.0001)
    expect(sample.loop).toBe(false)
  }
  await button(p, 'Stop preview of ' + tones.at(-1)!.name).click()
  await expect.poll(() => p.evaluate(() => window.audioEvents.every((e) => e.stopped))).toBe(true)
  await button(p, 'Orbit').click()
  await expect(button(p, 'Orbit')).toHaveAttribute('aria-pressed', 'true')
  await p.getByRole('slider', { name: 'Sound volume' }).press('End')
  await p.getByRole('switch', { name: 'Sound effects' }).click()
  await button(p, 'Back').click()
  await expect.poll(() => p.evaluate(() => window.audioEvents.every((e) => e.stopped))).toBe(true)
  await expect(button(p, 'Sounds')).toBeFocused()
  await expect.poll(() => p.evaluate(() => window.toneContext?.state)).toBe('suspended')
  expect(
    await p.evaluate(() => [window.sources.length, window.pcs.length, window.sockets.length]),
  ).toEqual([0, 0, 0])
  await p.reload()
  await panel(p)
  await expect(button(p, 'Orbit')).toHaveAttribute('aria-pressed', 'true')
  await expect(p.getByRole('slider', { name: 'Sound volume' })).toHaveValue('100')
  await expect(p.getByRole('switch', { name: 'Sound effects' })).not.toBeChecked()
  await button(p, 'Use default').click()
  await expect(button(p, defaultTone.name)).toHaveAttribute('aria-pressed', 'true')
  await button(p, 'Close').click()
  await expect.poll(() => p.evaluate(() => window.audioEvents.every((e) => e.stopped))).toBe(true)
})
test('real ring and ringback preempt preview, silence, decline, cancel, answer and stop on hangup', async ({
  browser,
}) => {
  const a = await browser.newPage()
  const peer = await guests(browser)
  const b = await peer.newPage({ baseURL: 'http://127.0.0.1:4297' })
  try {
    await Promise.all([a, b].map(start))
    const [, code] = await Promise.all([a, b].map(listen))
    await panel(b)
    await button(b, 'Bamboo').click()
    await expect.poll(() => b.evaluate(() => window.audioEvents.length)).toBe(1)
    await dial(a, code)
    await Promise.all([loops(b, 1), loops(a, 1)])
    const sounds = await b.evaluate(() => window.audioEvents)
    expect(sounds[0].hash).toBe(sounds[1].hash)
    // The preview has a 20 ms release before its ended event.
    await expect
      .poll(() => b.evaluate(() => window.audioEvents[0].stopped), { timeout: 1000 })
      .toBe(true)
    expect(await a.evaluate(() => window.audioEvents.at(-1)?.hash)).not.toBe(sounds[0].hash)
    for (const [width, height] of [
      [320, 568],
      [402, 710],
      [568, 320],
      [1440, 900],
    ]) {
      await b.setViewportSize({ width, height })
      const bounds = () =>
        button(b, 'Decline').evaluate((el) => [
          (el as HTMLElement).offsetLeft,
          (el as HTMLElement).offsetWidth,
        ])
      const before = await bounds()
      await button(b, 'Silence').click()
      await loops(b, 0)
      expect(await bounds()).toEqual(before)
      const fits = await button(b, 'Play ringtone').evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().bottom <= innerHeight + 1,
      )
      expect(fits, String(width)).toBe(true)
      await button(b, 'Play ringtone').click()
      await loops(b, 1)
    }
    await button(b, 'Decline').click()
    await Promise.all([loops(b, 0), loops(a, 0)])
    await expect(a.getByText('Call declined.')).toBeVisible()
    await dial(a, code)
    await loops(b, 1)
    await button(a, 'Cancel').click()
    await Promise.all([loops(b, 0), loops(a, 0)])
    await expect(b.getByText('Call cancelled.')).toBeVisible()
    await dial(a, code)
    await loops(b, 1)
    await button(b, 'Answer').click()
    await Promise.all([loops(a, 0), loops(b, 0)])
    await connected(a, 1)
    await connected(b, 1)
    await expect
      .poll(() => b.evaluate(() => window.audioEvents.some((s) => !s.loop && s.duration === 0.75)))
      .toBe(true)
    await button(a, 'Chat').click()
    await a.getByLabel('Message', { exact: true }).fill('Hello')
    await button(a, 'Send message').click()
    await expect
      .poll(() =>
        b.evaluate(() =>
          window.audioEvents.some((s) => !s.loop && s.duration > 0.54 && s.duration < 0.56),
        ),
      )
      .toBe(true)
    await expect
      .poll(() =>
        a.evaluate(() =>
          window.audioEvents.some((s) => !s.loop && s.duration > 0.33 && s.duration < 0.34),
        ),
      )
      .toBe(true)
    await button(a, 'Close').click()
    await button(b, 'End call').click()
    for (const p of [a, b]) {
      await expect
        .poll(() =>
          p.evaluate(() => window.audioEvents.some((s) => s.duration > 0.82 && s.duration < 0.83)),
        )
        .toBe(true)
      await expect.poll(() => p.evaluate(() => window.audioEvents.every((s) => s.stopped))).toBe(true)
      expect(await p.evaluate(() => window.sources.length)).toBe(0)
    }
  } finally {
    await a.close()
    await b.close()
  }
})
test('muting ringing and setting zero volume keep self calls quiet without changing the controls', async ({
  page: p,
}) => {
  await start(p)
  const code = await listen(p)
  await panel(p)
  await p.getByRole('switch', { name: 'Incoming ringtone' }).click()
  await button(p, 'Done').click()
  await dial(p, code)
  await expect(button(p, 'Answer')).toBeVisible()
  await expect(button(p, 'Silence')).toHaveCount(0)
  await button(p, 'Decline').click()
  await panel(p)
  await p.getByRole('switch', { name: 'Incoming ringtone' }).click()
  await p.getByRole('slider', { name: 'Sound volume' }).press('Home')
  await button(p, 'Done').click()
  await dial(p, code)
  await expect(button(p, 'Decline')).toBeVisible()
  await button(p, 'Decline').click()
  expect(await p.evaluate(() => window.audioEvents.length)).toBe(0)
})
// Switch the standalone build to the same listening mode as Pages without
// a trusted gesture in the receiving tab. Use the engine under test here.
async function untouched(p: Page) {
  await start(p)
  for (const control of [
    button(p, 'Settings'),
    p.getByRole('switch', { name: 'Self-hosted signaling' }),
    button(p, 'Done'),
  ]) {
    await control.evaluate((el) => (el as HTMLElement).click())
  }
  await expect(p.getByRole('dialog')).not.toBeVisible()
  const digits = p.locator('.your-number span:not(.icon)')
  await expect(digits).toHaveText(/^\d{6}$/)
  return digits.innerText()
}

test('iPhone requests media playback for a ringtone and releases it on silence, preview end and microphone use', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'iPhone Safari', configurable: true })
    let type = 'auto'
    Object.defineProperty(navigator, 'audioSession', {
      configurable: true,
      value: {
        get type() {
          return type
        },
        set type(value: string) {
          type = value
          document.body.dataset.session = value
        },
      },
    })
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = new Proxy(start, {
      apply(fn, source, args) {
        if (source.context instanceof AudioContext && source.loop) document.body.dataset.started = type
        return Reflect.apply(fn, source, args)
      },
    })
  })
  const address = await untouched(p)
  const body = p.locator('body')
  await button(p, 'Enable ringtone').click()
  await expect(body).toHaveAttribute('data-session', 'playback', { timeout: 1500 })
  await expect(body).toHaveAttribute('data-session', 'auto', { timeout: 4000 })
  await dial(p, address)
  await loops(p, 1)
  await expect(body).toHaveAttribute('data-started', 'playback')
  await button(p, 'Silence').click()
  await expect(body).toHaveAttribute('data-session', 'auto')
  await button(p, 'Play ringtone').click()
  await loops(p, 1)
  await expect(body).toHaveAttribute('data-session', 'playback')
  await button(p, 'Unmute').click()
  await expect(body).toHaveAttribute('data-session', 'auto')
  await button(p, 'Decline').click()
  await loops(p, 0)
})
test('unavailable or reserved audio sessions never prevent an incoming ring', async ({ page: p }) => {
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'iPhone Safari', configurable: true })
    Object.defineProperty(navigator, 'audioSession', {
      configurable: true,
      value: {
        get type() {
          return 'play-and-record'
        },
        set type(_value: string) {
          document.body.dataset.stolen = 'true'
        },
      },
    })
  })
  await start(p)
  const code = await listen(p)
  await dial(p, code)
  await loops(p, 1)
  await button(p, 'Decline').click()
  await expect(p.locator('body')).not.toHaveAttribute('data-stolen', 'true')
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'audioSession', {
      configurable: true,
      get() {
        throw Error('Unavailable')
      },
    })
  })
  await dial(p, code)
  await loops(p, 1)
  await button(p, 'Decline').click()
})

test('a fresh receiver can ring when playback is allowed without activation history', async ({
  page: p,
  browser,
}) => {
  const caller = await (await guests(browser)).newPage({ baseURL: 'http://127.0.0.1:4297' })
  try {
    await p.addInitScript(() =>
      Object.defineProperty(navigator, 'userActivation', { configurable: true, value: undefined }),
    )
    const target = await untouched(p)
    await start(caller)
    await listen(caller)
    await dial(caller, target)
    await expect(button(p, 'Answer')).toBeVisible()
    await loops(p, 1)
    await button(p, 'Decline').click()
    await loops(p, 0)
  } finally {
    await caller.close()
  }
})

test('a new tap recovers a pending resume and a dismissed ring never restarts', async ({
  page: p,
  browser,
}) => {
  const caller = await (await guests(browser)).newPage({ baseURL: 'http://127.0.0.1:4297' })
  try {
    await p.addInitScript(() => {
      let locked = true
      const Base = window.AudioContext
      window.AudioContext = class extends Base {
        get state() {
          return locked ? 'suspended' : super.state
        }
        resume() {
          if (locked) return new Promise<void>(() => {})
          return super.resume()
        }
      }
      addEventListener('permit', () => (locked = false))
    })
    const code = await untouched(p)
    await start(caller)
    await listen(caller)
    await dial(caller, code)
    await expect(button(p, 'Enable sound')).toBeVisible()
    await p.evaluate(() => dispatchEvent(new Event('permit')))
    await button(p, 'Enable sound').click()
    await loops(p, 1)
    await button(p, 'Silence').click()
    await loops(p, 0)
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(button(p, 'Play ringtone')).toBeVisible()
    await button(p, 'Decline').click()
    expect(await p.evaluate(() => window.audioEvents.filter((e) => e.loop).length)).toBe(1)
  } finally {
    await caller.close()
  }
})

test('a rejected ringtone resumes on return without another call or two loops', async ({ page: p }) => {
  await p.addInitScript(() => {
    let interrupted = false
    const Base = window.AudioContext
    window.AudioContext = class extends Base {
      get state() {
        return interrupted ? ('interrupted' as AudioContextState) : super.state
      }
      resume() {
        return interrupted ? Promise.reject(Error('Interrupted')) : super.resume()
      }
    }
    addEventListener('interrupt', () => (interrupted = true))
    addEventListener('return', () => (interrupted = false))
  })
  await start(p)
  const code = await listen(p)
  await p.evaluate(() => dispatchEvent(new Event('interrupt')))
  await dial(p, code)
  await expect(button(p, 'Enable sound')).toBeVisible()
  await p.evaluate(() => {
    dispatchEvent(new Event('return'))
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new PageTransitionEvent('pageshow'))
  })
  await loops(p, 1)
  await button(p, 'Decline').click()
  await loops(p, 0)
  expect(await p.evaluate(() => window.audioEvents.filter((e) => e.loop).length)).toBe(1)
})

test('enable ringtone on the dialer checks sound before the first call without starting devices', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 320, height: 568 })
  await untouched(p)
  await expect(button(p, 'Enable ringtone')).toBeVisible()
  await button(p, 'Enable ringtone').click()
  await expect(button(p, 'Enable ringtone')).not.toBeVisible()
  await expect
    .poll(() => p.evaluate(() => window.audioEvents.filter((e) => !e.loop && e.peak > 0).length))
    .toBe(1)
  await expect
    .poll(() => p.evaluate(() => window.audioEvents.every((e) => e.stopped)), { timeout: 4000 })
    .toBe(true)
  expect(
    await p.evaluate(() => [
      window.sources.length,
      window.pcs.length,
      document.documentElement.scrollWidth,
    ]),
  ).toEqual([0, 0, 320])
})

test('an interrupted iPhone audio session can recover while the page stays visible', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    let interrupted = false
    const Base = window.AudioContext
    window.AudioContext = class extends Base {
      get state() {
        return interrupted ? ('interrupted' as AudioContextState) : super.state
      }
    }
    for (const type of ['interrupt', 'recover'])
      addEventListener(type, () => {
        interrupted = type === 'interrupt'
        window.toneContext?.dispatchEvent(new Event('statechange'))
      })
  })
  await start(p)
  await dial(p, await listen(p))
  await loops(p, 1)
  await p.evaluate(() => dispatchEvent(new Event('interrupt')))
  await expect(button(p, 'Enable sound')).toBeVisible()
  await loops(p, 0)
  await p.evaluate(() => dispatchEvent(new Event('recover')))
  await loops(p, 1)
  await button(p, 'Decline').click()
  await loops(p, 0)
})

test('a media-only output API routes the tune to the selected device and releases it', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    Object.defineProperty(AudioContext.prototype, 'setSinkId', { configurable: true, value: undefined })
    Object.defineProperty(HTMLMediaElement.prototype, 'setSinkId', {
      configurable: true,
      value: async function (id: string) {
        Object.defineProperty(this, 'sinkId', { configurable: true, value: id })
      },
    })
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLAudioElement && this.sinkId === 'headset') {
        document.body.dataset.sink = this.sinkId
        const media = this.srcObject as MediaStream
        window.toneOutput = this
        window.toneTrack = media.getAudioTracks()[0]
        return Promise.resolve()
      }
      return play.call(this)
    }
  })
  await start(p)
  await p.evaluate(
    () =>
      Object.defineProperty(navigator.mediaDevices, 'selectAudioOutput', {
        configurable: true,
        value: async () => ({
          deviceId: 'headset',
          kind: 'audiooutput',
          label: 'Headset',
          groupId: 'one',
        }),
      }) && true,
  )
  await button(p, 'Settings').click()
  await button(p, 'Audio devices').click()
  await button(p, 'Choose audio output').click()
  await button(p, 'Back').click()
  await button(p, 'Sounds').click()
  await button(p, 'Preview Ripple').click()
  await expect(p.locator('body')).toHaveAttribute('data-sink', 'headset')
  await expect.poll(() => p.evaluate(() => window.audioEvents.length)).toBe(1)
  await button(p, 'Done').click()
  await expect
    .poll(() => p.evaluate(() => [window.toneOutput?.srcObject === null, window.toneTrack?.readyState]))
    .toEqual([true, 'ended'])
})
test('switching from an unavailable speaker retries the still incoming call', async ({ page: p }) => {
  await p.addInitScript(() => {
    Object.defineProperty(HTMLMediaElement.prototype, 'setSinkId', {
      configurable: true,
      value: async () => {},
    })
    Object.defineProperty(AudioContext.prototype, 'setSinkId', {
      configurable: true,
      value: async (id: string) => {
        if (id) throw Error('Disconnected')
      },
    })
  })
  await start(p)
  const code = await listen(p)
  await p.evaluate(
    () =>
      Object.defineProperty(navigator.mediaDevices, 'selectAudioOutput', {
        configurable: true,
        value: async () => ({ deviceId: 'headset' }),
      }) && true,
  )
  await button(p, 'Settings').click()
  await button(p, 'Audio devices').click()
  await button(p, 'Choose audio output').click()
  await button(p, 'Done').click()
  await dial(p, code)
  await expect(button(p, 'Enable sound')).toBeVisible()
  await button(p, 'Audio devices').click()
  await p
    .getByRole('group', { name: 'Speaker', exact: true })
    .getByRole('button', { name: 'System default', exact: true })
    .click()
  await button(p, 'Done').click()
  await loops(p, 1)
  await button(p, 'Decline').click()
  await loops(p, 0)
})

test('failed dialer sound check explains the retry', async ({ page: p }) => {
  await p.addInitScript(() => {
    window.AudioContext = new Proxy(window.AudioContext, {
      construct() {
        throw Error('Blocked')
      },
    })
  })
  await untouched(p)
  await button(p, 'Enable ringtone').click()
  await expect(
    p.getByText('Sound unavailable. Check your speaker and tap Enable ringtone again.'),
  ).toBeVisible()
})

test('blocked storage and lost audio activation keep a usable Answer and a retry', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('Storage off')
      },
    })
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: undefined })
    const audio = window.AudioContext
    let blocked = true
    window.AudioContext = new Proxy(audio, {
      construct(fn, args) {
        if (blocked) throw Error('Blocked')
        return Reflect.construct(fn, args)
      },
    })
    addEventListener('activate-test', () => (blocked = false))
  })
  await start(p)
  const code = await listen(p)
  await panel(p)
  await button(p, 'Orbit').click()
  await expect(p.getByText('Audio is unavailable in this browser.')).toBeVisible()
  await button(p, 'Done').click()
  await dial(p, code)
  await expect(button(p, 'Answer')).toBeVisible()
  await expect(button(p, 'Enable sound')).toBeVisible()
  await p.evaluate(() => window.dispatchEvent(new Event('activate-test')))
  await button(p, 'Enable sound').click()
  await loops(p, 1)
  await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })))
  await expect.poll(() => p.evaluate(() => window.toneContext?.state)).toBe('closed')
})
test('waiting for the selected speaker prevents leaking a preview to the default output', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    Object.defineProperty(HTMLMediaElement.prototype, 'setSinkId', {
      configurable: true,
      value: async () => {},
    })
    Object.defineProperty(AudioContext.prototype, 'setSinkId', {
      configurable: true,
      value: async (id: string) => {
        if (!id) return
        document.body.dataset.routing = id
        await new Promise((resolve) => addEventListener('speaker-ready', resolve, { once: true }))
        document.body.dataset.routed = id
      },
    })
  })
  await start(p)
  await p.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, 'selectAudioOutput', {
      configurable: true,
      value: async () => ({ deviceId: 'headset' }),
    })
  })
  await button(p, 'Settings').click()
  await button(p, 'Audio devices').click()
  await button(p, 'Choose audio output').click()
  await expect(p.locator('body')).toHaveAttribute('data-routing', 'headset')
  await button(p, 'Back').click()
  await button(p, 'Sounds').click()
  await button(p, 'Preview Ripple').click()
  await p.waitForTimeout(170)
  expect(await p.evaluate(() => window.audioEvents.length)).toBe(0)
  await p.evaluate(() => window.dispatchEvent(new Event('speaker-ready')))
  await expect.poll(() => p.evaluate(() => window.audioEvents.length)).toBe(1)
  await expect(p.locator('body')).toHaveAttribute('data-routed', 'headset')
})
test('unanswered incoming calls expire without leaving sound or starting media', async ({ page: p }) => {
  await p.addInitScript(() => {
    const timeout = window.setTimeout
    window.setTimeout = new Proxy(timeout, {
      apply(fn, ctx, args) {
        if (args[1] === 47000) {
          window.addEventListener('expire', () => args[0](), { once: true })
          return 0
        }
        return Reflect.apply(fn, ctx, args)
      },
    })
  })
  await start(p)
  const code = await listen(p)
  await dial(p, code)
  await loops(p, 1)
  await p.evaluate(() => window.dispatchEvent(new Event('expire')))
  await loops(p, 0)
  await expect(p.getByText('No answer.')).toBeVisible()
  await expect
    .poll(() =>
      p.evaluate(() => window.audioEvents.filter((e) => !e.loop && e.duration === 0.72).length),
    )
    .toBe(1)
  await expect.poll(() => p.evaluate(() => window.audioEvents.every((e) => e.stopped))).toBe(true)
  expect(await p.evaluate(() => [window.sources.length, window.pcs.length])).toEqual([0, 0])
})
test('changing page state stops previews and prevents teardown animations', async ({ page: p }) => {
  await start(p)
  await panel(p)
  await button(p, 'Preview Ripple').click()
  await expect.poll(() => p.evaluate(() => window.audioEvents.length)).toBe(1)
  await p.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => p.evaluate(() => window.audioEvents.every((e) => e.stopped))).toBe(true)
  await p.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await button(p, 'Done').click()
  await button(p, 'Create invite').click()
  await p.getByLabel('Share code').waitFor()
  await button(p, 'Close').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  const animations = await p.evaluate(async () => {
    const animate = Element.prototype.animate
    let calls = 0
    Element.prototype.animate = new Proxy(animate, {
      apply(fn, self, args) {
        if (args[0]?.[0]?.translate) calls++
        return Reflect.apply(fn, self, args)
      },
    })
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    await new Promise((resolve) => requestAnimationFrame(resolve))
    return calls
  })
  expect(animations).toBe(0)
})

test('Ripple keeps the full sixteen-bar theme for previews and incoming calls', async ({ page: p }) => {
  const requests: string[] = []
  p.on('request', (req) => {
    if (req.url().endsWith('.mp3')) requests.push(req.url())
  })
  await start(p)
  await panel(p)
  await expect(p.getByText('Pizzicato & clarinet · Default')).toBeVisible()
  await button(p, 'Preview Ripple').click()
  await expect.poll(() => p.evaluate(() => window.audioEvents.length)).toBe(1)
  const preview = await p.evaluate(() => window.audioEvents[0])
  expect(preview.duration).toBeCloseTo((64 * 60) / 110, 1)
  expect(preview.loop).toBe(false)
  await button(p, 'Back').click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Done').click()
  const code = p.locator('.your-number span:not(.icon)')
  await expect(code).toHaveText(/^\d{6}$/)
  await dial(p, await code.innerText())
  await loops(p, 1)
  const ring = await p.evaluate(() => window.audioEvents.at(-1)!)
  expect(ring.hash).toBe(preview.hash)
  expect(requests).toHaveLength(1)
  expect(new URL(requests[0]).origin).toBe(new URL(p.url()).origin)
  await button(p, 'Answer').click()
  await loops(p, 0)
  await button(p, 'End call').click()
})
test('Skyline sits next to Night Train on a wide picker and below it on a phone', async ({
  page: p,
}) => {
  await start(p)
  await p.setViewportSize({ width: 1440, height: 900 })
  await panel(p)
  await button(p, 'Skyline').scrollIntoViewIfNeeded()
  const layout = () =>
    p.getByRole('group', { name: 'Ringtones' }).evaluate((el) => {
      const row = (name: string) =>
        el.querySelector('button[aria-label="' + name + '"]')!.getBoundingClientRect()
      const previous = row('Night Train'),
        sky = row('Skyline'),
        play = row('Preview Skyline')
      return {
        paired: Math.abs(previous.y - sky.y) < 1 && sky.x > previous.right,
        stacked: sky.top > previous.bottom && Math.abs(previous.x - sky.x) < 1,
        overlap: sky.right > play.left || el.scrollWidth > el.clientWidth + 1,
      }
    })
  await expect.poll(layout).toEqual({ paired: true, stacked: false, overlap: false })
  const heights = await p
    .locator('.tone-list .tone')
    .evaluateAll((cards) => cards.map((c) => c.clientHeight))
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1)
  await p.setViewportSize({ width: 375, height: 667 })
  await expect.poll(layout).toEqual({ paired: false, stacked: true, overlap: false })
})
// Compare the notes at the 17 onsets in the original horn part. Sum octaves
// so a second harmonic louder than its fundamental still counts as that note.
async function opening(p: Page) {
  return p.evaluate(() => {
    const { sampleRate: rate } = window.lastTone
    const waveform = window.lastTone.getChannelData(0)
    const length = Math.floor(rate * 0.113)
    const windowed = new Float64Array(length)
    return [0, 3, 7, 10, 12, 14, 20, 23, 32, 35, 39, 42, 44, 46, 52, 54, 56].map((step) => {
      const start = Math.floor(rate * ((step * 15) / 128 + 0.038))
      for (let i = 0; i < length; i++)
        windowed[i] = waveform[start + i] * (1 - Math.cos((2 * Math.PI * i) / (length - 1)))
      const energy = new Array<number>(12).fill(0)
      for (let midi = 48; midi <= 96; midi++) {
        const c = 2 * Math.cos((2 * Math.PI * 440 * 2 ** ((midi - 69) / 12)) / rate)
        let a = 0,
          b = 0
        for (const v of windowed) {
          const next = v + c * a - b
          b = a
          a = next
        }
        energy[midi % 12] += a * a + b * b - c * a * b
      }
      return energy.indexOf(Math.max(...energy))
    })
  })
}
test('Skyline keeps the chosen recording across reload, slow delivery and replay', async ({
  page: p,
}) => {
  await start(p)
  await panel(p)
  await button(p, 'Skyline').click()
  await expect(button(p, 'Skyline')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => p.evaluate(() => window.audioEvents.length)).toBe(1)
  const preview = await p.evaluate(() => window.audioEvents[0])
  expect(preview.duration).toBeCloseTo(30, 1)
  const melody = await opening(p)
  expect(preview.loop).toBe(false)
  const requests: string[] = []
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await p.route('**/*.mp3', async (route) => {
    requests.push(new URL(route.request().url()).pathname.split('/').pop()!)
    await gate
    await route.continue()
  })
  try {
    await p.reload()
    await p.getByLabel('Your name', { exact: true }).fill('River')
    const code = await listen(p)
    await dial(p, code)
    await loops(p, 1)
    const short = await p.evaluate(() => window.audioEvents.at(-1)!)
    expect(short.duration).toBeCloseTo(7.5, 2)
    expect(await opening(p)).toEqual(melody)
    expect(short.rms).toBeGreaterThan(0.012)
    await button(p, 'Silence').click()
    await loops(p, 0)
    const loaded = p.waitForResponse('**/skyline-*.mp3')
    release()
    await loaded
    await button(p, 'Play ringtone').click()
    await loops(p, 1)
    const ring = await p.evaluate(() => window.audioEvents.at(-1)!)
    expect(ring.hash).toBe(preview.hash)
    expect(requests).toEqual([tones.find((tone) => tone.name === 'Skyline')!.file])
    await button(p, 'Decline').click()
    await loops(p, 0)
  } finally {
    release()
  }
})
test('a late score uses a short local arrangement once, then recovers on the next play', async ({
  page: p,
}) => {
  let resume!: () => void
  const gate = new Promise<void>((resolve) => {
    resume = resolve
  })
  await p.route('**/*.mp3', async (route) => {
    await gate
    await route.continue()
  })
  try {
    await start(p)
    const code = await listen(p)
    await dial(p, code)
    await loops(p, 1)
    const fallback = await p.evaluate(() => window.audioEvents[0])
    expect(fallback.duration).toBeCloseTo((16 * 60) / 110, 1)
    await button(p, 'Silence').click()
    await loops(p, 0)
    const response = p.waitForResponse('**/*.mp3')
    resume()
    await response
    await button(p, 'Play ringtone').click()
    await loops(p, 1)
    const ring = await p.evaluate(() => window.audioEvents.at(-1)!)
    expect(ring.duration).toBeCloseTo((64 * 60) / 110, 1)
    expect(ring.hash).not.toBe(fallback.hash)
    await button(p, 'Decline').click()
    await loops(p, 0)
  } finally {
    resume()
  }
})
test('a damaged recording is replaced on the next play', async ({ page: p }) => {
  let requests = 0
  await p.route('**/*.mp3', (route) =>
    ++requests === 1 ? route.fulfill({ contentType: 'audio/mpeg', body: 'invalid' }) : route.continue(),
  )
  await start(p)
  await panel(p)
  await button(p, 'Preview Ripple').click()
  await expect
    .poll(() => p.evaluate(() => window.audioEvents[0]?.duration))
    .toBeCloseTo((16 * 60) / 110, 1)
  await button(p, 'Stop preview of Ripple').click()
  await button(p, 'Preview Ripple').click()
  await expect
    .poll(() => p.evaluate(() => window.audioEvents[1]?.duration))
    .toBeCloseTo((64 * 60) / 110, 1)
  expect(requests).toBe(2)
})
test('declining while the strings decode cannot restart the ringtone', async ({ page: p }) => {
  await p.addInitScript(() => {
    const decode = OfflineAudioContext.prototype.decodeAudioData
    OfflineAudioContext.prototype.decodeAudioData = async function (data) {
      document.body.dataset.decoding = 'yes'
      await new Promise((resolve) => addEventListener('continue-decode', resolve, { once: true }))
      const result = await decode.call(this, data)
      document.body.dataset.decoded = 'yes'
      return result
    }
  })
  await start(p)
  const code = await listen(p)
  await dial(p, code)
  await expect(p.locator('body')).toHaveAttribute('data-decoding', 'yes')
  // KEEP: during a held decode, the short phrase can start before Decline
  // is tapped. Let it play and verify no second start after dismissal.
  await loops(p, 1)
  await button(p, 'Decline').click()
  await loops(p, 0)
  await p.evaluate(() => window.dispatchEvent(new Event('continue-decode')))
  await expect(p.locator('body')).toHaveAttribute('data-decoded', 'yes')
  await expect(button(p, 'Dial')).toBeVisible()
  expect(await p.evaluate(() => window.audioEvents.length)).toBe(1)
  await loops(p, 0)
})

test('switching and closing previews aborts obsolete music downloads', async ({ page: p }) => {
  await p.addInitScript(() => {
    const read = window.fetch
    window.fetch = (url, options) => {
      if (!String(url).endsWith('.mp3')) return read(url, options)
      document.body.dataset.loads = String(Number(document.body.dataset.loads ?? 0) + 1)
      return new Promise((_, reject) =>
        options?.signal?.addEventListener(
          'abort',
          () => {
            document.body.dataset.aborts = String(Number(document.body.dataset.aborts ?? 0) + 1)
            reject(new DOMException('Aborted', 'AbortError'))
          },
          { once: true },
        ),
      )
    }
  })
  await start(p)
  await panel(p)
  await button(p, 'Preview Bamboo').click()
  await button(p, 'Preview Orbit').click()
  await expect(p.locator('body')).toHaveAttribute('data-loads', '2')
  await button(p, 'Back').click()
  await expect(p.locator('body')).toHaveAttribute('data-aborts', '2', { timeout: 1400 })
  expect(await p.evaluate(() => window.audioEvents.length)).toBe(0)
})
test('preview retries after the preferred speaker becomes available', async ({ page: p }) => {
  await p.addInitScript(() => {
    Object.defineProperty(HTMLMediaElement.prototype, 'setSinkId', {
      configurable: true,
      value: async () => {},
    })
    let routed = false
    Object.defineProperty(AudioContext.prototype, 'setSinkId', {
      configurable: true,
      value: async (id: string) => {
        if (!id) return
        if (!routed) {
          routed = true
          throw Error('Disconnected')
        }
        document.body.dataset.routed = id
      },
    })
  })
  await start(p)
  await p.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, 'selectAudioOutput', {
      configurable: true,
      value: async () => ({ deviceId: 'headset' }),
    })
  })
  await button(p, 'Settings').click()
  await button(p, 'Audio devices').click()
  await button(p, 'Choose audio output').click()
  await button(p, 'Back').click()
  await button(p, 'Sounds').click()
  await button(p, 'Preview Ripple').click()
  await expect(p.getByText(/This output cannot play sounds/)).toBeVisible()
  expect(await p.evaluate(() => window.audioEvents.length)).toBe(0)
  await button(p, 'Preview Ripple').click()
  await expect(p.locator('body')).toHaveAttribute('data-routed', 'headset', { timeout: 1800 })
  await expect.poll(() => p.evaluate(() => window.audioEvents.length)).toBe(1)
})
test('idle suspension cannot overtake the next preview', async ({ page: p }) => {
  await p.addInitScript(() => {
    const suspend = AudioContext.prototype.suspend
    AudioContext.prototype.suspend = async function () {
      document.body.dataset.suspending = 'yes'
      await new Promise((resolve) => addEventListener('finish-suspend', resolve, { once: true }))
      await suspend.call(this)
      document.body.dataset.paused = 'yes'
    }
  })
  await start(p)
  await panel(p)
  await expect(p.locator('body')).toHaveAttribute('data-suspending', 'yes')
  await button(p, 'Preview Orbit').click()
  await p.evaluate(() => dispatchEvent(new Event('finish-suspend')))
  await expect(p.locator('body')).toHaveAttribute('data-paused', 'yes')
  await expect.poll(() => p.evaluate(() => window.toneContext?.state), { timeout: 2000 }).toBe('running')
  await expect(button(p, 'Stop preview of Orbit')).toBeVisible()
})
test('only the saved ringtone is prefetched and a different preview leaves it ready', async ({
  page: p,
}) => {
  const requests: string[] = []
  p.on('request', (req) => {
    if (req.url().endsWith('.mp3')) requests.push(new URL(req.url()).pathname.split('/').pop()!)
  })
  await p.addInitScript(() =>
    localStorage.setItem('ripple:sounds:v1', JSON.stringify({ tone: 'Night Train' })),
  )
  await start(p)
  const code = await listen(p)
  await expect.poll(() => requests).toEqual([tones[8].file])
  await panel(p)
  await button(p, 'Preview Cloud Nine').click()
  await expect.poll(() => p.evaluate(() => window.audioEvents.length)).toBe(1)
  await button(p, 'Done').click()
  await dial(p, code)
  await loops(p, 1)
  const ring = await p.evaluate(() => window.audioEvents.at(-1)!)
  expect(Math.abs(ring.duration - tones[8].duration)).toBeLessThan(0.15)
  expect(requests).toEqual([tones[8].file, tones[6].file])
  await button(p, 'Decline').click()
})
test('all ten offline arrangements use their own opening phrase without clipping', async ({
  page: p,
}) => {
  await p.route('**/*.mp3', (r) => r.fulfill({ contentType: 'audio/mpeg', body: 'invalid' }))
  await start(p)
  await panel(p)
  for (const [i, tone] of tones.entries()) {
    await button(p, 'Preview ' + tone.name).click()
    await expect.poll(() => p.evaluate(() => window.audioEvents.length)).toBe(i + 1)
  }
  const events = await p.evaluate(() => window.audioEvents)
  expect(new Set(events.map((event) => event.hash)).size).toBe(tones.length)
  for (const [i, event] of events.entries()) {
    expect(event.duration).toBeCloseTo((tones[i].beats * 60) / tones[i].bpm, 2)
    expect(event.peak).toBeLessThan(0.95)
    expect(event.rms).toBeGreaterThan(0.012)
    expect(event.edge).toBeLessThan(0.0001)
  }
})

test('late rendering cannot restart a cancelled sound', async ({ page: p }) => {
  await p.route('**/*.mp3', (r) => r.fulfill({ contentType: 'audio/mpeg', body: 'invalid' }))
  await p.addInitScript(() => {
    const render = OfflineAudioContext.prototype.startRendering
    OfflineAudioContext.prototype.startRendering = async function () {
      document.body.dataset.rendering = 'yes'
      await new Promise((resolve) => addEventListener('continue-render', resolve, { once: true }))
      const result = await render.call(this)
      document.body.dataset.rendered = 'yes'
      return result
    }
  })
  await p.addInitScript(() =>
    localStorage.setItem('ripple:sounds:v1', JSON.stringify({ tone: 'Bamboo' })),
  )
  await start(p)
  const code = await listen(p)
  await dial(p, code)
  await expect(p.locator('body')).toHaveAttribute('data-rendering', 'yes')
  await button(p, 'Decline').click()
  await p.evaluate(() => window.dispatchEvent(new Event('continue-render')))
  await expect(p.locator('body')).toHaveAttribute('data-rendered', 'yes')
  await expect(button(p, 'Dial')).toBeVisible()
  expect(await p.evaluate(() => window.audioEvents.length)).toBe(0)
})

test('iOS Home Screen PWA plays sound effects and ringtones in playback session and keeps AudioContext warm', async ({
  page: p,
}) => {
  const { defaults } = await import('../src/library')
  expect(defaults.sounds).toBe(true)
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'iPhone Safari', configurable: true })
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    let type = 'auto'
    const sessions: string[] = []
    Object.defineProperty(navigator, 'audioSession', {
      configurable: true,
      value: {
        get type() {
          return type
        },
        set type(value: string) {
          type = value
          sessions.push(value)
          document.body.dataset.sessions = sessions.join(',')
        },
      },
    })
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = new Proxy(start, {
      apply(fn, source, args) {
        if (source.context instanceof AudioContext && source.buffer)
          document.body.dataset.cueSession = type
        return Reflect.apply(fn, source, args)
      },
    })
  })
  await start(p)
  await listen(p)
  await p.locator('.your-number').click()
  await expect
    .poll(() => p.evaluate(() => window.audioEvents.filter((e) => !e.loop && e.peak > 0).length))
    .toBeGreaterThanOrEqual(1)
  await expect(p.locator('body')).toHaveAttribute('data-cue-session', 'playback')
  // Wait longer than the 900ms desktop idle park window: iOS standalone PWA keeps AudioContext warm.
  await p.waitForTimeout(1100)
  expect(await p.evaluate(() => window.toneContext?.state)).toBe('running')
})
