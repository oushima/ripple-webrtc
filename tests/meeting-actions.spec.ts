import { test, expect, button, setup, type Page } from './fixtures'
import { compact, token } from '../src/invites'

async function openMeetings(p: Page) {
  await setup(p)
  await p.goto('/?view=meetings')
  await p.locator('.home-empty').waitFor()
  if (await button(p, 'Not now').isVisible()) await button(p, 'Not now').click()
}
async function seed(p: Page) {
  await openMeetings(p)
  const ids = [token(), token()]
  await p.evaluate(
    (ids) =>
      new Promise<void>((ok, fail) => {
        const req = indexedDB.open('ripple-library-v1')
        req.onerror = fail
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction('entries', 'readwrite')
          const d = new Date()
          d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
          ids.forEach((id, i) =>
            tx.objectStore('entries').put({
              id,
              title: i ? 'Other meeting' : 'Planning; review',
              code: '',
              date: d.toISOString().slice(0, 10) + 'T' + (11 + i) + ':30',
            }),
          )
          tx.oncomplete = () => {
            db.close()
            ok()
          }
          tx.onerror = fail
        }
      }),
    ids,
  )
  await p.reload()
  await expect(p.locator('.agenda-item')).toHaveCount(2)
  if (await button(p, 'Not now').isVisible()) await button(p, 'Not now').click()
  return ids
}
test('meeting actions stay put, copy independently and anchor all three calendar items', async ({
  page: p,
}) => {
  const [id] = await seed(p)
  await p.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          document.body.dataset.clip = value
        },
      },
    }),
  )
  const row = p.locator('.agenda-item').first()
  const action = (name: string) => row.getByRole('button', { name, exact: true })
  const copy = action('Copy meeting link')
  for (const name of ['Copy meeting link', 'Add to calendar', 'Edit', 'Delete'])
    await expect(action(name).locator('.agenda-caption')).toBeVisible()
  await copy.scrollIntoViewIfNeeded()
  const rect = () =>
    row.evaluate((node: HTMLElement) => [
      node.offsetTop,
      node.clientHeight,
      node.scrollWidth - node.clientWidth,
    ])
  const before = await rect()
  await copy.click()
  await expect(copy).toHaveClass(/copied/)
  await expect(p.locator('.agenda-item .copied')).toHaveCount(1)
  await expect(p.locator('.home-hint')).toHaveCount(0)
  expect(await p.evaluate(() => document.body.dataset.clip)).toBe(
    new URL('/#' + compact(id), p.url()).href,
  )
  expect(await rect()).toEqual(before)
  await expect(copy).not.toHaveClass(/copied/, { timeout: 3000 })
  expect(await rect()).toEqual(before)
  const trigger = action('Add to calendar')
  await trigger.click()
  const menu = p.getByRole('menu', { name: 'Add to calendar' })
  const rows = menu.getByRole('menuitem')
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toBeFocused()
  await p.keyboard.press('ArrowDown')
  await expect(rows.nth(1)).toBeFocused()
  await p.keyboard.press('End')
  await expect(rows.last()).toBeFocused()
  await menu.evaluate(async (n) => {
    await Promise.allSettled(n.getAnimations().map((a) => a.finished))
  })
  const bounds = (await menu.boundingBox())!,
    b = (await trigger.boundingBox())!
  expect(Math.abs(bounds.x + bounds.width - b.x - b.width)).toBeLessThan(2)
  expect(bounds.y - b.y - b.height).toBeCloseTo(8, 0)
  const heights = await rows.evaluateAll((items) => items.map((n) => n.clientHeight))
  expect(heights).toEqual([44, 44, 44])
  for (const i of [0, 1])
    expect(decodeURIComponent((await rows.nth(i).getAttribute('href')) || '')).toContain(compact(id))
  const downloaded = p.waitForEvent('download')
  await rows.last().click()
  const file = await downloaded
  const stream = await file.createReadStream()
  let text = ''
  for await (const chunk of stream) text += chunk
  expect(text).toContain('SUMMARY:Planning\\; review')
  expect(text).toContain('#' + compact(id))
  expect(await p.evaluate(() => window.sources.length)).toBe(0)
})

