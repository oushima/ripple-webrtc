import {
  test,
  expect,
  guests,
  user,
  button,
  connected,
  code,
  direct,
  setup,
  type Page,
} from './fixtures'
test('direct three-way mesh, late device switches, release and independent peers', async ({
  browser,
}) => {
  const peers = await guests(browser)
  const a = await user(browser, 'Sky'),
    b = await user(peers, 'Lake'),
    c = await user(peers, 'Snow')
  try {
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(a, 1)
    await button(a, 'Invite someone').click()
    await direct(a, c)
    for (const p of [a, b, c]) {
      await connected(p, 2)
      expect(
        await p.evaluate(() => [
          window.sockets.length,
          window.sources.length,
          window.pcs.flatMap((pc) => pc.getConfiguration().iceServers ?? []).length,
        ]),
      ).toEqual([0, 0, 0])
    }
    await button(b, 'Camera').click()
    await button(b, 'Microphone').click()
    for (const p of [a, c]) {
      const tile = p.locator('.tile').filter({ hasText: 'Lake' })
      await expect(tile).toHaveClass(/live/)
      await expect
        .poll(() => tile.locator('video').evaluate((v) => (v as HTMLVideoElement).videoWidth))
        .toBeGreaterThan(0)
      await expect(tile.locator('.tag .icon')).toHaveCount(0)
    }
    // A new effect must invalidate the camera clone synchronously on both senders.
    await button(b, 'Background').click()
    const original = await b.evaluateHandle(() =>
      window.pcs.flatMap((pc) =>
        pc
          .getSenders()
          .map((s) => s.track)
          .filter((t) => t?.kind === 'video'),
      ),
    )
    await button(b, 'Aura').click()
    expect(await original.evaluate((tracks) => tracks.map((t) => t?.readyState))).toEqual([
      'ended',
      'ended',
    ])
    await button(b, 'Done').click()
    await expect
      .poll(() =>
        b.evaluate(
          () =>
            window.pcs.filter((pc) => pc.getSenders().some((s) => s.track?.getSettings().width === 640))
              .length,
        ),
      )
      .toBe(2)
    await button(b, 'Camera').click()
    for (const p of [a, c]) await expect(p.locator('.tile.live')).toHaveCount(0)
    await button(a, 'End call').click()
    await connected(b, 1)
    await connected(c, 1)
    await button(b, 'End call').click()
    await expect(c.locator('.tile')).toHaveCount(1)
    expect(await b.evaluate(() => window.sources.map((t) => t.readyState))).toEqual(['ended', 'ended'])
  } finally {
    await Promise.all([a, b, c].map((p) => p.close()))
  }
})
test('optional signaling connects without an extra ICE restart and survives socket loss', async ({
  browser,
}) => {
  const peers = await guests(browser)
  const a = await user(browser, 'Sky')
  await button(a, 'Settings').click()
  await a.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(a, 'Done').click()
  await button(a, 'Share link').click()
  const link = await code(a)
  await button(a, 'Enter').click()
  const b = await user(peers, 'Lake', link)
  await button(b, 'Enter').click()
  await connected(a, 1)
  const c = await user(peers, 'Snow', link)
  await button(c, 'Enter').click()
  for (const p of [a, b, c]) {
    await connected(p, 2)
    expect(await p.evaluate(() => window.offers.includes(true))).toBe(false)
  }
  await a.evaluate(() => window.sockets[0].close())
  await expect.poll(() => a.evaluate(() => window.sockets.length)).toBeGreaterThan(1)
  await connected(a, 2)
  await button(c, 'End call').click()
  await connected(b, 1)
  await button(b, 'Microphone').click()
  await expect(a.locator('.tile:not(.local) .tag .icon')).toHaveCount(0)
  await b.evaluate(() => window.sources[0].dispatchEvent(new Event('ended')))
  await expect(a.getByText('Mic unavailable')).toBeVisible()
  await button(b, 'End call').click()
  await button(a, 'End call').click()
  await Promise.all([a, b, c].map((p) => p.close()))
})
test('permissions, settings, malformed links, keyboard focus and reduced motion', async ({
  page: p,
}) => {
  await setup(p)
  await p.goto('/?view=preview')
  await p.keyboard.press('Tab')
  await expect(button(p, 'Return to home screen')).toBeFocused()
  await p.keyboard.press('Tab')
  await expect(button(p, 'Help and permissions')).toBeFocused()
  await p.keyboard.press('Enter')
  await expect(p.locator('dialog img')).toHaveCount(2)
  await p.keyboard.press('Escape')
  await expect(button(p, 'Help and permissions')).toBeFocused()
  await button(p, 'Settings').click()
  for (const name of ['Self-hosted signaling', 'STUN or TURN'])
    await expect(p.getByRole('switch', { name })).toHaveAttribute('aria-checked', 'false')
  await p.getByRole('switch', { name: 'STUN or TURN' }).click()
  await button(p, 'Done').click()
  await expect(p.getByRole('alert')).toBeVisible()
  await p.getByRole('switch', { name: 'STUN or TURN' }).click()
  await button(p, 'Done').click()
  await button(p, 'Use invite').click()
  const invite = p.getByLabel('Invite link')
  await invite.fill('bad code')
  await expect(p.getByRole('alert')).toContainText('spaces')
  await invite.fill('invalid')
  await expect(p.getByRole('alert')).toHaveCount(0)
  await button(p, 'Join call').click()
  await expect(p.getByRole('alert')).toContainText('complete invitation link')
  await invite.fill('incomplete')
  await invite.press('Enter')
  await expect(p.getByRole('alert')).toContainText('complete invitation link')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await button(p, 'Close').click()
  await expect(p.locator('dialog')).not.toBeVisible()
  expect(await p.evaluate(() => document.getAnimations().length)).toBe(0)
})
test('camera rejection, independent audio, revocation and cleanup', async ({ page: p }) => {
  await setup(p)
  await p.goto('/?view=preview')
  await p.evaluate(() => {
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (opts) => {
      if (opts?.video) throw new DOMException('Denied', 'NotAllowedError')
      return capture(opts)
    }
  })
  await button(p, 'Camera').click()
  await expect(p.getByText('Camera blocked')).toBeVisible()
  await button(p, 'Microphone').click()
  await expect.poll(() => p.evaluate(() => window.sources.length)).toBe(1)
  await p.evaluate(() => window.sources[0].dispatchEvent(new Event('ended')))
  await expect(p.getByText('Mic unavailable')).toBeVisible()
  expect(await p.evaluate(() => window.sources[0].readyState)).toBe('ended')
})
test('effects load only on request, stay local and stop with camera', async ({ page: p }) => {
  const requests: string[] = []
  p.on('request', (req) => requests.push(req.url()))
  await setup(p)
  await p.goto('/?view=preview')
  await button(p, 'Camera').click()
  await expect(p.locator('.local')).toHaveClass(/live/)
  expect(requests.some((r) => /wasm|tflite/.test(r))).toBe(false)
  await button(p, 'Background').click()
  await expect(p.locator('input[type=file]')).not.toBeVisible()
  await button(p, 'Aura').click()
  await button(p, 'Done').click()
  await expect
    .poll(() =>
      p.evaluate(
        () =>
          (document.querySelector('video')?.srcObject as MediaStream)?.getVideoTracks()[0]?.getSettings()
            .width,
      ),
    )
    .toBe(640)
  await expect(p.locator('.local')).toHaveClass(/live/)
  await button(p, 'Background').click()
  await button(p, 'Blur').click()
  await expect(p.getByRole('slider', { name: 'Blur strength' })).toBeVisible()
  await button(p, 'Done').click()
  await button(p, 'Camera').click()
  await expect.poll(() => p.workers().filter((w) => w.url().includes('portrait.worker')).length).toBe(0)
  expect(await p.evaluate(() => window.sources.every((t) => t.readyState === 'ended'))).toBe(true)
  expect(requests.filter((r) => !r.startsWith(new URL('/', p.url()).href))).toEqual([])
})

