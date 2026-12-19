import { test, expect, button, setup, user, direct, connected, guests, type Page } from './fixtures'
import { compact, token } from '../src/invites'
async function home(p: Page) {
  await setup(p)
  await p.goto('/')
  await expect(p.locator('.home-empty')).toBeVisible()
  if (await button(p, 'Not now').isVisible()) await button(p, 'Not now').click()
}
async function signal(p: Page) {
  await button(p, 'Settings').click()
  const s = p.getByRole('switch', { name: 'Self-hosted signaling' })
  if ((await s.getAttribute('aria-checked')) === 'false') await s.click()
  await button(p, 'Done').click()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
}
async function create(p: Page, name: string) {
  await button(p, 'New meeting').first().click()
  await p.getByRole('menuitem', { name }).click()
}
test('meetings, calendar and contacts persist locally and can be removed', async ({ page: p }) => {
  await home(p)
  await signal(p)
  await button(p, 'Open calendar').click()
  await button(p, 'Next month').click()
  await button(p, 'Today').click()
  await create(p, 'Schedule a meeting')
  await p.getByLabel('Meeting title').fill('Review')
  await button(p, 'Save').click()
  await expect(p.locator('.agenda-item')).toContainText('Review')
  await p.reload()
  await expect(p.locator('.agenda-item')).toContainText('Review')
  await button(p, 'Delete').click()
  await button(p, 'Confirm').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await expect(p.locator('.agenda-item')).toHaveCount(0)
  await button(p, 'Calls').click()
  await button(p, 'Add contact').click()
  await p.getByLabel('Name', { exact: true }).fill('Pine')
  await p.getByLabel('Ripple code', { exact: true }).fill('012345')
  await button(p, 'Save').click()
  await expect(p.locator('.agenda-item')).toContainText('012345')
  await p.reload()
  await button(p, 'Calls').click()
  await p.getByLabel('Search contacts or dial').fill('pine')
  await expect(p.locator('.agenda-item')).toContainText('Pine')
  await button(p, 'Delete').click()
  await button(p, 'Confirm').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await expect(p.locator('.agenda-item')).toHaveCount(0)
  expect(await p.evaluate(() => window.sources.length)).toBe(0)
})
test('unrelated tab changes cannot resurrect a forgotten profile', async ({ page: p, context }) => {
  await home(p)
  async function save() {
    await button(p, 'Edit display name').click()
    await p.getByLabel('Display name', { exact: true }).fill('Pine')
    await p.getByRole('switch', { name: 'Remember me on this device' }).click()
    await button(p, 'Done').click()
    await expect(p.locator('dialog[open]')).toHaveCount(0)
  }
  await save()
  const other = await context.newPage()
  await home(other)
  await expect(other.locator('.home-profile')).toContainText('P')
  await save()
  await button(other, 'Settings').click()
  await other.getByRole('tab', { name: 'Reactions' }).click()
  await other.getByRole('switch', { name: 'Animation' }).click()
  await button(other, 'Done').click()
  await expect(other.locator('dialog[open]')).toHaveCount(0)
  await p.reload()
  await expect(p.locator('.home-empty')).toBeVisible()
  await expect(p.locator('.home-profile')).not.toContainText('P', { timeout: 1500 })
})
test('canceling link preview leaves no hidden capture on home', async ({ page: p }) => {
  await home(p)
  await signal(p)
  await p.getByLabel('Enter a code or link').fill(compact(token()))
  await button(p, 'Join').click()
  await button(p, 'Start video').click()
  await expect(p.locator('.local.live')).toBeVisible()
  await button(p, 'Unmute').click()
  await expect(button(p, 'Mute')).toBeVisible()
  await expect
    .poll(() => p.evaluate(() => window.sources.filter((t) => t.readyState === 'live').length))
    .toBe(2)
  await button(p, 'Cancel').click()
  await expect(p.locator('.home-empty')).toBeVisible()
  expect(await p.evaluate(() => window.sources.map((t) => t.readyState))).toEqual(['ended', 'ended'])
})
test('return from instant meeting restores incoming calls on the calendar', async ({
  page: p,
  browser,
}) => {
  await home(p)
  await signal(p)
  await button(p, 'Calls').click()
  const code = p.locator('.call-shortcuts b')
  await expect(code).toHaveText(/^\d{6}$/)
  const mine = await code.innerText()
  await button(p, 'Meetings').click()
  await create(p, 'Start an instant meeting')
  await button(p, 'End call').click()
  await button(p, 'Return to home screen').click()
  const a = await user(browser, 'Host')
  try {
    await signal(a)
    await expect(a.locator('.your-number i.ready')).toBeVisible()
    await a.getByLabel('Their six-digit code').fill(mine)
    await button(a, 'Dial').click()
    await expect(button(p, 'Answer')).toBeVisible({ timeout: 3500 })
    await button(p, 'Decline').click()
  } finally {
    await a.close()
  }
})
test('presenting never starts the camera from a shortcut or mirrors screen content', async ({
  page: p,
}) => {
  await setup(p)
  await p.addInitScript(() =>
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      value: async () => {
        const c = document.createElement('canvas')
        const ctx = c.getContext('2d')!
        ctx.fillRect(0, 0, 50, 50)
        return c.captureStream(10)
      },
    }),
  )
  await p.goto('/')
  await signal(p)
  await create(p, 'Start an instant meeting')
  await button(p, 'Background').click()
  await p.getByRole('switch', { name: 'Mirror for others' }).click()
  await button(p, 'Done').click()
  await button(p, 'Present now').click()
  await expect(button(p, 'Stop presenting')).toBeVisible()
  await p.keyboard.press('Control+e')
  await p.waitForTimeout(100)
  expect(await p.evaluate(() => window.sources.length)).toBe(0)
  await expect(p.locator('.tile video')).not.toHaveAttribute('data-mirror-out', 'true')
  await button(p, 'Stop presenting').click()
  await expect(p.locator('.tile.live')).toHaveCount(0)
  await button(p, 'End call').click()
})
test('conference geometry, shared trays, two-way reactions, hand and timer', async ({ browser }) => {
  const a = await user(browser, 'Host'),
    b = await user(await guests(browser), 'Moon')
  try {
    await a.setViewportSize({ width: 1682, height: 1007 })
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(a, 1)
    const player = await a.locator('.tile:not(.local) video').elementHandle()
    const dock = a.locator('.call-dock')
    const bounds = () => dock.boundingBox()
    await expect.poll(bounds).toEqual({ x: 533, y: 927, width: 616, height: 72 })
    await button(a, 'Video options').click()
    await button(a, 'Device settings').click()
    await expect(a.getByRole('tab', { name: 'Video' })).toHaveAttribute('aria-selected', 'true', {
      timeout: 1000,
    })
    await button(a, 'Close').click()
    await button(a, 'Chat').click()
    await expect
      .poll(() => a.locator('.meeting-panel').boundingBox())
      .toEqual({ x: 1306, y: 64, width: 360, height: 855 })
    await expect.poll(bounds).toEqual({ x: 533, y: 927, width: 616, height: 72 })
    expect(await player!.evaluate((v) => v.isConnected)).toBe(true)
    await button(a, 'Close').click()
    await button(a, 'Raise hand').click()
    await expect(b.locator('.tile:not(.local) .tile-hand')).toBeVisible()
    await button(a, 'Lower hand').click()
    await expect(b.locator('.tile:not(.local) .tile-hand')).toHaveCount(0)
    await button(a, 'Send a reaction').click()
    await button(a, 'React Heart').click()
    await expect(b.locator('.tile:not(.local) .tile-reaction')).toHaveAttribute('data-reaction', 'Heart')
    await button(a, 'Meeting tools').click()
    await button(a, 'Adjust view').click()
    await expect(a.locator('.meeting-panel .call-layout-panel')).toBeVisible()
    await expect(a.locator('dialog[open]')).toHaveCount(0)
    await a.locator('.meeting-panel .rail-back').click()
    await button(a, 'Timer').click()
    await a.getByLabel('Minutes').fill('0')
    await a.getByLabel('Seconds').fill('10')
    await button(a, 'Start').click()
    await button(a, 'Cancel timer').click()
    await expect(button(a, 'Start')).toBeVisible()
  } finally {
    await a.close()
    await b.close()
  }
})
test('phone and tablet portrait and landscape controls stay reachable', async ({ page: p }) => {
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const views = [
    [320, 568],
    [375, 667],
    [402, 874],
    [768, 1024],
    [820, 1180],
    [834, 1210],
    [1024, 1366],
  ]
  const check = async (stage: string) => {
    for (const [w, h] of views)
      for (const [width, height] of [
        [w, h],
        [h, w],
      ]) {
        await p.setViewportSize({ width, height })
        await expect
          .poll(
            () =>
              p.evaluate((stage) => {
                const failed: string[] = []
                if (document.documentElement.scrollWidth > innerWidth) failed.push('overflow')
                for (const button of document.querySelectorAll<HTMLButtonElement>(
                  'button:not(:disabled)',
                )) {
                  const r = button.getBoundingClientRect()
                  if (!r.width || !r.height || (r.y >= innerHeight && stage !== 'call')) continue
                  const x = r.x + r.width / 2,
                    y = r.y + r.height / 2
                  if (stage !== 'call' && y > innerHeight) continue
                  if (!button.contains(document.elementFromPoint(x, y)))
                    failed.push(button.getAttribute('aria-label') || button.innerText)
                }
                return failed
              }, stage),
            { message: stage + ' ' + width + '×' + height, timeout: 2200 },
          )
          .toEqual([])
      }
  }
  await home(p)
  await check('home')
  await p.setViewportSize({ width: 375, height: 667 })
  await button(p, 'Main menu').click()
  await p.getByRole('menuitem', { name: 'Calls' }).click()
  await check('calls')
  await button(p, 'Camera preview').click()
  await check('preview')
  await button(p, 'Create invite').click()
  await p.getByLabel('Share code').waitFor()
  await button(p, 'Close').click()
  await check('call')
  await p.setViewportSize({ width: 402, height: 874 })
  await button(p, 'Call options').click()
  await button(p, 'Meeting tools').click()
  await button(p, 'Timer').click()
  await expect(p.getByLabel('Minutes')).toHaveValue('5')
  await button(p, 'Close').click()
  await button(p, 'End call').click()
})
test('keyboard, permissions and late clipboard results do not leak across screens', async ({
  page: p,
}) => {
  await home(p)
  await button(p, 'Help and permissions').click()
  await p.getByRole('button', { name: /Camera.*Try now/ }).click()
  await expect(p.locator('.local.live')).toBeVisible()
  await button(p, 'Return to home screen').click()
  expect(await p.evaluate(() => window.sources.every((t) => t.readyState === 'ended'))).toBe(true)
  await signal(p)
  await create(p, 'Start an instant meeting')
  await p.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: () =>
          new Promise((_, reject) =>
            window.addEventListener('late-denial', () => reject(Error('denied'))),
          ),
      },
    }),
  )
  await button(p, 'Copy joining info').click()
  await button(p, 'End call').click()
  await p.evaluate(() => window.dispatchEvent(new Event('late-denial')))
  await expect(button(p, 'Rejoin')).toBeVisible()
  await expect(p.locator('dialog[open]')).toHaveCount(0)
})
test('preview device menus remain accessible and closed menus do not block options', async ({
  page: p,
}) => {
  await setup(p)
  await p.goto('/?view=preview')
  for (const action of ['Select microphone', 'Select speaker', 'Select camera']) {
    await button(p, action).click()
    const menu = p.getByRole('menu', { name: action })
    await expect(menu.getByRole('menuitemradio', { checked: true })).toHaveCount(1)
    await p.keyboard.press('Escape')
    await expect(button(p, action)).toBeFocused()
  }
  await button(p, 'Settings').click()
  for (const name of ['Video', 'Audio', 'Reactions', 'Captions', 'Translation', 'General']) {
    await p.getByRole('tab', { name, exact: true }).click()
    await expect(p.getByRole('tabpanel', { name, exact: true })).toBeVisible()
  }
  await button(p, 'Done').click()
  await button(p, 'Background').click()
  await button(p, 'Filters').click()
  await button(p, 'Studio').click()
  await expect(p.getByRole('slider', { name: 'Lighting' })).toHaveValue('38')
  await button(p, 'None').click()
  await expect(p.getByRole('slider', { name: 'Lighting' })).toHaveValue('0')
})
test('dialed screen sharing exposes Stop on both phone and desktop layouts and releases the source', async ({
  browser,
}) => {
  const a = await browser.newPage()
  const b = await user(await guests(browser), 'Moon')
  try {
    await setup(a)
    await a.addInitScript(() =>
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
        value: async () => {
          const c = document.createElement('canvas'),
            ctx = c.getContext('2d')!
          const stream = c.captureStream(10)
          window.sources.push(...stream.getTracks())
          let n = 0
          const timer = setInterval(() => {
            if (!stream.active) {
              clearInterval(timer)
              return
            }
            ctx.fillRect(0, 0, n++, 50)
          }, 75)
          return stream
        },
      }),
    )
    await a.goto('/?view=preview')
    await Promise.all([signal(a), signal(b)])
    await expect(b.locator('.your-number i.ready')).toBeVisible()
    await a
      .getByLabel('Their six-digit code')
      .fill(await b.locator('.your-number span:not(.icon)').innerText())
    await button(a, 'Dial').click()
    await button(b, 'Answer').click()
    await connected(a, 1)
    await button(a, 'Call options').click()
    await button(a, 'Raise hand').click()
    await expect(b.locator('.hand-note')).toBeVisible({ timeout: 2000 })
    await button(a, 'Call options').click()
    await button(a, 'Present now').click()
    await expect(button(a, 'Stop presenting')).toBeVisible({ timeout: 2200 })
    await expect(b.locator('.tile:not(.local).live')).toBeVisible()
    await a.setViewportSize({ width: 375, height: 667 })
    await button(a, 'Stop presenting').click()
    await expect
      .poll(() => a.evaluate(() => window.sources.every((t) => t.readyState === 'ended')))
      .toBe(true)
    await expect(b.locator('.tile:not(.local).live')).toHaveCount(0)
  } finally {
    await a.close()
    await b.close()
  }
})
test('on-device captions recover from graph failure and follow late incoming audio without local mic capture', async ({
  browser,
}) => {
  const a = await browser.newPage()
  const b = await user(await guests(browser), 'Voice')
  try {
    await setup(a)
    await a.addInitScript(() => {
      let first = true
      class Speech {
        static available() {
          return Promise.resolve('available')
        }
        get processLocally() {
          return true
        }
        set processLocally(v: boolean) {
          if (!v) throw Error('Network access')
        }
        constructor() {
          if (first) {
            first = false
            throw Error('Unsupported')
          }
        }
        start(track: MediaStreamTrack) {
          if (track.kind !== 'audio') throw Error('bad track')
          this.onresult({ results: [[{ transcript: 'Test caption' }]] })
        }
        onresult: (event: unknown) => void = () => {}
        abort() {}
      }
      Object.defineProperty(window, 'SpeechRecognition', { value: Speech })
    })
    await a.goto('/?view=preview')
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(a, 1)
    const toggle = async () => {
      await button(a, 'Captions').click()
      await button(a, 'Turn on captions').click()
    }
    await toggle()
    await expect(a.locator('.spoken')).toHaveText('Waiting for another microphone')
    await button(b, 'Unmute').click()
    await expect(a.locator('.spoken')).toContainText('Captions stopped')
    await toggle()
    await expect(a.locator('.spoken')).toHaveText('Test caption')
    expect(await a.evaluate(() => window.sources.length)).toBe(0)
    await button(a, 'End call').click()
    await expect(a.locator('.spoken')).toHaveCount(0)
  } finally {
    await a.close()
    await b.close()
  }
})
test('closing a rail through a breakpoint does not leave an invisible modal', async ({ page: p }) => {
  await setup(p)
  await p.goto('/?view=preview')
  await button(p, 'Create invite').click()
  await p.getByLabel('Share code').waitFor()
  await button(p, 'Close').click()
  await button(p, 'Chat').click()
  await p.locator('.chat-rail').waitFor()
  await p.evaluate(() => {
    const dialog = document.querySelector('dialog')!
    dialog.querySelector<HTMLButtonElement>('[aria-label=Close]')!.click()
    dialog.getAnimations().forEach((a) => a.pause())
  })
  await p.setViewportSize({ width: 667, height: 375 })
  await expect(p.locator('dialog[open]')).toHaveCount(0, { timeout: 1600 })
  await button(p, 'End call').click()
  await expect(p.locator('html')).not.toHaveClass(/has-modal/)
})
test('a partial contact search never guesses the code to dial', async ({ page: p }) => {
  await home(p)
  await signal(p)
  await button(p, 'Calls').click()
  await expect(p.locator('.call-shortcuts b')).toHaveText(/^\d{6}$/)
  const code = await p.locator('.call-shortcuts b').innerText()
  await button(p, 'Add contact').click()
  await p.getByLabel('Name', { exact: true }).fill('Test')
  await p.getByLabel('Ripple code', { exact: true }).fill(code)
  await button(p, 'Save').click()
  await expect(p.locator('.agenda-item')).toHaveCount(1)
  const search = p.getByLabel('Search contacts or dial')
  await search.fill(code.slice(0, 4))
  await search.press('Enter')
  await expect(p.locator('.home')).toBeVisible()
  await expect(button(p, 'Answer')).toHaveCount(0)
  await button(p, 'Dial').click()
  await expect(button(p, 'Answer')).toBeVisible()
  await button(p, 'Decline').click()
})
test('tablet preview and four equal device pickers match the signed-in reference', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 825, height: 990 })
  await home(p)
  await signal(p)
  await p.getByLabel('Enter a code or link').fill(compact(token()))
  await button(p, 'Join').click()
  const box = () =>
    p
      .locator(
        '.prejoin .board,.prejoin .device-bar .choice-trigger,.prejoin .effects-link,.invited .primary',
      )
      .evaluateAll((nodes) =>
        nodes.map((el) => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return [Math.floor(x), Math.round(y), width, height]
        }),
      )
  await expect.poll(box, { timeout: 1600 }).toEqual([
    [188, 72, 448, 252],
    [188, 344, 106, 32],
    [302, 344, 106, 32],
    [416, 344, 106, 32],
    [530, 344, 106, 32],
    [292, 458, 240, 56],
  ])
})
