import { test, expect, user, guests, button, connected, code, type Page } from './fixtures'
import { compact, token, decode } from '../src/invites'

async function openDial(p: Page) {
  await button(p, 'Settings').click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Done').click()
  await expect(p.locator('dialog')).not.toBeVisible()
  await expect(p.locator('.your-word span:not(.icon)')).toHaveText(/^[a-z]{4,10}$/)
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

test('word dialing supports decline, cancel, background return and slide to answer', async ({
  browser,
}) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await Promise.all([a, b].map(openDial))
    const word = await b.locator('.your-word span:not(.icon)').innerText()
    const mine = await a.locator('.your-word span:not(.icon)').innerText()
    expect(mine).not.toBe(word)
    async function ring() {
      await a.getByLabel('Their word').fill(word.toUpperCase())
      await a.getByLabel('Their word').press('Enter')
      await expect(b.locator('.phone-screen h1')).toHaveText(mine)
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
    await expect(b.locator('.your-word span:not(.icon)')).not.toHaveText(word)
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
    const word = await b.locator('.your-word span:not(.icon)').innerText()
    await a.getByLabel('Their word').fill(word)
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