test('keyboard-only rings, spring state changes and a small embedded layout', async ({ page: p }) => {
  await setup(p)
  await p.setViewportSize({ width: 375, height: 720 })
  await p.goto('/?view=preview')
  const settings = button(p, 'Settings')
  await settings.click()
  const toggle = p.getByRole('switch', { name: 'Self-hosted signaling' })
  await toggle.click()
  expect(await toggle.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none')
  expect(await p.evaluate(() => document.getAnimations().length)).toBeGreaterThan(0)
  await p.keyboard.press('Escape')
  await expect(settings).toBeFocused()
  expect(await settings.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid')
  const url = p.url()
  await p.setContent(
    '<!doctype html><iframe title="Ripple" allow="camera; microphone" width="325" height="630" src="' +
      url +
      '"></iframe>',
  )
  const embedded = p.frameLocator('iframe')
  await expect(embedded.getByLabel('Your name')).toBeVisible()
  await expect(embedded.getByRole('button', { name: 'Create invite' })).toBeVisible()
  expect(await embedded.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
    true,
  )
})
test('unreachable direct routes time out and allow a fresh invitation', async ({ browser }) => {
  const a = await user(browser, 'Sky'),
    b = await user(browser, 'Lake')
  try {
    await button(a, 'Create invite').click()
    const link = await code(a)
    await b.clock.install()
    await button(b, 'Use invite').click()
    await b.getByLabel('Invite link').fill(link)
    await button(b, 'Join call').click()
    await code(b)
    await b.clock.fastForward(31000)
    await expect(b.locator('dialog')).not.toBeVisible()
    await expect(b.locator('main').getByText(/No direct route/)).toBeVisible()
    await button(b, 'Remove disconnected participant').click()
    await button(b, 'Invite someone').click()
    expect(await code(b)).toContain('#ripple=')
  } finally {
    await a.close()
    await b.close()
  }
})
test('a late permission grant cannot restart a cancelled camera', async ({ page: p }) => {
  await setup(p)
  await p.goto('/?view=preview')
  await p.evaluate(() => {
    const media = navigator.mediaDevices
    const get = media.getUserMedia.bind(media)
    const pending = new Promise<void>((resolve) =>
      window.addEventListener('grant', () => resolve(), { once: true }),
    )
    media.getUserMedia = async (c) => {
      await pending
      return get(c)
    }
  })
  await button(p, 'Camera').click()
  await button(p, 'Camera').click()
  await p.evaluate(() => window.dispatchEvent(new Event('grant')))
  await expect.poll(() => p.evaluate(() => window.sources[0]?.readyState)).toBe('ended')
  await expect(button(p, 'Camera')).toHaveAttribute('aria-pressed', 'false')
})

test('reverse browser pairing can answer with an already discovered ICE path', async ({ browser }) => {
  const callers = await guests(browser)
  const a = await user(callers, 'Lake'),
    b = await user(browser, 'Sky')
  try {
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(a, 1)
    await connected(b, 1)
    await button(b, 'End call').click()
    await expect(a.locator('.tile')).toHaveCount(1)
  } finally {
    await a.close()
    await b.close()
  }
})

test('team joins with a shared link, changes layout and keeps video elements mounted', async ({
  browser,
}) => {
  const visitors = await guests(browser)
  const host = await user(browser, 'Host')
  const team = [host]
  try {
    await button(host, 'Settings').click()
    await host.getByRole('switch', { name: 'Self-hosted signaling' }).click()
    await button(host, 'Done').click()
    await button(host, 'Share link').click()
    const link = await code(host)
    await button(host, 'Enter').click()
    const initial = await host.locator('.local video').elementHandle()
    const others = await Promise.all(
      ['One', 'Two', 'Three', 'Four'].map((name) => user(visitors, name, link)),
    )
    team.push(...others)
    // Let the camera prompt span the change from one to five members.
    await host.evaluate(() => {
      const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async (c) => {
        await new Promise((resolve) => window.addEventListener('grant-camera', resolve, { once: true }))
        navigator.mediaDevices.getUserMedia = capture
        const stream = await capture(c)
        const t = stream.getVideoTracks()[0]
        const apply = t.applyConstraints.bind(t)
        t.applyConstraints = async (constraints) => {
          document.body.dataset.width = String((constraints?.width as ConstrainULongRange)?.ideal)
          await new Promise((resolve) =>
            window.addEventListener('finish-resize', resolve, { once: true }),
          )
          return apply(constraints)
        }
        return stream
      }
    })
    await button(host, 'Camera').click()
    await Promise.all(others.map((p) => button(p, 'Enter').click()))
    await expect.poll(() => host.locator('.tile:not(.local) .pin').count()).toBe(4)
    await host.evaluate(() => window.dispatchEvent(new Event('grant-camera')))
    await expect(host.locator('body')).toHaveAttribute('data-width', '640')
    await button(host, 'Camera').click()
    expect(await host.evaluate(() => window.sources[0].readyState)).toBe('ended')
    await host.evaluate(() => window.dispatchEvent(new Event('finish-resize')))
    await button(host, 'Camera').click()
    await expect(host.locator('.tile.local')).toHaveClass(/live/)
    await button(host, 'Camera').click()
    await Promise.all(team.map((p) => connected(p, 4)))
    await expect(button(host, 'Share link')).toBeVisible()
    const colors = (p: Page) =>
      p.locator('.tile').evaluateAll((tiles) => tiles.map((el) => el.getAttribute('data-shade')).sort())
    await expect.poll(async () => new Set(await colors(host)).size).toBe(5)
    for (const p of others) await expect.poll(() => colors(p)).toEqual(await colors(host))
    for (const action of ['Unmute', 'Start video', 'Background', 'End call'])
      await expect(button(host, action)).toBeVisible()
    await button(host, 'Call layout').click()
    await expect(host.getByText(/10 connections/)).toBeVisible()
    await button(host, 'Grid').click()
    await expect(host.locator('dialog')).not.toBeVisible()
    await expect(host.locator('.tile.featured')).toHaveCount(0)
    await button(host, 'Pin Two').click()
    await button(host, 'Pin Three').click()
    await expect(host.locator('.tile.featured')).toHaveCount(2)
    for (const name of ['Two', 'Three'])
      await expect(host.locator('.tile.featured .tag').getByText(name, { exact: true })).toBeVisible()
    expect(await initial!.evaluate((el) => el.isConnected)).toBeTruthy()
    // Check both settled pins. Either can appear first during concurrent joins.
    // The interrupted departure case is measured separately in grid.spec.ts.
    await host.locator('.tile.pinned').evaluateAll(async (tiles) => {
      await Promise.all(
        tiles.flatMap((tile) => tile.getAnimations().map((a) => a.finished.catch(() => {}))),
      )
    })
    await expect
      .poll(() =>
        host
          .locator('.tile.pinned')
          .evaluateAll((tiles) =>
            Math.max(
              ...tiles.map(
                (tile) =>
                  tile.getBoundingClientRect().width / tile.parentElement!.getBoundingClientRect().width,
              ),
            ),
          ),
      )
      .toBeLessThan(0.58)
    // A departing tile must never expand over the bottom action bar.
    await host.evaluate(() => {
      const board = document.querySelector('.board')!
      const observer = new MutationObserver(() => {
        const tile = board.querySelector('.tile.pop-leave-active')
        if (!tile) return
        const rect = tile.getBoundingClientRect()
        const bounds = board.getBoundingClientRect()
        board.setAttribute(
          'data-exit-contained',
          String(rect.bottom <= bounds.bottom + 1 && rect.width < bounds.width * 0.85),
        )
        observer.disconnect()
      })
      observer.observe(board, { subtree: true, attributes: true, attributeFilter: ['class'] })
    })
    await button(others[1], 'End call').click()
    await connected(host, 3)
    await expect(host.locator('.board')).toHaveAttribute('data-exit-contained', 'true', {
      timeout: 1000,
    })
    await expect(host.locator('.tile.featured')).toHaveCount(1)
    await button(host, 'Unpin Three').click()
    await expect(host.locator('.tile.featured')).toHaveCount(0)
    await button(host, 'Call layout').click()
    await button(host, 'Speaker').click()
    await expect(host.locator('.tile.featured')).toHaveCount(1)
    await button(others[3], 'Microphone').click()
    await host.evaluate(() => {
      for (const pc of window.pcs) {
        const rx = pc.getReceivers().find((r) => r.track.kind === 'audio')
        if (rx)
          Object.defineProperty(rx, 'getSynchronizationSources', { value: () => [{ audioLevel: 0.3 }] })
      }
    })
    await expect(host.locator('.tile.featured .tag')).toContainText('Four')
    await button(host, 'Pin One').click()
    await expect(host.locator('.tile.featured .tag')).toContainText('One')
  } finally {
    await Promise.all(team.map((p) => p.close()))
  }
})

test('camera-off styles use vector light or black and the name field has no lower stroke', async ({
  page,
}) => {
  const requests: string[] = []
  page.on('request', (req) => requests.push(req.url()))
  await setup(page)
  await page.goto('/?view=preview')
  const field = page.locator('.field')
  await expect(field).toHaveCSS('box-shadow', 'none')
  await expect(field).toHaveCSS('border-bottom-width', '0px')
  await expect(page.locator('.local canvas.aura')).toBeVisible()
  await expect(page.locator('.local canvas.aura')).toHaveCSS('opacity', '1')
  await expect(page.locator('.local .grain')).toHaveCSS('opacity', '1')
  await expect(button(page, 'Unmute')).toHaveAttribute('title', 'Unmute')
  expect(requests.some((r) => r.includes('fuji'))).toBe(false)
  await button(page, 'Background').click()
  await button(page, 'Black').click()
  await button(page, 'Done').click()
  await expect(page.locator('.local')).toHaveCSS('background-color', 'rgb(0, 0, 0)')
  await expect(page.locator('.local canvas.aura')).toHaveCSS('opacity', '0')
  await expect(page.locator('.local .grain')).toHaveCSS('opacity', '0')
  await button(page, 'Call size').click()
  await expect(page.getByText(/no fixed/i)).toBeVisible()
})

test('direct team introductions work through different inviters and survive departure', async ({
  browser,
}) => {
  const visitors = await guests(browser)
  const team = [await user(browser, 'Host')]
  try {
    for (const name of ['One', 'Two', 'Three', 'Four']) {
      const inviter = team[team.length - 1]
      const newcomer = await user(visitors, name)
      await button(inviter, team.length === 1 ? 'Create invite' : 'Invite someone').click()
      await direct(inviter, newcomer)
      team.push(newcomer)
      await Promise.all(team.map((p) => connected(p, team.length - 1)))
    }
    await button(team[0], 'End call').click()
    for (const p of team.slice(1)) {
      await connected(p, 3)
      expect(await p.evaluate(() => window.sockets.length)).toBe(0)
    }
  } finally {
    await Promise.all(team.map((p) => p.close()))
  }
})
