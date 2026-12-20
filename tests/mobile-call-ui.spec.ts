import { test, setup, expect, button } from './fixtures'

test.use({
  launchOptions: {
    args: [
      '--mute-audio',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
    ],
  },
})

test('legacy /meetings and /contacts routes normalize to /calls with no Meetings or Contacts UI', async ({
  page,
}) => {
  await setup(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/meetings')
  await expect(page).toHaveURL(/\/calls/)
  await expect(page.locator('.home-tabs button', { hasText: 'Meetings' })).toHaveCount(0)
  await expect(page.locator('.home-tabs button', { hasText: 'Contacts' })).toHaveCount(0)

  await page.goto('/contacts')
  await expect(page).toHaveURL(/\/calls/)
  await expect(page.locator('.home-tabs button', { hasText: 'Meetings' })).toHaveCount(0)
  await expect(page.locator('.home-tabs button', { hasText: 'Contacts' })).toHaveCount(0)
})

test('mobile defaults to dark theme, keeps dial button grey until valid code/URL, clears incoming camera green top bar, and runs right rail + gap-only PiP tuck + tap-to-hide smoothly', async ({
  page,
}) => {
  await setup(page)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/calls')
  await expect(page.locator('.preview-dock')).toBeVisible()

  // Default theme must be dark mode even on phone with system light mode
  const themeInit = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    mode: document.documentElement.dataset.themeMode,
  }))
  expect(themeInit).toEqual({ theme: 'dark', mode: 'dark' })

  // Opening PreviewDock More tray keeps avatar, name tag, and centered Ripple hero steady (no vanishing or top-left capsule)
  const beforeMore = await page.evaluate(() => {
    const brand = document.querySelector<HTMLElement>('.home-brand')!.getBoundingClientRect()
    const avatar = document
      .querySelector<HTMLElement>('.tile.local .avatar-popover')!
      .getBoundingClientRect()
    return {
      brandTop: Math.round(brand.top),
      brandLeft: Math.round(brand.left),
      avatarTop: Math.round(avatar.top),
    }
  })
  await page.locator('.preview-dock .dock-more').click()
  await expect(page.locator('.preview-dock .dock-more-menu')).toBeVisible()
  await page.waitForTimeout(260)
  const duringMore = await page.evaluate(() => {
    const brand = document.querySelector<HTMLElement>('.home-brand')!
    const avatar = document.querySelector<HTMLElement>('.tile.local .avatar-popover')!
    const tag = document.querySelector<HTMLElement>('.tile.local .tag')!
    return {
      brandTop: Math.round(brand.getBoundingClientRect().top),
      brandLeft: Math.round(brand.getBoundingClientRect().left),
      brandBg: getComputedStyle(brand).backgroundColor,
      avatarOpacity: getComputedStyle(avatar).opacity,
      tagOpacity: getComputedStyle(tag).opacity,
    }
  })
  expect(duringMore.brandTop).toBe(beforeMore.brandTop)
  expect(duringMore.brandLeft).toBe(beforeMore.brandLeft)
  expect(duringMore.brandBg).toBe('rgba(0, 0, 0, 0)')
  expect(duringMore.avatarOpacity).toBe('1')
  expect(duringMore.tagOpacity).toBe('1')
  await page.screenshot({ path: 'test-results/verify-mobile-preview-more.png' })
  await page.locator('.preview-dock .dock-more').click()

  // Enable self-hosted signaling via PreviewDock -> "Get dial code" -> "Enable signaling"
  await page.locator('.preview-dock button[aria-label="Get dial code"]').click()
  await button(page, 'Enable signaling').click()

  // Read our 6-digit Ripple code from the dock button
  const codeBtn = page.locator('.preview-dock button[aria-label="Copy your code"]')
  await expect(codeBtn).toContainText(/\d{6}/)
  const digits = (await codeBtn.innerText()).replace(/\D/g, '')
  expect(digits).toHaveLength(6)

  // Verify call button stays disabled (grey) when empty, invalid text, or incomplete code
  const dialInput = page.getByLabel('Six-digit code or invite link')
  const dialBtn = page.locator('.preview-dock .dock-dial')
  await expect(dialBtn).toBeDisabled()
  await dialInput.fill('hello')
  await expect(dialBtn).toBeDisabled()
  await dialInput.fill('123')
  await expect(dialBtn).toBeDisabled()
  await dialInput.fill('https://ripple.example/#abc')
  await expect(dialBtn).toBeEnabled()
  await dialInput.fill('')
  await expect(dialBtn).toBeDisabled()

  // Turn camera ON in preview so the incoming call opens with live camera
  await page.locator('.preview-dock button[aria-label="Start video"]').click()

  // 1) Dial own code -> dial button becomes enabled (green) and opens Incoming camera call
  await dialInput.fill(digits)
  await expect(dialBtn).toBeEnabled()
  await dialInput.press('Enter')

  const phoneScreen = page.locator('.phone-screen')
  await expect(phoneScreen).toBeVisible()
  await expect(page.locator('.telephone .local.live')).toBeVisible()

  const incomingTheme = await page.evaluate(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    return {
      screen: document.documentElement.dataset.screen,
      themeColor: meta?.content,
      htmlBg: getComputedStyle(document.documentElement).backgroundColor,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      washCount: document.querySelectorAll('.phone-wash').length,
    }
  })
  expect(incomingTheme.screen).toBe('call')
  expect(incomingTheme.themeColor).toBe('#000000')
  expect(incomingTheme.htmlBg).toBe('rgb(0, 0, 0)')
  expect(incomingTheme.bodyBg).toBe('rgb(0, 0, 0)')
  expect(incomingTheme.washCount).toBe(0)

  await page.screenshot({ path: 'test-results/verify-incoming-camera.png' })

  // Toggle camera OFF on incoming screen -> green phone theme restores cleanly
  await page.locator('.phone-screen .phone-split-main[aria-label="Stop video"]').click()
  await expect
    .poll(() =>
      page.evaluate(() => ({
        screen: document.documentElement.dataset.screen,
        washCount: document.querySelectorAll('.phone-wash').length,
      })),
    )
    .toEqual({ screen: 'phone', washCount: 1 })

  // Turn camera back ON and answer the Test call -> live remote video + floating PiP!
  await page.locator('.phone-screen .phone-split-main[aria-label="Start video"]').click()
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.screen)).toBe('call')
  await page.locator('.answer-slider').click()
  await expect(page.locator('.shell.compact-call')).toBeVisible()
  await expect(page.locator('.tile.floating')).toBeVisible({ timeout: 15000 })
  await page.waitForTimeout(450)

  // 2) Verify right-side rail (top tools pill + bottom vertical dock) & full vertical board height
  const layoutMetrics = await page.evaluate(() => {
    const board = document.querySelector<HTMLElement>('.board')!.getBoundingClientRect()
    const rail = document.querySelector<HTMLElement>('.compact-side-rail')!
    const railRect = rail.getBoundingClientRect()
    const topTools = rail.querySelector<HTMLElement>('.compact-top-tools')!
    const topToolsRect = topTools.getBoundingClientRect()
    const controls = rail.querySelector<HTMLElement>('.controls')!
    const ctrlRect = controls.getBoundingClientRect()
    const ctrlStyle = getComputedStyle(controls)
    const pip = document.querySelector<HTMLElement>('.tile.floating')!
    const pipRect = pip.getBoundingClientRect()
    const pipStyle = getComputedStyle(pip)
    const buttons = Array.from(rail.querySelectorAll<HTMLElement>('button')).map((b) => {
      const r = b.getBoundingClientRect()
      return {
        label: b.getAttribute('aria-label'),
        w: Math.round(r.width),
        h: Math.round(r.height),
      }
    })
    const visibleTinyPipIcons = Array.from(
      pip.querySelectorAll<HTMLElement>('.tile-pill, .tile-tuck, .view-handle > .icon'),
    ).filter((el) => getComputedStyle(el).display !== 'none').length
    return {
      headerCount: document.querySelectorAll('.shell > header').length,
      board: {
        left: Math.round(board.left),
        top: Math.round(board.top),
        right: Math.round(board.right),
        bottom: Math.round(board.bottom),
        width: Math.round(board.width),
        height: Math.round(board.height),
      },
      rail: {
        left: Math.round(railRect.left),
        top: Math.round(railRect.top),
        bottom: Math.round(railRect.bottom),
        width: Math.round(railRect.width),
      },
      topTools: {
        top: Math.round(topToolsRect.top),
        bottom: Math.round(topToolsRect.bottom),
        width: Math.round(topToolsRect.width),
        flexDirection: getComputedStyle(topTools).flexDirection,
      },
      controls: {
        left: Math.round(ctrlRect.left),
        top: Math.round(ctrlRect.top),
        right: Math.round(ctrlRect.right),
        bottom: Math.round(ctrlRect.bottom),
        width: Math.round(ctrlRect.width),
        height: Math.round(ctrlRect.height),
        flexDirection: ctrlStyle.flexDirection,
      },
      pip: {
        left: Math.round(pipRect.left),
        top: Math.round(pipRect.top),
        right: Math.round(pipRect.right),
        bottom: Math.round(pipRect.bottom),
        transitionProperty: pipStyle.transitionProperty,
      },
      buttons,
      visibleTinyPipIcons,
    }
  })

  expect(layoutMetrics.headerCount).toBe(0)
  expect(layoutMetrics.topTools.flexDirection).toBe('column')
  expect(layoutMetrics.controls.flexDirection).toBe('column')
  expect(layoutMetrics.rail.left).toBeGreaterThanOrEqual(layoutMetrics.board.right)
  expect(Math.abs(layoutMetrics.topTools.top - layoutMetrics.board.top)).toBeLessThanOrEqual(2)
  expect(Math.abs(layoutMetrics.controls.bottom - layoutMetrics.board.bottom)).toBeLessThanOrEqual(2)
  expect(layoutMetrics.topTools.bottom).toBeLessThan(layoutMetrics.controls.top)
  expect(layoutMetrics.board.height).toBeGreaterThan(740)
  expect(layoutMetrics.pip.left).toBeGreaterThanOrEqual(layoutMetrics.board.left)
  expect(layoutMetrics.pip.right).toBeLessThanOrEqual(layoutMetrics.board.right)
  expect(layoutMetrics.pip.top).toBeGreaterThanOrEqual(layoutMetrics.board.top)
  expect(layoutMetrics.pip.bottom).toBeLessThanOrEqual(layoutMetrics.board.bottom)
  expect(layoutMetrics.pip.transitionProperty).not.toContain('left')
  expect(layoutMetrics.pip.transitionProperty).not.toContain('top')
  expect(layoutMetrics.visibleTinyPipIcons).toBe(0)
  for (const b of layoutMetrics.buttons) {
    expect(b.w, `width of ${b.label}`).toBeGreaterThanOrEqual(44)
    if (b.label?.includes('options') && b.label !== 'Call options') {
      expect(b.h, `height of ${b.label}`).toBeGreaterThanOrEqual(26)
    } else {
      expect(b.h, `height of ${b.label}`).toBeGreaterThanOrEqual(44)
    }
  }

  await page.screenshot({ path: 'test-results/verify-mobile-vertical-dock.png' })

  // 3) Drag PiP to upper-left -> zero snap-back, and pushing past LEFT edge must NOT tuck left
  const startBox = await page.locator('.tile.floating').boundingBox()
  expect(startBox).toBeTruthy()
  await page.mouse.move(startBox!.x + startBox!.width / 2, startBox!.y + startBox!.height / 2)
  await page.mouse.down()
  await page.mouse.move(-60, layoutMetrics.board.top + 80, { steps: 10 })
  await page.mouse.up()

  const rightAfterLeftDrag = await page.locator('.tile.floating').boundingBox()
  expect(rightAfterLeftDrag!.x).toBeLessThan(startBox!.x - 30)
  await page.waitForTimeout(350)
  await expect(page.locator('.tile.floating.tucked')).toHaveCount(0)
  const afterLeftSettle = await page.locator('.tile.floating').boundingBox()
  expect(afterLeftSettle!.x).toBeGreaterThanOrEqual(layoutMetrics.board.left)

  // 4) Drag PiP past RIGHT edge -> tucks ONLY into the right-side gap between top tools and bottom dock!
  await page.mouse.move(
    afterLeftSettle!.x + afterLeftSettle!.width / 2,
    afterLeftSettle!.y + afterLeftSettle!.height / 2,
  )
  await page.mouse.down()
  await page.mouse.move(385, layoutMetrics.board.top + 20, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(400)

  await expect(page.locator('.tile.floating.tucked')).toBeVisible()
  const tuckedMetrics = await page.evaluate(() => {
    const pip = document.querySelector<HTMLElement>('.tile.floating.tucked')!.getBoundingClientRect()
    const topTools = document.querySelector<HTMLElement>('.compact-top-tools')!.getBoundingClientRect()
    const controls = document
      .querySelector<HTMLElement>('.compact-side-rail .controls')!
      .getBoundingClientRect()
    const tab = document.querySelector<HTMLElement>('.pip-edge-tab')!
    const icon = tab.querySelector<HTMLElement>('.icon')!
    const iconStyle = getComputedStyle(icon)
    return {
      pipTop: Math.round(pip.top),
      pipBottom: Math.round(pip.bottom),
      pipLeft: Math.round(pip.left),
      topToolsBottom: Math.round(topTools.bottom),
      controlsTop: Math.round(controls.top),
      iconBg: iconStyle.backgroundColor,
      iconShadow: iconStyle.boxShadow,
      iconWidth: Math.round(icon.getBoundingClientRect().width),
    }
  })
  // Strictly inside the vertical gap between Settings (topTools.bottom) and Sparkles/Resize (controls.top)!
  expect(tuckedMetrics.pipTop).toBeGreaterThanOrEqual(tuckedMetrics.topToolsBottom)
  expect(tuckedMetrics.pipBottom).toBeLessThanOrEqual(tuckedMetrics.controlsTop)
  expect(tuckedMetrics.pipLeft).toBeGreaterThan(340)
  // Clean tucked edge tab (NO nested circle!)
  expect(tuckedMetrics.iconBg).toBe('rgba(0, 0, 0, 0)')
  expect(tuckedMetrics.iconShadow).toBe('none')
  expect(tuckedMetrics.iconWidth).toBe(18)

  await page.screenshot({ path: 'test-results/verify-mobile-pip-tucked.png' })

  // 5) Restore PiP via dock button, then tap video canvas to hide vertical rail & expand canvas!
  await page.locator('.controls button[aria-label="Show self-view"]').click()
  await page.waitForTimeout(350)
  await expect(page.locator('.tile.floating.tucked')).toHaveCount(0)

  const boardBeforeHide = await page.locator('.board').boundingBox()
  // Tap center of remote video canvas
  await page.mouse.click(
    boardBeforeHide!.x + boardBeforeHide!.width / 2,
    boardBeforeHide!.y + boardBeforeHide!.height / 2,
  )
  await expect(page.locator('.stage.rail-hidden')).toBeVisible()
  await page.waitForTimeout(450)
  const boardExpanded = await page.locator('.board').boundingBox()
  expect(boardExpanded!.width).toBeGreaterThan(boardBeforeHide!.width + 55)
  await page.screenshot({ path: 'test-results/verify-mobile-rail-hidden.png' })

  // Tap video canvas again -> vertical rail slides back in and pushes canvas back!
  await page.mouse.click(
    boardExpanded!.x + boardExpanded!.width / 2,
    boardExpanded!.y + boardExpanded!.height / 2,
  )
  await expect(page.locator('.stage.rail-hidden')).toHaveCount(0)
  await page.waitForTimeout(450)
  const boardRestored = await page.locator('.board').boundingBox()
  expect(Math.abs(boardRestored!.width - boardBeforeHide!.width)).toBeLessThanOrEqual(2)

  // 6) Enlarge self-view via dock button & open Audio options popover cleanly inside screen
  const beforeLarge = await page.locator('.tile.floating').boundingBox()
  await page.locator('.controls button[aria-label="Enlarge self-view"]').click()
  await page.waitForTimeout(350)
  const afterLarge = await page.locator('.tile.floating').boundingBox()
  expect(afterLarge!.width).toBeGreaterThan(beforeLarge!.width + 20)
  expect(afterLarge!.x + afterLarge!.width).toBeLessThanOrEqual(layoutMetrics.board.right + 1)

  await page.locator('.controls .split-chevron[aria-label="Audio options"]').click()
  const audioDialog = page.locator('dialog.audio-popover')
  await expect(audioDialog).toBeVisible()
  await page.waitForTimeout(300)
  const popRect = await audioDialog.boundingBox()
  expect(popRect!.x).toBeGreaterThanOrEqual(8)
  expect(popRect!.x + popRect!.width).toBeLessThanOrEqual(390 - 8)
  await page.screenshot({ path: 'test-results/verify-mobile-audio-menu.png' })

  // Close Audio options popover -> rail stays visible then auto-hides after ~4s
  await button(page, 'Done').click()
  await expect(audioDialog).toBeHidden()
  await expect(page.locator('.stage.rail-hidden')).toHaveCount(0)
  await expect(page.locator('.stage.rail-hidden')).toBeVisible({ timeout: 6000 })

  // Tap screen to bring vertical rail back, then open Call options -> People / Meeting details and dial own code AGAIN to add a 2nd peer!
  const expandedBox = await page.locator('.board').boundingBox()
  await page.mouse.click(
    expandedBox!.x + expandedBox!.width / 2,
    expandedBox!.y + expandedBox!.height / 2,
  )
  await expect(page.locator('.stage.rail-hidden')).toHaveCount(0)

  // Open Call options -> Meeting details / People and dial own 6-digit code to add another real participant
  await page.locator('.compact-top-tools button[aria-label="Call options"]').click()
  await page.locator('dialog button', { hasText: 'People' }).click()
  const panelDialInput = page.locator('dialog .panel-dial input')
  await expect(panelDialInput).toBeVisible()
  await panelDialInput.fill(digits)
  await page.locator('dialog .panel-dial-go').click()
  await expect(page.locator('.tile:not(.local)')).toHaveCount(2, { timeout: 10000 })
  // Verify NO "That's your own code." error
  await expect(page.locator('dialog .panel-dial-msg')).toHaveCount(0)
  // Close sheet -> verify auto-hide kicks in again after 4s!
  await button(page, 'Close').click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(page.locator('.stage.rail-hidden')).toBeVisible({ timeout: 6000 })
})

