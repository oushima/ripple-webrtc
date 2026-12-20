import { test, expect, button, setup } from './fixtures'

test('the native scrollbar ends inside both lower curves and leaves the title fixed', async ({
  page,
}) => {
  await setup(page)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'userAgent', { value: 'iPhone Safari' }),
  )
  await page.goto('/?view=preview')
  await button(page, 'Settings').click()
  await button(page, 'Camera and microphone').click()
  const dialog = page.getByRole('dialog', { name: 'Device access' })
  await expect(dialog).toBeVisible()
  await page.waitForTimeout(540)
  for (const [width, height] of [
    [320, 568],
    [402, 714],
    [568, 320],
    [820, 680],
    [1440, 640],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(520)
    const result = await dialog.evaluate(async (node) => {
      const el = node as HTMLElement
      const area = el.querySelector<HTMLElement>('.sheet-scroll')!
      const title = el.querySelector('.sheet-head')!
      const initial = title.getBoundingClientRect().top
      area.scrollTop = area.scrollHeight
      await new Promise(requestAnimationFrame)
      const r = el.getBoundingClientRect(),
        s = area.getBoundingClientRect()
      const radius = parseFloat(getComputedStyle(el).borderBottomRightRadius)
      const inside = (gap: number) =>
        Math.hypot(radius - gap, radius - (r.bottom - s.bottom)) <= radius + 0.1
      const last = area.querySelector('.sheet:not([inert])')!.lastElementChild!.getBoundingClientRect()
      return {
        fixed: Math.abs(initial - title.getBoundingClientRect().top) < 1,
        inside: inside(s.left - r.left) && inside(r.right - s.right),
        outside: el.scrollTop,
        scrolled: area.scrollTop > 0,
        reachable: last.bottom <= s.bottom + 1,
        noOverflow: area.scrollWidth <= area.clientWidth + 1,
      }
    })
    expect(result, String(width)).toEqual({
      fixed: true,
      inside: true,
      outside: 0,
      scrolled: true,
      reachable: true,
      noOverflow: true,
    })
  }
})
test('installation uses scope-relative URLs and valid pinned icons and never includes an invitation', async ({
  page,
}) => {
  await setup(page)
  await page.goto('/?view=preview')
  const data = await page.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel=manifest]')!
    const url = new URL(link.href)
    const m = await (await fetch(url)).json()
    const sample = new URL('https://example.invalid/demo/manifest.webmanifest')
    const icons = []
    for (const entry of m.icons) {
      const image = new Image()
      image.src = new URL(entry.src, url).href
      await image.decode()
      icons.push([image.width, image.height])
    }
    return {
      start: new URL(m.start_url, sample).href,
      id: m.id,
      scope: m.scope,
      display: m.display,
      icons,
      touch: !!document.querySelector('link[rel=apple-touch-icon]'),
    }
  })
  expect(data).toEqual({
    start: 'https://example.invalid/demo/',
    id: './',
    scope: './',
    display: 'standalone',
    icons: [
      [192, 192],
      [512, 512],
    ],
    touch: true,
  })
})
test('page gestures preserve scale without disabling normal scrolling', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() => {
    if (!('ongesturestart' in window)) Object.defineProperty(window, 'ongesturestart', { value: null })
  })
  await page.goto('/?view=preview')
  await button(page, 'Settings').click()
  const result = await page.evaluate(() => {
    const el = document.querySelector('.sheet-scroll')!
    const dispatch = (name: string) => {
      const event = new Event(name, { cancelable: true, bubbles: true })
      if (name === 'touchmove') Object.defineProperty(event, 'touches', { value: [{ identifier: 1 }] })
      return !el.dispatchEvent(event)
    }
    return [
      dispatch('gesturestart'),
      dispatch('gesturechange'),
      dispatch('touchmove'),
      getComputedStyle(el).touchAction,
      visualViewport?.scale,
    ]
  })
  expect(result).toEqual([true, true, false, 'pan-x pan-y', 1])
})
test('allowed but unavailable mic does not block connection', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'permissions', {
      value: { query: async () => ({ state: 'granted' }) },
    }),
  )
  await page.goto('/?view=preview')
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('In use', 'NotReadableError')
    }
  })
  await button(page, 'Microphone').click()
  await expect(page.getByText('Mic unavailable')).toBeVisible()
  await button(page, 'Create invite').click()
  await expect(page.getByRole('heading', { name: 'Before you connect' })).toHaveCount(0)
  await expect(page.getByLabel('Share code')).toBeVisible({ timeout: 2000 })
})
test('unrelated UI states do not restart the same preview', async ({ page }) => {
  await setup(page)
  await page.goto('/?view=preview')
  await button(page, 'Camera').click()
  await expect(page.locator('.local')).toHaveClass(/live/)
  await page.evaluate(() => {
    const el = document.querySelector('video')!
    const pause = el.pause.bind(el)
    el.pause = () => {
      el.dataset.resets = 'yes'
      pause()
    }
  })
  await page.getByLabel('Your name').fill('Reed')
  await page.evaluate(() => window.sources[0].dispatchEvent(new Event('mute')))
  await button(page, 'Microphone').click()
  await expect(button(page, 'Mute')).toBeVisible()
  expect(await page.locator('video').getAttribute('data-resets')).toBeNull()
})
test('settings captures scroll, keeps focus and visibly animates dismissal', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 570 })
  await page.goto('/?view=preview')
  await page.evaluate(() => {
    document.body.style.minHeight = '1800px'
  })
  await button(page, 'Settings').click()
  await page.getByRole('switch', { name: 'STUN or TURN' }).click()
  await page.mouse.move(8, 12)
  const old = await page.evaluate(() => document.querySelector('header')!.getBoundingClientRect().top)
  await page.mouse.wheel(0, 600)
  await page.waitForTimeout(380)
  expect(
    await page.evaluate(() => document.querySelector('header')!.getBoundingClientRect().top),
  ).toBeCloseTo(old, 0)
  await page.locator('.sheet-scroll').evaluate((el) => (el.scrollTop = 500))
  expect(await page.locator('.sheet-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  const samples = await page.evaluate(async () => {
    const dialog = document.querySelector('dialog')!
    const values: number[] = []
    dialog.querySelector('button')!.click()
    for (let n = 0; n < 60 && dialog.open; n++) {
      await new Promise(requestAnimationFrame)
      values.push(+getComputedStyle(dialog).opacity)
    }
    return values.filter((n) => n > 0.02 && n < 0.98)
  })
  expect(samples.length).toBeGreaterThanOrEqual(3)
  await expect(page.locator('dialog')).not.toBeVisible()
  await expect(button(page, 'Settings')).toBeFocused()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})
