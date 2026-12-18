import { test, setup, expect, button, type Page } from './fixtures'

async function detail(page: Page) {
  return page.locator('.sample-preview canvas').evaluate((surface: HTMLCanvasElement) => {
    const target = document.createElement('canvas')
    target.width = surface.width
    target.height = surface.height
    const ctx = target.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(surface, 0, 0)
    function sample(x: number, y: number) {
      const px = ctx.getImageData(x, y, 100, 60).data
      let edges = 0,
        red = 0,
        blue = 0
      for (let i = 0; i < px.length; i += 4) {
        if (i % 400) edges += Math.abs(px[i] - px[i - 4])
        red += px[i]
        blue += px[i + 2]
      }
      return { edges: edges / 6000, warmth: (red - blue) / 6000 }
    }
    return { face: sample(270, 120), books: sample(20, 180) }
  })
}

test('the eight filters and three backgrounds preview one local portrait without a camera', async ({
  page,
}) => {
  await setup(page)
  const files: string[] = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (/portrait-.*\.(png|webp)$|model\.json|\.wasm$|\.bin$/.test(path)) files.push(path)
  })
  await page.goto('/?view=preview')
  expect(files).toEqual([])
  await button(page, 'Background').click()
  const sample = page.locator('.sample-preview canvas.ready')
  await expect(sample).toBeVisible()
  await expect(page.locator('.choices canvas.ready')).toHaveCount(11)
  const filters = page.locator('#filters canvas')
  await expect(filters).toHaveCount(8)
  const variants = await filters.evaluateAll((items) =>
    items.map((item) => {
      const c = item as HTMLCanvasElement
      const pixels = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      return pixels.reduce((acc, v) => acc + v, 0)
    }),
  )
  expect(new Set(variants).size).toBe(8)
  expect(Math.min(...variants)).toBeGreaterThan(256 * 144 * 255)
  const original = await detail(page)
  await page.setViewportSize({ width: 667, height: 375 })
  await expect
    .poll(() =>
      page.locator('.sample-preview').evaluate((box) => {
        const rect = box.getBoundingClientRect()
        const label = box.querySelector('figcaption')!.getBoundingClientRect()
        // The smile ends at row 248 in the 640 × 360 source.
        return (label.top - rect.top) / rect.height
      }),
    )
    .toBeGreaterThan(248 / 360)
  await button(page, 'Filters').click()
  await expect(filters.last()).toBeInViewport({ ratio: 0.99 })
  await page.setViewportSize({ width: 375, height: 667 })
  await button(page, 'Filters').click()
  await button(page, 'Golden').click()
  await expect
    .poll(async () => (await detail(page)).face.warmth)
    .toBeGreaterThan(original.face.warmth + 5)
  await expect(sample).toBeInViewport({ ratio: 0.99 })
  await button(page, 'Natural').click()
  await expect.poll(() => detail(page)).toEqual(original)
  await button(page, 'Backgrounds').click()
  await button(page, 'Blur').click()
  const slider = page.getByRole('slider', { name: 'Blur strength' })
  await slider.press('Home')
  await expect(slider).toHaveValue('4')
  await expect
    .poll(() =>
      slider.evaluate((node) => {
        const css = getComputedStyle(node)
        return parseFloat(css.outlineOffset) + parseFloat(css.outlineWidth)
      }),
    )
    .toBeLessThanOrEqual(0)
  await expect.poll(async () => (await detail(page)).books.edges).toBeLessThan(original.books.edges / 2)
  const soft = await detail(page)
  await slider.press('End')
  await expect(slider).toHaveValue('28')
  await expect.poll(async () => (await detail(page)).books.edges).toBeLessThan(soft.books.edges / 2)
  expect((await detail(page)).face).toEqual(original.face)
  await button(page, 'Original').click()
  await expect.poll(() => detail(page)).toEqual(original)
  expect(files.sort()).toEqual(['/portrait-34f631a9.webp', '/portrait-matte-2ca9fa97.png'])
  expect(await page.evaluate(() => window.sources.length)).toBe(0)
  await button(page, 'Done').click()
  await expect.poll(() => page.workers().some((w) => w.url().includes('sample.worker'))).toBe(false)
})

test('camera replaces the sample and closing the panel releases the preview', async ({ page }) => {
  await setup(page)
  await page.goto('/?view=preview')
  await button(page, 'Camera').click()
  await expect(page.locator('.local.live')).toBeVisible()
  await button(page, 'Background').click()
  await expect(page.getByLabel('What others see')).toBeVisible()
  await expect(page.locator('.sample-preview')).toHaveCount(0)
  await expect(page.locator('#filters canvas.ready')).toHaveCount(8)
  await button(page, 'Done').click()
  await button(page, 'Camera').click()
  await expect(page.locator('.local.live')).toHaveCount(0)
  await button(page, 'Background').click()
  await expect(page.locator('.sample-preview canvas.ready')).toBeVisible()
  await expect(page.getByLabel('What others see')).toHaveCount(0)
})

for (const fault of ['mask', 'worker']) {
  test(`one retry restores every preview after a transient ${fault} failure`, async ({ page }) => {
    await setup(page)
    if (fault === 'mask') {
      await page.route(
        '**/portrait-matte-*.png',
        (route) => route.fulfill({ status: 200, contentType: 'image/png', body: 'truncated' }),
        { times: 1 },
      )
    } else {
      await page.addInitScript(() => {
        let first = true
        window.Worker = new Proxy(Worker, {
          construct(target, args) {
            if (first && String(args[0]).includes('sample.worker')) {
              first = false
              throw new DOMException('Worker unavailable', 'SecurityError')
            }
            return Reflect.construct(target, args)
          },
        })
      })
    }
    await page.goto('/?view=preview')
    await button(page, 'Background').click()
    await expect(button(page, 'Retry sample')).toBeVisible({ timeout: 3000 })
    await button(page, 'Retry sample').click()
    await expect(page.locator('.portrait-sample.ready')).toHaveCount(12)
    await expect(button(page, 'Retry sample')).toHaveCount(0)
    expect(await page.evaluate(() => window.sources.length)).toBe(0)
  })
}

test('screen sharing describes camera effects without promising a hidden sample', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      value: async () => {
        const c = document.createElement('canvas')
        c.getContext('2d')!.fillRect(0, 0, 50, 50)
        return c.captureStream(10)
      },
    })
  })
  await page.goto('/?view=preview')
  await page.getByLabel('Your name').fill('River')
  await button(page, 'Create invite').click()
  await button(page, 'Close').click()
  await button(page, 'Present now').click()
  await expect(button(page, 'Stop presenting')).toBeVisible()
  await button(page, 'Video options').click()
  await button(page, 'Backgrounds and effects').click()
  const dialog = page.getByRole('dialog', { name: 'Background', exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.sample-preview')).toHaveCount(0)
  await expect(dialog).toContainText('Camera effects leave your shared screen unchanged.', {
    timeout: 2000,
  })
  expect(await page.evaluate(() => window.sources.length)).toBe(0)
  await button(page, 'Close').click()
  await button(page, 'Stop presenting').click()
  await button(page, 'End call').click()
})