test('failed copy and disabled signaling open closeable dialogs without shifting the list', async ({
  page: p,
}) => {
  const [id] = await seed(p)
  await p.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }),
  )
  const row = p.locator('.agenda-item').first()
  await row.getByRole('button', { name: 'Copy meeting link' }).click()
  await expect(p.getByLabel('Meeting link', { exact: true })).toHaveValue(new RegExp(compact(id) + '$'))
  await button(p, 'Done').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await row.getByRole('button', { name: 'Join' }).click()
  const notice = p.getByRole('dialog', { name: 'Connection required' })
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('Self-hosted signaling')
  await button(p, 'Open Settings').click()
  await expect(p.getByRole('switch', { name: 'Self-hosted signaling' })).toBeVisible()
  await expect(p.locator('.home-hint')).toHaveCount(0)
})

test('only red Confirm removes the chosen item, never Edit, Cancel, Escape or the backdrop', async ({
  page: p,
}) => {
  await seed(p)
  const rows = p.locator('.agenda-item')
  const first = (name: string) => rows.first().getByRole('button', { name, exact: true })
  await first('Edit').click()
  await expect(p.getByRole('dialog').getByRole('button', { name: 'Delete' })).toHaveCount(0)
  await button(p, 'Cancel').click()
  for (const how of ['Cancel', 'Escape', 'outside', 'Confirm']) {
    await expect(p.getByRole('dialog')).not.toBeVisible()
    await expect(rows).toHaveCount(2)
    await first('Delete').click()
    const confirm = p.getByRole('dialog', { name: 'Delete meeting?' })
    await expect(confirm).toContainText('Planning; review')
    await expect(button(p, 'Confirm')).toHaveCSS('background-color', 'rgb(211, 43, 59)')
    if (how === 'Escape') await p.keyboard.press('Escape')
    else if (how === 'outside') await p.mouse.click(2, 2)
    else await button(p, how).click()
  }
  await expect(rows).toHaveCount(1)
  await p.reload()
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Other meeting')
})
test('Remember me persists without a name and revoking it erases the entire stored profile', async ({
  page: p,
  context,
}) => {
  await openMeetings(p)
  const open = async (q: Page) => {
    await button(q, 'Profile and settings').first().click()
    await q.locator('.settings-profile-footer').click()
    await expect(q.getByRole('textbox', { name: 'Display name' })).toBeVisible()
  }
  const remember = (q: Page) => q.getByRole('switch', { name: 'Remember me on this device' })
  const saved = () =>
    p.evaluate(
      () =>
        new Promise<{ keepName: boolean; displayName: string; portrait: string; role?: string }>(
          (ok, fail) => {
            const req = indexedDB.open('ripple-library-v1')
            req.onerror = fail
            req.onsuccess = () => {
              const tx = req.result.transaction('options')
              const read = tx.objectStore('options').get('settings')
              tx.oncomplete = () => {
                req.result.close()
                ok(read.result)
              }
            }
          },
        ),
    )
  await open(p)
  await remember(p).click()
  await button(p, 'Close').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await p.reload()
  await open(p)
  await expect(remember(p)).toBeChecked()
  const name = p.getByRole('textbox', { name: 'Display name' })
  await name.fill('River')
  await expect(button(p, 'Done')).toHaveCount(0)
  await button(p, 'Close').click()
  await expect.poll(saved).toMatchObject({ displayName: 'River', keepName: true })
  const other = await context.newPage()
  await openMeetings(other)
  await open(other)
  await expect(other.getByRole('textbox', { name: 'Display name' })).toHaveValue('River')
  await expect(remember(other)).toBeChecked()
  await other.close()
  await open(p)
  await name.fill('')
  await remember(p).click()
  await expect.poll(saved).toMatchObject({ displayName: '', keepName: false, portrait: '' })
  expect((await saved()).role || '').toBe('')
  await button(p, 'Close').click()
  await p.reload()
  await open(p)
  await expect(remember(p)).not.toBeChecked()
  await expect(name).toHaveValue('')
})