test('a three-lens phone switches front to back and back without flashing the avatar or moving controls', async ({
  page,
}) => {
  await setup(page)
  await page.setViewportSize({ width: 402, height: 760 })
  await page.goto('/?view=preview')
  await page.evaluate(() => {
    let index = 0
    const devices = ['Front camera', 'Back camera', 'Back zoom']
    navigator.mediaDevices.enumerateDevices = async () =>
      devices.map((label, i) => ({ kind: 'videoinput', deviceId: String(i), label }) as MediaDeviceInfo)
    navigator.mediaDevices.getUserMedia = async (c) => {
      const constraints = c?.video as MediaTrackConstraints
      const aim = (constraints.facingMode as { exact?: string })?.exact
      index =
        aim === 'environment'
          ? 1
          : aim === 'user'
            ? 0
            : Number((constraints.deviceId as { exact?: string })?.exact ?? 0)
      if (index) await new Promise((r) => window.addEventListener('grant', r, { once: true }))
      const canvas = document.createElement('canvas'),
        ctx = canvas.getContext('2d')!
      canvas.width = 640
      canvas.height = 360
      const stream = canvas.captureStream(12),
        track = stream.getVideoTracks()[0]
      const direction = index ? 'environment' : 'user',
        color = index ? 'green' : 'blue',
        name = String(index)
      track.getSettings = () => ({ deviceId: name, facingMode: direction })
      const timer = setInterval(() => {
        if (!stream.active) {
          clearInterval(timer)
          return
        }
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 640, 360)
      }, 70)
      return stream
    }
  })
  await button(page, 'Camera').click()
  const flip = page.getByRole('button', { name: 'Switch camera to Back' })
  await expect(flip).toBeVisible()
  await expect(page.locator('.local')).toHaveClass(/live/)
  await expect(page.locator('.local .tag')).toHaveText('Front')
  await page.waitForTimeout(510)
  const positions = () =>
    page
      .locator('.controls button')
      .evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().x)))
  const settled = await positions()
  const coverage = await page.evaluateHandle(() => {
    let frames = 0,
      narrow = 0,
      exposed = 0,
      done = false
    const tile = document.querySelector<HTMLElement>('.local')!
    const sample = () => {
      if (done) return
      frames++
      const media = tile.querySelector('.held.show') ?? tile.querySelector('video')!
      const m = getComputedStyle(media)
      if (Math.abs(new DOMMatrixReadOnly(m.transform === 'none' ? undefined : m.transform).a) < 0.99)
        narrow++
      if (
        !tile.classList.contains('live') ||
        m.objectFit !== 'cover' ||
        getComputedStyle(tile.querySelector('.aura')!).opacity !== '0'
      )
        exposed++
      requestAnimationFrame(sample)
    }
    sample()
    return () => {
      done = true
      return { frames, narrow, exposed }
    }
  })
  await flip.click()
  await expect(page.locator('.held.show')).toHaveCount(1)
  await page.waitForTimeout(400)
  expect(await positions()).toEqual(settled)
  await expect(page.locator('.local .avatar')).toHaveCSS('opacity', '0')
  await expect(page.locator('.local .status')).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('grant')))
  await expect(page.locator('.local .tag')).toHaveText('Back')
  await button(page, 'Switch camera to Front').click()
  await expect(page.locator('.local .tag')).toHaveText('Front')
  await expect(flip).toBeEnabled()
  await page.waitForTimeout(400)
  const report = await coverage.evaluate((stop) => stop())
  expect(report.frames).toBeGreaterThan(5)
  expect(report.narrow).toBe(0)
  expect(report.exposed).toBe(0)
  expect(await positions()).toEqual(settled)
})
test('browser toolbar height changes do not resize a mobile preview', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 402, height: 702 })
  await page.goto('/?view=preview')
  await page.waitForTimeout(580)
  const stage = page.locator('.stage')
  const box = await stage.boundingBox()
  for (const height of [738, 765, 817, 755, 702]) {
    await page.setViewportSize({ width: 402, height })
    const next = await stage.boundingBox()
    expect(next!.height).toBeCloseTo(box!.height, 0)
    expect(await page.locator('.local').evaluate((el) => el.getAnimations().length)).toBe(0)
  }
})

