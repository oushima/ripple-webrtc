import { test, setup, expect, button, connected, code, guests, type Page } from './fixtures'
async function observe(p: Page) {
  await setup(p)
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    const observer = new MutationObserver(() => {
      if (
        document.querySelector('textarea[aria-label="Their reply"]') ||
        document.querySelector('#sheet-title')?.textContent?.trim() === 'Send your reply'
      )
        document.body.dataset.manual = 'yes'
    })
    observer.observe(document, { subtree: true, childList: true })
  })
}
async function automatic(p: Page) {
  await connected(p, 1)
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await expect(p.locator('body')).not.toHaveAttribute('data-manual', 'yes')
  expect(await p.evaluate(() => window.sources.length)).toBe(0)
}
test('a shared link connects isolated browsers in either arrival order without a clipboard or reply', async ({
  browser,
  page: a,
}) => {
  const b = await (await guests(browser)).newPage()
  try {
    await observe(a)
    await observe(b)
    await a.goto('/')
    await button(a, 'Your profile').click()
    await a.getByLabel('Display name', { exact: true }).fill('Sky')
    await button(a, 'Done').click()
    await expect(a.getByRole('dialog')).not.toBeVisible()
    if (!(await button(a, 'Share link').isVisible())) {
      await button(a, 'Settings').click()
      await a.getByRole('switch', { name: 'Self-hosted signaling' }).click()
      await button(a, 'Close').click()
    }
    await button(a, 'Share link').click()
    const url = await code(a)
    expect(new URL(url).hash).toMatch(/^#[\w-]{22}$/)
    await b.goto(url)
    await b.getByRole('textbox', { name: 'Your name', exact: true }).fill('Vale')
    await button(b, 'Enter').click()
    await expect(button(b, 'End call')).toBeVisible()
    await button(a, 'Enter').click()
    await Promise.all([automatic(a), automatic(b)])
    await button(a, 'End call').click()
    await button(b, 'End call').click()
  } finally {
    await b.close()
  }
})
test('direct invitations between tabs acknowledge the answer without showing a manual step', async ({
  page: a,
  context,
  browserName,
}) => {
  const b = await context.newPage()
  try {
    await observe(a)
    await observe(b)
    await a.goto('/?view=preview')
    await a.getByRole('textbox', { name: 'Your name', exact: true }).fill('Sky')
    await button(a, 'Create invite').click()
    const url = await code(a)
    await b.goto(url)
    await b.getByRole('textbox', { name: 'Your name', exact: true }).fill('Vale')
    await button(b, 'Enter').click()
    // The automatic step is delivery of both descriptions. This host's two
    // WebKit processes expose only mDNS addresses and do not resolve each
    // other. The isolated-browser test above verifies WebKit media separately.
    for (const [p, expected] of [
      [a, 'answer'],
      [b, 'offer'],
    ] as const) {
      await expect.poll(() => p.evaluate(() => window.pcs[0]?.remoteDescription?.type)).toBe(expected)
      await expect.poll(() => p.evaluate(() => window.pcs[0]?.signalingState)).toBe('stable')
      await expect(p.getByRole('dialog')).not.toBeVisible()
      await expect(p.locator('body')).not.toHaveAttribute('data-manual', 'yes')
      expect(await p.evaluate(() => window.sources.length)).toBe(0)
    }
    if (browserName !== 'webkit') await Promise.all([connected(a, 1), connected(b, 1)])
    expect(await a.evaluate(() => window.sockets.length)).toBe(0)
    expect(await b.evaluate(() => window.sockets.length)).toBe(0)
    await button(a, 'End call').click()
  } finally {
    await b.close()
  }
})
test('a visible Nearby name works without a saved profile or a second name prompt', async ({
  page: a,
  browser,
}) => {
  const b = await (await guests(browser)).newPage({ baseURL: 'http://127.0.0.1:4297' })
  try {
    async function visible(p: Page, alias: string) {
      await setup(p)
      await p.addInitScript(() =>
        Object.defineProperty(navigator, 'geolocation', {
          configurable: true,
          value: {
            getCurrentPosition(ok: PositionCallback) {
              ok({
                coords: { latitude: 0.123456, longitude: 10.123456, accuracy: 24 },
              } as GeolocationPosition)
            },
          },
        }),
      )
      await p.goto('/')
      await button(p, 'Settings').first().click()
      await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
      await button(p, 'Close').click()
      await expect(p.getByRole('dialog')).not.toBeVisible()
      await button(p, 'Nearby').click()
      await p.getByLabel('Name to show').fill(alias)
      await button(p, 'Find people nearby').click()
      await expect(p.getByText('Visible as ' + alias)).toBeVisible()
    }
    await Promise.all([visible(a, 'Maple'), visible(b, 'Moon')])
    await button(a, 'Dial Moon').click()
    await expect(button(b, 'Answer')).toBeVisible()
    await expect(a.getByRole('dialog', { name: 'Your name' })).toHaveCount(0)
    await button(b, 'Answer').click()
    await Promise.all([connected(a, 1), connected(b, 1)])
    await button(a, 'End call').click()
  } finally {
    await b.close()
  }
})
