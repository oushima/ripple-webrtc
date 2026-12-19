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

test('canceling the chat file picker keeps the chat open', async ({ browser }) => {
  const page = await user(browser, 'Host')
  try {
    await button(page, 'Create invite').click()
    await page.getByLabel('Share code').waitFor()
    await button(page, 'Close').click()
    await button(page, 'Chat').click()
    const input = page.getByLabel('Message', { exact: true })
    await expect(input).toBeVisible()
    await page.locator('dialog input[type="file"]').dispatchEvent('cancel', { bubbles: true })
    await expect(page.locator('dialog')).not.toHaveClass(/closing/)
    await page.waitForTimeout(300)
    await expect(input).toBeVisible()
    await page.locator('dialog').dispatchEvent('cancel')
    await expect(input).toBeHidden()
  } finally {
    await page.close()
  }
})

test('poll composer tabs across option inputs, styles delete buttons red, and animates row changes', async ({
  browser,
}) => {
  const page = await user(browser, 'Host')
  try {
    await button(page, 'Create invite').click()
    await page.getByLabel('Share code').waitFor()
    await button(page, 'Close').click()
    await button(page, 'Chat').click()
    await button(page, 'Create poll').click()
    await page.getByRole('button', { name: 'Add option' }).click()
    await expect(page.locator('.poll-opt-row')).toHaveCount(3)
    const del = page.locator('.poll-opt-del').first()
    await expect(del).toBeVisible()
    const delColor = await del.evaluate((el) => getComputedStyle(el).color)
    expect(delColor).toMatch(/rgb\((221, 39, 51|248, 113, 113)\)/)
    await page.getByLabel('Poll option 1').focus()
    await page.keyboard.press('Tab')
    await expect(page.getByLabel('Poll option 2')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByLabel('Poll option 3')).toBeFocused()
    await page.getByRole('button', { name: 'Remove option 2' }).click()
    await expect(page.locator('.poll-opt-row.poll-opt-leave-active')).toHaveCount(1, {
      timeout: 200,
    })
    await expect(page.locator('.poll-opt-row')).toHaveCount(2)
  } finally {
    await page.close()
  }
})

test('pasted image renders large inside the compose pill and background side rail matches other rails', async ({
  browser,
}) => {
  const page = await user(browser, 'Host')
  try {
    await button(page, 'Create invite').click()
    await page.getByLabel('Share code').waitFor()
    await button(page, 'Close').click()
    await button(page, 'Chat').click()
    await expect(page.locator('dialog.meeting-panel')).toBeVisible()
    const input = page.getByLabel('Message', { exact: true })
    await input.evaluate((el) => {
      const bytes = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='), (c) =>
        c.charCodeAt(0),
      )
      const dt = new DataTransfer()
      dt.items.add(new File([bytes], 'cat.gif', { type: 'image/gif' }))
      el.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
      )
    })
    const preview = page.locator('.compose-pill .chat-pending.chat-pending-media img')
    await expect(preview).toBeVisible()
    const box = (await preview.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(108)
    await page.getByRole('button', { name: 'Remove attachment' }).click()
    await expect(preview).toHaveCount(0)

    await button(page, 'Background').click()
    const bgDialog = page.locator('dialog.meeting-panel')
    await expect(bgDialog).toBeVisible()
    await expect(bgDialog).not.toHaveClass(/wide-sheet/)
    const bgBox = (await bgDialog.boundingBox())!
    expect(Math.round(bgBox.width)).toBe(360)
    const closeBtn = bgDialog.getByRole('button', { name: 'Close' })
    await expect(closeBtn).toBeVisible()
    await closeBtn.click()
    await expect(bgDialog).toBeHidden()
  } finally {
    await page.close()
  }
})

