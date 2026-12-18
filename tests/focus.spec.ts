import { test, expect, setup, button, type Page } from './fixtures'

test('display name and dialer preserve field color on autofill', async ({ page, browserName }) => {
  await setup(page)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/?view=preview')
  const verify = async (selector: string) => {
    const input = page.locator(selector)
    await input.fill('River')
    if (browserName === 'chromium') {
      const c = await page.context().newCDPSession(page)
      await c.send('DOM.enable')
      await c.send('CSS.enable')
      const root = await c.send('DOM.getDocument')
      const { nodeId } = await c.send('DOM.querySelector', { nodeId: root.root.nodeId, selector })
      await c.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['autofill'] })
      expect(await input.evaluate((el) => el.matches(':autofill'))).toBe(true)
      await expect(input).toHaveCSS('box-shadow', /rgb\(238, 245, 241\).*inset/)
      await c.detach()
    }
    await expect(input).toHaveCSS('color', 'rgb(31, 31, 31)')
  }
  await verify('.field input[aria-label="Your name"]')
  await button(page, 'Edit display name').click()
  await verify('input.display-name')
})
async function installPip(page: Page) {
  await page.addInitScript(() => {
    const session: { active: HTMLVideoElement | null } = { active: null }
    let allowed = true,
      delay = false
    Object.defineProperty(document, 'pictureInPictureEnabled', { configurable: true, value: true })
    Object.defineProperty(document, 'pictureInPictureElement', {
      configurable: true,
      get: () => session.active,
    })
    Object.defineProperty(HTMLVideoElement.prototype, 'webkitSupportsPresentationMode', {
      configurable: true,
      value: () => allowed,
    })
    Object.defineProperty(HTMLVideoElement.prototype, 'requestPictureInPicture', {
      configurable: true,
      value: async function (this: HTMLVideoElement) {
        if (delay)
          await new Promise((resolve) =>
            window.addEventListener('accept-window', resolve, { once: true }),
          )
        session.active = this
        this.dispatchEvent(new Event('enterpictureinpicture'))
      },
    })
    Object.defineProperty(document, 'exitPictureInPicture', {
      configurable: true,
      value: async () => {
        const prior = session.active
        session.active = null
        prior?.dispatchEvent(new Event('leavepictureinpicture'))
      },
    })
    window.addEventListener('delay-window', () => (delay = true))
    window.addEventListener('refuse-window', () => (allowed = false))
  })
}
test('PiP uses the receiving player, survives a pause and exits only its own window', async ({
  page,
}) => {
  await installPip(page)
  await localCall(page)
  await button(page, 'Camera').click()
  const open = button(page, 'Picture in Picture for Test call')
  await open.click()
  const owns = () =>
    page.evaluate(
      () => document.pictureInPictureElement === document.querySelector('.tile:not(.local) video'),
    )
  expect(await owns()).toBe(true)
  await page.evaluate(() => {
    const track = window.sources[0]
    Object.defineProperty(track, 'muted', { configurable: true, value: true })
    track.dispatchEvent(new Event('mute'))
  })
  await expect(page.locator('.tile:not(.local) .status')).toHaveText('Camera paused')
  expect(await owns()).toBe(true)
  const status = page.locator('.tile:not(.local) .status')
  expect(
    await status.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    }),
  ).toBe(true)
  await page.evaluate(() => {
    const track = window.sources[0]
    Reflect.deleteProperty(track, 'muted')
    track.dispatchEvent(new Event('unmute'))
  })
  await button(page, 'Close Picture in Picture for Test call').click()
  expect(await owns()).toBe(false)
  await open.click()
  await button(page, 'End call').click()
  await expect.poll(() => page.evaluate(() => document.pictureInPictureElement === null)).toBe(true)
})
test('a late PiP permission cannot resurrect a stopped camera and unsupported streams hide the option', async ({
  page,
}) => {
  await installPip(page)
  await localCall(page)
  await button(page, 'Camera').click()
  const open = button(page, 'Picture in Picture for Test call')
  await page.evaluate(() => dispatchEvent(new Event('delay-window')))
  await open.click()
  await button(page, 'Camera').click()
  await expect(open).toHaveCount(0)
  await button(page, 'Camera').click()
  await expect(open).toBeVisible()
  await page.evaluate(() => dispatchEvent(new Event('accept-window')))
  await expect
    .poll(() => page.evaluate(() => document.pictureInPictureElement === null), { timeout: 1400 })
    .toBe(true)
  await button(page, 'Camera').click()
  await page.evaluate(() => dispatchEvent(new Event('refuse-window')))
  await button(page, 'Camera').click()
  await expect(page.locator('.tile:not(.local).live')).toBeVisible()
  await expect(open).toHaveCount(0)
  await button(page, 'End call').click()
})

