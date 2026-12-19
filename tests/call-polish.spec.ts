import { test, expect, setup, button, type Page } from './fixtures'

async function enableSignaling(p: Page) {
  await button(p, 'Profile and settings').click()
  await p.locator('.settings-rail-list button', { hasText: 'General' }).click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Close').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
}

async function setProfile(p: Page, firstName: string, role: string) {
  await button(p, 'Profile and settings').click()
  await p.locator('.settings-profile-footer').click()
  await p.getByLabel('Display name', { exact: true }).fill(firstName)
  await p.getByLabel('Role', { exact: true }).fill(role)
  await button(p, 'Close').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
}

test('self-call identity, camera notice, SVG sticker reactions, hand badge, morphed dock, corner pill, layout, and inline Meeting tools', async ({
  page: p,
}) => {
  await setup(p)
  await p.setViewportSize({ width: 1280, height: 820 })
  await p.goto('/?view=meetings')
  await p.locator('.home-empty').waitFor()
  if (await button(p, 'Not now').isVisible()) await button(p, 'Not now').click()

  await setProfile(p, 'River', 'Designer')
  await enableSignaling(p)

  // Go to Calls preview and dial own 6-digit code
  await button(p, 'Calls').click()
  const codeEl = p.locator('.call-shortcuts b').first()
  await expect(codeEl).toHaveText(/^\d{6}$/)
  const ownCode = await codeEl.innerText()
  await p.getByLabel('Six-digit code or invite link').fill(ownCode)
  await p.getByLabel('Six-digit code or invite link').press('Enter')

  // 1. Incoming self-call shows real user name + code and clear camera notice
  await expect(p.locator('.phone-state')).toHaveText(/^(Incoming call|Test call)$/)
  await expect(p.locator('.phone-screen h1')).toHaveText('River')
  await expect(p.locator('.phone-address')).toHaveText(ownCode)
  await expect(p.locator('.phone-camera')).toHaveText(
    'Your camera won’t be visible to others when you connect',
  )

  // Answer own call -> enters 2-tile desktop conference stage
  await button(p, 'Answer').click()
  await expect(p.locator('.call-dock')).toBeVisible()
  await expect(p.locator('.tile:not(.local)')).toHaveCount(1)

  // 2. Remote self-call tile shows real name + role (NOT Test call / TC)
  const remoteTile = p.locator('.tile:not(.local)')
  await expect(remoteTile.locator('.tag-name')).toHaveText('River')
  await expect(remoteTile.locator('.tag small')).toHaveText('Designer')
  await expect(remoteTile.locator('.avatar strong')).toHaveText('R')

  // 3. Corner tools pill includes Chat (3 slots = 152px) and vertically centers its 3 buttons concentrically
  await expect(button(p, 'Chat')).toBeVisible()
  const measureCorner = () =>
    p.evaluate(() => {
      const shell = document.querySelector('.shell.conference')!
      const after = getComputedStyle(shell, '::after')
      const h = parseFloat(after.height)
      const bottom = parseFloat(after.bottom)
      const pillCenterY = window.innerHeight - bottom - h / 2
      const btns = ['.chat-open', '.rail-tools', '.tools .round[aria-label="Settings"]'].map((sel) => {
        const r = document.querySelector(sel)!.getBoundingClientRect()
        return Math.abs(r.top + r.height / 2 - pillCenterY)
      })
      return { width: parseFloat(after.width), maxDy: Math.max(...btns) }
    })
  await expect.poll(async () => (await measureCorner()).width).toBe(152)
  await expect.poll(async () => (await measureCorner()).maxDy).toBeLessThanOrEqual(0.5)

  // 3b. Meeting details loads from the LEFT side menu with concentric close button,
  // and its selected button stays a true 40x40 circle (not 40x44 oval)
  await button(p, 'Meeting details').click()
  const detailsBtnBox = (await button(p, 'Meeting details').boundingBox())!
  expect(Math.round(detailsBtnBox.width)).toBe(40)
  expect(Math.round(detailsBtnBox.height)).toBe(40)
  const bgBtnBox = (await button(p, 'Background').boundingBox())!
  expect(Math.round(bgBtnBox.width)).toBe(36)
  expect(Math.round(bgBtnBox.height)).toBe(36)
  const leftPanel = p.locator('aside.meeting-panel.rail-left')
  await expect(leftPanel).toBeVisible()
  await expect.poll(async () => Math.round((await leftPanel.boundingBox())!.x)).toBe(16)
  const leftBox = (await leftPanel.boundingBox())!
  expect(leftBox.x).toBeLessThan(40)
  const closeBox = (await leftPanel.locator('button[aria-label="Close panel"]').boundingBox())!
  expect(Math.round(closeBox.width)).toBe(36)
  expect(Math.abs(closeBox.y - leftBox.y - 8)).toBeLessThanOrEqual(1)
  expect(Math.abs(leftBox.x + leftBox.width - (closeBox.x + closeBox.width) - 8)).toBeLessThanOrEqual(1)
  await expect(p.locator('.shell.conference')).toHaveClass(/has-left-rail/)
  await expect(p.locator('.shell.conference')).not.toHaveClass(/\bhas-rail\b/)
  await button(p, 'Meeting details').click()
  await expect(leftPanel).toHaveCount(0)

  // 3c. Chat has a Close button in the desktop rail header, toggles via Chat button, uses Ripple art & stickers,
  // supports Shift+Enter, syntax-highlighted code blocks, URL preview cards, documents, videos, full-width polls,
  // real /gif search with arrow-key selection, outside-click dismissal, and no outlines on compose/poll inputs
  const sampleGif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64')
  await p.route('https://api.giphy.com/v1/gifs/*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: [
          {
            id: 'gif-one',
            title: 'Party cat',
            images: {
              fixed_width: {
                url: 'https://media.giphy.com/media/gif-one/200w.gif',
                width: '200',
                height: '125',
                size: '42',
              },
            },
          },
          {
            id: 'gif-two',
            title: 'Happy dance',
            images: {
              fixed_width: {
                url: 'https://media.giphy.com/media/gif-two/200w.gif',
                width: '200',
                height: '125',
                size: '42',
              },
            },
          },
        ],
      }),
    })
  })
  await p.route('https://media.giphy.com/media/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'image/gif', body: sampleGif })
  })

  await button(p, 'Chat').click()
  await expect(p.locator('dialog.chat-rail .chat-empty-art')).toBeVisible()
  await expect(p.locator('dialog.chat-rail .sheet-head button[aria-label="Close"]')).toBeVisible()
  await expect(p.locator('dialog.chat-rail button[aria-label="Emojis"]')).toHaveCount(0)

  const composeMetrics = await p.evaluate(() => {
    const convEl = document.querySelector('.conversation')!
    const pillEl = document.querySelector('.compose-pill')!
    const firstActionEl = document.querySelector('.compose-action')!
    const sendEl = document.querySelector('.compose-send')!
    const pill = pillEl.getBoundingClientRect()
    const input = document.querySelector('.compose-input')!.getBoundingClientRect()
    const actions = document.querySelector('.compose-actions')!.getBoundingClientRect()
    const firstAction = firstActionEl.getBoundingClientRect()
    const send = sendEl.getBoundingClientRect()
    const pillRadius = parseFloat(getComputedStyle(pillEl).borderBottomLeftRadius)
    const actionRadius = firstAction.height / 2
    const sendRadius = parseFloat(getComputedStyle(sendEl).borderBottomRightRadius)
    return {
      convOverflowX: getComputedStyle(convEl).overflowX,
      inputInside: input.top >= pill.top && input.bottom <= actions.top + 1,
      actionsLeft: actions.left >= pill.left && actions.right < send.left,
      sendWider: send.width > send.height,
      actionsLeftInset: firstAction.left - pill.left,
      actionsBottomInset: pill.bottom - firstAction.bottom,
      sendRightInset: pill.right - send.right,
      sendBottomInset: pill.bottom - send.bottom,
      pillRadius,
      expectedLeftRadius: actionRadius + (firstAction.left - pill.left),
      expectedRightRadius: sendRadius + (pill.right - send.right),
    }
  })
  expect(composeMetrics.convOverflowX).toBe('hidden')
  expect(composeMetrics.inputInside).toBe(true)
  expect(composeMetrics.actionsLeft).toBe(true)
  expect(composeMetrics.sendWider).toBe(true)
  expect(composeMetrics.actionsLeftInset).toBeCloseTo(composeMetrics.actionsBottomInset, 1)
  expect(composeMetrics.sendRightInset).toBeCloseTo(composeMetrics.sendBottomInset, 1)
  expect(composeMetrics.actionsLeftInset).toBeCloseTo(composeMetrics.sendRightInset, 1)
  expect(composeMetrics.sendRightInset).toBeGreaterThanOrEqual(6)
  expect(composeMetrics.sendRightInset).toBeLessThanOrEqual(12)
  expect(composeMetrics.pillRadius).toBeCloseTo(composeMetrics.expectedLeftRadius, 1)
  expect(composeMetrics.pillRadius).toBeCloseTo(composeMetrics.expectedRightRadius, 1)

  await button(p, 'Stickers').click()
  await expect(p.locator('.sticker-tray button')).toHaveCount(63)
  // Pressing outside dismisses the sticker tray
  await p.locator('dialog.chat-rail .conversation').click()
  await expect(p.locator('.sticker-tray')).toHaveCount(0)
  await button(p, 'Stickers').click()
  await expect(p.locator('.sticker-tray button')).toHaveCount(63)
  await button(p, 'Soldier').click()
  await expect(p.getByRole('img', { name: 'Soldier' })).toBeVisible()

  // Shift+Enter inserts newline; Enter sends markdown code block + URL preview card; textarea never shows an outline
  const msgInput = p.getByLabel('Message', { exact: true })
  await msgInput.click()
  await msgInput.type('Check https://github.com/google/ripple')
  expect(await msgInput.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none')
  await msgInput.press('Shift+Enter')
  await expect(msgInput).toHaveValue('Check https://github.com/google/ripple\n')
  await msgInput.fill('Check https://github.com/google/ripple\n```ts\nconst reply = 42\n```')
  await msgInput.press('Enter')
  await expect(p.locator('.chat-code-block .tok-kw', { hasText: 'const' })).toBeVisible()
  await expect(p.locator('.chat-code-block .tok-num', { hasText: '42' })).toBeVisible()
  await expect(p.locator('.chat-link-card .chat-link-title', { hasText: 'google/ripple' })).toBeVisible()

  // /shrug slash command sends cleanly without layout jump
  await msgInput.fill('/shrug')
  await msgInput.press('Enter')
  await expect(p.locator('.bubble', { hasText: '¯\\_(ツ)_/¯' })).toBeVisible()

  // /gif slash command searches real GIFs, supports arrow keys to pick a GIF and Enter to send
  await msgInput.fill('/gif dance')
  const gifCards = p.locator('.slash-gif-tray .slash-gif-card')
  await expect(gifCards).toHaveCount(2)
  await expect(gifCards.first()).toHaveClass(/active/)
  await msgInput.press('ArrowRight')
  await expect(gifCards.nth(1)).toHaveClass(/active/)
  await msgInput.press('Enter')
  const sentGif = p.getByRole('img', { name: 'Shared GIF' })
  await expect(sentGif).toBeVisible()
  await expect.poll(() => sentGif.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1)

  // Live animated Poll via Create poll button: no outer outline, no overlap, full chat width
  await button(p, 'Create poll').click()
  const pollQ = p.getByLabel('Poll question')
  await pollQ.fill('Launch today?')
  const pollInputCheck = await p.evaluate(() => {
    const close = document.querySelector('.poll-composer-close')!.getBoundingClientRect()
    const q = document.querySelector<HTMLInputElement>('.poll-q-input')!
    const qBox = q.getBoundingClientRect()
    const opt1 = document
      .querySelectorAll<HTMLInputElement>('.poll-opt-row .poll-input')[0]
      .getBoundingClientRect()
    return {
      outlineStyle: getComputedStyle(q).outlineStyle,
      gapToClose: qBox.top - close.bottom,
      gapToOpt1: opt1.top - qBox.bottom,
    }
  })
  expect(pollInputCheck.outlineStyle).toBe('none')
  expect(pollInputCheck.gapToClose).toBeGreaterThanOrEqual(8)
  expect(pollInputCheck.gapToOpt1).toBeGreaterThanOrEqual(8)
  await p.getByLabel('Poll option 1').fill('Ship it')
  await p.getByLabel('Poll option 2').fill('Tomorrow')
  await p.getByRole('button', { name: 'Send poll' }).click()
  const pollCard = p.locator('.chat-poll-card')
  await expect(pollCard).toBeVisible()
  const pollWidthRatio = await p.evaluate(() => {
    const conv = document.querySelector('dialog.chat-rail .conversation')!
    const style = getComputedStyle(conv)
    const inner = conv.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    const card = document.querySelector<HTMLElement>('.chat-poll-card')!.offsetWidth
    return card / inner
  })
  expect(pollWidthRatio).toBeGreaterThan(0.95)
  await pollCard.locator('.chat-poll-opt', { hasText: 'Ship it' }).click()
  await expect(pollCard.locator('.chat-poll-opt', { hasText: 'Ship it' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(pollCard).toContainText('100%')
  await expect(pollCard).toContainText('1 vote')

  // Document & video sharing via file picker
  await p.getByLabel('Choose GIF').setInputFiles({
    name: 'brief.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF'),
  })
  await expect(p.locator('.chat-file-card', { hasText: 'brief.pdf' })).toBeVisible()
  await p.getByLabel('Choose GIF').setInputFiles({
    name: 'clip.webm',
    mimeType: 'video/webm',
    buffer: Buffer.from([
      0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81,
      0x04,
    ]),
  })
  await expect(p.locator('.chat-video-card video')).toBeVisible()

  // Clipboard image paste stages preview and sends PNG image
  await p.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 24
    canvas.height = 24
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#38db76'
    ctx.fillRect(0, 0, 24, 24)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'))
    const file = new File([blob], 'clip.png', { type: 'image/png' })
    const dt = new DataTransfer()
    dt.items.add(file)
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
    document.querySelector<HTMLTextAreaElement>('.compose textarea')!.dispatchEvent(ev)
  })
  await expect(p.locator('.chat-pending')).toBeVisible()
  await button(p, 'Send message').click()
  const sentPhoto = p.getByRole('img', { name: 'Shared image' })
  await expect(sentPhoto).toBeVisible()
  await expect.poll(() => sentPhoto.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(24)

  // Clicking Chat button again toggles the Chat rail closed
  await button(p, 'Chat').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)

  // 3d. Background rail has a Close button in the header and also toggles via Background button
  await button(p, 'Background').click()
  await expect(p.locator('dialog.meeting-panel[open]')).toBeVisible()
  await expect(p.locator('dialog.meeting-panel .sheet-head button[aria-label="Close"]')).toBeVisible()
  await expect(button(p, 'Background')).toHaveAttribute('aria-pressed', 'true')
  await p.waitForTimeout(220)
  await button(p, 'Background').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)

  // 4. Sticker reactions: horizontal carousel + concentric curved chevron toggle
  await button(p, 'Send a reaction').click()
  await p.waitForTimeout(340)
  const carousel = p.locator('.call-dock.morphed .reaction-carousel')
  await expect(carousel.locator('button')).toHaveCount(63)
  const carouselMetrics = await carousel.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }))
  expect(carouselMetrics.scrollWidth).toBeGreaterThan(carouselMetrics.clientWidth)
  await carousel.evaluate((el) =>
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: 160, bubbles: true, cancelable: true })),
  )
  await expect.poll(() => carousel.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)

  const toggleBtn = p.locator('.call-dock.morphed .reaction-toggle')
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false')
  const dockPreExpand = (await p.locator('.call-dock.morphed').boundingBox())!
  const toggleCollapsed = (await toggleBtn.boundingBox())!
  const firstEmoji = (await carousel.locator('button').first().boundingBox())!
  expect(Math.round(toggleCollapsed.width)).toBe(Math.round(firstEmoji.width))
  expect(Math.round(toggleCollapsed.height)).toBe(Math.round(firstEmoji.height))
  // Aligned with the emoji row inside the 8px dock + 2px tray padding
  expect(
    Math.abs(dockPreExpand.x + dockPreExpand.width - (toggleCollapsed.x + toggleCollapsed.width) - 10),
  ).toBeLessThanOrEqual(1)
  expect(Math.abs(toggleCollapsed.y - dockPreExpand.y - 10)).toBeLessThanOrEqual(1)

  await toggleBtn.click()
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true')
  await expect(p.locator('.call-dock.morphed .reaction-grid button')).toHaveCount(63)
  await p.waitForTimeout(340)
  const dockExpanded = (await p.locator('.call-dock.morphed').boundingBox())!
  const toggleExpanded = (await toggleBtn.boundingBox())!
  // Chevron stays locked to the top-right curve when expanded
  expect(
    Math.abs(dockExpanded.x + dockExpanded.width - (toggleExpanded.x + toggleExpanded.width) - 10),
  ).toBeLessThanOrEqual(1)
  expect(Math.abs(toggleExpanded.y - dockExpanded.y - 10)).toBeLessThanOrEqual(1)

  // Collapsing back to quick carousel keeps the grid fading smoothly without an instant blank drop
  await toggleBtn.click()
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false')
  await expect(p.locator('.call-dock.morphed .reaction-picker.collapsing .reaction-all')).toHaveCount(1)
  await expect(p.locator('.call-dock.morphed .reaction-all')).toHaveCount(0)
  await toggleBtn.click()
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true')
  await p.waitForTimeout(340)

  await button(p, 'React Heart').click()
  const localSticker = p.locator('.tile.local .tile-reaction')
  await expect(localSticker).toHaveAttribute('data-reaction', 'Heart')
  expect(
    await localSticker
      .locator('svg.sticker')
      .evaluate((el) => (el as SVGGraphicsElement).getBBox().width),
  ).toBeGreaterThan(40)

  // 5. Raised hand badge sits in bottom-left of tile (clear of top-left tag and dock) and is clickable to lower
  await button(p, 'Raise hand').click()
  const localHand = p.locator('.tile.local .tile-hand')
  await expect(localHand).toBeVisible()
  const handBox = (await localHand.boundingBox())!
  const tagBox = (await p.locator('.tile.local .tag').boundingBox())!
  const dockBox = (await p.locator('.call-dock').boundingBox())!
  const overlapsDock =
    handBox.x < dockBox.x + dockBox.width &&
    handBox.x + handBox.width > dockBox.x &&
    handBox.y < dockBox.y + dockBox.height &&
    handBox.y + handBox.height > dockBox.y
  expect(handBox.y).toBeGreaterThan(tagBox.y + tagBox.height)
  expect(overlapsDock).toBe(false)
  await localHand.click()
  await expect(localHand).toHaveCount(0)

  // 6. Call options morphs the dock itself (tray inside dock, zero floating dialog.call-menu)
  await button(p, 'Call options').click()
  await expect(p.locator('.call-dock.morphed .dock-more-grid')).toBeVisible()
  await expect(
    p.locator('.call-dock.morphed .dock-more-grid button', { hasText: 'Call quality' }),
  ).toHaveCount(0)
  await expect(p.locator('dialog.call-menu')).toHaveCount(0)
  await p.waitForTimeout(340)
  const morphedDock = (await p.locator('.call-dock.morphed').boundingBox())!
  const moreTray = (await p.locator('.call-dock.morphed .dock-tray').boundingBox())!
  expect(moreTray.y).toBeGreaterThanOrEqual(morphedDock.y)
  expect(moreTray.y + moreTray.height).toBeLessThanOrEqual(morphedDock.y + morphedDock.height)

  // 7. Redesigned Call layout dialog shows visual SVG previews and stays fixed-height across modes
  await button(p, 'Adjust view').click()
  const layoutDialog = p.locator('dialog[open]')
  await expect(layoutDialog.locator('.call-layout-panel .layout-choice svg')).toHaveCount(3)
  await layoutDialog.locator('.layout-choice', { hasText: 'Auto' }).click()
  const hAuto = (await layoutDialog.boundingBox())!.height
  await layoutDialog.locator('.layout-choice', { hasText: 'Grid' }).click()
  const hGrid = (await layoutDialog.boundingBox())!.height
  await layoutDialog.locator('.layout-choice', { hasText: 'Speaker' }).click()
  const hSpeaker = (await layoutDialog.boundingBox())!.height
  expect(Math.abs(hGrid - hAuto)).toBeLessThanOrEqual(1)
  expect(Math.abs(hSpeaker - hAuto)).toBeLessThanOrEqual(1)
  await button(p, 'Done').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)

  // 8. Meeting tools side panel slides inline without opening Settings modal, full-width nested layouts
  await button(p, 'Meeting tools').click()
  await expect(p.locator('.meeting-panel .rail-group')).toBeVisible()
  await p.locator('.meeting-panel button', { hasText: 'Adjust view' }).click()
  await expect(p.locator('.meeting-panel .call-layout-panel')).toBeVisible()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
  await p.locator('.meeting-panel .rail-back').click()

  // Quality & live stats nested page: every choice button fits inside the 360px side panel
  await p.locator('.meeting-panel button', { hasText: 'Quality and live stats' }).click()
  await expect(p.locator('.meeting-panel .rail-quality')).toBeVisible()
  await p.waitForTimeout(320)
  const qualityOverflow = await p.evaluate(() => {
    const panel = document.querySelector('.meeting-panel')!.getBoundingClientRect()
    const buttons = Array.from(
      document.querySelectorAll('.meeting-panel .rail-quality .quality-choices button'),
    )
    return Math.max(...buttons.map((b) => b.getBoundingClientRect().right - panel.right))
  })
  expect(qualityOverflow).toBeLessThanOrEqual(0)
  await p.locator('.meeting-panel .rail-back').click()

  // Live captions nested page: full-width cards (not 248px) and no duplicate Live captions switch
  await p.locator('.meeting-panel button', { hasText: 'Live captions' }).click()
  await expect(p.locator('.meeting-panel .rail-settings')).toBeVisible()
  const captionCardWidth = (await p
    .locator('.meeting-panel .rail-settings .rows')
    .first()
    .boundingBox())!.width
  expect(captionCardWidth).toBeGreaterThan(300)
  await p.locator('.meeting-panel .rail-back').click()

  // Timer pill sits centered in the top header and does not overlap the top-left participant name tag
  await p.locator('.meeting-panel button', { hasText: 'Timer' }).click()
  await p.getByRole('button', { name: 'Start', exact: true }).click()
  const timerPill = p.locator('.timer-pill')
  await expect(timerPill).toBeVisible()
  const timerBox = (await timerPill.boundingBox())!
  const localTagBox = (await p.locator('.tile.local .tag').boundingBox())!
  expect(timerBox.y + timerBox.height).toBeLessThanOrEqual(64)
  expect(Math.abs(timerBox.x + timerBox.width / 2 - 640)).toBeLessThanOrEqual(4)
  expect(timerBox.y + timerBox.height).toBeLessThan(localTagBox.y)
  await p.getByRole('button', { name: 'Cancel timer', exact: true }).click()
  await p.locator('.meeting-panel .rail-back').click()

  // Call settings -> Reactions: full-width cards + Announce reactions segmented control has zero clipping
  await p.locator('.meeting-panel button', { hasText: 'Call settings' }).click()
  await expect(p.locator('.meeting-panel .rail-group button', { hasText: 'Reactions' })).toBeVisible()
  await p.locator('.meeting-panel .rail-group button', { hasText: 'Reactions' }).click()
  await expect(p.locator('.meeting-panel .rail-settings')).toBeVisible()
  await p.waitForTimeout(340)
  const reactionsCard = (await p.locator('.meeting-panel .rail-settings .rows').last().boundingBox())!
  expect(reactionsCard.width).toBeGreaterThan(300)
  const lastSeg = (await p
    .locator('.meeting-panel .segmented-control button', { hasText: 'With names' })
    .boundingBox())!
  expect(lastSeg.x + lastSeg.width).toBeLessThanOrEqual(reactionsCard.x + reactionsCard.width)
  await p.locator('.meeting-panel .rail-back').click()

  // Call settings -> Video
  await p.locator('.meeting-panel .rail-group button', { hasText: 'Video' }).click()
  await expect(p.locator('.meeting-panel .rail-settings')).toBeVisible()
  const videoCard = (await p.locator('.meeting-panel .rail-settings .rows').first().boundingBox())!
  expect(videoCard.width).toBeGreaterThan(300)
  await expect(p.locator('dialog[open]')).toHaveCount(0)
  await p.locator('.meeting-panel .rail-back').click()

  // Call settings -> Translation: paragraph aligns with heading (no extra 16px indent)
  await p.locator('.meeting-panel .rail-group button', { hasText: 'Translation' }).click()
  await expect(p.locator('.meeting-panel .rail-settings')).toBeVisible()
  await p.waitForTimeout(320)
  const indentDiff = await p.evaluate(() => {
    const h = document.querySelector('.meeting-panel .rail-settings .preferences-body > h3')!
    const pEl = document.querySelector('.meeting-panel .rail-settings .preferences-body > p')!
    return Math.abs(h.getBoundingClientRect().left - pEl.getBoundingClientRect().left)
  })
  expect(indentDiff).toBeLessThanOrEqual(1)

  await button(p, 'End call').click()
})

