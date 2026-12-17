import {
  instrument,
  remainingMedia,
  summarizeStats,
  verifyRelay,
  cpuDelta,
  previewFrames,
} from './metrics.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const soak = process.argv.includes('--soak')
const relayOnly = process.argv.includes('--relay')
const {
  RIPPLE_TEST_TURN_URL: relayUrl,
  RIPPLE_TEST_TURN_USER: relayUser,
  RIPPLE_TEST_TURN_PASSWORD: relayPassword,
} = process.env
if (relayOnly)
  assert.ok(
    /^turns?:/.test(relayUrl ?? '') && relayUser && relayPassword,
    'Provide a test TURN URL, username and password in the environment.',
  )
const soakSeconds = Number(process.env.RIPPLE_SOAK_SECONDS ?? 60)
assert.ok(
  Number.isInteger(soakSeconds) && soakSeconds >= 5 && soakSeconds <= 3600 && soakSeconds % 5 === 0,
  'Use a multiple of five seconds between 5 and 3600',
)
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const browser = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
})
const issues = []
const round = (n) => Math.round(n * 100) / 100
const p95 = (arr) => round(arr.sort((a, b) => a - b)[Math.ceil(arr.length * 0.95) - 1] ?? 0)
const click = (p, label) =>
  p
    .getByRole('button', {
      name:
        label === 'Camera'
          ? /^(Start video|Stop video|Camera)$/
          : label === 'Microphone'
            ? /^(Mute|Unmute|Microphone)$/
            : label,
      exact: true,
    })
    .click()
