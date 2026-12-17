import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import {
  instrument,
  remainingMedia,
  summarizeStats,
  verifyRelay,
  cpuDelta,
  previewFrames,
} from './metrics.mjs'

test('both endpoints of a relay measurement window require selected relay paths', () => {
  const relay = { candidate: 'relay' },
    host = { candidate: 'host' }
  assert.throws(() => verifyRelay(host, relay))
  assert.throws(() => verifyRelay(relay, host))
  assert.doesNotThrow(() => verifyRelay(relay, relay))
})

test('the selected route wins even when another nominated candidate appears later', () => {
  const rows = new Map([
    ['transport', { type: 'transport', selectedCandidatePairId: 'selected' }],
    [
      'selected',
      {
        type: 'candidate-pair',
        nominated: true,
        state: 'succeeded',
        localCandidateId: 'local',
        currentRoundTripTime: 0.04,
      },
    ],
    [
      'old',
      {
        type: 'candidate-pair',
        nominated: true,
        state: 'succeeded',
        localCandidateId: 'other',
        currentRoundTripTime: 0.2,
      },
    ],
    ['local', { type: 'local-candidate', candidateType: 'host' }],
    ['other', { type: 'local-candidate', candidateType: 'relay' }],
  ])
  assert.equal(summarizeStats(rows).candidate, 'host')
  assert.equal(summarizeStats(rows).rttMs, 40)
  rows.delete('transport')
  assert.equal(summarizeStats(rows).candidate, null)
  rows.delete('selected')
  assert.equal(summarizeStats(rows).candidate, 'relay')
})
test('CPU totals exclude prior lifetimes and report incomplete windows', () => {
  const first = [
    { id: 1, cpuTime: 10 },
    { id: 2, cpuTime: 30 },
  ]
  const after = [
    { id: 1, cpuTime: 13 },
    { id: 3, cpuTime: 1 },
  ]
  assert.equal(cpuDelta(first, after), null)
  assert.equal(cpuDelta([first[0]], after), 4)
})
test('preview throughput excludes dropped frames', () => {
  const stats = previewFrames(
    { totalVideoFrames: 0, droppedVideoFrames: 0 },
    { totalVideoFrames: 100, droppedVideoFrames: 80 },
    4000,
  )
  assert.deepEqual(stats, { totalFrames: 100, droppedFrames: 80, previewFps: 5 })
})
test('the cleanup check detects retained clones, canvas outputs and detached players', async () => {
  const browser = await chromium.launch({ args: ['--mute-audio', '--use-fake-device-for-media-stream'] })
  try {
    const page = await browser.newPage()
    await page.route('https://example.invalid/', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Test</title>' }),
    )
    await page.addInitScript(instrument, false)
    await page.goto('https://example.invalid/')
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.getContext('2d').fillRect(0, 0, 10, 10)
      const stream = canvas.captureStream(1)
      window.source = stream.getVideoTracks()[0]
      window.clone = window.source.clone()
      window.video = document.createElement('video')
      window.video.muted = true
      window.video.srcObject = stream
    })
    assert.deepEqual(await page.evaluate(remainingMedia), { liveTracks: 2, openPeers: 0, attached: 1 })
    await page.evaluate(() => {
      window.source.stop()
      window.clone.stop()
      window.video.srcObject = null
    })
    assert.deepEqual(await page.evaluate(remainingMedia), { liveTracks: 0, openPeers: 0, attached: 0 })
  } finally {
    await browser.close()
  }
})
