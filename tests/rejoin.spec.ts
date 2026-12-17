import { test, expect, user, guests, button, connected, code, direct, type Page } from './fixtures'
async function checkActions(p: Page, confirm: string) {
  const panel = p.getByRole('dialog')
  for (const [width, height] of [
    [320, 568],
    [402, 760],
    [844, 390],
    [820, 1180],
    [1440, 900],
  ]) {
    await p.setViewportSize({ width, height })
    const geometry = await panel.evaluate((dialog, label) => {
      const actions = Array.from(dialog.querySelectorAll('button'))
      const get = (name: string) => actions.find((b) => b.textContent?.trim() === name)!
      const a = get('Cancel'),
        b = get(label)
      return {
        sameLine: a.offsetTop === b.offsetTop,
        left: a.offsetLeft + a.offsetWidth < b.offsetLeft,
        equal: Math.abs(a.offsetWidth - b.offsetWidth) <= 1,
        fit: [a, b].every((t) => t.offsetHeight >= 44 && t.scrollWidth <= t.clientWidth + 1),
      }
    }, confirm)
    expect(geometry, String(width)).toEqual({ sameLine: true, left: true, equal: true, fit: true })
  }
}
async function room(p: Page) {
  await button(p, 'Settings').click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Done').click()
  await button(p, 'Share link').click()
  const link = await code(p)
  await button(p, 'Enter').click()
  return link
}
test('reload offers one private rejoin with a new ID and no automatic media', async ({ browser }) => {
  const a = await user(browser, 'River')
  const link = await room(a)
  const b = await user(await guests(browser), 'Moon', link)
  try {
    await button(b, 'Enter').click()
    await connected(a, 1)
    await connected(b, 1)
    await button(a, 'Camera').click()
    await expect(b.locator('.tile:not(.local).live')).toBeVisible()
    const id = await a.evaluate(() => window.joinIds[0])
    await a.reload()
    await expect(a.getByRole('dialog', { name: 'Rejoin call?' })).toBeVisible()
    expect(
      await a.evaluate(() => [
        window.sockets.length,
        window.sources.length,
        window.pcs.length,
        sessionStorage.length,
      ]),
    ).toEqual([0, 0, 0, 0])
    await checkActions(a, 'Rejoin')
    await button(a, 'Rejoin').click()
    await connected(a, 1)
    await connected(b, 1)
    expect(await a.evaluate(() => window.joinIds[0])).not.toBe(id)
    expect(await a.evaluate(() => window.sources.length)).toBe(0)
    await button(a, 'Camera').click()
    const stream = b.locator('.tile:not(.local).live video')
    await expect(stream).toBeVisible()
    const t = await stream.evaluate((el: HTMLVideoElement) => el.currentTime)
    await expect.poll(() => stream.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(t)
    await b.reload()
    await button(b, 'Cancel').click()
    await expect(b.locator('dialog')).not.toBeVisible()
    await b.reload()
    await expect(b.locator('dialog')).not.toBeVisible()
    await button(a, 'End call').click()
    await a.reload()
    await expect(a.locator('dialog')).not.toBeVisible()
  } finally {
    await a.close()
    await b.close()
  }
})
test('direct refresh asks for a fresh invite without contacting a server', async ({ browser }) => {
  const a = await user(browser, 'First'),
    b = await user(await guests(browser), 'Second')
  try {
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(a, 1)
    await a.reload()
    await expect(a.getByText(/direct connection ends on refresh/)).toBeVisible()
    expect(
      await a.evaluate(() => [window.sockets.length, window.lines.length, window.sources.length]),
    ).toEqual([0, 0, 0])
    await checkActions(a, 'Use new invite')
    await button(a, 'Use new invite').click()
    await expect(a.getByLabel('Invite link')).toBeVisible()
  } finally {
    await a.close()
    await b.close()
  }
})

test('using Try now while fixing permissions cannot enable a sender on rejoin', async ({ browser }) => {
  const a = await user(browser, 'Host')
  const b = await user(await guests(browser), 'Moon', await room(a))
  try {
    await button(b, 'Enter').click()
    await connected(a, 1)
    await a.addInitScript(() =>
      Object.defineProperty(navigator, 'permissions', {
        configurable: true,
        value: {
          query: async ({ name }: { name: string }) => ({
            state: name === 'camera' ? 'denied' : 'granted',
          }),
        },
      }),
    )
    await a.reload()
    await button(a, 'Rejoin').click()
    await expect(a.getByRole('heading', { name: 'Before you connect' })).toBeVisible()
    await a.locator('dialog .rows button').first().click()
    await expect(a.locator('.local')).toHaveClass(/live/)
    await expect(button(a, 'Rejoin')).toBeVisible()
    await button(a, 'Rejoin').click()
    await connected(a, 1)
    await expect(a.locator('.local.live')).toHaveCount(0)
    expect(
      await a.evaluate(
        () =>
          window.sources.every((t) => t.readyState === 'ended') &&
          window.pcs.every((p) => p.getSenders().every((s) => !s.track)),
      ),
    ).toBe(true)
  } finally {
    await a.close()
    await b.close()
  }
})