async function sample(page: Page) {
  return page.locator('.sample-preview canvas.ready').evaluate((surface: HTMLCanvasElement) => {
    const c = document.createElement('canvas')
    c.width = 160
    c.height = 90
    const ctx = c.getContext('2d')!
    ctx.drawImage(surface, 0, 0, c.width, c.height)
    return ctx.getImageData(0, 0, c.width, c.height).data.reduce((h, v) => (Math.imul(h, 31) + v) | 0, 1)
  })
}
test('Effects bypass shows the original and restores blur, appearance and mirror settings', async ({
  page: p,
}) => {
  await setup(p)
  await p.goto('/?view=preview')
  await button(p, 'Background').click()
  const toggle = p.getByRole('switch', { name: 'Effects', exact: true })
  const mirror = p.getByRole('switch', { name: 'Mirror for others' })
  const raw = await sample(p)
  await button(p, 'Blur').click()
  await p.getByRole('slider', { name: 'Blur strength' }).press('End')
  await button(p, 'Golden').click()
  await expect.poll(() => sample(p)).not.toEqual(raw)
  await mirror.click()
  const filtered = await sample(p)
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await expect(mirror).toBeChecked()
  await expect.poll(() => sample(p)).toEqual(raw)
  await button(p, 'Close').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await button(p, 'Background').click()
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect.poll(() => sample(p)).toEqual(filtered)
  await expect(button(p, 'Blur')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(p, 'Golden')).toHaveAttribute('aria-pressed', 'true')
  await expect(mirror).toBeChecked()
  await expect(p.getByRole('slider', { name: 'Blur strength' })).toHaveValue('28')
  expect(await p.evaluate(() => window.sources.length)).toBe(0)
})

test('bypassing effects on a running camera restores unfiltered pixels without recapture', async ({
  page: p,
}) => {
  await setup(p)
  await p.goto('/?view=preview')
  await p.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement('canvas')
      c.width = 640
      c.height = 360
      const ctx = c.getContext('2d')!
      const stream = c.captureStream(15)
      window.sources.push(...stream.getTracks())
      const timer = setInterval(() => {
        if (!stream.active) {
          clearInterval(timer)
          return
        }
        ctx.fillStyle = '#414141'
        ctx.fillRect(0, 0, 640, 360)
        ctx.fillText(String(performance.now()), 200, 130)
      }, 65)
      return stream
    }
  })
  await button(p, 'Camera').click()
  await expect(p.locator('.local.live')).toBeVisible()
  await button(p, 'Background').click()
  const red = () =>
    p.locator('.local video').evaluate((v: HTMLVideoElement) => {
      if (v.readyState < 2) return -1
      const c = document.createElement('canvas'),
        ctx = c.getContext('2d')!
      ctx.drawImage(v, 0, 0, 80, 45)
      return ctx.getImageData(8, 8, 1, 1).data[0]
    })
  await expect.poll(red).toBeGreaterThan(55)
  await button(p, 'Glow').click()
  await expect.poll(red).toBeGreaterThan(85)
  const toggle = p.getByRole('switch', { name: 'Effects', exact: true })
  await toggle.click()
  await expect.poll(async () => Math.abs((await red()) - 65)).toBeLessThan(6)
  await expect.poll(() => p.workers().some((w) => w.url().includes('portrait.worker'))).toBe(false)
  await toggle.click()
  await expect.poll(red).toBeGreaterThan(85)
  expect(await p.evaluate(() => window.sources.length)).toBe(1)
  await button(p, 'Close').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await button(p, 'Camera').click()
})

test('Call quality before joining offers video and audio only', async ({ page: p }) => {
  await openMeetings(p)
  await button(p, 'Profile and settings').first().click()
  await button(p, 'Call quality').first().click()
  const quality = p.getByRole('dialog', { name: 'Call quality' })
  await expect(quality).toBeVisible()
  await expect(
    quality.locator('.sheet:not([inert])').getByRole('button', { name: 'Video', exact: true }),
  ).toBeVisible()
  await expect(
    quality.locator('.sheet:not([inert])').getByRole('button', { name: 'Audio', exact: true }),
  ).toBeVisible()
  await expect(quality).not.toContainText(/live stats|live measurements/i)
})
test('a late clipboard result cannot keep a previous success or replace a new dialog', async ({
  page: p,
}) => {
  await seed(p)
  await p.evaluate(() => {
    let count = 0
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async () => {
          if (++count === 1) return
          await new Promise((_, reject) =>
            window.addEventListener('deny-copy', () => reject(Error('Denied')), { once: true }),
          )
        },
      },
    })
  })
  const copy = button(p, 'Copy meeting link').first()
  await copy.click()
  await expect(copy).toHaveClass(/copied/)
  await copy.click()
  await button(p, 'Delete').last().click()
  const confirm = p.getByRole('dialog', { name: 'Delete meeting?' })
  await expect(confirm).toBeVisible()
  await expect(copy).not.toHaveClass(/copied/, { timeout: 2100 })
  await p.evaluate(() => window.dispatchEvent(new Event('deny-copy')))
  await expect(confirm).toContainText('Other meeting')
  await button(p, 'Cancel').click()
  await expect(confirm).not.toBeVisible()
  await expect(p.locator('.agenda-item')).toHaveCount(2)
})

