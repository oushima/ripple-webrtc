import { test, setup, expect, button, connected, code, guests, type Page } from './fixtures'
import { compact, token } from '../src/invites'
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
    await button(a, 'Profile and settings').click()
    await a.locator('.settings-profile-footer').click()
    await a.getByLabel('Display name', { exact: true }).fill('Sky')
    await button(a, 'Done').click()
    await expect(a.getByRole('dialog')).not.toBeVisible()
    if (!(await button(a, 'Share link').isVisible())) {
      await button(a, 'Profile and settings').click()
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
      await button(p, 'Profile and settings').first().click()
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

test('Calls keeps dialing and joining available beside the inline camera preview', async ({ page }) => {
  await setup(page)
  await page.goto('/calls')
  await button(page, 'Profile and settings').click()
  await page.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(page, 'Close').click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  const copy = button(page, 'Copy your code')
  await expect(copy).toBeEnabled()
  const codeField = page.getByRole('textbox', { name: 'Their six-digit code' })
  const dial = button(page, 'Dial')
  const invite = button(page, 'Use invite')
  for (const [width, height] of [
    [320, 568],
    [402, 874],
    [820, 1180],
    [520, 360],
    [568, 320],
    [667, 375],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(codeField).toBeVisible()
    await expect(codeField).toBeInViewport()
    await expect(dial).toBeDisabled()
    await expect(invite).toBeEnabled()
    await expect(invite).toBeInViewport()
    await expect(page.locator('.local')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    for (const value of ['', '001234']) {
      await codeField.fill(value)
      const fits = await codeField.evaluate((element: HTMLInputElement) => {
        const style = getComputedStyle(element)
        const shape = document.createElement('canvas').getContext('2d')!
        shape.font = style.font
        const text = element.value || element.placeholder
        const spacing = parseFloat(style.letterSpacing) || 0
        return shape.measureText(text).width + spacing * text.length <= element.clientWidth
      })
      expect(fits, `Code field at ${width} × ${height} with "${value}"`).toBe(true)
    }
    await codeField.clear()
  }
  await button(page, 'Profile and settings').click()
  await page.locator('.settings-profile-footer').click()
  await page.getByRole('textbox', { name: 'Display name' }).fill('Sky')
  await button(page, 'Done').click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await codeField.fill('12345')
  await expect(dial).toBeDisabled()
  const address = (await copy.locator('b').innerText()).trim()
  await expect(page.locator('.call-entry form > .icon svg circle')).toHaveCount(9)
  await codeField.fill(address.slice(0, 3) + '-' + address.slice(3))
  await expect(codeField).toHaveValue(address)
  await expect(dial).toBeEnabled()
  await codeField.press('Enter')
  await expect(button(page, 'Answer')).toBeVisible()
  await button(page, 'Decline').click()
  await expect(codeField).toHaveValue(address)
  await button(page, 'Contacts').click()
  await expect(page.getByRole('heading', { name: 'No contacts yet' })).toBeVisible()
  await button(page, 'Calls').click()
  await expect(codeField).toHaveValue(address)

  await invite.click()
  await expect(page.getByRole('dialog', { name: 'Join a call' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Invite link' })).toBeVisible()
  await page.getByRole('textbox', { name: 'Invite link' }).fill(compact(token()))
  await button(page, 'Join call').click()
  await expect(button(page, 'End call')).toBeVisible()
  expect(await page.evaluate(() => window.sources.length)).toBe(0)
  await button(page, 'End call').click()
})