test('copy-pasting a GIF from browser HTML or pasting a GIF URL transforms into an animated GIF preview', async ({
  browser,
}) => {
  const page = await user(browser, 'Host')
  try {
    const gifUrl = 'https://media0.giphy.com/media/test/giphy.gif'
    await page.route(gifUrl, (route) =>
      route.fulfill({ status: 200, contentType: 'image/gif', body: gif }),
    )
    await button(page, 'Create invite').click()
    await page.getByLabel('Share code').waitFor()
    await button(page, 'Close').click()
    await button(page, 'Chat').click()
    const input = page.getByLabel('Message', { exact: true })

    // 1. Copy-image paste (static PNG + text/html with <img src="...giphy.gif">)
    await input.evaluate((el, url) => {
      const pngBytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])
      const dt = new DataTransfer()
      dt.items.add(new File([pngBytes], 'image.png', { type: 'image/png' }))
      dt.setData('text/html', `<img src="${url}" alt="cat">`)
      el.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
      )
    }, gifUrl)
    const preview = page.locator('.compose-pill .chat-pending.chat-pending-media img')
    await expect(preview).toHaveAttribute('alt', 'Clipboard GIF')
    await page.getByRole('button', { name: 'Remove attachment' }).click()
    await expect(preview).toHaveCount(0)

    // 2. Direct GIF URL paste into textarea
    await input.fill(gifUrl)
    await input.evaluate((el, url) => {
      const dt = new DataTransfer()
      dt.setData('text/plain', url)
      el.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
      )
    }, gifUrl)
    await expect(preview).toHaveAttribute('alt', 'Clipboard GIF')
    await expect(input).toHaveValue('')
  } finally {
    await page.close()
  }
})

test('message reaction menu triggers only on hovering message content, not empty row space', async ({
  browser,
}) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(a, 1)
    await button(a, 'Chat').click()
    await button(a, 'Stickers').click()
    await button(a, 'Soldier').click()
    await a.getByLabel('Message', { exact: true }).fill('@Guest')
    await button(a, 'Send message').click()

    const convBox = (await a.locator('.conversation').boundingBox())!
    const stickerMsg = a.locator('.message').nth(0)
    const sticker = stickerMsg.locator('> .sticker')
    const stickerTools = stickerMsg.locator('.chat-msg-tools')
    const stickerBox = (await sticker.boundingBox())!

    // Hovering empty space to the left of the sticker must not open its menu
    await a.mouse.move(convBox.x + 12, stickerBox.y + stickerBox.height / 2)
    await expect.poll(() => stickerTools.evaluate((el) => getComputedStyle(el).opacity)).toBe('0')

    // Hovering the sticker itself opens the menu cleanly above it
    await sticker.hover()
    await expect.poll(() => stickerTools.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
    await expect
      .poll(() => stickerTools.evaluate((el) => getComputedStyle(el).pointerEvents))
      .toBe('auto')

    const msg = a.locator('.message').nth(1)
    const bubble = msg.locator('.bubble')
    const tools = msg.locator('.chat-msg-tools')
    await expect(bubble).toHaveText('@Guest')
    const bubbleBox = (await bubble.boundingBox())!

    // Hovering empty space to the left of the green bubble must not trigger the menu
    await a.mouse.move(convBox.x + 12, bubbleBox.y + bubbleBox.height / 2)
    await expect.poll(() => tools.evaluate((el) => getComputedStyle(el).opacity)).toBe('0')
    await expect.poll(() => tools.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none')

    // Hovering directly over the green bubble opens the menu cleanly above it without overlapping
    await bubble.hover()
    await expect.poll(() => tools.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
    const toolsBox = (await tools.boundingBox())!
    expect(toolsBox.y + toolsBox.height).toBeLessThanOrEqual(bubbleBox.y + 1)

    // Moving cursor from the bubble up onto the toolbar keeps the menu open
    await a.mouse.move(toolsBox.x + 14, toolsBox.y + toolsBox.height / 2, { steps: 6 })
    await expect.poll(() => tools.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')

    // Moving cursor away into empty space closes the menu
    await a.mouse.move(convBox.x + 12, bubbleBox.y + bubbleBox.height / 2)
    await expect.poll(() => tools.evaluate((el) => getComputedStyle(el).opacity)).toBe('0')
  } finally {
    await a.close()
    await b.close()
  }
})
