import { test, expect, setup, user, guests, button, connected, type Page } from './fixtures'

async function portrait(p: Page) {
  await setup(p)
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'iPhone Safari', configurable: true })
    // Keep an asymmetric upright image with changing pixels in the middle.
    document.addEventListener('DOMContentLoaded', () => {
      navigator.mediaDevices.getUserMedia = async () => {
        const c = document.createElement('canvas'),
          ctx = c.getContext('2d')!
        c.width = 360
        c.height = 640
        window.addEventListener('rotate-camera', () => {
          const w = c.width
          c.width = c.height
          c.height = w
        })
        const stream = c.captureStream(20)
        const track = stream.getVideoTracks()[0]
        window.sources.push(track)
        let i = 0
        const draw = () => {
          ctx.fillStyle = '#ff0511'
          ctx.fillRect(0, 0, c.width, c.height / 2)
          ctx.fillStyle = '#0915f2'
          ctx.fillRect(0, c.height / 2, c.width, c.height / 2)
          ctx.fillStyle = ++i % 8 < 4 ? '#fff' : '#111'
          ctx.fillRect(0, c.height * 0.34, c.width, c.height * 0.32)
        }
        draw()
        // A real sensor continues to produce frames for its surviving clone.
        const timer = setInterval(draw, 50)
        window.addEventListener('stop-sensor', () => clearInterval(timer), { once: true })
        return stream
      }
    })
  })
  await p.goto('/?view=preview')
}
async function pixels(p: Page, selector: string) {
  return p.locator(selector).evaluate((node) => {
    const media = node as HTMLVideoElement | HTMLCanvasElement
    const video = media instanceof HTMLVideoElement
    if (video && media.readyState < 2) return 'pending'
    const w = video ? media.videoWidth : media.width,
      h = video ? media.videoHeight : media.height
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(media, 0, 0, 8, 16)
    const top = ctx.getImageData(3, 2, 1, 1).data,
      bottom = ctx.getImageData(3, 13, 1, 1).data
    return [w > h ? 'landscape' : 'portrait', top[0] > top[2] + 65, bottom[2] > bottom[0] + 65]
  })
}

