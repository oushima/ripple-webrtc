import { test, expect, button, setup } from './fixtures'
test('allowed but unavailable mic does not block connection', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'permissions', {
      value: { query: async () => ({ state: 'granted' }) },
    }),
  )
  await page.goto('/')
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('In use', 'NotReadableError')
    }
  })
  await button(page, 'Microphone').click()
  await expect(page.getByText('Mic unavailable')).toBeVisible()
  await button(page, 'Create invite').click()
  await expect(page.getByRole('heading', { name: 'Before you connect' })).toHaveCount(0)
  await expect(page.getByLabel('Share code')).toBeVisible({ timeout: 2000 })
})
test('unrelated UI states do not restart the same preview', async ({ page }) => {
  await setup(page)
  await page.goto('/')
  await button(page, 'Camera').click()
  await expect(page.locator('.local')).toHaveClass(/live/)
  await page.evaluate(() => {
    const el = document.querySelector('video')!
    const pause = el.pause.bind(el)
    el.pause = () => {
      el.dataset.resets = 'yes'
      pause()
    }
  })
  await page.getByLabel('Your name').fill('Reed')
  await page.evaluate(() => window.sources[0].dispatchEvent(new Event('mute')))
  await button(page, 'Microphone').click()
  await expect(button(page, 'Mute')).toBeVisible()
  expect(await page.locator('video').getAttribute('data-resets')).toBeNull()
})
test('settings captures scroll, keeps focus and visibly animates dismissal', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 570 })
  await page.goto('/')
  await page.evaluate(() => {
    document.body.style.minHeight = '1800px'
  })
  await button(page, 'Settings').click()
  await page.getByRole('switch', { name: 'STUN or TURN' }).click()
  await page.mouse.move(8, 12)
  const old = await page.evaluate(() => document.querySelector('header')!.getBoundingClientRect().top)
  await page.mouse.wheel(0, 600)
  await page.waitForTimeout(380)
  expect(
    await page.evaluate(() => document.querySelector('header')!.getBoundingClientRect().top),
  ).toBeCloseTo(old, 0)
  await page.locator('dialog').evaluate((el) => (el.scrollTop = 500))
  expect(await page.locator('dialog').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  const samples = await page.evaluate(async () => {
    const dialog = document.querySelector('dialog')!
    const values: number[] = []
    dialog.querySelector('button')!.click()
    for (let n = 0; n < 60 && dialog.open; n++) {
      await new Promise(requestAnimationFrame)
      values.push(+getComputedStyle(dialog).opacity)
    }
    return values.filter((n) => n > 0.02 && n < 0.98)
  })
  expect(samples.length).toBeGreaterThanOrEqual(3)
  await expect(page.locator('dialog')).not.toBeVisible()
  await expect(button(page, 'Settings')).toBeFocused()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})
test('a three-lens phone switches front to back and back without flashing the avatar or moving controls', async ({
  page,
}) => {
  await setup(page)
  await page.setViewportSize({ width: 402, height: 760 })
  await page.goto('/')
  await page.evaluate(() => {
    let index = 0
    const devices = ['Front camera', 'Back camera', 'Back zoom']
    navigator.mediaDevices.enumerateDevices = async () =>
      devices.map((label, i) => ({ kind: 'videoinput', deviceId: String(i), label }) as MediaDeviceInfo)
    navigator.mediaDevices.getUserMedia = async (c) => {
      const constraints = c?.video as MediaTrackConstraints
      const aim = (constraints.facingMode as { exact?: string })?.exact
      index =
        aim === 'environment'
          ? 1
          : aim === 'user'
            ? 0
            : Number((constraints.deviceId as { exact?: string })?.exact ?? 0)
      if (index) await new Promise((r) => window.addEventListener('grant', r, { once: true }))
      const canvas = document.createElement('canvas'),
        ctx = canvas.getContext('2d')!
      canvas.width = 640
      canvas.height = 360
      const stream = canvas.captureStream(12),
        track = stream.getVideoTracks()[0]
      const direction = index ? 'environment' : 'user',
        color = index ? 'green' : 'blue',
        name = String(index)
      track.getSettings = () => ({ deviceId: name, facingMode: direction })
      const timer = setInterval(() => {
        if (!stream.active) {
          clearInterval(timer)
          return
        }
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 640, 360)
      }, 70)
      return stream
    }
  })
  await button(page, 'Camera').click()
  const flip = page.getByRole('button', { name: 'Switch camera to Back' })
  await expect(flip).toBeVisible()
  await expect(page.locator('.local')).toHaveClass(/live/)
  await expect(page.locator('.local .tag')).toHaveText('Front')
  await page.waitForTimeout(510)
  const positions = () =>
    page
      .locator('.controls button')
      .evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().x)))
  const settled = await positions()
  await flip.click()
  await expect(page.locator('.held.show')).toHaveCount(1)
  await page.waitForTimeout(400)
  expect(await positions()).toEqual(settled)
  await expect(page.locator('.local .avatar')).toHaveCSS('opacity', '0')
  await expect(page.locator('.local .status')).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('grant')))
  await expect(page.locator('.local .tag')).toHaveText('Back')
  await button(page, 'Switch camera to Front').click()
  await expect(page.locator('.local .tag')).toHaveText('Front')
  await expect(flip).toBeEnabled()
  expect(await positions()).toEqual(settled)
})
test('browser toolbar height changes do not resize a mobile preview', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 402, height: 702 })
  await page.goto('/')
  await page.waitForTimeout(580)
  const stage = page.locator('.stage')
  const box = await stage.boundingBox()
  for (const height of [738, 765, 817, 755, 702]) {
    await page.setViewportSize({ width: 402, height })
    const next = await stage.boundingBox()
    expect(next!.height).toBeCloseTo(box!.height, 0)
    expect(await page.locator('.local').evaluate((el) => el.getAnimations().length)).toBe(0)
  }
})

test('permission clearance returns to the same share link', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() => {
    const permission = { state: 'denied', onchange: () => {} }
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: async ({ name }: { name: string }) =>
          name === 'camera' ? permission : { state: 'granted' },
      },
    })
    addEventListener('grant', () => {
      permission.state = 'granted'
      permission.onchange()
    })
  })
  await page.goto('/')
  await button(page, 'Settings').click()
  await page.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(page, 'Done').click()
  await button(page, 'Share link').click()
  const link = await page.getByLabel('Share code').inputValue()
  await button(page, 'Enter').click()
  await expect(page.getByRole('heading', { name: 'Before you connect' })).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('grant')))
  await expect(page.getByLabel('Share code')).toHaveValue(link)
  expect(await page.evaluate(() => window.pcs.length)).toBe(0)
})
