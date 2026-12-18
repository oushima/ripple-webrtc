import { test, setup, expect, button } from './fixtures'

test('Meetings and Calls each load a single local illustration with a bounded motion accent', async ({
  page,
}) => {
  await setup(page)
  const images: string[] = []
  page.on('response', (r) => {
    const url = new URL(r.url())
    // Vite also serves a JavaScript URL module for each asset in development.
    if (r.request().resourceType() === 'image' && url.pathname.endsWith('.webp') && r.ok())
      images.push(url.href)
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const art = page.locator('.home-empty .home-art')
  for (const [index, name] of ['meetings', 'calls'].entries()) {
    if (index) {
      // The directory can share Calls or have its own Contacts tab.
      const contacts = button(page, 'Contacts')
      await ((await contacts.isVisible()) ? contacts : button(page, 'Calls')).click()
    }
    const picture = art.locator('image')
    await expect(picture).toHaveAttribute('href', new RegExp(name + '-[a-f0-9]{8}[.]webp$'))
    await expect.poll(() => images.length).toBe(index + 1)
    const source = await picture.evaluate(
      (el) => new URL(el.getAttribute('href')!, document.baseURI).href,
    )
    expect(source).toBe(images[index])
    expect(new URL(source).origin).toBe(new URL(page.url()).origin)
    expect(
      await art.evaluate(async (root) => {
        const img = new Image()
        img.src = root.querySelector('image')!.getAttribute('href')!
        await img.decode()
        return img.naturalWidth / root.clientWidth
      }),
    ).toBeGreaterThanOrEqual(3)
    const accent = art.locator('path')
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
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  }
  expect(images).toHaveLength(2)
})
