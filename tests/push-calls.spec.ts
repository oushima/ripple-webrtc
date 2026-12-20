import { test, expect, button, setup, connected, type Page } from './fixtures'

async function openGeneralSettings(p: Page) {
  const profileBtn = button(p, 'Profile and settings')
  const gearBtn = button(p, 'Settings')
  const moreBtn = p.locator('.preview-dock .dock-more')
  if (await profileBtn.isVisible()) {
    await profileBtn.click()
  } else if (await gearBtn.isVisible()) {
    await gearBtn.click()
  } else {
    await moreBtn.click()
    await p.locator('.dock-more-menu button', { hasText: 'Settings' }).click()
  }
  const mobileRow = p.locator('.mobile-settings-row[aria-label="General"]')
  const railRow = p.locator('.settings-rail-list button', { hasText: 'General' })
  if (await mobileRow.isVisible()) await mobileRow.click()
  else if (await railRow.isVisible()) await railRow.click()
}

async function enableSignaling(p: Page) {
  await openGeneralSettings(p)
  const toggle = p.getByRole('switch', { name: 'Self-hosted signaling' })
  if ((await toggle.getAttribute('aria-checked')) === 'false') await toggle.click()
  await button(p, 'Close').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
}

async function dismissAlertBanner(p: Page) {
  const notNow = button(p, 'Not now')
  if (await notNow.isVisible()) await notNow.click()
}

test('closed PWA receives incoming call on parked code, wakes via notification answer, and isolates sibling tabs', async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Service Worker PushManager test runs in Chromium')

  const calleeContext = await browser.newContext({
    permissions: ['notifications', 'camera', 'microphone'],
  })
  const callerContext = await browser.newContext({
    permissions: ['camera', 'microphone'],
  })

  await calleeContext.addInitScript(() => {
    const toBase64Url = (buf: ArrayBuffer) => {
      const bytes = new Uint8Array(buf)
      let bin = ''
      for (const b of bytes) bin += String.fromCharCode(b)
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    }
    let fakeSub: PushSubscription | null = null
    if (typeof PushManager !== 'undefined') {
      PushManager.prototype.getSubscription = async function () {
        return fakeSub
      }
      PushManager.prototype.subscribe = async function (opts?: PushSubscriptionOptionsInit) {
        const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
          'deriveBits',
        ])
        const rawPub = await crypto.subtle.exportKey('raw', pair.publicKey)
        const authBytes = crypto.getRandomValues(new Uint8Array(16))
        const p256dh = toBase64Url(rawPub)
        const auth = toBase64Url(authBytes.buffer)
        const endpoint = 'https://test-offline.push.apple.com/push/playwright-test'
        const appKey =
          opts?.applicationServerKey instanceof Uint8Array
            ? opts.applicationServerKey.buffer.slice(
                opts.applicationServerKey.byteOffset,
                opts.applicationServerKey.byteOffset + opts.applicationServerKey.byteLength,
              )
            : ((opts?.applicationServerKey as ArrayBuffer | null) ?? null)
        fakeSub = {
          endpoint,
          expirationTime: null,
          options: { userVisibleOnly: true, applicationServerKey: appKey },
          getKey: (name: PushEncryptionKeyName) =>
            name === 'p256dh' ? rawPub : name === 'auth' ? authBytes.buffer : null,
          toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh, auth } }),
          unsubscribe: async () => {
            fakeSub = null
            return true
          },
        } as unknown as PushSubscription
        return fakeSub
      }
    }
  })

  try {
    const callee = await calleeContext.newPage()
    await setup(callee)
    const sentPushMessages: unknown[] = []
    callee.on('websocket', (ws) => {
      ws.on('framesent', (frame) => {
        if (typeof frame.payload === 'string') {
          try {
            const parsed = JSON.parse(frame.payload)
            if (parsed?.type === 'push' && parsed?.push?.endpoint) sentPushMessages.push(parsed)
          } catch {
            /* Ignore non-JSON frames. */
          }
        }
      })
    })

    await callee.goto('/calls')
    await enableSignaling(callee)

    const ownCodeLocator = callee.locator('.preview-dock button[aria-label="Copy your code"]')
    await expect(ownCodeLocator).toContainText(/\d{6}/)
    const parkedCode = (await ownCodeLocator.innerText()).replace(/\D/g, '')

    // Wait for the Service Worker + PushSubscription handshake to be sent over the line socket.
    await expect.poll(() => sentPushMessages.length, { timeout: 8000 }).toBeGreaterThan(0)
    await expect
      .poll(() =>
        callee.evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration()
          return Boolean(reg?.active)
        }),
      )
      .toBe(true)

    // Sibling tab opened while primary tab is alive gets its own ephemeral code without kicking Tab 1.
    const sibling = await calleeContext.newPage()
    await setup(sibling)
    await sibling.goto('/calls')
    await enableSignaling(sibling)
    const siblingLocator = sibling.locator('.preview-dock button[aria-label="Copy your code"]')
    await expect(siblingLocator).toContainText(/\d{6}/)
    const siblingCode = (await siblingLocator.innerText()).replace(/\D/g, '')
    expect(siblingCode).not.toBe(parkedCode)
    await expect(ownCodeLocator).toContainText(parkedCode)
    await sibling.close()

    // Now completely close the callee app!
    await callee.close()

    // Caller dials the closed callee's 6-digit code -> line rings instead of returning offline/unavailable.
    const caller = await callerContext.newPage()
    await setup(caller)
    await caller.goto('/calls')
    await dismissAlertBanner(caller)
    await enableSignaling(caller)
    await expect(caller.locator('.preview-dock button[aria-label="Copy your code"]')).toContainText(
      /\d{6}/,
    )

    const dialInput = caller.getByLabel('Six-digit code or invite link')
    await dialInput.fill(parkedCode)
    await dialInput.press('Enter')
    await expect(caller.locator('.phone-screen')).toContainText(parkedCode)
    await expect(caller.getByText('That code is offline or busy.')).toHaveCount(0)

    // Simulate tapping "Answer" on the OS incoming-call push notification while app was closed.
    const woken = await calleeContext.newPage()
    await setup(woken)
    await woken.goto('/calls?ring=answer')

    // URL query param is stripped cleanly and both peers connect into a live P2P WebRTC session.
    await expect.poll(() => new URL(woken.url()).search).toBe('')
    await connected(caller, 1)
    await connected(woken, 1)
  } finally {
    await calleeContext.close()
    await callerContext.close()
  }
})

