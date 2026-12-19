import { test, expect } from '@playwright/test'
import { monitor } from '../src/quality'

test('60 fps is an optional ceiling with independent camera, group, effect and receive limits', async () => {
  const { cameraBudget, videoLimits, defaultQuality } = await import('../src/quality')
  const q = defaultQuality()
  expect(cameraBudget(1, q).fps).toBe(24)
  expect(cameraBudget(1, q, 'blur')).toEqual({ width: 640, height: 360, fps: 24 })
  q.fps = 60
  expect([0, 1, 2, 4, 12].map((n) => cameraBudget(n, q).fps)).toEqual([60, 60, 20, 15, 10])
  expect(cameraBudget(1, q, 'effect').fps).toBe(24)
  expect([1, 2, 4, 12].map((n) => cameraBudget(n, q, 'blur').fps)).toEqual([60, 20, 15, 10])
  expect(cameraBudget(1, { ...q, send: 180 }, 'blur').height).toBe(180)
  const limits = (level: number, receive = 0) => videoLimits(1, q, 0, level, {}, receive).maxFramerate
  expect([limits(0), limits(0, 30), limits(1), limits(2)]).toEqual([60, 30, 10, 6])
  q.fps = 15
  expect(limits(0, 60)).toBe(15)
})

test('a rejected high rate does not block a lower request on the same sender', async () => {
  const { defaultQuality } = await import('../src/quality')
  const settings = { ...defaultQuality(), fps: 60 }
  let saved: RTCRtpEncodingParameters = {}
  const sender = {
    track: { kind: 'video', readyState: 'live', getSettings: () => ({ width: 960, height: 540 }) },
    getParameters: () => ({ encodings: [{ ...saved }] }),
    setParameters: async (params: RTCRtpSendParameters) => {
      const target = params.encodings[0]
      if ((target.maxFramerate ?? 0) > 24) throw Error('Unsupported rate')
      saved = { ...target }
    },
  }
  const pc = { connectionState: 'connected', getSenders: () => [sender] } as unknown as RTCPeerConnection
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { setTimeout: () => 1, clearTimeout: () => {} },
  })
  const q = monitor(pc, () => {}, settings)
  try {
    q.refresh(1)
    await expect.poll(() => saved.maxBitrate).toBeGreaterThan(0)
    q.refresh(1, 180, 5)
    await expect.poll(() => saved.maxFramerate, { timeout: 1500 }).toBe(5)
    expect(saved.scaleResolutionDownBy).toBe(3)
  } finally {
    q.stop()
    if (prior) Object.defineProperty(globalThis, 'window', prior)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('quality ignores duplicate reports, lowers video on sustained loss and sleeps while muted', async () => {
  let seq = 0,
    loss = 0.2,
    media = true,
    polls = 0
  const states: boolean[] = []
  const rates: number[] = []
  const tasks = new Map<number, () => Promise<void>>()
  let next = 0
  const sender = {
    track: { readyState: 'live', kind: 'video', getSettings: () => ({ width: 960, height: 540 }) },
    getParameters: () => ({ encodings: [{}] }),
    setParameters: async (params: RTCRtpSendParameters) => {
      rates.push(params.encodings[0].maxBitrate!)
    },
  }
  const pc = {
    connectionState: 'connected',
    getSenders: () => (media ? [sender] : []),
    getStats: async () => {
      polls++
      return [{ id: 'one', type: 'remote-inbound-rtp', fractionLost: loss, timestamp: seq }]
    },
  } as unknown as RTCPeerConnection
  const clock = {
    setTimeout: (fn: () => Promise<void>) => {
      tasks.set(++next, fn)
      return next
    },
    clearTimeout: (id: number) => tasks.delete(id),
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { value: clock, configurable: true })
  const q = monitor(pc, (v) => states.push(v))
  const tick = async () => {
    const fn = tasks.get(next)
    tasks.delete(next)
    await fn?.()
  }
  try {
    q.refresh(2)
    await tick()
    await tick()
    expect(states).toEqual([])
    seq++
    await tick()
    expect(states).toEqual([true])
    expect(rates.at(-1)).toBe(320000)
    loss = 0
    seq++
    await tick()
    seq++
    await tick()
    expect(states).toEqual([true, false])
    expect(rates.at(-1)).toBe(800000)
    loss = 0.3
    seq++
    await tick()
    seq++
    await tick()
    media = false
    q.refresh(2)
    expect(states).toEqual([true, false, true, false])
    const prior = polls
    await tick()
    expect(tasks.size).toBe(0)
    expect(polls).toBe(prior)
  } finally {
    q.stop()
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('old source samples expire instead of overpowering a live speaker', async () => {
  const { sampleSpeaker } = await import('../src/layout')
  const level = sampleSpeaker()
  const source = { source: 1, timestamp: 5, audioLevel: 0.75 }
  const receiver = { getSynchronizationSources: () => [source] } as unknown as RTCRtpReceiver
  expect(await level(receiver)).toBe(0.75)
  expect(await level(receiver)).toBe(0)
  source.timestamp++
  expect(await level(receiver)).toBe(0.75)
  let duration = 1
  const fallback = {
    getStats: async () => [
      { type: 'inbound-rtp', totalSamplesDuration: duration, totalAudioEnergy: 0.25 * duration },
    ],
  } as unknown as RTCRtpReceiver
  expect(await level(fallback)).toBe(0)
  duration++
  expect(await level(fallback)).toBe(0.5)
})

test('a late statistics response cannot start a second polling loop', async () => {
  const tasks = new Map<number, () => Promise<void>>()
  let next = 0,
    live = true
  let resolve!: (value: unknown[]) => void
  const pc = {
    connectionState: 'connected',
    getSenders: () => (live ? [{ track: { kind: 'audio', readyState: 'live' } }] : []),
    getStats: () => new Promise((r) => (resolve = r)),
  } as unknown as RTCPeerConnection
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      setTimeout: (fn: () => Promise<void>) => {
        tasks.set(++next, fn)
        return next
      },
      clearTimeout: (id: number) => tasks.delete(id),
    },
  })
  const q = monitor(pc, () => {})
  try {
    q.refresh(1)
    const tick = tasks.get(next)!
    tasks.delete(next)
    const pending = tick()
    live = false
    q.refresh(1)
    live = true
    q.refresh(1)
    resolve([])
    await pending
    expect(tasks.size).toBe(1)
    q.stop()
    expect(tasks.size).toBe(0)
  } finally {
    q.stop()
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})
test('the fallback speaker detector ignores repeated packet counters', async () => {
  const { sampleSpeaker } = await import('../src/layout')
  let packetsReceived = 12
  const level = sampleSpeaker()
  const rx = {
    getStats: async () => [
      { type: 'inbound-rtp', ssrc: 2, audioLevel: 0.74, packetsReceived, timestamp: 45 },
    ],
  } as unknown as RTCRtpReceiver
  expect(await level(rx)).toBe(0.74)
  expect(await level(rx)).toBe(0)
  packetsReceived++
  expect(await level(rx)).toBe(0.74)
})

test('large rooms still reduce video rate after loss and respect both camera dimensions', async () => {
  let next = 0
  const tasks = new Map<number, () => Promise<void>>()
  let seq = 0
  const writes: RTCRtpEncodingParameters[] = []
  const pc = {
    connectionState: 'connected',
    getSenders: () => [
      {
        track: { kind: 'video', readyState: 'live', getSettings: () => ({ width: 640, height: 480 }) },
        getParameters: () => ({ encodings: [{}] }),
        setParameters: async (params: RTCRtpSendParameters) => {
          writes.push(params.encodings[0])
        },
      },
    ],
    getStats: async () => [
      { id: 'loss', type: 'remote-inbound-rtp', fractionLost: 0.25, timestamp: seq++ },
    ],
  } as unknown as RTCPeerConnection
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      setTimeout: (fn: () => Promise<void>) => {
        tasks.set(++next, fn)
        return next
      },
      clearTimeout: (id: number) => tasks.delete(id),
    },
  })
  const q = monitor(pc, () => {})
  try {
    q.refresh(12)
    await tasks.get(next)!()
    await tasks.get(next)!()
    await expect.poll(() => writes.at(-1)!.maxBitrate!).toBeLessThan(writes[0].maxBitrate!)
    expect(writes[0].scaleResolutionDownBy!).toBeGreaterThanOrEqual(480 / 180)
  } finally {
    q.stop()
    if (prior) Object.defineProperty(globalThis, 'window', prior)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('quality writes serialize and keep resolution on a browser that rejects a preference', async () => {
  const { defaultQuality } = await import('../src/quality')
  const settings = defaultQuality()
  let release!: () => void
  const first = new Promise<void>((r) => (release = r))
  const held: RTCRtpSendParameters[] = []
  let inFlight = 0,
    peak = 0
  const sender = {
    track: { kind: 'video', readyState: 'live', getSettings: () => ({ width: 960, height: 540 }) },
    getParameters: () => ({ encodings: [{}] }),
    setParameters: async (params: RTCRtpSendParameters) => {
      inFlight++
      peak = Math.max(peak, inFlight)
      held.push(params)
      await first
      inFlight--
      if (params.degradationPreference) throw Error('Preference unsupported')
    },
  }
  const pc = { connectionState: 'connected', getSenders: () => [sender] } as unknown as RTCPeerConnection
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { setTimeout: () => 1, clearTimeout: () => {} },
  })
  const q = monitor(pc, () => {}, settings)
  try {
    q.refresh(1)
    q.refresh(2)
    q.refresh(4, 180)
    release()
    await expect.poll(() => held.at(-1)?.encodings[0].scaleResolutionDownBy).toBe(3)
    expect(peak).toBe(1)
    expect(held.at(-1)?.encodings[0].maxFramerate).toBe(15)
    expect(held.at(-1)?.degradationPreference).toBeUndefined()
  } finally {
    q.stop()
    if (prior) Object.defineProperty(globalThis, 'window', prior)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('inbound loss adapts a receive-only connection, then restores its resolution', async () => {
  let seq = 0,
    loss = 0
  const requests: number[] = []
  const pc = {
    connectionState: 'connected',
    getSenders: () => [],
    getReceivers: () => [{ track: { readyState: 'live', muted: false } }],
    getStats: async () => [
      { id: 'in', type: 'inbound-rtp', packetsReceived: ++seq * 100, packetsLost: loss, timestamp: seq },
    ],
  } as unknown as RTCPeerConnection
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'window')
  let tick!: () => Promise<void>
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      setTimeout: (fn: () => Promise<void>) => {
        tick = fn
        return 1
      },
      clearTimeout: () => {},
    },
  })
  const q = monitor(pc, (_, cap) => requests.push(cap))
  try {
    q.refresh(1)
    await tick()
    for (let n = 0; n < 4; n++) {
      loss += 20
      await tick()
    }
    for (let n = 0; n < 4; n++) await tick()
    expect(requests).toEqual([360, 180, 360, 0])
  } finally {
    q.stop()
    if (prior) Object.defineProperty(globalThis, 'window', prior)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('stats exclude stale jitter, absent frame counts and network addresses', async () => {
  const { sampleConnection } = await import('../src/statistics')
  const read = sampleConnection()
  let time = 0
  const pc = {
    getStats: async () =>
      new Map([
        [
          'a',
          {
            id: 'a',
            kind: 'audio',
            type: 'inbound-rtp',
            jitter: 0.01,
            bytesReceived: time + 1,
            timestamp: time,
          },
        ],
        [
          'v',
          {
            id: 'v',
            kind: 'video',
            type: 'inbound-rtp',
            jitter: 0.42,
            bytesReceived: 100,
            timestamp: time,
          },
        ],
        [
          'out',
          { id: 'out', kind: 'video', type: 'outbound-rtp', bytesSent: time + 1, timestamp: time },
        ],
        ['local', { id: 'local', type: 'local-candidate', address: 'private.invalid' }],
      ]),
  } as unknown as RTCPeerConnection
  const peer = { pc, person: { id: 'a', name: 'A' } as import('../src/call').Person }
  await read(peer)
  time = 1000
  const report = await read(peer)
  expect(report.network).toBe('10 ms jitter')
  expect(report.outgoing[0]).toBe('Video · 8 kbps')
  expect(JSON.stringify(report)).not.toContain('private.invalid')
})

test('cellular and low-data networks adapt auto video ceilings and detect silent RTP blackholes', async () => {
  const { cameraBudget, videoLimits, defaultQuality, monitor } = await import('../src/quality')
  const priorNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const priorDoc = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const priorWin = Object.getOwnPropertyDescriptor(globalThis, 'window')
  let connection: Record<string, unknown> = { type: 'cellular', effectiveType: '4g', saveData: false }
  const tasks = new Map<number, { fn: () => Promise<void>; ms: number }>()
  let next = 0
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      get: () => ({ connection }),
    })
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { hidden: false },
    })
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        setTimeout: (fn: () => Promise<void>, ms: number) => {
          tasks.set(++next, { fn, ms })
          return next
        },
        clearTimeout: (id: number) => tasks.delete(id),
      },
    })
    const q = defaultQuality()
    expect(videoLimits(1, q, 0, 0, { width: 960, height: 540 }).maxBitrate).toBe(1300000)
    connection = { type: 'cellular', effectiveType: '3g', saveData: false }
    expect(cameraBudget(1, q)).toEqual({ width: 640, height: 360, fps: 20 })
    expect(videoLimits(1, q, 0, 0, { width: 640, height: 360 }).maxBitrate).toBe(700000)
    connection = { type: 'cellular', effectiveType: '4g', saveData: true }
    expect(cameraBudget(1, q)).toEqual({ width: 480, height: 270, fps: 15 })
    expect(videoLimits(1, q, 0, 0, { width: 480, height: 270 }).maxBitrate).toBe(320000)

    connection = { type: 'cellular', effectiveType: '4g', saveData: false }
    let packets = 80
    let ts = 1
    let stalls = 0
    const pc = {
      connectionState: 'connected',
      getSenders: () => [],
      getReceivers: () => [{ track: { kind: 'video', readyState: 'live', muted: false } }],
      getStats: async () => [
        { id: 'rx', type: 'inbound-rtp', packetsReceived: packets, packetsLost: 0, timestamp: ts++ },
      ],
    } as unknown as RTCPeerConnection
    const m = monitor(
      pc,
      () => {},
      q,
      () => {
        stalls++
      },
    )
    m.refresh(1)
    expect(tasks.get(next)?.ms).toBe(2500)
    const step = async () => {
      const entry = tasks.get(next)
      tasks.delete(next)
      await entry?.fn()
    }
    await step()
    packets = 95
    await step()
    expect(stalls).toBe(0)
    // Two consecutive cellular windows with zero advancing packets trigger stalled recovery.
    await step()
    expect(stalls).toBe(0)
    await step()
    expect(stalls).toBe(1)
    m.stop()
  } finally {
    if (priorNav) Object.defineProperty(globalThis, 'navigator', priorNav)
    else Reflect.deleteProperty(globalThis, 'navigator')
    if (priorDoc) Object.defineProperty(globalThis, 'document', priorDoc)
    else Reflect.deleteProperty(globalThis, 'document')
    if (priorWin) Object.defineProperty(globalThis, 'window', priorWin)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('build version helper extracts bundle hashes and strips cache-busting query params cleanly', async () => {
  const { extractBuildHash, cleanVersionParam } = await import('../src/version')
  expect(
    extractBuildHash('<script type="module" crossorigin src="./assets/index-Dp-AkbMi.js"></script>'),
  ).toBe('Dp-AkbMi')
  expect(extractBuildHash('<html></html>')).toBe('')
  const priorLoc = Object.getOwnPropertyDescriptor(globalThis, 'location')
  const priorHist = Object.getOwnPropertyDescriptor(globalThis, 'history')
  let replaced = ''
  try {
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { href: 'https://oushima.github.io/ripple-webrtc/?view=preview&_v=Dp-AkbMi#ripple=abc' },
    })
    Object.defineProperty(globalThis, 'history', {
      configurable: true,
      value: {
        state: { ok: 1 },
        replaceState: (_s: unknown, _t: string, url: string) => {
          replaced = url
        },
      },
    })
    cleanVersionParam()
    expect(replaced).toBe('/ripple-webrtc/?view=preview#ripple=abc')
  } finally {
    if (priorLoc) Object.defineProperty(globalThis, 'location', priorLoc)
    else Reflect.deleteProperty(globalThis, 'location')
    if (priorHist) Object.defineProperty(globalThis, 'history', priorHist)
    else Reflect.deleteProperty(globalThis, 'history')
  }
})
