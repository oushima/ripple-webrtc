import { test, expect, user, guests, button, direct, connected } from './fixtures'
import { validGif } from '../src/messages'
const sample = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64')
const gif = Buffer.concat([
  sample.subarray(0, 19),
  ...Array.from({ length: 80 }, () =>
    Buffer.concat([Buffer.from([33, 254, 255]), Buffer.alloc(255, 32), Buffer.from([0])]),
  ),
  sample.subarray(19),
])
test('GIF guard checks dimensions, truncation and frame budgets', () => {
  expect(validGif(gif)).toBe(true)
  expect(
    validGif(Buffer.from('47494638396101000100800000000000ffffff2c000000000100010000ff003b', 'hex')),
  ).toBe(false)
  expect(validGif(gif.subarray(0, 22))).toBe(false)
  const huge = Buffer.from(gif)
  huge.writeUInt16LE(4096, 6)
  expect(validGif(huge)).toBe(false)
  expect(
    validGif(
      Buffer.concat([
        sample.subarray(0, 19),
        ...Array.from({ length: 241 }, () => sample.subarray(19, -1)),
        Buffer.from([59]),
      ]),
    ),
  ).toBe(false)
})

test('chat sends literal text, an animated sticker and chunked GIF then clears on exit', async ({
  browser,
}) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(b, 1)
    await a.setViewportSize({ width: 390, height: 844 })
    await button(a, 'Chat').click()
    await a.getByLabel('Message', { exact: true }).fill('<b>Hi</b> 🪴')
    await button(a, 'Send message').click()
    await expect(b.locator('.unread')).toHaveText('1')
    await button(b, 'Chat').click()
    await expect(b.locator('.bubble')).toHaveText('<b>Hi</b> 🪴')
    expect(await b.locator('.bubble b').count()).toBe(0)
    await button(a, 'Stickers').click()
    await expect(a.locator('.sticker-tray button')).toHaveCount(63)
    await button(a, 'Soldier').click()
    const sticker = b.getByRole('img', { name: 'Soldier' })
    await expect(sticker).toBeVisible()
    expect(await sticker.evaluate((el) => el.getAnimations().length)).toBeGreaterThan(0)
    expect(
      await sticker.evaluate((el) => (el as unknown as SVGGraphicsElement).getBBox().width),
    ).toBeGreaterThan(60)
    await a
      .getByLabel('Choose GIF')
      .setInputFiles({ name: 'invalid.gif', mimeType: 'image/gif', buffer: Buffer.from('invalid') })
    await expect(a.getByRole('alert')).toContainText('valid GIF')
    await a
      .getByLabel('Choose GIF')
      .setInputFiles({ name: 'example.gif', mimeType: 'image/gif', buffer: gif })
    const img = b.getByRole('img', { name: 'Shared GIF' })
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1)
    const url = await img.getAttribute('src')
    expect(url).toMatch(/^blob:/)
    await b.emulateMedia({ reducedMotion: 'reduce' })
    await expect(button(b, 'Play GIF')).toBeVisible()
    await expect.poll(() => sticker.evaluate((el) => el.getAnimations().length)).toBe(0)
    await button(b, 'Close').click()
    await button(b, 'End call').click()
    await button(b, 'Create invite').click()
    await button(b, 'Close').click()
    await button(b, 'Chat').click()
    await expect(b.locator('.message')).toHaveCount(0)
    expect(await b.evaluate(() => window.sockets.length)).toBe(0)
  } finally {
    await a.close()
    await b.close()
  }
})

test('muting a participant is local and can be reversed independently', async ({ browser }) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(a, 1)
    await button(b, 'Microphone').click()
    await expect(a.locator('audio')).toHaveJSProperty('paused', false)
    await button(a, 'Mute Moon for me').click()
    await expect(a.locator('audio')).toHaveJSProperty('muted', true)
    await expect(button(b, 'Mute')).toBeVisible()
    await button(a, 'Unmute Moon for me').click()
    await expect(a.locator('audio')).toHaveJSProperty('muted', false)
    await expect(button(b, 'Mute')).toBeVisible()
  } finally {
    await a.close()
    await b.close()
  }
})

test('a reconnecting participant keeps the draft and incoming names cannot impersonate You by omission', async () => {
  const { useMessages } = await import('../src/messages')
  const m = useMessages()
  const person = { name: '', id: '1', connected: false } as import('../src/call').Person
  const sent: string[] = []
  const ch = {
    readyState: 'open',
    bufferedAmount: 0,
    send: (s: string) => sent.push(s),
    close: () => {},
  } as unknown as RTCDataChannel
  const abort = new AbortController()
  m.attach(person, ch, abort.signal)
  m.draft.value = 'Later'
  await m.send({ text: m.draft.value })
  expect(sent).toHaveLength(0)
  expect(m.draft.value).toBe('Later')
  person.connected = true
  Object.defineProperty(ch, 'bufferedAmount', { value: 65537, configurable: true })
  const pending = m.send({ text: m.draft.value })
  person.connected = false
  Object.defineProperty(ch, 'bufferedAmount', { value: 0 })
  await pending
  expect(sent).toHaveLength(0)
  expect(m.draft.value).toBe('Later')
  person.connected = true
  ch.onmessage?.call(ch, new MessageEvent('message', { data: JSON.stringify({ text: 'Hi' }) }))
  expect(m.log.value[0].name).toBe('Guest')
  for (let i = 0; i < 41; i++) await m.send({ face: 1 })
  expect(sent.length).toBeLessThan(41)
  expect(m.error.value).toContain('too fast')
  abort.abort()
})

test('chat, sticker tray and call changes animate on entry and exit', async ({ browser }) => {
  const page = await user(browser, 'Host')
  try {
    await button(page, 'Create invite').click()
    await page.getByLabel('Share code').waitFor()
    await button(page, 'Close').click()
    await button(page, 'Chat').click()
    await button(page, 'Stickers').click()
    await expect(page.locator('.sticker-tray')).toBeVisible()
    expect(
      await page.locator('.sticker-tray').evaluate((e) => e.getAnimations().length),
    ).toBeGreaterThan(0)
    await button(page, 'Stickers').click()
    await expect(page.locator('.sticker-tray.pop-leave-active')).toHaveCount(1, { timeout: 160 })
    await expect(page.locator('.sticker-tray')).toHaveCount(0)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await button(page, 'Stickers').click()
    await expect(page.locator('.sticker-tray')).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
  } finally {
    await page.close()
  }
})