test('mobile Settings fixes: default auto theme persistence, hidden header theme/profile, Profile surname width, swipe-back, and desktop Theme popover', async ({
  page: p,
}) => {
  await setup(p)
  // Desktop Theme popover keeps frozen checkmark while closing (no Light flicker during fold)
  await p.setViewportSize({ width: 1280, height: 820 })
  await p.goto('/?view=calls')
  await p.locator('.home-actions button[aria-label="Theme"]').waitFor()
  await p.locator('.home-actions button[aria-label="Theme"]').click()
  await expect(p.locator('.menu-list')).toBeVisible()
  await p.locator('.menu-list button', { hasText: 'Light' }).click()
  const midLeaveChecked = await p.evaluate(() => {
    const btns = document.querySelectorAll('.menu-list button')
    return btns.length ? btns[1]?.getAttribute('aria-checked') : 'closed'
  })
  expect(['false', 'closed']).toContain(midLeaveChecked)
  await expect(p.locator('.menu-list')).toHaveCount(0)
  await expect(p.locator('html')).toHaveAttribute('data-theme', 'light')

  // Fresh mobile visit defaults to Automatic theme, hides Theme & Profile icons, and persists theme changes from Settings
  await p.evaluate(() => localStorage.removeItem('ripple-theme'))
  await p.setViewportSize({ width: 390, height: 844 })
  await p.goto('/?view=calls')
  await expect(p.locator('html')).toHaveAttribute('data-theme-mode', 'auto')
  await expect(p.locator('.home-actions button[aria-label="Theme"]')).toBeHidden()
  await expect(p.locator('.home-actions .home-profile')).toBeHidden()

  // Open mobile Settings from Calls More menu -> change theme to Light and verify persistence across reload
  await button(p, 'Preview options').click()
  await p.locator('.more-tray button', { hasText: 'Settings' }).click()
  const grabber = await p.locator('dialog.settings-frame').evaluate((el) => {
    const s = getComputedStyle(el, '::before')
    return { content: s.content, width: parseFloat(s.width) }
  })
  expect(grabber.content).not.toBe('none')
  expect(grabber.width).toBeGreaterThanOrEqual(56)
  await p.locator('.mobile-settings-row', { hasText: 'General' }).click()
  await p.getByRole('radio', { name: 'Light' }).click()
  await expect(p.locator('html')).toHaveAttribute('data-theme-mode', 'light')
  await expect(p.locator('html')).toHaveAttribute('data-theme', 'light')
  await p.locator('.sheet-head button[aria-label="Back"]').click()

  await p.locator('.mobile-profile-card').click()
  const surname = p.getByRole('textbox', { name: 'Surname' })
  await expect(surname).toBeVisible()
  const surnameBox = (await surname.boundingBox())!
  // Surname stacks full-width on narrow screens so placeholder is never clipped
  expect(surnameBox.width).toBeGreaterThanOrEqual(168)
  await expect(p.getByRole('switch', { name: 'Remember me on this device' })).toHaveCount(0)

  // Swiping right on mobile Settings subpage pops back to Settings overview instead of closing dialog
  await p.evaluate(() => {
    const dlg = document.querySelector('dialog[open]')!
    const sheet = dlg.querySelector('.sheet:not([inert])')!
    const mk = (x: number, y: number) =>
      new Touch({ identifier: 1, target: sheet, clientX: x, clientY: y, pageX: x, pageY: y })
    sheet.dispatchEvent(
      new TouchEvent('touchstart', {
        touches: [mk(18, 300)],
        changedTouches: [mk(18, 300)],
        bubbles: true,
        cancelable: true,
      }),
    )
    sheet.dispatchEvent(
      new TouchEvent('touchmove', {
        touches: [mk(160, 304)],
        changedTouches: [mk(160, 304)],
        bubbles: true,
        cancelable: true,
      }),
    )
    sheet.dispatchEvent(
      new TouchEvent('touchend', {
        touches: [],
        changedTouches: [mk(160, 304)],
        bubbles: true,
        cancelable: true,
      }),
    )
  })
  await expect(p.locator('.mobile-profile-card')).toBeVisible()
  await expect(p.locator('dialog[open]')).toHaveCount(1)

  // Reloading preserves the explicitly chosen Light theme on mobile
  await p.reload()
  await expect(p.locator('html')).toHaveAttribute('data-theme-mode', 'light')
  await expect(p.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('People panel can dial another person by 6-digit code into the active call and join via invite URL', async ({
  browser,
}) => {
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()
  if (browser.browserType().name() === 'chromium') {
    await ctxA.grantPermissions(['camera', 'microphone', 'clipboard-read', 'clipboard-write'])
  }
  const pageA = await ctxA.newPage()
  const pageB = await ctxB.newPage()
  try {
    await setup(pageA)
    await setup(pageB)
    await pageA.setViewportSize({ width: 1280, height: 820 })
    await pageB.setViewportSize({ width: 1280, height: 820 })
    await pageA.goto('/?view=meetings')
    await pageB.goto('/?view=meetings')
    await pageA.locator('.home-empty').waitFor()
    await pageB.locator('.home-empty').waitFor()
    if (await button(pageA, 'Not now').isVisible()) await button(pageA, 'Not now').click()
    if (await button(pageB, 'Not now').isVisible()) await button(pageB, 'Not now').click()

    await setProfile(pageA, 'Alex', '')
    await enableSignaling(pageA)
    await setProfile(pageB, 'Sam', '')
    await enableSignaling(pageB)

    // B opens Calls so B has an active 6-digit code ready to receive a call
    await button(pageB, 'Calls').click()
    const codeBEl = pageB.locator('.call-shortcuts b').first()
    await expect(codeBEl).toHaveText(/^\d{6}$/)
    const codeB = await codeBEl.innerText()

    // A starts a room call via Calls -> Share link -> Enter
    await button(pageA, 'Calls').click()
    await button(pageA, 'Share link').click()
    await pageA.getByRole('button', { name: 'Enter', exact: true }).click()
    await expect(pageA.locator('.call-dock')).toBeVisible()

    // Verify Meeting details button is a true 40x40 circle when selected
    await button(pageA, 'Meeting details').click()
    const detailsBox = (await button(pageA, 'Meeting details').boundingBox())!
    expect(Math.round(detailsBox.width)).toBe(40)
    expect(Math.round(detailsBox.height)).toBe(40)
    await button(pageA, 'Meeting details').click()

    // Verify Stickers tray collapses smoothly (grid stays mounted & fading while collapsing, then unmounts)
    await button(pageA, 'Send a reaction').click()
    await pageA.waitForTimeout(320)
    const toggleBtn = pageA.locator('.call-dock.morphed .reaction-toggle')
    await toggleBtn.click()
    await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true')
    await expect(pageA.locator('.call-dock.morphed .reaction-grid button')).toHaveCount(63)
    await pageA.waitForTimeout(320)
    await toggleBtn.click()
    await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false')
    await expect(
      pageA.locator('.call-dock.morphed .reaction-picker.collapsing .reaction-all'),
    ).toHaveCount(1)
    await expect(pageA.locator('.call-dock.morphed .reaction-all')).toHaveCount(0)
    await button(pageA, 'Send a reaction').click()

    // A opens People panel and dials B by 6-digit code directly into A's room
    await button(pageA, 'People').click()
    const dialInputA = pageA.locator('.meeting-panel .panel-dial input')
    await expect(dialInputA).toBeVisible()
    await dialInputA.fill(codeB)
    await pageA.locator('.meeting-panel .panel-dial-go').click()
    await expect(pageA.locator('.meeting-panel .panel-dial-status')).toContainText('Ringing')

    // B receives incoming call and answers -> joins A's live call
    await expect(pageB.locator('.phone-state')).toHaveText('Incoming call')
    await button(pageB, 'Answer').click()
    await expect(pageA.locator('.meeting-panel h3').first()).toHaveText('Contributors (2)')
    await expect(pageA.locator('.tile:not(.local)')).toHaveCount(1)

    // Now test joining another room URL from People panel
    await button(pageB, 'End call').click()
    await button(pageB, 'Share link').click()
    await pageB.getByRole('button', { name: 'Enter', exact: true }).click()
    await expect(pageB.locator('.call-dock')).toBeVisible()
    await button(pageB, 'Meeting details').click()
    const roomBLink = await pageB.locator('.meeting-panel input.joining-info').inputValue()
    expect(roomBLink).toMatch(/#/)

    // A pastes B's meeting URL in People panel and switches straight into B's room
    await dialInputA.fill(roomBLink)
    await expect(pageA.locator('.meeting-panel .panel-dial-go')).toContainText('Join')
    await pageA.locator('.meeting-panel .panel-dial-go').click()
    await expect(pageB.locator('.tile:not(.local)')).toHaveCount(1)
    await expect(pageA.locator('.tile:not(.local)')).toHaveCount(1)

    await button(pageA, 'End call').click()
    await button(pageB, 'End call').click()
  } finally {
    await ctxA.close()
    await ctxB.close()
  }
})

test('mobile call dock Chat, full-height Chat sheet, bubble contrast, Phone avatar & buttons, and PreviewDock animated error', async ({
  page: p,
}) => {
  await setup(p)
  await p.setViewportSize({ width: 390, height: 844 })
  await p.goto('/?view=meetings')
  await p.locator('.home-empty').waitFor()
  if (await button(p, 'Not now').isVisible()) await button(p, 'Not now').click()

  await button(p, 'Settings').click()
  await p.locator('.mobile-profile-card').click()
  await p.getByLabel('Display name', { exact: true }).fill('Dennis Jordan')
  await p.locator('.sheet-head button[aria-label="Back"]').click()
  await p.locator('.mobile-settings-row', { hasText: 'General' }).click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Close').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)

  // Calls dock: invalid input expands animated error wrapper and typing clears it smoothly
  await button(p, 'Calls').click()
  const codeEl = p.locator('.call-shortcuts b').first()
  await expect(codeEl).toHaveText(/^\d{6}$/)

  // Mobile Calls preview centers the larger Ripple logo above the PFP, name pill below it, and hides top-right Theme/Profile
  await expect(p.locator('.home-actions')).toBeHidden()
  const brandBox = (await p.locator('.home-brand').boundingBox())!
  const pfpBox = (await p.locator('.tile.local .avatar').boundingBox())!
  const nameTagBox = (await p.locator('.tile.local .tag').boundingBox())!
  expect(brandBox.y + brandBox.height).toBeLessThan(pfpBox.y)
  expect(nameTagBox.y).toBeGreaterThan(pfpBox.y + pfpBox.height)
  expect(brandBox.height).toBeGreaterThanOrEqual(40)
  const midX = (b: { x: number; width: number }) => b.x + b.width / 2
  expect(Math.abs(midX(brandBox) - midX(pfpBox))).toBeLessThanOrEqual(2)
  expect(Math.abs(midX(nameTagBox) - midX(pfpBox))).toBeLessThanOrEqual(2)

  const ownCode = await codeEl.innerText()
  const dialInput = p.getByLabel('Six-digit code or invite link')
  await dialInput.fill('invalid-link-value')
  await dialInput.press('Enter')
  await expect(p.locator('.preview-dock .dock-connect-error-wrap.open')).toHaveCount(1)
  await dialInput.fill(ownCode)
  await expect(p.locator('.preview-dock .dock-connect-error-wrap.open')).toHaveCount(0)

  // Dial own code -> Phone screen displays large liquid-glass avatar (initials "DJ"), beat-reactive background,
  // aligned big circles, liquid-glass slider, and substantial bottom buttons
  await dialInput.press('Enter')
  const avatar = p.locator('.phone-screen .phone-avatar')
  await expect(avatar).toBeVisible()
  await expect(p.locator('.phone-screen .phone-wash.ring-beat')).toHaveCount(1)
  await expect(avatar.locator('.phone-avatar-initials')).toHaveText('DJ')
  const avatarBox = (await avatar.boundingBox())!
  expect(avatarBox.width).toBeGreaterThanOrEqual(148)
  const actionCircle = (await p.locator('.phone-actions button i').first().boundingBox())!
  expect(actionCircle.width).toBeGreaterThanOrEqual(64)
  const lastActionCircle = (await p.locator('.phone-actions button i').last().boundingBox())!
  const sliderBox = (await p.locator('.phone-screen .answer-slider').boundingBox())!
  expect(Math.abs(actionCircle.x - sliderBox.x)).toBeLessThanOrEqual(1)
  expect(
    Math.abs(lastActionCircle.x + lastActionCircle.width - (sliderBox.x + sliderBox.width)),
  ).toBeLessThanOrEqual(1)
  const declineBtn = (await p.locator('.phone-screen .decline-phone').boundingBox())!
  expect(declineBtn.height).toBeGreaterThanOrEqual(54)

  // Dial screen exposes Front/Back lens switcher defaulting to Front, and avatar never presses against it even at 390x660
  const lensSwitch = p.locator('.phone-screen .phone-lens-switch')
  await expect(lensSwitch).toBeVisible()
  await expect(lensSwitch.locator('button', { hasText: 'Front' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await lensSwitch.locator('button', { hasText: 'Back' }).click()
  await expect(lensSwitch.locator('button', { hasText: 'Back' })).toHaveAttribute('aria-pressed', 'true')
  await lensSwitch.locator('button', { hasText: 'Front' }).click()
  await expect(lensSwitch.locator('button', { hasText: 'Front' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await p.setViewportSize({ width: 390, height: 660 })
  const safariLensBox = (await lensSwitch.boundingBox())!
  const safariAvatarBox = (await avatar.boundingBox())!
  expect(safariAvatarBox.y - (safariLensBox.y + safariLensBox.height)).toBeGreaterThanOrEqual(12)
  await p.setViewportSize({ width: 390, height: 844 })

  // Answer -> mobile call keeps navbar clean (no flip or sparkle in navbar), puts Effects on local tile, and centers the two tiles vertically
  await button(p, 'Answer').click()
  await expect(p.locator('.stage .controls .chat-open')).toBeVisible()
  await expect(p.locator('.stage .controls .flip-button')).toHaveCount(0)
  await expect(p.locator('.stage .controls button[aria-label="Background"]')).toHaveCount(0)
  await expect(p.locator('.tile.local .tile-effects')).toBeVisible()
  await expect(p.locator('header .tools .chat-open')).toHaveCount(0)
  await expect(p.locator('.board .tile')).toHaveCount(2)
  const headerBox = (await p.locator('.shell.compact-call > header').boundingBox())!
  const boardBox = (await p.locator('.shell.compact-call .board').boundingBox())!
  const controlsBox = (await p.locator('.shell.compact-call .stage .controls').boundingBox())!
  const topGap = boardBox.y - (headerBox.y + headerBox.height)
  const bottomGap = controlsBox.y - (boardBox.y + boardBox.height)
  expect(Math.abs(topGap - bottomGap)).toBeLessThanOrEqual(1)

  // Open Chat -> full-height mobile sheet, 2-row composer, dark text on sent green bubble
  await p.locator('.stage .controls .chat-open').click()
  const chatDlg = p.locator('dialog.chat-sheet[open]')
  await expect(chatDlg).toBeVisible()
  const dlgBox = (await chatDlg.boundingBox())!
  expect(dlgBox.height).toBeGreaterThan(760)
  const msgInput = p.getByLabel('Message', { exact: true })
  await msgInput.fill('Hello mobile')
  await msgInput.press('Enter')
  const sentColor = await p
    .locator('.message.mine .bubble .chat-para')
    .last()
    .evaluate((el) => getComputedStyle(el).color)
  expect(sentColor).toBe('rgb(6, 46, 29)')
})

test('Call or join caps digits at 6 while keeping URLs working, and dialing from a test call stays alive on offline codes or connects when answered', async ({
  browser,
}) => {
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()
  if (browser.browserType().name() === 'chromium') {
    await ctxA.grantPermissions(['camera', 'microphone', 'clipboard-read', 'clipboard-write'])
  }
  const pageA = await ctxA.newPage()
  const pageB = await ctxB.newPage()
  try {
    await setup(pageA)
    await setup(pageB)
    await pageA.setViewportSize({ width: 1280, height: 820 })
    await pageB.setViewportSize({ width: 1280, height: 820 })
    await pageA.goto('/?view=meetings')
    await pageB.goto('/?view=meetings')
    await pageA.locator('.home-empty').waitFor()
    await pageB.locator('.home-empty').waitFor()
    if (await button(pageA, 'Not now').isVisible()) await button(pageA, 'Not now').click()
    if (await button(pageB, 'Not now').isVisible()) await button(pageB, 'Not now').click()
    await setProfile(pageA, 'River', '')
    await enableSignaling(pageA)
    await setProfile(pageB, 'Sam', '')
    await enableSignaling(pageB)
    await button(pageA, 'Calls').click()
    await button(pageB, 'Calls').click()

    const codeAEl = pageA.locator('.call-shortcuts b').first()
    const codeBEl = pageB.locator('.call-shortcuts b').first()
    await expect(codeAEl).toHaveText(/^\d{6}$/)
    await expect(codeBEl).toHaveText(/^\d{6}$/)
    const codeA = await codeAEl.innerText()
    const codeB = await codeBEl.innerText()

    // Preview dock: cannot enter more than 6 digits, URLs still work
    const previewInput = pageA.getByLabel('Six-digit code or invite link')
    const previewDialBtn = pageA.locator('.preview-dock .dock-dial')
    if (browser.browserType().name() === 'chromium') {
      await pageA.evaluate(async () => {
        await navigator.clipboard.writeText('hello world')
        window.dispatchEvent(new Event('focus'))
      })
    }
    await expect(previewDialBtn).toBeDisabled()
    // Copying a valid 6-digit code to clipboard turns the Dial button green and pressing it dials
    await button(pageA, 'Copy your code').click()
    await expect(previewDialBtn).toBeEnabled()
    await expect(previewDialBtn).toHaveClass(/from-clipboard/)
    await expect(previewDialBtn).toHaveAttribute(
      'title',
      `Dial ${codeA.slice(0, 3)} ${codeA.slice(3)} from clipboard`,
    )
    await previewDialBtn.click()
    await expect(pageA.locator('.phone-screen')).toBeVisible()
    await button(pageA, 'Decline').click()
    await previewInput.fill('')

    await previewInput.click()
    await previewInput.pressSequentially('123456789')
    await expect(previewInput).toHaveValue('123456')
    await expect(previewDialBtn).toHaveText('Dial')
    const sampleUrl = 'https://example.com/#AAAAAAAAAAAAAAAAAAAAAQ'
    await previewInput.fill(sampleUrl)
    await expect(previewInput).toHaveValue(sampleUrl)
    await expect(previewDialBtn).toHaveText('Join')

    // Start self test call on A
    await previewInput.fill(codeA)
    await previewInput.press('Enter')
    await button(pageA, 'Answer').click()
    await expect(pageA.locator('.call-dock')).toBeVisible()

    // Open Meeting details ("Only you can see this call.")
    await button(pageA, 'Meeting details').click()
    const panel = pageA.locator('aside.meeting-panel.rail-left')
    await expect(panel).toBeVisible()
    await expect(panel).toContainText('Only you can see this call.')

    const panelInput = panel.getByLabel('Six-digit code or invite link')
    // Typing more than 6 digits is clamped at 6 and stays in Dial mode
    await panelInput.click()
    await panelInput.pressSequentially('123456789')
    await expect(panelInput).toHaveValue('123456')
    await expect(panel.locator('.panel-dial-go')).toHaveText('Dial')

    // URLs still work in the same field
    await panelInput.fill(sampleUrl)
    await expect(panelInput).toHaveValue(sampleUrl)
    await expect(panel.locator('.panel-dial-go')).toHaveText('Join')

    // Dialing a non-existent 6-digit code does NOT crash or exit the call
    const missingCode = ['123456', '654321', '111222'].find((c) => c !== codeA && c !== codeB)!
    await panelInput.fill(missingCode)
    await panel.locator('.panel-dial-go').click()
    await expect(panel.locator('.panel-dial-msg-wrap.open')).toHaveCount(1)
    await expect(panel.locator('.panel-dial-msg')).toHaveText('That code is offline or busy.')
    await expect(pageA.locator('.call-dock')).toBeVisible()
    await expect(panel).toBeVisible()

    // Dialing an online peer from the test call rings them with live status + elapsed timer, and connects when answered
    await panelInput.fill(codeB)
    await expect(panel.locator('.panel-dial-msg-wrap.open')).toHaveCount(0)
    await panel.locator('.panel-dial-go').click()
    const dialStatus = panel.locator('.panel-dial-status')
    await expect(dialStatus).toHaveClass(/is-ringing/)
    await expect(dialStatus.locator('.panel-dial-title')).toHaveText(
      `Ringing ${codeB.slice(0, 3)} ${codeB.slice(3)}`,
    )
    await expect(dialStatus.locator('.panel-dial-sub')).toHaveText('Waiting for answer')
    await expect(dialStatus.locator('.panel-dial-time')).toHaveText(/^0:0[0-9]$/)
    await expect(dialStatus.locator('.panel-dial-time')).toHaveText(/^0:0[1-9]$/, { timeout: 3000 })
    await expect(pageB.locator('.phone-screen')).toBeVisible()
    await button(pageB, 'Answer').click()
    await expect(pageA.locator('.tile:not(.local):not(.pop-leave-active)')).toHaveCount(1)
    await button(pageA, 'People').click()
    await expect(pageA.locator('.meeting-panel h3').first()).toHaveText('Contributors (2)')
    await button(pageA, 'Meeting details').click()
    await expect(pageA.locator('aside.meeting-panel.rail-left .joining-info')).toBeVisible()
  } finally {
    await ctxA.close()
    await ctxB.close()
  }
})
