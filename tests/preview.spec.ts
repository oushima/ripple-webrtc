import { test, expect, setup, button } from './fixtures'

test('decoded camera frames display even if playing never fires', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() =>
    document.addEventListener('playing', (event) => event.stopImmediatePropagation(), true),
  )
  await page.goto('/?view=preview')
  await button(page, 'Camera').click()
  const video = page.locator('video')
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0)
  await expect(page.locator('.local')).toHaveClass(/live/, { timeout: 1700 })
  await expect(video).toHaveCSS('opacity', '1')
})
test('initially muted camera can attach before first activation', async ({ page }) => {
  await setup(page)
  await page.goto('/?view=preview')
  await page.evaluate(() => {
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => {
      const stream = await capture(c),
        track = stream.getVideoTracks()[0]
      Object.defineProperty(track, 'muted', { value: true, configurable: true })
      return stream
    }
  })
  await button(page, 'Camera').click()
  await expect
    .poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => !!v.srcObject), {
      timeout: 1700,
    })
    .toBe(true)
  await page.evaluate(() => {
    Object.defineProperty(window.sources[0], 'muted', { value: false })
    window.sources[0].dispatchEvent(new Event('unmute'))
  })
  await expect(page.locator('.local')).toHaveClass(/live/)
})
test('a stalled preview gives a retry without leaving an invisible stream', async ({ page }) => {
  await setup(page)
  await page.goto('/?view=preview')
  await page.evaluate(() => {
    let first = true
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => {
      const player = document.querySelector('video')!
      if (!first) {
        Reflect.deleteProperty(player, 'readyState')
        return capture(c)
      }
      first = false
      // A canvas stream can deliver an initial empty frame even at 0 fps.
      Object.defineProperty(player, 'readyState', { configurable: true, value: 0 })
      const canvas = document.createElement('canvas')
      return canvas.captureStream(0)
    }
  })
  await button(page, 'Camera').click()
  await button(page, 'Retry camera').click({ timeout: 5600 })
  await expect(page.locator('.local')).toHaveClass(/live/)
})

test('blocked access is surfaced before connecting, with a device-free alternative', async ({
  page,
}) => {
  await setup(page)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'permissions', {
      value: { query: async () => ({ state: 'denied' }) },
    }),
  )
  await page.goto('/?view=preview')
  await expect(page.locator('.preflight')).toContainText('Camera · Blocked')
  await button(page, 'Create invite').click()
  await expect(page.getByRole('heading', { name: 'Before you connect' })).toBeVisible()
  expect(
    await page.evaluate(() => [window.sources.length, window.pcs.length, window.sockets.length]),
  ).toEqual([0, 0, 0])
  await button(page, 'Continue anyway').click()
  await expect(page.getByLabel('Share code')).toBeVisible()
  expect(await page.evaluate(() => window.sources.length)).toBe(0)
})

test('camera surfaces show moving pixels on iPhone even without a native playback event', async ({
  page,
}) => {
  await setup(page)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'iPhone Safari' })
    document.addEventListener('playing', (event) => event.stopImmediatePropagation(), true)
  })
  await page.goto('/?view=preview')
  await button(page, 'Camera').click()
  const pixels = () =>
    page.locator('.ios-preview').evaluate((el: HTMLCanvasElement) => {
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(el, 0, 0)
      return Array.from(ctx.getImageData(6, 6, 1, 1).data).slice(0, 3)
    })
  await expect(page.locator('.local')).toHaveClass(/live/)
  await expect.poll(async () => Math.max(...(await pixels()))).toBeGreaterThan(30)
  await button(page, 'Camera').click()
  await expect.poll(async () => Math.max(...(await pixels()))).toBe(0)
})

test('bad links never disappear into the device warning', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'permissions', {
      value: { query: async () => ({ state: 'denied' }) },
    }),
  )
  await page.goto('/?view=preview')
  await button(page, 'Use invite').click()
  await page.getByLabel('Invite link').fill('bad link')
  await button(page, 'Join call').click()
  await expect(page.getByRole('alert')).toContainText('complete invitation')
  expect(await page.evaluate(() => window.sockets.length)).toBe(0)
})
test('a late permission check blocks a premature connection without asking for media', async ({
  page,
}) => {
  await setup(page)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'permissions', {
      value: {
        query: () =>
          new Promise((resolve) =>
            window.addEventListener('grant-check', () => resolve({ state: 'denied' }), { once: true }),
          ),
      },
    }),
  )
  await page.goto('/?view=preview')
  await button(page, 'Create invite').click()
  await page.evaluate(() => window.dispatchEvent(new Event('grant-check')))
  await expect(page.getByRole('heading', { name: 'Before you connect' })).toBeVisible()
  expect(
    await page.evaluate(() => [window.sources.length, window.pcs.length, window.sockets.length]),
  ).toEqual([0, 0, 0])
})
