import { test, expect, user, guests, button, connected, code, type Page } from './fixtures'
import { compact, token, decode } from '../src/invites'

async function openDial(p: Page) {
  await button(p, 'Settings').click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Done').click()
  await expect(p.locator('dialog')).not.toBeVisible()
  await expect(p.locator('.your-number span:not(.icon)')).toHaveText(/^\d{3} \d{3}$/)
  await expect(p.getByText('Start call', { exact: true })).toHaveCount(0)
  await expect(p.getByText('Join with a link', { exact: true })).toHaveCount(0)
}
test('a short invite preserves all 128 bits and both participants can enter with no typing', async ({
  browser,
}) => {
  for (let i = 0; i < 32; i++) {
    const room = token()
    const value = compact(room)
    expect(value).toHaveLength(22)
    expect(await decode('#' + value)).toEqual({ room, type: 'room' })
  }
  const a = await user(browser, 'Host')
  await openDial(a)
  await button(a, 'Share link').click()
  const link = await code(a)
  expect(new URL(link).hash).toHaveLength(23)
  const b = await user(await guests(browser), '', link)
  try {
    await button(a, 'Enter').click()
    await button(b, 'Enter').click()
    await connected(a, 1)
    await connected(b, 1)
    expect(await b.evaluate(() => location.hash)).toBe('')
  } finally {
    await a.close()
    await b.close()
  }
})

test('number dialing supports decline, cancel, background return and slide to answer', async ({
  browser,
}) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await Promise.all([a, b].map(openDial))
    const address = await b.locator('.your-number span:not(.icon)').innerText()
    const mine = await a.locator('.your-number span:not(.icon)').innerText()
    expect(mine).not.toBe(address)
    async function ring() {
      await a.getByLabel('Their six-digit code').fill(address.replaceAll(' ', '-'))
      await a.getByLabel('Their six-digit code').press('Enter')
      await expect(b.locator('.phone-screen h1')).toHaveText('River')
      await expect(b.locator('.phone-address')).toHaveText(mine)
      await expect(b.getByText('Camera disabled')).toBeVisible()
    }
    await ring()
    await button(b, 'Decline').click()
    await expect(a.getByText('Call declined.')).toBeVisible()
    await ring()
    await button(a, 'Cancel').click()
    await expect(b.getByText('Call cancelled.')).toBeVisible()
    await ring()
    for (const p of [a, b])
      expect(await p.evaluate(() => [window.sources.length, window.pcs.length])).toEqual([0, 0])
    await b.evaluate(() => {
      for (const flag of [true, false]) {
        Object.defineProperty(document, 'hidden', { value: flag, configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
      }
    })
    await expect(button(b, 'Answer')).toBeVisible()
    await button(b, 'Audio devices').click()
    await expect(b.getByRole('heading', { name: 'Microphone' })).toBeVisible()
    await button(b, 'Done').click()
    await expect(b.locator('dialog')).not.toBeVisible()
    const slider = await button(b, 'Answer').boundingBox()
    const x = slider!.x + 32,
      y = slider!.y + slider!.height / 2
    await b.mouse.move(x, y)
    await b.mouse.down()
    await b.mouse.move(x + 55, y, { steps: 4 })
    await b.mouse.up()
    await expect(button(b, 'Answer')).toBeVisible()
    await b.mouse.move(x, y)
    await b.mouse.down()
    await b.mouse.move(slider!.x + slider!.width - 25, y, { steps: 11 })
    await b.mouse.up()
    for (const p of [a, b]) {
      await connected(p, 1)
      await expect(p.locator('.phone-state')).toHaveText(/^\d+:\d\d$/)
      expect(await p.evaluate(() => window.sources.length)).toBe(0)
      expect(
        await p.evaluate(() =>
          [...window.sockets, ...window.lines].every((s) => !new URL(s.url).search),
        ),
      ).toBe(true)
    }
    await button(b, 'End call').click()
    await expect(b.locator('.your-number span:not(.icon)')).not.toHaveText(address)
  } finally {
    await a.close()
    await b.close()
  }
})

test('incoming call supports local device setup without sending media until answer', async ({
  browser,
}) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await Promise.all([a, b].map(openDial))
    const address = await b.locator('.your-number span:not(.icon)').innerText()
    await a.getByLabel('Their six-digit code').fill(address)
    await button(a, 'Dial').click()
    await expect(button(b, 'Answer')).toBeVisible()
    await button(b, 'Camera').click()
    await expect(b.locator('.local.live')).toBeVisible()
    await button(b, 'Unmute').click()
    await expect(button(b, 'Mute')).toBeVisible()
    for (const p of [a, b]) expect(await p.evaluate(() => window.pcs.length)).toBe(0)
    await button(b, 'Answer').click()
    await connected(a, 1)
    await expect(a.locator('.tile:not(.local).live')).toBeVisible()
    await button(b, 'End call').click()
  } finally {
    await a.close()
    await b.close()
  }
})

test('six-digit codes dial across browsers and show editable names', async ({ browser }) => {
  const visitors = await guests(browser)
  const a = await user(browser, ''),
    b = await user(visitors, '')
  async function rename(p: Page, name: string, active = false) {
    if (active) {
      await button(p, 'Call options').click()
      await button(p, 'Display name').click()
    } else await button(p, 'Edit display name').click()
    await p.getByLabel('Display name', { exact: true }).fill(name)
    await button(p, 'Save').click()
    await expect(p.locator('dialog')).not.toBeVisible()
  }
  try {
    await Promise.all([a, b].map(openDial))
    const mine = a.locator('.your-number span:not(.icon)'),
      target = b.locator('.your-number span:not(.icon)')
    const address = await mine.innerText()
    await rename(a, 'Sky')
    await rename(b, '月')
    await expect(mine).toHaveText(address)
    await a.getByLabel('Their six-digit code').fill((await target.innerText()).replace(' ', ''))
    await button(a, 'Dial').click()
    await expect(b.locator('.phone-screen h1')).toHaveText('Sky')
    await expect(b.locator('.phone-address')).toHaveText(address)
    await button(b, 'Answer').click()
    await connected(a, 1)
    await expect(a.locator('.phone-screen h1')).toHaveText('月')
    await rename(a, 'Guest', true)
    await expect(b.locator('.phone-screen h1')).toHaveText('Guest')
    await rename(a, 'River', true)
    await expect(b.locator('.phone-screen h1')).toHaveText('River')
    await button(a, 'Start video').click()
    await expect(b.locator('.tile:not(.local) .tag')).toContainText('River')
    await button(b, 'End call').click()
    await expect(a.locator('.your-number i.ready')).toBeVisible()
    await expect(mine).not.toHaveText(address)
  } finally {
    await a.close()
    await b.close()
  }
})