async function localCall(page: Page) {
  await setup(page)
  await page.setViewportSize({ width: 402, height: 714 })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'iPhone Safari', configurable: true })
    document.addEventListener('DOMContentLoaded', () => {
      const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async (c) => {
        if (!c?.video) return capture(c)
        const surface = document.createElement('canvas'),
          ctx = surface.getContext('2d')!
        surface.width = 360
        surface.height = 640
        const media = surface.captureStream(20)
        const track = media.getVideoTracks()[0]
        window.sources.push(track)
        let frame = 0
        const paint = () => {
          ctx.fillStyle = '#ff1020'
          ctx.fillRect(0, 0, 360, 320)
          ctx.fillStyle = '#0820fe'
          ctx.fillRect(0, 320, 360, 320)
          ctx.fillStyle = ++frame % 8 < 4 ? 'white' : 'black'
          ctx.fillRect(0, 220, 360, 200)
        }
        paint()
        const timer = setInterval(() => (media.active ? paint() : clearInterval(timer)), 50)
        return media
      }
    })
  })
  await page.goto('/?view=preview')
  await button(page, 'Settings').click()
  await page.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(page, 'Done').click()
  await expect(page.locator('dialog')).not.toBeVisible()
  const code = page.locator('.your-number span:not(.icon)')
  await expect(code).toHaveText(/^\d{6}$/)
  await page.getByLabel('Their six-digit code').fill(await code.innerText())
  await button(page, 'Dial').click()
  await button(page, 'Answer').click()
  await expect
    .poll(() =>
      page.evaluate(() => window.pcs.filter((pc) => pc.connectionState === 'connected').length),
    )
    .toBe(2)
}
test('muting a test call releases the sensor and leaves camera capture untouched', async ({ page }) => {
  await localCall(page)
  await button(page, 'Camera').click()
  await expect(page.locator('.local.live')).toBeVisible()
  const video = page.locator('.local video')
  const before = await video.evaluateHandle((el) => (el as HTMLVideoElement).srcObject)
  await button(page, 'Unmute').click()
  await expect
    .poll(() =>
      page.evaluate(() => window.sources.some((t) => t.kind === 'audio' && t.readyState === 'live')),
    )
    .toBe(true)
  await button(page, 'Mute').click()
  await expect
    .poll(
      () =>
        page.evaluate(
          () => window.sources.filter((t) => t.kind === 'audio' && t.readyState === 'live').length,
        ),
      { timeout: 1000 },
    )
    .toBe(0)
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.pcs.some((pc) => pc.getSenders().some((s) => s.track?.kind === 'audio')),
      ),
    )
    .toBe(false)
  expect(await video.evaluate((el, old) => (el as HTMLVideoElement).srcObject === old, before)).toBe(
    true,
  )
  await button(page, 'End call').click()
})
test('iPhone test tile paints moving decoded receiver pixels and stays unselectable', async ({
  page,
}) => {
  await localCall(page)
  const tile = page.locator('.tile:not(.local)')
  for (let turn = 0; turn < 2; turn++) {
    await button(page, 'Camera').click()
    await expect(tile).toHaveClass(/live/)
    const check = () =>
      tile.evaluate(async (el) => {
        const player = el.querySelector('video')!
        const canvas = el.querySelector<HTMLCanvasElement>('.ios-preview')
        if (!canvas) return null
        const copy = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
        copy.drawImage(canvas, 0, 0, 4, 8)
        let decoded = 0
        for (const pc of window.pcs)
          (await pc.getStats()).forEach((r) => {
            if (r.type === 'inbound-rtp' && (r.kind ?? r.mediaType) === 'video')
              decoded += r.framesDecoded || 0
          })
        const track = (player.srcObject as MediaStream).getVideoTracks()[0]
        const isReceiver = window.pcs.some((pc) => pc.getReceivers().some((r) => r.track === track))
        return {
          decoded,
          isReceiver,
          red: copy.getImageData(1, 1, 1, 1).data[0],
          blue: copy.getImageData(1, 6, 1, 1).data[2],
          white: copy.getImageData(1, 4, 1, 1).data[0] > 128,
        }
      })
    await expect
      .poll(
        async () => {
          const r = await check()
          return !!r && r.isReceiver && r.decoded > 1 && r.red > 170 && r.blue > 170
        },
        { timeout: 3200 },
      )
      .toBe(true)
    const start = (await check())!
    await expect
      .poll(async () => {
        const r = await check()
        return !!r && r.decoded > start.decoded && r.white !== start.white
      })
      .toBe(true)
    await expect(tile.locator('video')).toHaveCSS('object-fit', 'cover')
    await expect(tile.locator('.avatar')).toHaveCSS('user-select', 'none')
    await expect(tile.locator('.grain')).toHaveCSS('opacity', '0')
    await expect(tile.locator('audio')).toHaveCount(0)
    await button(page, 'Camera').click()
    await expect(tile).not.toHaveClass(/live/)
  }
  await button(page, 'End call').click()
})