test('a late iPhone camera sends upright pixels to a separate browser with and without blur', async ({
  browser,
  page: p,
}) => {
  await portrait(p)
  const other = await user(await guests(browser), 'Moon')
  try {
    for (const tab of [p, other]) {
      await button(tab, 'Settings').click()
      await tab.getByRole('switch', { name: 'Self-hosted signaling' }).click()
      await button(tab, 'Close').click()
      await expect(tab.locator('dialog')).not.toBeVisible()
      await expect(tab.locator('.your-number span:not(.icon)')).toHaveText(/^\d{6}$/)
    }
    await other
      .getByLabel('Their six-digit code')
      .fill((await p.locator('.your-number span:not(.icon)').textContent())!)
    await button(other, 'Dial').click()
    await button(p, 'Answer').click()
    await connected(p, 1)
    await connected(other, 1)
    await expect(p.locator('.phone-state')).toHaveText(/^\d+:\d\d$/)
    await button(p, 'Camera').click()
    const check = async (orientation: string) => {
      const goal = [orientation, true, true]
      await expect.poll(() => pixels(p, '.local .ios-preview')).toEqual(goal)
      await expect.poll(() => pixels(other, '.tile:not(.local) video')).toEqual(goal)
      await expect(other.locator('.tile:not(.local)')).toHaveClass(/live/)
      const v = other.locator('.tile:not(.local) video')
      const level = () =>
        v.evaluate((el) => {
          const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
          ctx.drawImage(el as HTMLVideoElement, 0, 0, 8, 16)
          return ctx.getImageData(4, 8, 1, 1).data[0] > 128
        })
      const first = await level()
      await expect.poll(level).not.toBe(first)
    }
    await check('portrait')
    // An iPhone must transmit the same upright sensor track it displays.
    expect(
      await p.evaluate(() => window.pcs[0].getSenders().some((s) => s.track === window.sources[0])),
    ).toBe(true)
    await button(p, 'Background').click()
    const outgoing = p.getByRole('switch', { name: 'Mirror for others' })
    const viewer = p.getByLabel('What others see')
    const remote = other.locator('.tile:not(.local) video')
    await expect(remote).toHaveCSS('transform', 'none')
    await outgoing.click()
    for (const element of [viewer, remote])
      await expect(element).toHaveCSS('transform', 'matrix(-1, 0, 0, 1, 0, 0)')
    await p.getByRole('switch', { name: 'Mirror my preview' }).click()
    await expect(remote).toHaveClass(/mirror/)
    await outgoing.click()
    await expect(remote).toHaveCSS('transform', 'none')
    await p.evaluate(() => {
      // Simulate sensor frames whose storage is landscape despite an upright
      // decoded video. The worker must receive display-oriented pixels.
      if (typeof VideoFrame === 'function') {
        const from = window.VideoFrame
        window.VideoFrame = new Proxy(from, {
          construct(target, args) {
            if (args[0] instanceof HTMLVideoElement) {
              const c = document.createElement('canvas')
              c.width = 640
              c.height = 360
              args[0] = c
            }
            return Reflect.construct(target, args)
          },
        })
      }
    })
    await button(p, 'Blur').click()
    await button(p, 'Done').click()
    await expect
      .poll(() =>
        p.evaluate(() =>
          window.pcs[0]
            .getSenders()
            .some(
              (s) =>
                s.track?.kind === 'video' &&
                s.track !== window.sources[0] &&
                s.track.getSettings().width === 360,
            ),
        ),
      )
      .toBe(true)
    expect(await p.evaluate(() => window.sources[0].readyState)).toBe('ended')
    await check('portrait')
    await p.evaluate(() => dispatchEvent(new Event('rotate-camera')))
    await check('landscape')
    await p.evaluate(() => dispatchEvent(new Event('rotate-camera')))
    await check('portrait')
    for (const mode of ['Original', 'Blur']) {
      await button(p, 'Background').click()
      await button(p, mode).click()
      await button(p, 'Done').click()
      await expect(p.locator('dialog')).not.toBeVisible()
      await check('portrait')
    }
    await button(p, 'End call').click()
  } finally {
    await p.evaluate(() => dispatchEvent(new Event('stop-sensor')))
    await other.close()
  }
})

