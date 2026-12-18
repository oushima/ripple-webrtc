// Explicit, opt-in post-deploy check. Both peers use generated media.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
const [site, service] = process.argv.slice(2).map((s) => new URL(s))
assert.ok(site?.protocol === 'https:' && service?.protocol === 'https:' && site.pathname.endsWith('/'))
const browser = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
})
const issues = []
const requests = []
const sockets = []
const btn = (page, name) => page.getByRole('button', { name, exact: true })
async function visit(url, name) {
  const page = await browser.newPage()
  page.setDefaultTimeout(25000)
  page.on('console', (message) => {
    if (['warning', 'error'].includes(message.type())) issues.push(message.type())
  })
  page.on('pageerror', () => issues.push('page error'))
  page.on('request', (req) => requests.push(new URL(req.url())))
  page.on('websocket', (ws) => sockets.push(new URL(ws.url())))
  const response = await page.goto(url)
  assert.equal(response.status(), 200)
  const input = page.getByRole('textbox', { name: 'Your name', exact: true })
  if (await input.isVisible()) await input.fill(name)
  else {
    await btn(page, 'Edit display name').first().click()
    await page.getByRole('textbox', { name: 'Display name', exact: true }).fill(name)
    await btn(page, 'Done').click()
    await expect(page.getByRole('dialog')).not.toBeVisible()
  }
  return page
}
try {
  const host = await visit(site.href, 'Sky')
  await btn(host, 'Settings').click()
  const toggle = host.getByRole('switch', { name: 'Self-hosted signaling' })
  if ((await toggle.getAttribute('aria-checked')) === 'true') await toggle.click()
  await btn(host, 'Close').click()
  await expect(host.getByRole('dialog')).not.toBeVisible()
  await btn(host, 'Create invite').waitFor()
  const directRequests = requests.length
  const before = sockets.length
  await btn(host, 'Create invite').click()
  await host.getByLabel('Share code').waitFor()
  await btn(host, 'Close').click()
  await btn(host, 'End call').click()
  await btn(host, 'Create invite').waitFor()
  assert.equal(sockets.length, before)
  assert.ok(requests.slice(directRequests).every((url) => url.origin === site.origin))
  console.log('Direct mode made no signaling requests.')
  await btn(host, 'Settings').click()
  await host.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await btn(host, 'Close').click()
  await expect(host.getByRole('dialog')).not.toBeVisible()
  await btn(host, 'Share link').click()
  const link = new URL(await host.getByLabel('Share code').inputValue())
  assert.equal(link.origin + link.pathname, site.href)
  assert.ok(/^#[\w-]{22}$/.test(link.hash) && !link.search)
  await btn(host, 'Enter').click()
  const guest = await visit(link.href, 'Valley')
  await btn(guest, 'Enter').click()
  for (const page of [host, guest]) {
    await page.locator('.tile:not(.local) .pin').waitFor()
    await btn(page, 'Start video').click()
    await btn(page, 'Unmute').click()
  }
  const media = (page) =>
    page.evaluate(() => {
      const tile = document.querySelector('.tile:not(.local)')
      const v = tile.querySelector('video')
      return {
        frames: v.getVideoPlaybackQuality().totalVideoFrames,
        audio: tile.querySelector('audio').currentTime,
      }
    })
  for (const page of [host, guest]) {
    const before = await media(page)
    await expect
      .poll(
        async () => {
          const after = await media(page)
          return after.frames > before.frames && after.audio > before.audio
        },
        { timeout: 20000 },
      )
      .toBe(true)
  }
  await btn(host, 'Background').click()
  await btn(host, 'Blur').click()
  await btn(host, 'Close').click()
  await host.locator('.local.live').waitFor()
  await expect
    .poll(() => requests.some((url) => url.pathname === site.pathname + 'model.json'))
    .toBe(true)
  await expect.poll(() => requests.some((url) => url.pathname.endsWith('.wasm'))).toBe(true)
  await btn(guest, 'End call').click()
  await host.locator('.tile:not(.local)').waitFor({ state: 'detached' })
  await btn(host, 'End call').click()
  assert.ok(requests.some((url) => url.origin === service.origin && url.pathname === '/healthz'))
  assert.ok(requests.every((url) => url.origin === site.origin || url.origin === service.origin))
  assert.ok(
    sockets.length >= 2 && sockets.every((url) => url.href === 'wss://' + service.host + '/signal'),
  )
  assert.deepEqual(issues, [])
  console.log(
    'Split hosting passed. Shared invitation, query-free sockets, two-way media, background worker, model, WASM and departure verified.',
  )
} finally {
  await browser.close()
}