test('bypass stays consistent in Video and the effects page is part of the same modal', async ({
  page: p,
}) => {
  await openMeetings(p)
  await button(p, 'Profile and settings').first().click()
  const rail = p.locator('.settings-rail')
  await rail.getByText('Effects', { exact: true }).click()
  await button(p, 'Golden').click()
  await p.getByRole('switch', { name: 'Effects', exact: true }).click()
  await rail.getByText('Video', { exact: true }).click()
  const light = p.getByRole('switch', { name: 'Adjust video lighting' })
  await expect(light).not.toBeChecked()
  await expect(light).toBeDisabled()
  await rail.getByText('Effects', { exact: true }).click()
  await expect(p.locator('dialog:modal .sheet:not([inert]) .sample-preview')).toBeVisible()
  await p.getByRole('switch', { name: 'Effects', exact: true }).click()
  await rail.getByText('Video', { exact: true }).click()
  await expect(light).toBeChecked()
})

test('close circle is concentric on the root, nested and standalone sheets', async ({ page: p }) => {
  await openMeetings(p)
  const check = async () => {
    const dialog = p.locator('dialog[open]')
    await expect(dialog).toBeVisible()
    await dialog.evaluate(async (el) => {
      await Promise.allSettled(el.getAnimations().map((a) => a.finished))
    })
    const result = await dialog.evaluate((el) => {
      const x = el.querySelector('button[aria-label="Close"]')!
      const c = x.getBoundingClientRect(),
        b = el.getBoundingClientRect()
      const radius = parseFloat(getComputedStyle(el).borderTopRightRadius)
      return {
        radius,
        w: c.width,
        h: c.height,
        top: c.top - b.top + c.height / 2,
        right: b.right - c.right + c.width / 2,
      }
    })
    expect(result.w, JSON.stringify(result)).toBeGreaterThanOrEqual(44)
    expect(result.h).toBeGreaterThanOrEqual(44)
    expect(Math.abs(result.top - result.radius)).toBeLessThan(1.1)
    expect(Math.abs(result.right - result.radius)).toBeLessThan(1.1)
  }
  await button(p, 'Profile and settings').first().click()
  await check()
  await button(p, 'Call quality').first().click()
  await p.locator('.sheet:not([inert])').getByRole('button', { name: 'Audio', exact: true }).click()
  await check()
  await button(p, 'Close').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await button(p, 'Profile and settings').first().click()
  await p.locator('.settings-profile-footer').click()
  await check()
})