test('the iPhone effect input inherits capture constraints and lens discovery', async ({ page }) => {
  await portrait(page)
  await page.evaluate(() => {
    const acquire = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.enumerateDevices = async () => {
      await new Promise((resolve) => window.addEventListener('enumerated', resolve, { once: true }))
      return ['Front camera', 'Back camera'].map(
        (label, i) => ({ kind: 'videoinput', deviceId: String(i), label }) as MediaDeviceInfo,
      )
    }
    navigator.mediaDevices.getUserMedia = async (options) => {
      const camera = await acquire(options)
      const [t] = camera.getVideoTracks()
      const clone = t.clone.bind(t)
      t.clone = () => {
        const copy = clone()
        copy.getSettings = () => ({ deviceId: '0', facingMode: 'user' })
        copy.applyConstraints = async (config) => {
          const width = config?.width as ConstrainULongRange,
            height = config?.height as ConstrainULongRange
          document.body.dataset.limit = [width.max, height.max].join('x')
        }
        return copy
      }
      return camera
    }
  })
  await button(page, 'Camera').click()
  await expect(page.locator('.local.live')).toBeVisible()
  await button(page, 'Background').click()
  await button(page, 'Blur').click()
  await page.evaluate(() => dispatchEvent(new Event('enumerated')))
  await button(page, 'Done').click()
  await expect(page.locator('body')).toHaveAttribute('data-limit', '640x640', { timeout: 1500 })
  await expect(button(page, 'Switch camera to Back')).toBeVisible()
  await button(page, 'Camera').click()
  await page.evaluate(() => dispatchEvent(new Event('stop-sensor')))
})
test('Background redirects one iPhone preview, then returns it to the call', async ({ page }) => {
  await portrait(page)
  await page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = new Proxy(draw, {
      apply(fn, ctx, args) {
        const surface = ctx.canvas as HTMLCanvasElement
        if (surface instanceof HTMLCanvasElement)
          surface.dataset.frames = String(Number(surface.dataset.frames || 0) + 1)
        return Reflect.apply(fn, ctx, args)
      },
    })
  })
  await button(page, 'Camera').click()
  await expect.poll(() => pixels(page, '.ios-preview')).toEqual(['portrait', true, true])
  await button(page, 'Background').click()
  await expect(page.locator('video')).toHaveCount(1, { timeout: 1500 })
  await expect.poll(() => pixels(page, '.outgoing-preview canvas')).toEqual(['portrait', true, true])
  const count = async (selector: string) =>
    Number(await page.locator(selector).getAttribute('data-frames'))
  const parked = await count('.ios-preview'),
    running = await count('.outgoing-preview canvas')
  await expect.poll(() => count('.outgoing-preview canvas')).toBeGreaterThan(running + 4)
  expect(await count('.ios-preview')).toBe(parked)
  await button(page, 'Done').click()
  await expect.poll(() => count('.ios-preview')).toBeGreaterThan(parked + 4)
  await button(page, 'Camera').click()
  await page.evaluate(() => dispatchEvent(new Event('stop-sensor')))
  expect(await page.evaluate(() => window.sources.map((t) => t.readyState))).toEqual(['ended'])
})
test('remote video renders onto ios-preview on iPhone and restores camera and playback across app switches', async ({
  browser,
  page: p,
}) => {
  await portrait(p)
  const guestBrowser = await guests(browser)
  const other = await guestBrowser.newPage(
    guestBrowser !== browser
      ? { baseURL: 'http://127.0.0.1:4297', permissions: ['camera', 'microphone'] }
      : undefined,
  )
  await other.addInitScript(() => localStorage.setItem('ripple-name', 'Moon'))
  await portrait(other)
  try {
    for (const tab of [p, other]) {
      await button(tab, 'Settings').click()
      await tab.getByRole('switch', { name: 'Self-hosted signaling' }).click()
      await button(tab, 'Close').click()
      await expect(tab.locator('dialog')).not.toBeVisible()
      await expect(tab.locator('.your-number span:not(.icon)')).toHaveText(/^\d{6}$/)
      await button(tab, 'Camera').click()
    }
    await other
      .getByLabel('Their six-digit code')
      .fill((await p.locator('.your-number span:not(.icon)').textContent())!)
    await button(other, 'Dial').click()
    await button(p, 'Answer').click()
    await connected(p, 1)
    await connected(other, 1)
    const movingRemoteCanvas = async (tab: Page) => {
      const canvas = tab.locator('.tile:not(.local) .ios-preview')
      await expect(tab.locator('.tile:not(.local)')).toHaveClass(/live/)
      await expect(canvas).toHaveClass(/ready/)
      await expect
        .poll(() => pixels(tab, '.tile:not(.local) .ios-preview'))
        .toEqual(['portrait', true, true])
      const level = () =>
        canvas.evaluate((el) => {
          const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
          ctx.drawImage(el as HTMLCanvasElement, 0, 0, 8, 16)
          return ctx.getImageData(4, 8, 1, 1).data[0] > 128
        })
      const first = await level()
      await expect.poll(level).not.toBe(first)
    }
    await movingRemoteCanvas(p)
    await movingRemoteCanvas(other)
    await expect
      .poll(() =>
        p.evaluate(() => {
          const v = document.querySelector<HTMLVideoElement & { autoPictureInPicture?: boolean }>(
            '.tile:not(.local) video',
          )
          return [
            Boolean(v?.hasAttribute('autopictureinpicture')),
            navigator.mediaSession?.playbackState,
          ]
        }),
      )
      .toEqual([true, 'playing'])
    // Simulate remote iPhone switching apps and iOS terminating its camera track while hidden.
    await other.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      const active = window.sources.at(-1)!
      active.stop()
      active.dispatchEvent(new Event('ended'))
    })
    await expect(p.locator('.tile:not(.local) .status')).toHaveText('In another app')
    await expect(p.getByText('Camera unavailable')).toHaveCount(0)
    // Returning to Ripple automatically re-acquires the camera and restores remote video.
    await other.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: false, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect
      .poll(() => other.evaluate(() => [window.sources.length, window.sources.at(-1)?.readyState]))
      .toEqual([2, 'live'])
    await expect(p.locator('.tile:not(.local) .status')).toHaveCount(0)
    await movingRemoteCanvas(p)
    // Simulate local iPhone switching apps and returning: remote ios-preview keeps painting live frames.
    await p.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      Object.defineProperty(document, 'hidden', { value: false, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await movingRemoteCanvas(p)
  } finally {
    await p.evaluate(() => dispatchEvent(new Event('stop-sensor'))).catch(() => {})
    await other.evaluate(() => dispatchEvent(new Event('stop-sensor'))).catch(() => {})
    await other.close()
  }
})
test('turning on camera mid-call immediately shows a loading indicator on the remote tile and latches late frames', async ({
  browser,
  page: p,
}) => {
  await portrait(p)
  const guestBrowser = await guests(browser)
  const other = await guestBrowser.newPage(
    guestBrowser !== browser
      ? { baseURL: 'http://127.0.0.1:4297', permissions: ['camera', 'microphone'] }
      : undefined,
  )
  await other.addInitScript(() => localStorage.setItem('ripple-name', 'Moon'))
  await portrait(other)
  try {
    for (const tab of [p, other]) {
      await button(tab, 'Settings').click()
      await tab.getByRole('switch', { name: 'Self-hosted signaling' }).click()
      await button(tab, 'Close').click()
      await expect(tab.locator('dialog')).not.toBeVisible()
      await expect(tab.locator('.your-number span:not(.icon)')).toHaveText(/^\d{6}$/)
    }
    // Prime media permissions once before dialing so WebKit exposes local host candidates in sandbox, then turn cameras off.
    for (const tab of [p, other]) {
      await button(tab, 'Camera').click()
      await expect(tab.locator('.local.live')).toBeVisible()
      await button(tab, 'Camera').click()
      await expect(tab.locator('.local.live')).toHaveCount(0)
    }
    await other
      .getByLabel('Their six-digit code')
      .fill((await p.locator('.your-number span:not(.icon)').textContent())!)
    await button(other, 'Dial').click()
    await button(p, 'Answer').click()
    await connected(p, 1)
    await connected(other, 1)
    await expect(other.locator('.phone-state')).toHaveText(/^\d+:\d\d$/)

    // Gate p's camera grant so we can assert other immediately sees Starting camera + spinner while p's camera opens.
    await p.evaluate(() => {
      const base = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = (c) =>
        new Promise((resolve) => {
          window.addEventListener('release-camera', () => resolve(base(c)), { once: true })
        })
    })
    await button(p, 'Camera').click()
    await expect(other.locator('.tile:not(.local).loading-video .status')).toHaveText('Starting camera')
    await expect(other.locator('.tile:not(.local) .status-spinner')).toBeVisible()

    // Release p's camera and verify other smoothly transitions from Starting camera spinner to live moving video.
    await p.evaluate(() => window.dispatchEvent(new Event('release-camera')))
    await expect(other.locator('.tile:not(.local)')).toHaveClass(/live/)
    await expect(other.locator('.tile:not(.local) .ios-preview')).toHaveClass(/ready/)
    await expect(other.locator('.tile:not(.local) .status')).toHaveCount(0)
    await expect
      .poll(() => pixels(other, '.tile:not(.local) .ios-preview'))
      .toEqual(['portrait', true, true])
  } finally {
    await p.evaluate(() => dispatchEvent(new Event('stop-sensor'))).catch(() => {})
    await other.evaluate(() => dispatchEvent(new Event('stop-sensor'))).catch(() => {})
    await other.close()
  }
})
