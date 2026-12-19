import { test, setup, expect, button } from './fixtures'

test('Meetings and Contacts each render an inline vector emblem with bounded motion and clean sidebar spacing', async ({
  page,
}) => {
  await setup(page)
  const rasterImages: string[] = []
  page.on('response', (r) => {
    const url = new URL(r.url())
    if (
      r.request().resourceType() === 'image' &&
      /\/(?:meetings|calls)-[a-f0-9]{8}[.]webp$/.test(url.pathname) &&
      r.ok()
    )
      rasterImages.push(url.href)
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const art = page.locator('.home-empty .home-art')
  for (const [index, [name, cls]] of (
    [
      ['meetings', 'meetings-art'],
      ['contacts', 'contacts-art'],
    ] as const
  ).entries()) {
    if (index) {
      const contacts = button(page, 'Contacts')
      await ((await contacts.isVisible()) ? contacts : button(page, 'Calls')).click()
    } else {
      await button(page, 'Meetings').click()
    }
    await expect(art).toHaveClass(new RegExp('\\b' + cls + '\\b'))
    await expect(art.locator('image')).toHaveCount(0)
    const accent = art.locator('.ripple-pulse')
    await expect(accent).toHaveCSS('animation-iteration-count', '2')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(accent).toHaveCSS('animation-name', 'none')
    for (const [width, height] of [
      [320, 568],
      [375, 667],
      [402, 874],
      [820, 1180],
      [1280, 800],
    ]) {
      await page.setViewportSize({ width, height })
      await expect
        .poll(
          () =>
            art.evaluate((el) => {
              const { left, right, bottom, width, height } = el.getBoundingClientRect()
              const heading = el.parentElement!.querySelector('h1')!.getBoundingClientRect()
              const tabs = document.querySelector('.home-tabs')!.getBoundingClientRect()
              const overlapsTabs =
                tabs.height > 0 &&
                tabs.left < right &&
                tabs.right > left &&
                tabs.top < bottom &&
                tabs.bottom > bottom - height
              return (
                width > 0 &&
                height > 0 &&
                left >= 0 &&
                right <= innerWidth &&
                !overlapsTabs &&
                bottom <= heading.top + 1 &&
                Math.abs(heading.left + heading.right - left - right) < 2
              )
            }),
          { message: name + ' at ' + width + '×' + height, timeout: 1400 },
        )
        .toBe(true)
    }
    // Desktop inset stage container must have clean breathing room beside the sidebar menu.
    const gutter = await page.evaluate(() => {
      const navButton = document.querySelector('.home-tabs > button')!.getBoundingClientRect()
      const stage = document.querySelector('.home-content')!.getBoundingClientRect()
      return stage.left - navButton.right
    })
    expect(gutter).toBeGreaterThanOrEqual(20)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  }
  expect(rasterImages).toHaveLength(0)
})
