// Local, synthetic camera only. No physical input or signaling service.
import { chromium, firefox, webkit } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { cpuDelta } from './metrics.mjs'

const engines = { chromium, webkit, firefox }
const engine = engines[process.argv[2] || 'chromium']
const portrait = process.argv.includes('--portrait')
const peer = process.argv.includes('--peer')
const fps = Number(process.env.BLUR_FPS ?? 24)
assert.ok([5, 10, 15, 24, 30, 60].includes(fps))
const seconds = Number(process.env.BLUR_SECONDS ?? 4)
assert.ok(engine && Number.isFinite(seconds) && seconds >= 2 && seconds <= 30)
const server = await preview({
  build: { outDir: process.env.BLUR_DIST || 'dist' },
  preview: { host: '127.0.0.1', port: 0 },
})
const options =
  engine === chromium
    ? { args: ['--mute-audio', '--use-fake-device-for-media-stream'] }
    : engine === firefox
      ? { firefoxUserPrefs: { 'media.volume_scale': '0.0', 'media.navigator.streams.fake': true } }
      : {}
const browser = await engine.launch(options)
const issues = []
const round = (n) => Math.round(n * 100) / 100
function quantile(a, p) {
  return a.length ? round(a.sort((x, y) => x - y)[Math.ceil(a.length * p) - 1]) : null
}
const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
async function open(instance = browser) {
  const p = await instance.newPage({ viewport: { width: 1100, height: 800 } })
  p.setDefaultTimeout(12000)
  p.on('pageerror', (err) => issues.push(err.message))
  p.on('console', (msg) => {
    if (['warning', 'error'].includes(msg.type())) issues.push(msg.text())
  })
  await p.addInitScript(
    ({ fps, portrait }) => {
      localStorage.setItem('ripple:sounds:v1', JSON.stringify({ ring: false, effects: false }))
      window.pcs = []
      window.RTCPeerConnection = class extends RTCPeerConnection {
        constructor(...args) {
          super(...args)
          window.pcs.push(this)
        }
      }
      const m = (window.meter = { frames: 0, stamps: [], work: [], depth: 0, maxDepth: 0 })
      window.Worker = class extends Worker {
        constructor(url, o) {
          super(url, o)
          if (!String(url).includes('portrait.worker')) return
          let sent
          const send = this.postMessage.bind(this)
          this.postMessage = (data, ...rest) => {
            if (data.frame) {
              sent = performance.now()
              m.maxDepth = Math.max(m.maxDepth, ++m.depth)
            }
            return send(data, ...rest)
          }
          this.addEventListener('message', (e) => {
            if (e.data.frame) {
              m.depth--
              m.work.push(performance.now() - sent)
            }
          })
        }
      }
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async ({ video }) => {
          if (!video) throw Error('Only synthetic video is available')
          m.start = performance.now()
          const canvas = document.createElement('canvas')
          canvas.width = portrait ? 540 : 960
          canvas.height = portrait ? 960 : 540
          const ctx = canvas.getContext('2d', { alpha: false })
          ctx.scale(canvas.width / 960, canvas.height / 540)
          const media = canvas.captureStream()
          m.input = media.getVideoTracks()[0]
          const draw = () => {
            if (!media.active) return
            const k = ++m.frames
            m.stamps[k % 256] = performance.now()
            ctx.fillStyle = '#336699'
            ctx.fillRect(0, 0, 960, 540)
            ctx.fillStyle = '#e7e7c2'
            for (let x = (k % 40) - 40; x < 960; x += 40) ctx.fillRect(x, 260, 20, 280)
            const bits = k & 255
            for (let i = 0; i < 8; i++) {
              ctx.fillStyle = bits & (1 << i) ? '#eee' : '#111'
              ctx.fillRect(i * 120, 0, 120, 245)
            }
            window.setTimeout(draw, Math.max(1, m.start + (1000 * k) / fps - performance.now()))
          }
          draw()
          return media
        },
      })
    },
    { fps, portrait },
  )
  await p.goto(server.resolvedUrls.local[0] + '?view=preview')
  return p
}
async function connect(a, b) {
  await click(a, 'Create invite')
  const invite = await a.getByLabel('Share code').inputValue()
  await click(b, 'Use invite')
  await b.getByLabel('Invite link').fill(invite)
  await click(b, 'Join call')
  const reply = await b.getByLabel('Share code').inputValue()
  await a.getByLabel('Their reply').fill(reply)
  await click(a, 'Connect')
  await b.locator('.tile.live:not(.local)').waitFor()
}
async function incoming(page) {
  return page.evaluate(async () => {
    const pc = window.pcs.find((c) => c.connectionState === 'connected')
    const stats = await pc.getStats()
    const video = [...stats.values()].find(
      (r) => r.type === 'inbound-rtp' && (r.kind ?? r.mediaType) === 'video',
    )
    return {
      decoded: video.framesDecoded,
      at: video.timestamp,
      size: [video.frameWidth, video.frameHeight],
    }
  })
}
async function windowStats(p, mode) {
  const r = await p.evaluate(
    async ({ mode, ms }) => {
      const m = window.meter
      const v = document.querySelector('.local video')
      const slider = document.querySelector('input[type=range]')
      const c = document.createElement('canvas')
      c.width = 8
      c.height = 1
      const ctx = c.getContext('2d', { willReadFrequently: true })
      const times = [],
        ages = []
      let edits = 0,
        previous = -1
      const timer =
        mode === 'drag'
          ? setInterval(() => {
              slider.value = 4 + (edits++ % 25)
              slider.dispatchEvent(new Event('input', { bubbles: true }))
            }, 16)
          : 0
      function present(now) {
        times.push(now)
        if (mode === 'age') {
          ctx.drawImage(v, 0, v.videoHeight * 0.18, v.videoWidth, 1, 0, 0, 8, 1)
          const pixels = ctx.getImageData(0, 0, 8, 1).data
          let value = 0
          for (let i = 0; i < 8; i++) if (pixels[i * 4] > 127) value |= 1 << i
          if (value !== previous && m.stamps[value] !== undefined)
            ages.push(performance.now() - m.stamps[value])
          previous = value
        }
        ticket = v.requestVideoFrameCallback(present)
      }
      m.work = []
      const start = performance.now(),
        first = m.frames
      let ticket = v.requestVideoFrameCallback(present)
      await new Promise((resolve) => setTimeout(resolve, ms))
      v.cancelVideoFrameCallback(ticket)
      clearInterval(timer)
      const end = performance.now()
      return {
        ms: end - start,
        edits,
        inputs: m.frames - first,
        work: m.work,
        depth: m.maxDepth,
        frames: times.length,
        gaps: [...times, end].map((t, i) => t - (i ? times[i - 1] : start)),
        ages,
        width: v.videoWidth,
        height: v.videoHeight,
      }
    },
    { mode, ms: seconds * 1000 },
  )
  const fps = (n) => round((n * 1000) / r.ms)
  return {
    mode,
    ms: round(r.ms),
    inputFps: fps(r.inputs),
    workerFps: fps(r.work.length),
    presentedFps: fps(r.frames),
    maxInFlight: r.depth,
    size: [r.width, r.height],
    workerMedianMs: quantile(r.work, 0.5),
    workerP95Ms: quantile(r.work, 0.95),
    gapP95Ms: quantile(r.gaps, 0.95),
    longestGapMs: quantile(r.gaps, 1),
    edits: r.edits,
    ...(mode === 'age'
      ? {
          uniqueFps: fps(r.ages.length),
          ageMedianMs: quantile(r.ages, 0.5),
          ageP95Ms: quantile(r.ages, 0.95),
        }
      : {}),
  }
}
const receiver = peer
  ? await chromium.launch({ args: ['--mute-audio', '--use-fake-device-for-media-stream'] })
  : null
