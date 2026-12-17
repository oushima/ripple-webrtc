import { test, expect, user, guests, button, connected, code, type Page } from './fixtures'
import { compact, token, decode } from '../src/invites'

async function openDial(p: Page) {
  await button(p, 'Settings').click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Done').click()
  await button(p, 'Dial or receive a call').click()
}
test('a short invite preserves all 128 bits and skips the reply step', async ({ browser }) => {
  for (let i = 0; i < 32; i++) {
    const room = token()
    const value = compact(room)
    expect(value).toHaveLength(22)
    expect(await decode('#' + value)).toEqual({ room, type: 'room' })
  }
  const a = await user(browser, 'Host')
  await openDial(a)
  await button(a, 'Close').click()
  await button(a, 'Start call').click()
  const link = await code(a)
  expect(new URL(link).hash).toHaveLength(23)
  const b = await user(await guests(browser), 'Moon', link)
  try {
    await button(b, 'Join call').click()
    await connected(a, 1)
    await connected(b, 1)
    expect(await b.evaluate(() => location.hash)).toBe('')
  } finally {
    await a.close()
    await b.close()
  }
})

test('temporary number handles decline, cancellation and answering without opening devices', async ({
  browser,
}) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await Promise.all([a, b].map(openDial))
    async function ring() {
      await button(b, 'Receive calls').click()
      await expect(b.locator('.number')).toBeVisible()
      const number = await b.locator('.number').innerText()
      await a.getByLabel('Ripple number').fill(number)
      await button(a, 'Call').click()
      await expect(b.getByText('River is calling')).toBeVisible()
    }
    await ring()
    await button(b, 'Decline').click()
    await expect(a.getByText('Call declined.')).toBeVisible()
    await ring()
    await button(a, 'Cancel').click()
    await expect(b.getByText(/other person disconnected/)).toBeVisible()
    await ring()
    await button(b, 'Answer').click()
    for (const p of [a, b]) {
      await connected(p, 1)
      await expect(p.locator('dialog')).not.toBeVisible()
      expect(await p.evaluate(() => window.sources.length)).toBe(0)
      expect(await p.evaluate(() => window.sockets.every((s) => !new URL(s.url).search))).toBe(true)
    }
  } finally {
    await a.close()
    await b.close()
  }
})