const report = { browser: browser.version(), samples: [], calls: [], releases: [], issues }
async function open(name) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.setDefaultTimeout(15000)
  page.on('pageerror', (err) => issues.push(err.message))
  page.on('console', (msg) => {
    if (['warning', 'error'].includes(msg.type())) issues.push(msg.text())
  })
  await page.addInitScript(instrument, relayOnly)
  await page.goto(server.resolvedUrls.local[0] + '?view=preview')
  await page.getByLabel('Your name').fill(name)
  return page
}
async function configureRelay(page) {
  await click(page, 'Settings')
  await page.getByRole('switch', { name: 'STUN or TURN' }).click()
  await page.getByLabel('Server addresses').fill(relayUrl)
  await page.getByLabel('TURN username').fill(relayUser)
  await page.getByLabel('TURN password').fill(relayPassword)
  await click(page, 'Done')
  await page.locator('dialog').waitFor({ state: 'hidden' })
}
async function stats(page) {
  const entries = await page.evaluate(async () => {
    const link = Array.from(window.peers).find((p) => p.connectionState === 'connected')
    if (!link) throw Error('Missing media connection')
    const rows = await link.getStats()
    return Array.from(rows).filter(([, r]) =>
      ['transport', 'inbound-rtp', 'candidate-pair', 'local-candidate'].includes(r.type),
    )
  })
  return summarizeStats(new Map(entries))
}
async function release(page) {
  await page.getByRole('button', { name: 'Create invite' }).waitFor()
  const result = await page.evaluate(remainingMedia)
  assert.deepEqual(result, { liveTracks: 0, openPeers: 0, attached: 0 })
  return result
}
try {
  const a = await open('River')
  const cdp = await a.context().newCDPSession(a)
  const root = await browser.newBrowserCDPSession()
  await cdp.send('Performance.enable')
  const cpu = async () => {
    const metrics = await cdp.send('Performance.getMetrics')
    const processes = await root.send('SystemInfo.getProcessInfo')
    return {
      main: metrics.metrics.find((r) => r.name === 'TaskDuration').value,
      all: processes.processInfo,
    }
  }
  async function sample(name, ms = 4000) {
    await a.waitForTimeout(600)
    const before = await cpu()
    const data = await a.evaluate(async (duration) => {
      const gaps = []
      let previous
      const start = performance.now()
      const video = document.querySelector('.local video')
      const initial = video.getVideoPlaybackQuality()
      await new Promise((resolve) => {
        function frame(t) {
          if (previous !== undefined) gaps.push(t - previous)
          previous = t
          if (t - start >= duration) resolve()
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      })
      return {
        elapsed: performance.now() - start,
        gaps,
        initial: {
          totalVideoFrames: initial.totalVideoFrames,
          droppedVideoFrames: initial.droppedVideoFrames,
        },
        final: (({ totalVideoFrames, droppedVideoFrames }) => ({
          totalVideoFrames,
          droppedVideoFrames,
        }))(video.getVideoPlaybackQuality()),
      }
    }, ms)
    const after = await cpu()
    const row = {
      name,
      ms: Math.round(data.elapsed),
      mainMs: round((after.main - before.main) * 1000),
      browserCpuSeconds: cpuDelta(before.all, after.all),
      rafP95ms: p95(data.gaps),
      over34ms: data.gaps.filter((n) => n > 34).length,
      ...previewFrames(data.initial, data.final, data.elapsed),
    }
    report.samples.push(row)
  }
  if (!soak && !relayOnly) {
    await sample('Animated')
    await click(a, 'Background')
    await click(a, 'Black')
    await click(a, 'Done')
    await sample('Black')
    await click(a, 'Camera')
    await a.locator('.local.live').waitFor()
    await sample('Original')
    for (const name of ['Aura', 'Blur']) {
      await click(a, 'Background')
      await click(a, name)
      await click(a, 'Done')
      await a.locator('.local.live').waitFor()
      await sample(name)
    }
    await click(a, 'Camera')
    await click(a, 'Background')
    await click(a, 'Original')
    await click(a, 'Animated')
    await click(a, 'Done')
  }
  const b = await open('Meadow')
  const second = await b.context().newCDPSession(b)
  const cycles = soak ? 10 : relayOnly ? 1 : 2
  if (relayOnly) await Promise.all([a, b].map(configureRelay))
  for (let i = 0; i < cycles; i++) {
    const start = performance.now()
    await click(a, 'Create invite')
    const invite = await a.getByLabel('Share code').inputValue()
    await click(b, 'Use invite')
    await b.getByLabel('Invite link').fill(invite)
    await click(b, 'Join call')
    const reply = await b.getByLabel('Share code').inputValue()
    await a.getByLabel('Their reply').fill(reply)
    const sent = performance.now()
    await click(a, 'Connect')
    await Promise.all([a, b].map((p) => p.locator('.tile:not(.local) .pin').waitFor()))
    const joined = performance.now()
    for (const p of [a, b]) {
      await click(p, 'Camera')
      await click(p, 'Microphone')
    }
    await Promise.all([a, b].map((p) => p.locator('.tile.live:not(.local)').waitFor()))
    const row = {
      round: i + 1,
      setupMs: round(joined - start),
      replyToConnectedMs: round(joined - sent),
      windows: [],
    }
    const windows = soak && i === 0 ? soakSeconds / 5 : 1
    for (let n = 0; n < windows; n++) {
      const startMs = performance.now()
      const left = await Promise.all([stats(a), stats(b)])
      if (!soak && i === 0) await sample('Two-way media')
      else await a.waitForTimeout(soak && i === 0 ? 5000 : 1500)
      const right = await Promise.all([stats(a), stats(b)])
      const seconds = (performance.now() - startMs) / 1000
      row.windows.push(
        right.map((r, j) => {
          const l = left[j]
          if (relayOnly) verifyRelay(l, r)
          assert.ok(r.packets > l.packets && r.frames > l.frames, 'Media stopped advancing')
          return {
            duration: round(seconds),
            path: r.candidate,
            fps: round((r.frames - l.frames) / seconds),
            audioPackets: r.packets - l.packets,
            lost: r.lost - l.lost,
            kbps: round(((r.bytes - l.bytes) * 0.008) / seconds),
            jitterMs: r.jitterMs,
            rttMs: r.rttMs,
          }
        }),
      )
    }
    report.calls.push(row)
    await click(a, 'End call')
    await b.locator('.tile:not(.local)').waitFor({ state: 'detached' })
    await click(b, 'End call')
    const releases = await Promise.all([release(a), release(b)])
    const pages = await Promise.all(
      [cdp, second].map(async (session) => {
        await session.send('HeapProfiler.collectGarbage')
        const heap = await session.send('Runtime.getHeapUsage')
        const counts = await session.send('Memory.getDOMCounters')
        return {
          jsHeapMiB: round(heap.usedSize / 1048576),
          nodes: counts.nodes,
          listeners: counts.jsEventListeners,
        }
      }),
    )
    report.releases.push({ releases, pages })
  }
  const delays = (await Promise.all([a, b].map((p) => p.evaluate(() => window.paintDelays)))).flat()
  report.clickToFrame = { count: delays.length, p95Ms: p95(delays), maxMs: round(Math.max(...delays)) }
  assert.deepEqual(issues, [])
} finally {
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
  await server.close()
}