const report = {
  fps,
  peer,
  portrait,
  engine: engine.name(),
  version: browser.version(),
  seconds,
  windows: [],
  issues,
}
try {
  const a = await open()
  const cdp = engine === chromium ? await browser.newBrowserCDPSession() : null
  const cpu = async () => (cdp ? (await cdp.send('SystemInfo.getProcessInfo')).processInfo : null)
  if (fps !== 24) {
    await click(a, 'Settings')
    await click(a, 'Call quality')
    await click(a.getByRole('group', { name: 'Send FPS' }), fps + ' fps')
    await click(a, 'Done')
  }
  await click(a, 'Background')
  await click(a, 'Blur')
  await click(a, 'Done')
  await click(a, 'Start video')
  await a.locator('.local.live').waitFor({ timeout: 20000 })
  report.firstPreviewMs = await a.evaluate(() => Math.round(performance.now() - window.meter.start))
  const b = receiver ? await open(receiver) : null
  if (b) await connect(a, b)
  for (const mode of peer ? [12, 'drag'] : [12, 4, 28, 'age', 'drag']) {
    if (mode !== 12) {
      await click(a, 'Background')
      if (mode !== 'drag') {
        await a.getByRole('slider', { name: 'Blur strength' }).evaluate(
          (el, n) => {
            el.value = n
            el.dispatchEvent(new Event('input', { bubbles: true }))
          },
          String(mode === 'age' ? 12 : mode),
        )
        await click(a, 'Done')
      }
    }
    await a.waitForTimeout(720)
    const first = b ? await incoming(b) : null
    const start = await cpu()
    const result = await windowStats(a, mode)
    const end = await cpu()
    if (b) {
      const last = await incoming(b)
      result.decodedFps = round((1000 * (last.decoded - first.decoded)) / (last.at - first.at))
      assert.ok(Number.isFinite(result.decodedFps) && last.at > first.at)
      result.decodedSize = last.size
    }
    const spent = start && end ? cpuDelta(start, end) : null
    if (spent !== null) {
      result.cpuMsPerSecond = round((spent * 1e6) / result.ms)
      result.cpuMsPerFrame = result.presentedFps
        ? round(result.cpuMsPerSecond / result.presentedFps)
        : null
    }
    report.windows.push(result)
    if (mode === 'drag') await click(a, 'Done')
  }
  await click(a, 'Stop video')
  await a.waitForFunction(() => window.meter.input.readyState === 'ended')
  const closedAt = performance.now()
  const portraits = () => a.workers().filter((w) => w.url().includes('portrait.worker')).length
  while (portraits() && performance.now() - closedAt < 2000) await a.waitForTimeout(25)
  report.workersAfterStop = portraits()
  assert.equal(report.workersAfterStop, 0)
  assert.deepEqual(issues, [])
} finally {
  console.log(JSON.stringify(report, null, 2))
  await receiver?.close()
  await browser.close()
  await server.close()
}
