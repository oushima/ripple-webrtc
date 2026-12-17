import { test, expect, user, guests, button, direct, connected, type Page } from './fixtures'

async function rotatingCamera(p: Page) {
  await p.evaluate(() => {
    const c = document.createElement('canvas'),
      ctx = c.getContext('2d')!
    function orient(portrait: boolean) {
      c.width = portrait ? 360 : 640
      c.height = portrait ? 640 : 360
    }
    orient(false)
    window.addEventListener('portrait', () => orient(true))
    window.addEventListener('landscape', () => orient(false))
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = c.captureStream(15)
      const timer = setInterval(() => {
        if (!stream.active) {
          clearInterval(timer)
          return
        }
        ctx.fillStyle = '#3480ee'
        ctx.fillRect(0, 0, c.width, c.height)
        ctx.fillStyle = 'yellow'
        ctx.fillRect(0, 0, c.width, 28)
        ctx.fillStyle = 'red'
        ctx.fillRect(0, c.height - 28, c.width, 28)
        ctx.fillStyle = 'black'
        ctx.fillText(String(performance.now()), 90, 50)
      }, 66)
      return stream
    }
  })
}

test('a remote camera rotates independently of the receiving screen and keeps its stream', async ({
  browser,
}) => {
  const host = await user(browser, 'River')
  const remote = await user(await guests(browser), 'Moon')
  try {
    await rotatingCamera(host)
    await button(host, 'Create invite').click()
    await direct(host, remote)
    await connected(host, 1)
    await button(host, 'Camera').click()
    const player = remote.locator('.tile:not(.local) video')
    const ratio = () => player.evaluate((el: HTMLVideoElement) => el.videoWidth / el.videoHeight)
    await expect.poll(ratio).toBeGreaterThan(1.6)
    const stream = await player.evaluateHandle((el: HTMLVideoElement) => el.srcObject)
    await host.evaluate(() => window.dispatchEvent(new Event('portrait')))
    await expect.poll(ratio).toBeLessThan(0.7)
    const frame = await player.evaluate((el: HTMLVideoElement) => el.currentTime)
    await remote.setViewportSize({ width: 568, height: 320 })
    await expect(player).toHaveCSS('object-fit', 'cover')
    await button(remote, 'Call layout').click()
    await remote.getByRole('switch', { name: 'Fill video tiles' }).click()
    await button(remote, 'Close').click()
    await expect(player).toHaveCSS('object-fit', 'contain')
    await expect
      .poll(() => player.evaluate((el: HTMLVideoElement) => el.currentTime))
      .toBeGreaterThan(frame)
    await expect(button(remote, 'End call')).toBeInViewport({ ratio: 0.98 })
    await remote.setViewportSize({ width: 390, height: 844 })
    await expect.poll(ratio).toBeLessThan(0.7)
    await host.evaluate(() => window.dispatchEvent(new Event('landscape')))
    await expect.poll(ratio).toBeGreaterThan(1.6)
    expect(await player.evaluate((el: HTMLVideoElement, old) => el.srcObject === old, stream)).toBe(true)
  } finally {
    await host.close()
    await remote.close()
  }
})
test('all controls fit on a small landscape screen', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 })
  await page.goto('/?view=preview')
  await button(page, 'Create invite').click()
  await button(page, 'Close').click()
  for (const [width, height] of [
    [568, 320],
    [844, 390],
    [320, 568],
    [820, 1180],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect
      .poll(() =>
        page.locator('header button,.controls button').evaluateAll((nodes) =>
          nodes
            .filter((el) => {
              const b = el.getBoundingClientRect()
              return (
                b.top < 0 ||
                b.bottom > innerHeight ||
                b.left < 0 ||
                b.right > innerWidth ||
                !el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) ||
                el.scrollWidth > el.clientWidth + 1
              )
            })
            .map((el) => el.getAttribute('aria-label')),
        ),
      )
      .toEqual([])
  }
})