test('permission clearance returns to the same share link', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() => {
    const permission = { state: 'denied', onchange: () => {} }
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: async ({ name }: { name: string }) =>
          name === 'camera' ? permission : { state: 'granted' },
      },
    })
    addEventListener('grant', () => {
      permission.state = 'granted'
      permission.onchange()
    })
  })
  await page.goto('/?view=preview')
  await button(page, 'Settings').click()
  await page.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(page, 'Done').click()
  await button(page, 'Share link').click()
  const link = await page.getByLabel('Share code').inputValue()
  await button(page, 'Enter').click()
  await expect(page.getByRole('heading', { name: 'Before you connect' })).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('grant')))
  await expect(page.getByLabel('Share code')).toHaveValue(link)
  expect(await page.evaluate(() => window.pcs.length)).toBe(0)
})

test('mobile preview dock aligns split controls, moves effects to more when tight, and shares nav dock style', async ({
  page,
}) => {
  await setup(page)
  await page.setViewportSize({ width: 390, height: 760 })
  await page.goto('/')
  await expect(page.locator('.preview-dock')).toBeVisible()

  const measureRow = () =>
    page.evaluate(() => {
      const splits = Array.from(document.querySelectorAll<HTMLElement>('.preview-dock .split-control'))
      const share = document.querySelector<HTMLElement>('.preview-dock button[aria-label="Share link"]')!
      const nearby = document.querySelector<HTMLElement>('.preview-dock button[aria-label="Nearby"]')!
      const more = document.querySelector<HTMLElement>('.preview-dock .dock-more')!
      const effects = document.querySelector<HTMLElement>('.preview-dock .dock-effects')
      const items = [...splits, ...(effects ? [effects] : []), share, nearby, more]
      const rects = items.map((el) => el.getBoundingClientRect())
      const centers = rects.map((r) => r.top + r.height / 2)
      const spread = Math.max(...centers) - Math.min(...centers)
      return {
        splitHeights: splits.map((s) => Math.round(s.getBoundingClientRect().height)),
        shareHeight: Math.round(share.getBoundingClientRect().height),
        spread,
        hasEffectsInRow: !!effects,
      }
    })

  // At 390px without flip button, split controls match round buttons (36px) and stay aligned
  const wide = await measureRow()
  expect(wide.splitHeights).toEqual([wide.shareHeight, wide.shareHeight])
  expect(wide.shareHeight).toBe(36)
  expect(wide.spread).toBeLessThan(1.5)
  expect(wide.hasEffectsInRow).toBe(true)
  await expect(page.locator('.preview-dock .dock-nav')).toHaveCount(0)

  // On a tight mobile width (280px), effects moves into the 3-dotted menu and row 2 stays aligned
  await page.setViewportSize({ width: 280, height: 640 })
  await expect(page.locator('.preview-dock .dock-effects')).toHaveCount(0)
  const tight = await measureRow()
  expect(tight.splitHeights).toEqual([tight.shareHeight, tight.shareHeight])
  expect(tight.shareHeight).toBe(32)
  expect(tight.spread).toBeLessThan(1.5)
  expect(tight.hasEffectsInRow).toBe(false)

  // Effects is accessible from the 3-dotted menu
  await page.locator('.preview-dock .dock-more').click()
  const moreEffects = page.locator('.preview-dock .dock-more-grid button', {
    hasText: 'Backgrounds & effects',
  })
  await expect(moreEffects).toBeVisible()
  await moreEffects.click()
  await expect(page.locator('.preview-dock .effects-tray')).toBeVisible()

  // Widening back restores Effects in the dock row
  await page.setViewportSize({ width: 412, height: 760 })
  await expect(page.locator('.preview-dock .dock-effects')).toBeVisible()
  const restored = await measureRow()
  expect(restored.splitHeights).toEqual([restored.shareHeight, restored.shareHeight])
  expect(restored.shareHeight).toBe(38)
  expect(restored.spread).toBeLessThan(1.5)
})