test('canceling a nested profile screen cannot initiate a call when a profile is edited later', async ({
  page: p,
}) => {
  await setup(p)
  await p.goto('/?view=preview')
  await button(p, 'Settings').click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Close').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  const code = p.locator('.your-number span:not(.icon)')
  await expect(code).toHaveText(/^\d{6}$/)
  await p.getByLabel('Their six-digit code').fill(await code.innerText())
  await button(p, 'Dial').click()
  await expect(p.getByRole('dialog', { name: 'Your name' })).toBeVisible()
  await button(p, 'Profile photo').click()
  const chooser = p.waitForEvent('filechooser')
  await p.getByRole('menuitem', { name: 'Choose photo' }).click()
  const image = await p.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1])
  await (
    await chooser
  ).setFiles({ name: 'blank.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') })
  await expect(p.getByRole('dialog', { name: 'Edit photo' })).toBeVisible()
  await button(p, 'Close').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await button(p, 'Edit display name').first().click()
  await p.getByRole('textbox', { name: 'Display name' }).fill('River')
  await button(p, 'Done').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await expect(button(p, 'Dial')).toBeVisible()
  await expect(p.locator('.phone-screen')).toHaveCount(0)
  await expect(button(p, 'Settings').first()).toBeVisible()
  expect(await p.evaluate(() => window.sources.length)).toBe(0)
})
test('settings roots fade in place, nested quality pages slide in opposite directions', async ({
  page: p,
}) => {
  await openMeetings(p)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await button(p, 'Profile and settings').first().click()
  const rail = p.locator('.settings-rail')
  await expect(rail).toBeVisible()
  await p.waitForFunction(() => !document.querySelector('dialog.opening'))
  const collect = async (action: () => Promise<void>) => {
    await p.evaluate(() => {
      const host = document.querySelector('dialog')!
      const events: { name: string; x: number; opacity: number; preview: boolean }[] = []
      const f = (e: AnimationEvent) => {
        const n = e.target as HTMLElement
        if (!n.matches('.sheet,.preferences-body') || n.closest('[inert]')) return
        const m = new DOMMatrix(getComputedStyle(n).transform)
        events.push({
          name: e.animationName,
          x: m.m41,
          opacity: parseFloat(getComputedStyle(n).opacity),
          preview: !!n.querySelector('.sample-preview'),
        })
      }
      host.addEventListener('animationstart', f as EventListener)
      Object.assign(window, {
        readMotion: () => {
          host.removeEventListener('animationstart', f as EventListener)
          return events
        },
      })
    })
    await action()
    await p.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const panel = document.querySelector('dialog')!
      await Promise.allSettled(
        panel
          .getAnimations({ subtree: true })
          .filter((a) => a.effect?.getTiming().iterations === 1)
          .map((a) => a.finished),
      )
    })
    return p.evaluate(() =>
      (
        window as Window &
          typeof globalThis & { readMotion: () => { name: string; x: number; preview: boolean }[] }
      ).readMotion(),
    )
  }
  const effects = await collect(() => rail.getByText('Effects', { exact: true }).click())
  expect(effects.some((a) => a.name === 'settings-crossfade' && a.preview)).toBe(true)
  expect(effects.every((a) => Math.abs(a.x) < 1)).toBe(true)
  await expect(p.locator('.sheet:not([inert]) .sample-preview')).toBeVisible()
  const quality = await collect(() => rail.getByText('Call quality', { exact: true }).click())
  expect(quality.some((a) => a.name === 'settings-crossfade' && Math.abs(a.x) < 1)).toBe(true)
  const forward = await collect(() =>
    p.locator('.sheet:not([inert])').getByRole('button', { name: 'Audio', exact: true }).click(),
  )
  expect(forward.some((a) => a.name === 'settings-page-in' && a.x > 0)).toBe(true)
  const back = await collect(() => button(p, 'Back').click())
  expect(back.some((a) => a.name === 'settings-page-back-in' && a.x < 0)).toBe(true)
})

test('merged profile and settings trigger adapts between desktop modal and mobile hub with search and button aura', async ({
  page: p,
}) => {
  await openMeetings(p)
  // Settings and profile icons are merged into one header button on Home.
  await expect(
    p.locator('.home-actions').getByRole('button', { name: 'Settings', exact: true }),
  ).toHaveCount(0)
  await expect(p.locator('.grain')).toHaveCount(0)
  const trigger = button(p, 'Profile and settings')
  await expect(trigger).toBeVisible()

  // Wide desktop modal dimensions and Antigravity-style sidebar + bottom profile footer.
  await p.setViewportSize({ width: 1440, height: 900 })
  await trigger.click()
  const dialog = p.locator('dialog.settings-frame[open]')
  await expect(dialog).toBeVisible()
  const wideBox = (await dialog.boundingBox())!
  expect(wideBox.width).toBeGreaterThanOrEqual(900)
  await expect(p.locator('.settings-profile-footer')).toBeVisible()

  // Sidebar search filters sections by keyword.
  const desktopSearch = p.locator('.settings-search input')
  await desktopSearch.fill('blur')
  await expect(p.locator('.settings-rail-list > button')).toHaveCount(1)
  await expect(p.locator('.settings-rail-list > button')).toContainText('Effects')
  await p.locator('.settings-rail-list > button', { hasText: 'Effects' }).click()
  await expect(p.locator('.choices button', { hasText: 'Aura' })).toHaveCount(0)
  await p.locator('.settings-search-clear').click()

  // Ringtone preview renders dancing aura across the card (no mini waveform).
  await p.locator('.settings-rail-list > button', { hasText: 'Sounds' }).click()
  await expect(p.locator('.tone-meter')).toHaveCount(0)
  const firstTone = p.locator('.tone').first()
  const secondTone = p.locator('.tone').nth(1)
  await expect(firstTone.locator('.tone-aura')).toHaveCount(1)
  await firstTone.locator('.preview-tone').click()
  await expect(firstTone).toHaveClass(/playing/)
  await secondTone.locator('.preview-tone').click()
  await expect(firstTone).not.toHaveClass(/playing/)
  await expect(secondTone).toHaveClass(/playing/)
  await secondTone.locator('.preview-tone').click()
  await expect(secondTone).not.toHaveClass(/playing/)

  // Compact tablet adapts dimensions responsively.
  await p.setViewportSize({ width: 820, height: 760 })
  const tabletBox = (await dialog.boundingBox())!
  expect(tabletBox.width).toBeLessThan(wideBox.width)
  expect(tabletBox.width).toBeLessThanOrEqual(820)
  await button(p, 'Close').click()
  await expect(dialog).not.toBeVisible()

  // Mobile opens unified profile + settings overview sheet with bottom search and drill-down.
  await p.setViewportSize({ width: 390, height: 844 })
  await trigger.click()
  await expect(p.locator('.mobile-settings-hub')).toBeVisible()
  await expect(p.locator('.mobile-profile-card')).toBeVisible()
  const mobileBox = (await dialog.boundingBox())!
  expect(mobileBox.height).toBeGreaterThan(760)
  const mobileSearch = p.locator('.mobile-settings-search input')
  await mobileSearch.fill('ring')
  await expect(p.locator('.mobile-settings-row')).toHaveCount(1)
  await expect(p.locator('.mobile-settings-row')).toContainText('Sounds')
  await p.locator('.mobile-settings-search .settings-search-clear').click()
  await p.locator('.mobile-settings-row', { hasText: 'General' }).click()
  await expect(p.getByRole('switch', { name: 'Self-hosted signaling' })).toBeVisible()
  await button(p, 'Back').click()
  await expect(p.locator('.mobile-settings-hub')).toBeVisible()
})