test('iOS Safari shows Add to Home Screen guidance while standalone iOS unlocks call notifications, install prompt, and ring wake lock', async ({
  browser,
}) => {
  const iphoneUA =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'

  // 1. iPhone Safari tab (not standalone) -> guides user to Add to Home Screen.
  const safariCtx = await browser.newContext({
    userAgent: iphoneUA,
    viewport: { width: 390, height: 844 },
  })
  try {
    const safariPage = await safariCtx.newPage()
    await setup(safariPage)
    await safariPage.goto('/meetings')
    await openGeneralSettings(safariPage)
    await expect(safariPage.getByText('Receive calls when closed')).toBeVisible()
    await expect(safariPage.getByText(/Add to Home Screen/)).toBeVisible()
  } finally {
    await safariCtx.close()
  }

  // 2. iPhone Home-Screen standalone Web App -> unlocks Call notifications switch!
  const standaloneCtx = await browser.newContext({
    userAgent: iphoneUA,
    viewport: { width: 390, height: 844 },
    permissions: ['notifications'],
  })
  await standaloneCtx.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: true })
  })
  try {
    const pwaPage = await standaloneCtx.newPage()
    await setup(pwaPage)
    await pwaPage.goto('/meetings')
    await openGeneralSettings(pwaPage)
    await expect(pwaPage.getByRole('switch', { name: 'Call notifications' })).toBeVisible()
  } finally {
    await standaloneCtx.close()
  }

  // 3. Android/Desktop beforeinstallprompt + Screen Wake Lock during ring.
  const desktopCtx = await browser.newContext({ permissions: ['camera', 'microphone'] })
  await desktopCtx.addInitScript(() => {
    ;(window as Window & { wakeEvents?: string[] }).wakeEvents = []
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async () => {
          ;(window as Window & { wakeEvents?: string[] }).wakeEvents!.push('acquired')
          return {
            released: false,
            async release() {
              this.released = true
              ;(window as Window & { wakeEvents?: string[] }).wakeEvents!.push('released')
            },
          }
        },
      },
    })
  })
  try {
    const page = await desktopCtx.newPage()
    await setup(page)
    await page.setViewportSize({ width: 1280, height: 820 })
    await page.goto('/calls')
    await dismissAlertBanner(page)
    await enableSignaling(page)

    // Both top-left brand ("Install Ripple") and top-right header pill ("Install app") appear before install
    const brandBtn = page.locator('.home-brand .brand-home')
    const headerInstall = page.locator('.home-actions button.home-install')
    await expect(brandBtn).toHaveClass(/is-install/)
    await expect(brandBtn).toHaveAttribute('aria-label', 'Install Ripple')
    await expect(headerInstall).toBeVisible()
    await expect(headerInstall).toHaveText('Install app')
    await brandBtn.click()
    await expect(page.locator('dialog[open]')).toContainText('Ripple Video Calls')
    await button(page, 'Done').click()
    await expect(page.locator('dialog[open]')).toHaveCount(0)

    // Once browser fires beforeinstallprompt, clicking Install app triggers native prompt and morphs brand back to "Ripple"
    await page.evaluate(() => {
      const ev = Object.assign(new Event('beforeinstallprompt'), {
        prompt: async () => {
          document.body.dataset.installPrompted = '1'
        },
        userChoice: Promise.resolve({ outcome: 'accepted' as const }),
      })
      window.dispatchEvent(ev)
    })

    await headerInstall.click()
    await expect(page.locator('body')).toHaveAttribute('data-install-prompted', '1')
    await expect(headerInstall).toHaveCount(0)
    await expect(brandBtn).not.toHaveClass(/is-install/)

    await openGeneralSettings(page)
    await expect(page.getByText('Ripple app installed')).toBeVisible()
    await button(page, 'Close').click()
    await expect(page.locator('dialog[open]')).toHaveCount(0)

    // Dialing own code enters incoming ring state -> acquires Screen Wake Lock before answering!
    const ownEl = page.locator('.preview-dock button[aria-label="Copy your code"]')
    await expect(ownEl).toContainText(/\d{6}/)
    const own = (await ownEl.innerText()).replace(/\D/g, '')
    const entry = page.getByLabel('Six-digit code or invite link')
    await entry.fill(own)
    await entry.press('Enter')
    await expect(button(page, 'Answer')).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => (window as Window & { wakeEvents?: string[] }).wakeEvents))
      .toContain('acquired')
    await button(page, 'Decline').click()
    await expect
      .poll(() => page.evaluate(() => (window as Window & { wakeEvents?: string[] }).wakeEvents))
      .toContain('released')
  } finally {
    await desktopCtx.close()
  }
})