test('automatic self-view drags, snaps, resizes and switches to equal tiles without replacing streams', async ({
  page: p,
}) => {
  await localCall(p)
  await button(p, 'Camera').click()
  await expect(p.locator('.tile:not(.local).live')).toBeVisible()
  const me = p.locator('.local'),
    other = p.locator('.tile:not(.local)')
  const streams = await p.evaluateHandle(() =>
    Array.from(document.querySelectorAll('video'), (v) => v.srcObject),
  )
  const sizes = () =>
    p.locator('.board').evaluate((el) => {
      const board = el.getBoundingClientRect(),
        mine = el.querySelector('.local')!.getBoundingClientRect(),
        peer = el.querySelector('.tile:not(.local)')!.getBoundingClientRect()
      return {
        mine: mine.width,
        peer: peer.width,
        x: mine.left - board.left,
        y: mine.top - board.top,
        full: Math.abs(peer.width - board.width) < 2 && Math.abs(peer.height - board.height) < 2,
        inside:
          mine.top >= board.top &&
          mine.bottom <= board.bottom &&
          mine.right <= board.right &&
          mine.left >= board.left,
      }
    })
  await expect.poll(async () => (await sizes()).full, { timeout: 2100 }).toBe(true)
  await p.waitForTimeout(540)
  const compact = await sizes()
  expect(compact.mine).toBeLessThan(compact.peer / 2)
  const box = (await me.boundingBox())!,
    target = (await other.boundingBox())!
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await p.mouse.down()
  await p.mouse.move(target.x + 45, target.y + 90, { steps: 10 })
  await p.mouse.up()
  await expect.poll(async () => (await sizes()).x).toBeLessThan(30)
  await expect.poll(async () => (await sizes()).y).toBeLessThan(100)
  await p.waitForTimeout(540)
  await button(p, 'Enlarge self-view').click()
  await expect.poll(async () => (await sizes()).mine).toBeGreaterThan(compact.mine + 15)
  await p.setViewportSize({ width: 730, height: 390 })
  await p.waitForTimeout(680)
  expect((await sizes()).inside).toBe(true)
  await button(p, 'Reduce self-view').press('ArrowRight')
  await expect.poll(async () => (await sizes()).x).toBeGreaterThan(300)
  await button(p, 'Call layout').click()
  await button(p, 'Grid').click()
  await expect
    .poll(async () => {
      const r = await sizes()
      return Math.abs(r.peer - r.mine)
    })
    .toBeLessThan(2)
  await expect(me).not.toHaveClass(/floating/)
  await p.setViewportSize({ width: 402, height: 714 })
  await p.waitForTimeout(620)
  expect((await sizes()).x).toBeLessThan(1)
  expect((await other.boundingBox())!.y).toBeGreaterThan((await me.boundingBox())!.y)
  expect(
    await streams.evaluate((list) =>
      Array.from(document.querySelectorAll('video')).every((v, i) => v.srcObject === list[i]),
    ),
  ).toBe(true)
  await button(p, 'End call').click()
})