test('Schedule a meeting places Cancel and Save side by side', async ({ page: p }) => {
  await openMeetings(p)
  await button(p, 'New meeting').first().click()
  const dialog = p.locator('dialog.entry-form[open]')
  await expect(dialog).toBeVisible()
  const cancel = (await dialog.getByRole('button', { name: 'Cancel' }).boundingBox())!
  const save = (await dialog.getByRole('button', { name: 'Save' }).boundingBox())!
  expect(Math.abs(cancel.y - save.y)).toBeLessThan(2)
  expect(Math.abs(cancel.width - save.width)).toBeLessThan(2)
  expect(cancel.x + cancel.width).toBeLessThan(save.x)
})

test('Your name includes an optional surname that persists and clears with Remember me', async ({
  page: p,
}) => {
  await openMeetings(p)
  await button(p, 'Profile and settings').first().click()
  await p.locator('.settings-profile-footer').click()
  const name = p.getByRole('textbox', { name: 'Display name' })
  const surname = p.getByRole('textbox', { name: 'Surname' })
  const role = p.getByRole('textbox', { name: 'Role' })
  await expect(surname).toBeVisible()
  expect(await surname.getAttribute('required')).toBeNull()
  const nameBox = (await name.boundingBox())!
  const surnameBox = (await surname.boundingBox())!
  const roleBox = (await role.boundingBox())!
  expect(Math.abs(nameBox.y - surnameBox.y)).toBeLessThan(2)
  expect(nameBox.x + nameBox.width).toBeLessThan(surnameBox.x)
  expect(roleBox.y).toBeGreaterThan(nameBox.y + nameBox.height)
  expect(Math.abs(roleBox.x - nameBox.x)).toBeLessThan(2)
  expect(Math.abs(roleBox.x + roleBox.width - (surnameBox.x + surnameBox.width))).toBeLessThan(2)
  await name.fill('Dennis')
  await surname.fill('Stone')
  await p.getByRole('switch', { name: 'Remember me on this device' }).click()
  await expect(p.locator('.settings-profile-footer strong')).toHaveText('Dennis Stone')
  await button(p, 'Close').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await p.reload()
  await expect(p.locator('.home-empty')).toBeVisible()
  await button(p, 'Profile and settings').first().click()
  await expect(p.locator('.settings-profile-footer strong')).toHaveText('Dennis Stone')
  await p.locator('.settings-profile-footer').click()
  await expect(name).toHaveValue('Dennis')
  await expect(surname).toHaveValue('Stone')
  await p.getByRole('switch', { name: 'Remember me on this device' }).click()
  await button(p, 'Close').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await p.reload()
  await expect(p.locator('.home-empty')).toBeVisible()
  await button(p, 'Profile and settings').first().click()
  await p.locator('.settings-profile-footer').click()
  await expect(name).toHaveValue('')
  await expect(surname).toHaveValue('')
})