test('desktop conference top bar has no overlap, InviteCard uses Liquid Glass, and 6-person mobile grid keeps stable columns when rail toggles', async ({
  page,
}) => {
  await setup(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/calls')
  await expect(page.locator('.preview-dock')).toBeVisible()

  // Verify desktop Home sidebar menu has equal 16px gap to the canvas and .brand-home is Install Ripple when installable
  const homeLayout = await page.evaluate(() => {
    const brand = document.querySelector<HTMLElement>('.brand-home')!
    const navBtn = document.querySelector<HTMLElement>('.home-tabs > button')!.getBoundingClientRect()
    const board = document
      .querySelector<HTMLElement>('.shell.workspace.with-preview .board')!
      .getBoundingClientRect()
    return {
      brandTag: brand.tagName,
      brandInstall: brand.classList.contains('is-install'),
      brandPointer: getComputedStyle(brand).pointerEvents,
      gapMenuToBoard: Math.round(board.left - navBtn.right),
      gapBoardToRight: Math.round(window.innerWidth - board.right),
    }
  })
  expect(homeLayout.brandTag).toBe('BUTTON')
  expect(homeLayout.brandInstall).toBe(true)
  expect(homeLayout.brandPointer).toBe('auto')
  expect(homeLayout.gapMenuToBoard).toBe(homeLayout.gapBoardToRight)
  await page.screenshot({ path: 'test-results/verify-desktop-home-sidebar.png' })

  // Enable signaling and open a real room via Share link -> Enter so InviteCard + conference top bar show
  await page.locator('.preview-dock button[aria-label="Get dial code"]').click()
  await button(page, 'Enable signaling').click()
  await expect(page.locator('.preview-dock button[aria-label="Copy your code"]')).toContainText(/\d{6}/)
  const digits = (
    await page.locator('.preview-dock button[aria-label="Copy your code"]').innerText()
  ).replace(/\D/g, '')
  await page.locator('.preview-dock button[aria-label="Share link"]').click()
  await page.locator('.preview-dock button', { hasText: 'Enter' }).click()
  await expect(page.locator('.shell.conference')).toBeVisible()
  await expect(page.locator('.meeting-invite')).toBeVisible()

  // Verify equal visual spacing in top-left bar, and InviteCard floats over canvas
  // until Meeting details opens and pushes BOTH the canvas and InviteCard right!
  await page.waitForTimeout(380)
  const topBar = await page.evaluate(() => {
    const infoIcon = document
      .querySelector<HTMLElement>('.meeting-clock button[aria-label="Meeting details"] .icon')!
      .getBoundingClientRect()
    const codeStrong = document
      .querySelector<HTMLElement>('.meeting-clock .call-code strong')!
      .getBoundingClientRect()
    const shareIcon = document
      .querySelector<HTMLElement>('.meeting-clock .call-share .icon')!
      .getBoundingClientRect()
    const card = document.querySelector<HTMLElement>('.meeting-invite')!
    const cardRect = card.getBoundingClientRect()
    const mainRect = document
      .querySelector<HTMLElement>('.shell.conference main')!
      .getBoundingClientRect()
    return {
      gapInfoToCode: Math.round(codeStrong.left - infoIcon.right),
      gapCodeToShare: Math.round(shareIcon.left - codeStrong.right),
      cardLeft: Math.round(cardRect.left),
      cardBottom: Math.round(cardRect.bottom),
      mainLeft: Math.round(mainRect.left),
      mainBottom: Math.round(mainRect.bottom),
      cardRadius: getComputedStyle(card).borderRadius,
    }
  })
  expect(Math.abs(topBar.gapInfoToCode - topBar.gapCodeToShare)).toBeLessThanOrEqual(2)
  expect(topBar.cardRadius).toBe('24px')
  // InviteCard floats neatly inset inside the full video canvas (does NOT push main!)
  expect(topBar.mainLeft).toBe(16)
  expect(topBar.cardLeft).toBe(32)
  expect(topBar.cardBottom).toBeLessThan(topBar.mainBottom)
  await page.screenshot({ path: 'test-results/verify-desktop-invite-and-topbar.png' })

  // Opening Meeting details pushes BOTH the canvas AND InviteCard cleanly to the right (no overlap!)
  await page.locator('.meeting-clock button[aria-label="Meeting details"]').click()
  await expect(page.locator('.meeting-panel.rail-left')).toBeVisible()
  await page.waitForTimeout(360)
  const pushed = await page.evaluate(() => {
    const panel = document
      .querySelector<HTMLElement>('.meeting-panel.rail-left')!
      .getBoundingClientRect()
    const card = document.querySelector<HTMLElement>('.meeting-invite')!.getBoundingClientRect()
    return { panelRight: Math.round(panel.right), cardLeft: Math.round(card.left) }
  })
  expect(pushed.cardLeft).toBeGreaterThan(pushed.panelRight)
  await page.screenshot({ path: 'test-results/verify-desktop-invite-pushed.png' })
  await page.locator('.meeting-clock button[aria-label="Meeting details"]').click()

  // Switch to mobile viewport and add 5 self-peers (6 tiles total, camera off) to verify 2x3 never reflows to 1x6
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.shell.compact-call')).toBeVisible()
  await page.locator('.compact-top-tools button[aria-label="Call options"]').click()
  await page.locator('dialog button', { hasText: 'People' }).click()
  const input = page.locator('dialog .panel-dial input')
  await input.fill(digits)
  for (let i = 1; i <= 5; i++) {
    await page.locator('dialog .panel-dial-go').click()
    await expect(page.locator('.tile:not(.local)')).toHaveCount(i, { timeout: 10000 })
  }
  await button(page, 'Close').click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)

  // Verify NO phantom "Reconnecting to the call service" banner on loopback peers
  await expect(page.locator('.banner')).toHaveCount(0)

  // Verify every tile's Pin button matches its name pill height and top alignment!
  const pinMatch = await page.evaluate(() => {
    return Array.from(document.querySelectorAll<HTMLElement>('.board .tile')).map((tile) => {
      const tag = tile.querySelector<HTMLElement>('.tag')!.getBoundingClientRect()
      const pin = tile.querySelector<HTMLElement>('.pin')!.getBoundingClientRect()
      return {
        tagH: Math.round(tag.height),
        pinH: Math.round(pin.height),
        topDiff: Math.abs(Math.round(tag.top) - Math.round(pin.top)),
      }
    })
  })
  for (const row of pinMatch) {
    expect(Math.abs(row.pinH - row.tagH)).toBeLessThanOrEqual(1)
    expect(row.topDiff).toBeLessThanOrEqual(1)
  }

  // Compare gridTemplateColumns with rail visible vs rail hidden — must stay identical!
  const colsWithRail = await page.evaluate(
    () => getComputedStyle(document.querySelector('.board')!).gridTemplateColumns.split(' ').length,
  )
  await page.screenshot({ path: 'test-results/verify-mobile-6grid-rail-open.png' })

  const b = await page.locator('.board').boundingBox()
  await page.mouse.click(b!.x + b!.width / 2, b!.y + b!.height / 2)
  await expect(page.locator('.stage.rail-hidden')).toBeVisible()
  await page.waitForTimeout(420)

  const colsWithoutRail = await page.evaluate(
    () => getComputedStyle(document.querySelector('.board')!).gridTemplateColumns.split(' ').length,
  )
  expect(colsWithRail).toBe(colsWithoutRail)
  expect(colsWithRail).toBe(4) // 2 columns * 2 subtracks = 4 tracks (2x3 grid!)
  await page.screenshot({ path: 'test-results/verify-mobile-6grid-rail-hidden.png' })
})
