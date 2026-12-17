import { test, expect, button, user, guests, code, connected, type Page } from './fixtures'

async function openPhoto(page: Page, name: string) {
  const base64 = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 640
    c.height = 360
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ff0000'
    ctx.fillRect(0, 0, 320, 360)
    ctx.fillStyle = '#0000ff'
    ctx.fillRect(320, 0, 320, 360)
    return c.toDataURL('image/png').split(',')[1]
  })
  const chooser = page.waitForEvent('filechooser')
  await button(page, name).click()
  await (
    await chooser
  ).setFiles({ name: 'sample.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') })
  await expect(button(page, 'Use photo')).toBeEnabled()
}
async function pixels(page: Page, selector: string) {
  return page.locator(selector).evaluate(async (node) => {
    const image = node as HTMLImageElement
    await image.decode()
    const c = document.createElement('canvas')
    c.width = c.height = 8
    const ctx = c.getContext('2d')!
    ctx.drawImage(image, 0, 0, 8, 8)
    const colors = ctx.getImageData(0, 0, 8, 8).data
    return [
      image.naturalWidth,
      image.naturalHeight,
      ...[9, 14, 49, 54].map((i) => (colors[i * 4] > 200 ? 'red' : 'blue')),
      ...(image.naturalWidth === 128
        ? [0, 7, 56, 63].map((i) => Math.max(...colors.slice(i * 4, i * 4 + 3)) < 32)
        : []),
    ]
  })
}
test('photo editing, pan, reset, rotate, flip and cancellation work without a camera', async ({
  browser,
}) => {
  const page = await user(browser, 'River')
  try {
    await page.setViewportSize({ width: 320, height: 568 })
    await button(page, 'Background').click()
    await openPhoto(page, 'Photo')
    for (const [width, height] of [
      [320, 568],
      [402, 632],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height })
      for (const orientation of ['Landscape', 'Portrait']) {
        await button(page, orientation).click()
        const dialog = page.getByRole('dialog', { name: 'Edit photo' })
        await expect
          .poll(() => dialog.evaluate((el) => el.scrollHeight - el.clientHeight), { timeout: 1700 })
          .toBeLessThanOrEqual(1)
      }
    }
    await button(page, 'Landscape').click()
    const image = page.getByAltText('Photo crop')
    await page.getByRole('slider', { name: 'Zoom' }).press('End')
    const before = await image.evaluate((el) => el.style.left)
    await page.locator('.crop').press('ArrowRight')
    expect(await image.evaluate((el) => el.style.left)).not.toBe(before)
    await button(page, 'Reset').click()
    await button(page, 'Rotate').click()
    await button(page, 'Flip up/down').click()
    await button(page, 'Use photo').click()
    await expect(page.locator('.photo-thumb')).toBeVisible()
    expect(await pixels(page, '.photo-thumb')).toEqual([960, 540, 'blue', 'blue', 'red', 'red'])
    await button(page, 'Blur').click()
    await button(page, 'Photo').click()
    await expect(button(page, 'Photo')).toHaveAttribute('aria-pressed', 'true')
    await button(page, 'Edit photo').click()
    await expect(button(page, 'Flip up/down')).toHaveAttribute('aria-pressed', 'true')
    await button(page, 'Portrait').click()
    await button(page, 'Cancel').click()
    await expect(button(page, 'Photo')).toHaveAttribute('aria-pressed', 'true')
    expect(await pixels(page, '.photo-thumb')).toEqual([960, 540, 'blue', 'blue', 'red', 'red'])
    await button(page, 'Remove photo').click()
    await expect(button(page, 'Original')).toHaveAttribute('aria-pressed', 'true')
    expect(await page.evaluate(() => window.sources.length)).toBe(0)
  } finally {
    await page.close()
  }
})
test('profile crop uses the peer channel only and removal updates a connected participant', async ({
  browser,
}) => {
  const host = await user(browser, 'River')
  const uploads: string[] = []
  host.on('request', (req) => {
    if (
      !['GET', 'HEAD'].includes(req.method()) ||
      req.postDataBuffer() ||
      (req.url().startsWith('http') && /sample\.png|data:image|base64/.test(req.url()))
    )
      uploads.push(req.method())
  })
  host.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => {
      if (/image\/|base64|sample\.png|"photo"/.test(String(payload))) uploads.push('signal')
    }),
  )
  const visitors = await guests(browser)
  let guest: Page | undefined
  try {
    await button(host, 'Settings').click()
    await host.getByRole('switch', { name: 'Self-hosted signaling' }).click()
    await button(host, 'Display name').click()
    await openPhoto(host, 'Add photo')
    await button(host, 'Flip left/right').click()
    await button(host, 'Use photo').click()
    await expect(host.getByAltText('Profile preview')).toBeVisible()
    await button(host, 'Save').click()
    const local = '.local .avatar img'
    await expect(host.locator(local)).toBeVisible()
    expect(await pixels(host, local)).toEqual([
      128,
      128,
      'blue',
      'red',
      'blue',
      'red',
      true,
      true,
      true,
      true,
    ])
    await button(host, 'Share link').click()
    const invite = await code(host)
    expect(new URL(invite).hash).toHaveLength(23)
    await button(host, 'Enter').click()
    guest = await user(visitors, 'Lake', invite)
    await button(guest, 'Enter').click()
    await connected(host, 1)
    const remote = '.tile:not(.local) .avatar img'
    await expect(guest.locator(remote)).toBeVisible()
    expect(await pixels(guest, remote)).toEqual(await pixels(host, local))
    expect(await guest.locator(remote).getAttribute('src')).toMatch(/^data:image\/jpeg;base64,/)
    await button(host, 'Edit display name').click()
    await button(host, 'Remove photo').click()
    await button(host, 'Save').click()
    await expect(guest.locator(remote)).toHaveCount(0)
    expect(uploads).toEqual([])
    expect(await host.evaluate(() => window.sources.length)).toBe(0)
  } finally {
    await host.close()
    await guest?.close()
  }
})
test('mirror changes only the local preview and uses the same camera track', async ({ browser }) => {
  const p = await user(browser, 'Sky')
  try {
    await button(p, 'Camera').click()
    const tile = p.locator('.tile.local.live video')
    await expect(tile).toBeVisible()
    await p.evaluate(() => {
      const play = HTMLMediaElement.prototype.play
      let block = true
      HTMLMediaElement.prototype.play = function () {
        if (block && this.closest('.outgoing-preview')) {
          block = false
          return Promise.reject(new Error('Blocked playback'))
        }
        return play.call(this)
      }
    })
    await button(p, 'Background').click()
    await expect(button(p, 'Retry preview')).toBeVisible({ timeout: 2000 })
    await button(p, 'Retry preview').click()
    const viewer = p.getByLabel('What others see')
    await expect
      .poll(() => viewer.evaluate((v) => (v as HTMLVideoElement).videoWidth))
      .toBeGreaterThan(0)
    const toggle = p.getByRole('switch', { name: 'Mirror my preview' })
    if ((await toggle.getAttribute('aria-checked')) === 'false') await toggle.click()
    await expect(tile).toHaveClass(/mirror/)
    await expect(viewer).toHaveCSS('transform', 'none')
    await toggle.click()
    await expect(tile).not.toHaveClass(/mirror/)
    expect(await p.evaluate(() => window.sources.filter((t) => t.readyState === 'live').length)).toBe(1)
  } finally {
    await p.close()
  }
})
