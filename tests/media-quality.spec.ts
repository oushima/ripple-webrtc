import { test, expect, user, guests, button, connected, code, type Page } from './fixtures'

async function panel(page: Page) {
  await button(page, 'Settings').click()
  await button(page, 'Call quality').click()
  await page.getByRole('group', { name: 'Send resolution' }).waitFor()
}
async function choose(page: Page, group: string, label: string) {
  const control = page
    .getByRole('group', { name: group, exact: true })
    .getByRole('button', { name: label, exact: true })
  await control.click()
  await expect(control).toHaveAttribute('aria-pressed', 'true')
}
async function counters(page: Page) {
  return page.evaluate(async () => {
    let audio = 0,
      video = 0
    for (const pc of window.pcs) {
      if (pc.connectionState !== 'connected') continue
      const stats = await pc.getStats()
      stats.forEach((r) => {
        if (r.type === 'inbound-rtp') {
          if ((r.kind ?? r.mediaType) === 'video') video += r.framesDecoded ?? 0
          else audio += r.packetsReceived ?? 0
        }
      })
    }
    return { audio, video }
  })
}

test('quality stays aligned and Back returns to the same settings row', async ({ browser }) => {
  const page = await user(browser, 'River')
  try {
    await page.setViewportSize({ width: 402, height: 632 })
    await button(page, 'Settings').click()
    const trigger = button(page, 'Call quality')
    await trigger.hover()
    await page.locator('.sheet-scroll').evaluate((el) => (el.scrollTop = 36))
    const top = await page.locator('.sheet-scroll').evaluate((el) => el.scrollTop)
    await trigger.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Call quality' })
    await expect(dialog).toBeVisible()
    await dialog.evaluate((el) =>
      Promise.all(
        el
          .getAnimations({ subtree: true })
          .filter((a) => a.effect?.getTiming().iterations === 1)
          .map((a) => a.finished.catch(() => {})),
      ),
    )
    for (const [width, height] of [
      [320, 568],
      [402, 632],
      [844, 390],
      [820, 1180],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height })
      const ok = await dialog.evaluate((el) => {
        const groups = Array.from(el.querySelectorAll('.quality-choices,.quality-tabs'))
        return (
          el.scrollWidth <= el.clientWidth + 1 &&
          groups.length === 6 &&
          groups.every((group) => {
            const cells = Array.from(group.querySelectorAll('button'))
            const rows = new Map<number, number>()
            for (const cell of cells) rows.set(cell.offsetTop, (rows.get(cell.offsetTop) ?? 0) + 1)
            return (
              new Set(rows.values()).size === 1 &&
              cells.every(
                (cell) =>
                  cell.offsetHeight >= 44 &&
                  Math.abs(cell.offsetWidth - cells[0].offsetWidth) <= 1 &&
                  cell.scrollWidth <= cell.clientWidth + 1,
              )
            )
          })
        )
      })
      expect(ok, String(width)).toBe(true)
    }
    await page.setViewportSize({ width: 402, height: 632 })
    await choose(page, 'Send FPS', '60 fps')
    await choose(page, 'Receive FPS', '60 fps')
    await expect(page.getByText(/960 × 540 at 60 fps/)).toBeVisible()
    await button(page, 'Back').click()
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
    await expect(trigger).toBeFocused()
    await expect
      .poll(() => page.locator('.sheet-scroll').evaluate((el) => el.scrollTop))
      .toBeCloseTo(top, 0)
    await trigger.click()
    await expect(
      page.getByRole('group', { name: 'Send FPS' }).getByRole('button', { name: '60 fps' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await button(page, 'Close').click()
    await expect(page.getByRole('dialog')).not.toBeVisible()
  } finally {
    await page.close()
  }
})

test('black mode covers the entire tile and settings rows stay still while pressed', async ({
  browser,
}) => {
  const page = await user(browser, 'River')
  try {
    await page.setViewportSize({ width: 402, height: 688 })
    await button(page, 'Background').click()
    await button(page, 'Black').click()
    await button(page, 'Done').click()
    const tile = page.locator('.tile.local')
    await expect(tile).toHaveCSS('background-color', 'rgb(0, 0, 0)', { timeout: 1700 })
    await expect(tile.locator('.aura')).toHaveCSS('opacity', '0')
    await expect(tile.locator('.grain')).toHaveCSS('opacity', '0')
    await button(page, 'Settings').click()
    const row = button(page, 'Call quality')
    await row.hover()
    await page.mouse.down()
    await expect(row).toHaveCSS('transform', 'none')
    await page.mouse.up()
    await button(page, 'Back').click()
    await expect(row).toBeFocused()
    await button(page, 'Camera and microphone').click()
    await button(page, 'Back').click()
    await expect(button(page, 'Camera and microphone')).toBeFocused()
  } finally {
    await page.close()
  }
})

test('quality controls are usable on a phone and never start a device', async ({ browser }) => {
  const page = await user(browser, 'Host')
  try {
    await page.setViewportSize({ width: 320, height: 568 })
    await panel(page)
    await choose(page, 'Send resolution', '1080p')
    await choose(page, 'Receive resolution', '360p')
    await choose(page, 'Send FPS', '10 fps')
    await choose(page, 'Total video upload', '0.5 Mbps')
    await expect(page.getByText(/1920 × 1080 at 10 fps/)).toBeVisible()
    expect(
      await page.locator('dialog').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1)
    await button(page, 'Audio').click()
    await choose(page, 'Microphone bitrate', 'High')
    await expect(page.getByText(/96 kbps/)).toBeVisible()
    for (const sw of await page.getByRole('switch').all()) {
      await sw.click()
      await expect(sw).toHaveAttribute('aria-checked', 'false')
    }
    await button(page, 'Restore automatic settings').click()
    await button(page, 'Video').click()
    await expect(page.getByText(/960 × 540 at 24 fps/)).toBeVisible()
    expect(
      await page.evaluate(() => [window.sources.length, window.pcs.length, window.sockets.length]),
    ).toEqual([0, 0, 0])
  } finally {
    await page.close()
  }
})

test('receive limits apply independently and audio continues when one viewer stops video', async ({
  browser,
}) => {
  const visitors = await guests(browser)
  const host = await user(browser, 'River')
  await button(host, 'Settings').click()
  await host.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(host, 'Done').click()
  await button(host, 'Share link').click()
  const link = await code(host)
  await button(host, 'Enter').click()
  const a = await user(visitors, 'Reed', link),
    b = await user(visitors, 'Lake', link)
  try {
    await Promise.all([a, b].map((p) => button(p, 'Enter').click()))
    await Promise.all([a, b, host].map((p) => connected(p, 2)))
    await button(host, 'Camera').click()
    await button(host, 'Microphone').click()
    for (const p of [a, b]) await expect.poll(async () => (await counters(p)).video).toBeGreaterThan(0)
    await panel(a)
    await choose(a, 'Receive FPS', '5 fps')
    if (browser.browserType().name() === 'chromium') {
      await expect
        .poll(() =>
          host.evaluate(() =>
            window.pcs
              .map(
                (pc) =>
                  pc
                    .getSenders()
                    .find((s) => s.track?.kind === 'video')
                    ?.getParameters().encodings?.[0]?.maxFramerate,
              )
              .sort((a, b) => (a ?? 0) - (b ?? 0)),
          ),
        )
        .toEqual([5, 20])
    }
    await choose(a, 'Receive resolution', '180p')
    if (visitors.browserType().name() === 'chromium' && browser.browserType().name() === 'chromium') {
      await expect
        .poll(() =>
          a.evaluate(
            () => document.querySelector<HTMLVideoElement>('.tile.live:not(.local) video')?.videoHeight,
          ),
        )
        .toBe(180)
      await expect
        .poll(() =>
          b.evaluate(
            () => document.querySelector<HTMLVideoElement>('.tile.live:not(.local) video')?.videoHeight,
          ),
        )
        .toBeGreaterThan(180)
    }
    await choose(a, 'Receive resolution', 'Audio only')
    await expect
      .poll(() =>
        host.evaluate(
          () => window.pcs.filter((pc) => pc.getSenders().some((s) => s.track?.kind === 'video')).length,
        ),
      )
      .toBe(1)
    await expect(a.locator('.tile.live:not(.local)')).toHaveCount(0)
    const before = await counters(a),
      other = await counters(b)
    await expect.poll(async () => (await counters(a)).audio).toBeGreaterThan(before.audio)
    await expect.poll(async () => (await counters(b)).video).toBeGreaterThan(other.video)
    await choose(a, 'Receive FPS', 'Auto')
    await choose(a, 'Receive resolution', 'Auto')
    await expect(a.locator('.tile.live:not(.local)')).toHaveCount(1)
    const restored = await counters(a)
    await expect.poll(async () => (await counters(a)).video).toBeGreaterThan(restored.video)
    await panel(host)
    await choose(host, 'Send FPS', '10 fps')
    await choose(host, 'Total video upload', '0.5 Mbps')
    await button(host, 'Audio').click()
    await choose(host, 'Microphone bitrate', 'Data saver')
    if (browser.browserType().name() === 'chromium') {
      await expect
        .poll(() =>
          host.evaluate(() =>
            window.pcs.map((pc) =>
              pc
                .getSenders()
                .map((s) => s.getParameters().encodings?.[0]?.maxBitrate)
                .sort(),
            ),
          ),
        )
        .toEqual([
          [24000, 250000],
          [24000, 250000],
        ])
      await expect
        .poll(() =>
          host.evaluate(
            () =>
              window.pcs[0]
                .getSenders()
                .find((s) => s.track?.kind === 'video')
                ?.track?.getSettings().frameRate,
          ),
        )
        .toBeLessThanOrEqual(10)
    }
    await button(host, 'Live stats').click()
    await expect(host.locator('.quality-stats')).toHaveCount(2)
    await expect(host.locator('.quality-stats').first()).toContainText('kbps')
    await expect(host.locator('.quality-stats').first()).toContainText('fps')
    if (browser.browserType().name() === 'chromium')
      await expect(host.locator('.quality-stats').first()).toContainText('Ping')
    await button(host, 'Done').click()
  } finally {
    await Promise.all([host, a, b].map((p) => p.close()))
  }
})

test('audio-only viewers never get a camera track on join or recovery', async ({ browser }) => {
  const visitors = await guests(browser)
  const host = await user(browser, 'Host')
  await button(host, 'Settings').click()
  await host.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(host, 'Done').click()
  await button(host, 'Share link').click()
  const link = await code(host)
  await button(host, 'Enter').click()
  const guest = await user(visitors, 'Guest', link)
  try {
    await panel(guest)
    await choose(guest, 'Receive resolution', 'Audio only')
    await button(guest, 'Done').click()
    await button(host, 'Camera').click()
    await expect(host.locator('.local.live')).toHaveCount(1)
    await host.evaluate(() => {
      RTCRtpSender.prototype.replaceTrack = new Proxy(RTCRtpSender.prototype.replaceTrack, {
        apply(target, self, args) {
          if (args[0]?.kind === 'video') document.body.dataset.unwanted = 'yes'
          return Reflect.apply(target, self, args)
        },
      })
    })
    await button(guest, 'Enter').click()
    await connected(host, 1)
    await connected(guest, 1)
    await host.evaluate(() => {
      const pc = window.pcs[0]
      pc.close()
      pc.onconnectionstatechange?.call(pc, new Event('connectionstatechange'))
      window.channels[0].dispatchEvent(new Event('close'))
    })
    await connected(host, 1)
    await connected(guest, 1)
    expect(await host.evaluate(() => window.pcs.length)).toBeGreaterThan(1)
    expect(await host.locator('body').getAttribute('data-unwanted')).toBeNull()
    await panel(guest)
    await choose(guest, 'Receive resolution', 'Auto')
    await expect.poll(async () => (await counters(guest)).video).toBeGreaterThan(0)
  } finally {
    await Promise.all([host, guest].map((p) => p.close()))
  }
})
