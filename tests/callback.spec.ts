import { test, expect, button, setup, connected, guests, type Page } from './fixtures'
import { token, compact } from '../src/invites'

async function open(page: Page) {
  await setup(page)
  await page.goto('/')
  await page.locator('.home-empty').waitFor()
  if (await button(page, 'Not now').isVisible()) await button(page, 'Not now').click()
  await button(page, 'Settings').click()
  await page.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(page, 'Done').click()
  await button(page, 'Calls').click()
  const own = page.locator('.call-shortcuts b')
  await expect(own).toHaveText(/^\d{6}$/)
  return own.innerText()
}
const field = (p: Page) => p.getByLabel('Search contacts or dial')
const homeField = (p: Page) => p.getByLabel('Enter a code or link')
test('the camera and Enter share a center with Cancel at every preview width', async ({ page }) => {
  await open(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await button(page, 'Meetings').click()
  await homeField(page).fill(compact(token()))
  await button(page, 'Join').click()
  await expect(button(page, 'Enter')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const errors: number[] = []
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [402, 874],
    [667, 375],
    [874, 402],
    [768, 1024],
    [825, 990],
    [1024, 1366],
    [1180, 820],
    [1682, 1007],
  ]) {
    await page.setViewportSize({ width, height })
    const delta = await page.locator('.invited').evaluate((el) => {
      const button = el.querySelector('.primary')!
      const icon = button.querySelector('svg')!.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(button.querySelector('.changed')!)
      const text = range.getBoundingClientRect()
      const center = (r: DOMRect) => r.x + r.width / 2
      const mark = (icon.left + text.right) / 2
      return [
        mark - center(button.getBoundingClientRect()),
        mark - center(el.querySelector('.secondary')!.getBoundingClientRect()),
      ]
    })
    errors.push(...delta.map(Math.abs))
  }
  expect(Math.max(...errors)).toBeLessThan(1)
})
test('home dialing retains both codes after hangup, restores the line and allows a return call', async ({
  page: a,
  browser,
}) => {
  const b = await (await guests(browser)).newPage({ baseURL: 'http://127.0.0.1:4297' })
  try {
    const [mine, theirs] = await Promise.all([open(a), open(b)])
    await Promise.all([a, b].map((p) => button(p, 'Meetings').click()))
    await homeField(a).fill(theirs.slice(0, 3) + ' ' + theirs.slice(3))
    await homeField(a).press('Enter')
    await button(b, 'Answer').click()
    await Promise.all([connected(a, 1), connected(b, 1)])
    await a.evaluate(() => window.lines.at(-1)?.close())
    await expect.poll(() => a.evaluate(() => window.lines.length)).toBe(2)
    await button(a, 'End call').click()
    await expect(homeField(b)).toHaveValue(mine, { timeout: 2400 })
    await expect(homeField(a)).toHaveValue(theirs)
    await expect(button(b, 'Dial')).toBeVisible()
    await button(a, 'Calls').click()
    await expect(a.locator('.call-shortcuts b')).toHaveText(mine)
    await expect(field(a)).toHaveValue(theirs)
    await button(b, 'Dial').click()
    await button(a, 'Answer').click()
    await Promise.all([connected(a, 1), connected(b, 1)])
    await button(b, 'End call').click()
    await expect(field(a)).toHaveValue(theirs)
    await expect(homeField(b)).toHaveValue(mine)
  } finally {
    await b.close()
  }
})
test('Safari-size menus animate, separate from the trigger, and keep a light page and dialog in dark mode', async ({
  page,
}) => {
  await setup(page)
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 402, height: 655 })
  await page.goto('/')
  const main = button(page, 'Main menu')
  await expect(main).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const metrics = await page.evaluate(async () => {
    const trigger = document.querySelector<HTMLButtonElement>('[aria-label="Main menu"]')!
    async function sample() {
      const frames: number[] = []
      const start = performance.now()
      while (performance.now() - start < 350) {
        await new Promise(requestAnimationFrame)
        const node = document.querySelector('.menu-list')
        if (node) {
          const value = Number(getComputedStyle(node).opacity)
          if (value > 0 && value < 1) frames.push(value)
        }
      }
      return frames.length
    }
    trigger.click()
    const entering = await sample()
    const menu = document.querySelector('.menu-list')!
    const gap = menu.getBoundingClientRect().top - trigger.getBoundingClientRect().bottom
    const bg = getComputedStyle(document.documentElement).backgroundColor
    const theme = Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')).find(
      (el) => !el.media || matchMedia(el.media).matches,
    )?.content
    trigger.click()
    return { entering, leaving: await sample(), gap, bg, theme }
  })
  expect.soft(metrics.gap).toBeGreaterThanOrEqual(7.5)
  expect.soft(metrics.entering).toBeGreaterThan(2)
  expect.soft(metrics.leaving).toBeGreaterThan(2)
  expect.soft(metrics.bg).toBe('rgb(255, 255, 255)')
  expect.soft(metrics.theme).toBe('#ffffff')
  await button(page, 'Learn more').click()
  const box = page.getByRole('dialog', { name: 'Call size' })
  await expect.soft(box).toHaveCSS('background-color', 'rgb(255, 255, 255)', { timeout: 800 })
  await expect.soft(button(page, 'Done')).toHaveCSS('height', '40px', { timeout: 800 })
  await button(page, 'Done').click()
  await expect(box).toBeHidden()
  await main.click()
  await page.setViewportSize({ width: 1024, height: 768 })
  await expect(page.getByRole('menu', { name: 'Main menu' })).toHaveCount(0, { timeout: 850 })
})
test('dialer Back and browser history stay inside Ripple and preserve the return code', async ({
  page,
}) => {
  await open(page)
  const mine = await page.locator('.call-shortcuts b').innerText()
  await page.emulateMedia({ colorScheme: 'dark' })
  await button(page, 'Camera preview').click()
  await expect(page).toHaveURL(/view=preview/)
  await expect(page.locator('.prejoin')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await field(page).fill('012345')
  await page.goBack()
  await expect(field(page)).toHaveValue('012345')
  await page.goForward()
  await expect(field(page)).toHaveValue('012345')
  await button(page, 'Camera preview').click()
  await expect(field(page)).toHaveValue('012345')
  await expect(page.locator('.call-shortcuts b')).toHaveText(mine)
})
async function geo(p: Page, shift: number, deny = false) {
  await p.addInitScript(
    ({ shift, deny }) => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (success: PositionCallback, failure: PositionErrorCallback) => {
            document.body.dataset.located = 'yes'
            if (deny) {
              failure({ code: 1 } as GeolocationPositionError)
              return
            }
            success({
              coords: { latitude: 0.123456 + shift, longitude: -125.123456, accuracy: 25 },
            } as GeolocationPosition)
          },
        },
      })
      const send = WebSocket.prototype.send
      WebSocket.prototype.send = function (data) {
        if (typeof data === 'string' && data.includes('"discover"')) document.body.dataset.request = data
        return send.call(this, data)
      }
    },
    { shift, deny },
  )
  return open(p)
}
async function discover(p: Page, name: string) {
  await button(p, 'Nearby').click()
  expect(await p.locator('body').getAttribute('data-located')).toBeNull()
  await p.getByLabel('Name to show').fill(name)
  await button(p, 'Find people nearby').click()
}
test('Nearby requires mutual opt-in, excludes distant names, honors Stop, then dials and exchanges codes', async ({
  page: a,
  browser,
}) => {
  const visitor = await guests(browser)
  const b = await visitor.newPage({ baseURL: 'http://127.0.0.1:4297' })
  const c = await visitor.newPage({ baseURL: 'http://127.0.0.1:4297' })
  try {
    const [mine, theirs] = await Promise.all([geo(a, 0), geo(b, 0.0015), geo(c, 0.035)])
    await button(a, 'Edit display name').click()
    await a.getByLabel('Display name', { exact: true }).fill('Profile')
    await button(a, 'Done').click()
    await discover(a, 'Maple')
    await expect(a.getByText('Visible as Maple')).toBeVisible()
    expect(await a.locator('body').getAttribute('data-request')).not.toContain('123456')
    await discover(c, 'Far')
    await expect(c.getByText('Visible as Far')).toBeVisible()
    await expect(a.locator('.neighbour')).toHaveCount(0)
    await discover(b, 'Moon')
    await expect(a.locator('.neighbour')).toHaveCount(1)
    await expect(b.locator('.neighbour')).toHaveCount(1)
    await expect(c.locator('.neighbour')).toHaveCount(0)
    await button(b, 'Stop').click()
    await expect(a.locator('.neighbour')).toHaveCount(0)
    await b.waitForTimeout(3050)
    await button(b, 'Find people nearby').click()
    await button(a, 'Dial Moon').click()
    await expect(b.locator('.phone-screen h1')).toHaveText('Maple')
    await expect(b.locator('.phone-address')).toHaveText(mine)
    await button(b, 'Answer').click()
    await Promise.all([connected(a, 1), connected(b, 1)])
    await expect(b.locator('.phone-screen h1')).toHaveText('Maple')
    await expect(a.locator('.phone-screen h1')).toHaveText('Moon')
    await button(b, 'End call').click()
    await expect(field(a)).toHaveValue(theirs)
    await expect(field(b)).toHaveValue(mine)
    await expect(a.locator('.near-panel')).toHaveCount(0)
  } finally {
    await b.close()
    await c.close()
  }
})
test('Nearby handles denied location without submitting any area', async ({ page }) => {
  await geo(page, 0, true)
  await discover(page, 'Pine')
  await expect(page.getByText(/Location unavailable/)).toBeVisible()
  expect(await page.locator('body').getAttribute('data-request')).toBeNull()
  await button(page, 'Close Nearby').click()
  await expect(field(page)).toBeVisible()
})
test('one-to-one shared invitations leave both people a return code', async ({ page: a, browser }) => {
  const b = await (await guests(browser)).newPage({ baseURL: 'http://127.0.0.1:4297' })
  try {
    const [mine, theirs] = await Promise.all([open(a), open(b)])
    await button(a, 'Share link').click()
    const link = await a.getByLabel('Share code').inputValue()
    await button(a, 'Enter').click()
    await button(b, 'Meetings').click()
    await homeField(b).fill(link)
    await button(b, 'Join').click()
    await button(b, 'Enter').click()
    await Promise.all([connected(a, 1), connected(b, 1)])
    await button(a, 'End call').click()
    await button(b, 'End call').click()
    await Promise.all([a, b].map((p) => button(p, 'Return to home screen').click()))
    await expect(field(a)).toHaveValue(theirs)
    await expect(homeField(b)).toHaveValue(mine)
  } finally {
    await b.close()
  }
})
test('closing Preview during an outgoing ring cannot leave a hidden camera', async ({
  page: a,
  browser,
}) => {
  const b = await (await guests(browser)).newPage({ baseURL: 'http://127.0.0.1:4297' })
  try {
    const [, theirs] = await Promise.all([open(a), open(b)])
    await button(a, 'Camera preview').click()
    await button(a, 'Start video').click()
    await expect(a.locator('.local.live')).toBeVisible()
    await field(a).fill(theirs)
    await button(a, 'Dial').click()
    await expect(button(b, 'Decline')).toBeVisible()
    await a.goBack()
    await button(b, 'Decline').click()
    await expect(field(a)).toHaveValue(theirs)
    await expect(a.locator('.stage')).toHaveCount(0)
    await expect
      .poll(() => a.evaluate(() => window.sources.every((t) => t.readyState === 'ended')))
      .toBe(true)
  } finally {
    await b.close()
  }
})
test('Nearby ignores a late permission grant after leaving and clears the list on expiry', async ({
  page: p,
}) => {
  await open(p)
  await p.evaluate(() => {
    let callback: PositionCallback
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (success: PositionCallback) => {
          callback = success
        },
      },
    })
    window.addEventListener('grant-test', () =>
      callback({ coords: { latitude: 0.124, longitude: 10.129, accuracy: 25 } } as GeolocationPosition),
    )
    const send = WebSocket.prototype.send
    WebSocket.prototype.send = function (data) {
      if (typeof data === 'string' && data.includes('"discover"')) document.body.dataset.request = 'yes'
      return send.call(this, data)
    }
  })
  await discover(p, 'Pine')
  await button(p, 'Close Nearby').click()
  await expect(p.locator('.near-panel')).toHaveCount(0)
  await p.evaluate(() => window.dispatchEvent(new Event('grant-test')))
  expect(await p.locator('body').getAttribute('data-request')).toBeNull()
  await p.clock.install()
  await discover(p, 'Pine')
  await p.evaluate(() => window.dispatchEvent(new Event('grant-test')))
  await expect(p.getByText('Visible as Pine')).toBeVisible()
  await p.clock.fastForward(121000)
  await expect(p.getByText('Visibility ended.')).toBeVisible()
})
test('Forward closes Nearby and removes my listing before showing the preview', async ({
  page: a,
  browser,
}) => {
  const b = await (await guests(browser)).newPage({ baseURL: 'http://127.0.0.1:4297' })
  try {
    await Promise.all([geo(a, 0), geo(b, 0)])
    await button(a, 'Camera preview').click()
    await a.goBack()
    await expect(a.locator('.local')).toHaveCount(0)
    await discover(a, 'Maple')
    await discover(b, 'Moon')
    await expect(button(b, 'Dial Maple')).toBeVisible()
    await a.goForward()
    await expect(a.locator('.near-panel')).toHaveCount(0)
    await expect(a.locator('.local')).toBeVisible()
    await expect(button(b, 'Dial Maple')).toHaveCount(0)
  } finally {
    await b.close()
  }
})
test('disabling signaling removes discovery and does not hide saved contacts', async ({ page: p }) => {
  await geo(p, 0)
  await button(p, 'Add contact').click()
  await p.getByLabel('Name', { exact: true }).fill('Pine')
  await p.getByLabel('Ripple code', { exact: true }).fill('001234')
  await button(p, 'Save').click()
  await discover(p, 'User')
  await expect(p.getByText('Visible as User')).toBeVisible()
  await button(p, 'Settings').click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Done').click()
  await expect(p.locator('.near-panel')).toHaveCount(0)
  await expect(p.locator('.agenda-item')).toContainText('Pine')
})
