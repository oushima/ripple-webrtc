import { test, expect, user, guests, button, direct, connected, type Page } from './fixtures'
async function sample(page: Page, selector: string) {
  return page.locator(selector).evaluate((node) => {
    const video = node as HTMLVideoElement
    const c = document.createElement('canvas')
    c.width = video.videoWidth
    c.height = video.videoHeight
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(video, 0, 0)
    const data = ctx.getImageData(0, 32, 128, 8).data
    let r = 0,
      b = 0,
      detail = 0
    for (let i = 0; i < data.length; i += 4) {
      r += data[i]
      b += data[i + 2]
      if (i > 0) detail += Math.abs(data[i] - data[i - 4])
    }
    return { r: r / 1024, b: b / 1024, detail: detail / 1024, width: c.width, height: c.height }
  })
}
test('polish softens detail, lighting and warmth change transmitted pixels without loading segmentation', async ({
  browser,
}) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  let models = 0
  a.on('request', (req) => {
    if (req.url().endsWith('model.json')) models++
  })
  try {
    await a.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const c = document.createElement('canvas')
        c.width = 640
        c.height = 360
        const ctx = c.getContext('2d')!
        const stream = c.captureStream(15)
        const timer = setInterval(() => {
          if (!stream.active) {
            clearInterval(timer)
            return
          }
          ctx.fillStyle = '#444'
          ctx.fillRect(0, 0, c.width, c.height)
          ctx.fillStyle = '#aaa'
          for (let i = 0; i < 640; i += 4) ctx.fillRect(i, 0, 2, 360)
          ctx.fillText(String(performance.now()), 110, 160)
        }, 60)
        return stream
      }
    })
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(a, 1)
    await button(a, 'Camera').click()
    await expect(a.locator('.local.live')).toBeVisible()
    await expect(b.locator('.tile:not(.local).live')).toBeVisible()
    const raw = await sample(a, '.local video')
    const local = () => sample(a, '.local video')
    const remote = () => sample(b, '.tile:not(.local) video')
    const old = await remote()
    await button(a, 'Background').click()
    async function set(name: string) {
      const slider = a.getByRole('slider', { name })
      await slider.press('End')
      await expect(slider).toHaveValue('100')
    }
    await set('Polish')
    await expect.poll(async () => (await local()).detail).toBeLessThan(raw.detail * 0.8)
    await set('Lighting')
    await expect.poll(async () => (await local()).r).toBeGreaterThan(raw.r + 24)
    await expect.poll(async () => (await remote()).r).toBeGreaterThan(old.r + 16)
    await set('Warmth')
    await expect
      .poll(async () => {
        const v = await local()
        return v.r - v.b
      })
      .toBeGreaterThan(16)
    expect(models).toBe(0)
    await button(a, 'Reset').click()
    await expect.poll(async () => (await local()).detail).toBeGreaterThan(raw.detail * 0.9)
    await expect
      .poll(() => a.workers().filter((w) => w.url().includes('portrait.worker')).length)
      .toBe(0)
  } finally {
    await a.close()
    await b.close()
  }
})
test('rotated blur keeps one output track and the matching portrait crop', async ({ browser }) => {
  const page = await user(browser, 'Host')
  try {
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const c = document.createElement('canvas'),
          ctx = c.getContext('2d')!
        c.width = 480
        c.height = 640
        window.addEventListener('rotate', () => {
          c.width = 640
          c.height = 480
        })
        const stream = c.captureStream(12)
        const timer = setInterval(() => {
          if (!stream.active) {
            clearInterval(timer)
            return
          }
          ctx.fillStyle = 'red'
          ctx.fillRect(0, 0, c.width, c.height)
          ctx.fillStyle = 'blue'
          if (c.width < c.height) ctx.fillRect(60, 0, 360, 640)
          else ctx.fillRect(0, 60, 640, 360)
        }, 85)
        return stream
      }
    })
    await button(page, 'Background').click()
    await button(page, 'Blur').click()
    await button(page, 'Done').click()
    await button(page, 'Camera').click()
    await expect(page.locator('.local.live')).toBeVisible()
    const video = page.locator('.local video')
    const track = await video.evaluateHandle(
      (el: HTMLVideoElement) => (el.srcObject as MediaStream).getVideoTracks()[0],
    )
    await expect.poll(async () => (await sample(page, '.local video')).height).toBe(640)
    expect((await sample(page, '.local video')).r).toBeLessThan(30)
    await page.evaluate(() => window.dispatchEvent(new Event('rotate')))
    await expect.poll(async () => (await sample(page, '.local video')).height).toBe(360)
    expect((await sample(page, '.local video')).r).toBeLessThan(30)
    expect(
      await video.evaluate(
        (el: HTMLVideoElement, t) => (el.srcObject as MediaStream).getVideoTracks()[0] === t,
        track,
      ),
    ).toBe(true)
  } finally {
    await page.close()
  }
})
