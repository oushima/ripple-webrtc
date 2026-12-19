export type CameraMode = 'raw' | 'blur' | 'effect'
export const frameRates = [0, 5, 10, 15, 24, 30, 60]
export const resolutions = [0, 180, 360, 540, 720, 1080, 1440, 2160]
export function defaultQuality() {
  return {
    send: 0,
    receive: 0,
    fps: 0,
    receiveFps: 0,
    upload: 0,
    // 0 is Auto: the microphone bitrate follows the size of the call (audioAuto below).
    audio: 0,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    studioNoise: false,
    musicMode: false,
    spatialAudio: false,
    hdr: false,
    autoFrame: false,
  }
}
export type Quality = ReturnType<typeof defaultQuality>
const defaults = defaultQuality()
// Auto microphone bitrate: 64 kbps one to one, 48 kbps up to four others, 32 kbps beyond that.
export const audioAuto = (peers: number) => (peers <= 1 ? 64000 : peers <= 4 ? 48000 : 32000)

type NetworkInfo = {
  type?: string
  effectiveType?: string
  saveData?: boolean
  downlink?: number
  rtt?: number
}
function networkLink(): NetworkInfo | undefined {
  return (globalThis.navigator as (Navigator & { connection?: NetworkInfo }) | undefined)?.connection
}
function mobileConstraint() {
  const net = networkLink()
  if (!net) return 0
  if (net.saveData || net.effectiveType === '2g' || net.effectiveType === 'slow-2g') return 2
  if (
    net.effectiveType === '3g' ||
    (typeof net.downlink === 'number' && net.downlink > 0 && net.downlink < 1.2)
  )
    return 1
  return 0
}

// KEEP: constrain the shared source before duplicating frames. The 16-way
// synthetic mesh saturated this Mac scaling full-size video in each sender.
// See the group capture budget test and the team call browser test.
export function cameraBudget(peers: number, preferences: Quality = defaults, mode: CameraMode = 'raw') {
  const mobile = mobileConstraint()
  const autoCap = mobile === 2 ? 270 : mobile === 1 ? 360 : 540
  const autoFps = mobile === 2 ? 15 : mobile === 1 ? 20 : 24
  const size =
    peers >= 12
      ? 180
      : peers >= 8
        ? 270
        : peers >= 4
          ? 360
          : peers >= 2
            ? 720
            : preferences.send >= 1440
              ? 2160
              : 1080
  const height = Math.min(size, preferences.send || autoCap, mode === 'blur' ? 360 : Infinity)
  const fps = Math.min(
    peers >= 12 ? 10 : peers >= 4 ? 15 : peers >= 2 ? 20 : 60,
    preferences.fps || autoFps,
    mode === 'effect' ? 24 : Infinity,
  )
  return { width: Math.round((height * 16) / 9), height, fps }
}
export function videoLimits(
  peers: number,
  settings: Quality,
  requested: number,
  level: number,
  source: MediaTrackSettings,
  receiverFps = 0,
) {
  const budget = cameraBudget(peers, settings)
  const height = Math.min(
    budget.height,
    requested > 0 ? requested : Infinity,
    level === 2 ? 180 : level === 1 ? 360 : Infinity,
  )
  const width = Math.round((height * 16) / 9)
  const a = source.width ?? 0,
    b = source.height ?? 0
  // KEEP: cap both axes and reduce the per-peer rate proportionally. At 12
  // peers the former 320 kbps ceiling never changed the 133 kbps stream.
  const scale = Math.max(1, Math.max(a, b) / width, Math.min(a, b) / height)
  const mobile = mobileConstraint()
  const cellular = networkLink()?.type === 'cellular'
  const autoUpload =
    mobile === 2
      ? 320000
      : mobile === 1
        ? 700000
        : cellular
          ? budget.height > 720
            ? 2500000
            : 1300000
          : budget.height > 720
            ? 4000000
            : budget.height > 540
              ? 2500000
              : 1600000
  const total = settings.upload || autoUpload
  const perPeer = total / Math.max(1, peers)
  const maxBitrate = Math.max(
    1,
    Math.floor(
      Math.min(
        perPeer * [1, 0.4, 0.2][level],
        level === 2 ? 160000 : level === 1 ? 320000 : Infinity,
        height <= 180 ? 240000 : height <= 360 ? 700000 : Infinity,
      ),
    ),
  )
  return {
    maxBitrate,
    maxFramerate: Math.min(
      budget.fps,
      receiverFps || Infinity,
      level === 2 ? 6 : level === 1 ? 10 : Infinity,
    ),
    scaleResolutionDownBy: scale,
  }
}

// Each link has its own congestion controller. The browser remains free to
// send less. Never increase a user's limit to meet a receiver's request.
export function monitor(
  pc: RTCPeerConnection,
  changed: (weak: boolean, receive: number) => void,
  settings: Quality = defaults,
  stalled?: () => void,
) {
  let timer = 0,
    stopped = false,
    score = 0,
    incomingScore = 0,
    reception = 0,
    level = 0,
    peers = 1,
    requested = 0,
    receiverFps = 0,
    hadInboundPackets = false,
    stalledPolls = 0
  const pollInterval = () => (networkLink()?.type === 'cellular' ? 2500 : 4000)
  let busy = false,
    dirty = false,
    epoch = 0
  const capability = new WeakMap<
    RTCRtpSender,
    { mode: number; track: MediaStreamTrack; fps?: number; scale?: number }
  >()
  const seen = new Map<string, number>()
  const counters = new Map<string, { received: number; lost: number }>()
  function tune() {
    if (stopped || pc.connectionState !== 'connected') return
    if (busy) {
      dirty = true
      return
    }
    const pending: Promise<void>[] = []
    for (const sender of pc.getSenders()) {
      const track = sender.track
      if (!track || !sender.getParameters || !sender.setParameters) continue
      // Screen shares set contentHint = 'detail'; keep them sharp without camera downscaling.
      if (track.kind === 'video' && track.contentHint === 'detail') continue
      const options = sender.getParameters()
      const layer = options.encodings?.[0]
      if (!layer) continue
      const target: RTCRtpEncodingParameters & { priority?: string; networkPriority?: string } =
        track.kind === 'video'
          ? videoLimits(peers, settings, requested, level, track.getSettings(), receiverFps)
          : {
              maxBitrate: Math.min(settings.audio || audioAuto(peers), level ? 24000 : Infinity),
              priority: 'high',
              networkPriority: 'high',
            }
      const video = track.kind === 'video'
      const preference = requested > 0 || settings.send > 0 ? 'maintain-resolution' : 'balanced'
      // KEEP: a rejected 60 fps configuration must not suppress a later 5 fps
      // request. Only reuse the bitrate fallback for that configuration (quality.spec.ts).
      const cached = capability.get(sender)
      const encoding: RTCRtpEncodingParameters = target
      const mode =
        !cached || cached.track !== track
          ? 0
          : cached.mode === 2 &&
              (cached.fps !== encoding.maxFramerate || cached.scale !== encoding.scaleResolutionDownBy)
            ? 0
            : cached.mode
      const bitrate = { maxBitrate: target.maxBitrate }
      if (
        (!video || mode !== 0 || options.degradationPreference === preference) &&
        Object.entries(mode === 2 ? bitrate : target).every(
          ([key, value]) => layer[key as keyof RTCRtpEncodingParameters] === value,
        )
      )
        continue
      const write = async () => {
        for (let attempt = mode; attempt <= 2; attempt++) {
          if (stopped || sender.track !== track) return
          const params = attempt === mode ? options : sender.getParameters()
          if (!params.encodings?.[0]) return
          Object.assign(params.encodings[0], attempt === 2 ? bitrate : target)
          if (video && attempt === 0) params.degradationPreference = preference
          try {
            await sender.setParameters(params)
            capability.set(sender, {
              mode: attempt,
              track,
              fps: encoding.maxFramerate,
              scale: encoding.scaleResolutionDownBy,
            })
            return
          } catch {
            if (pc.connectionState !== 'connected') return
          }
        }
      }
      pending.push(write())
    }
    if (!pending.length) return
    busy = true
    void Promise.allSettled(pending).then(() => {
      busy = false
      if (dirty) {
        dirty = false
        tune()
      }
    })
  }
  const hasMedia = () =>
    pc.getSenders().some((s) => s.track?.readyState === 'live' && s.track.enabled !== false) ||
    !!pc.getReceivers?.().some((r) => r.track?.readyState === 'live' && !r.track.muted)
  function idle() {
    epoch++
    window.clearTimeout(timer)
    timer = 0
    score = 0
    seen.clear()
    counters.clear()
    incomingScore = 0
    hadInboundPackets = false
    stalledPolls = 0
    if (level || reception) {
      level = 0
      reception = 0
      changed(false, 0)
    }
  }
  async function measure() {
    if (stopped) return
    const started = epoch
    try {
      if (pc.connectionState === 'connected' && hasMedia()) {
        const stats = await pc.getStats()
        if (stopped || started !== epoch) return
        if (!hasMedia()) {
          idle()
          return
        }
        let inboundLoss = -1
        let loss = -1
        let constrained = false
        let inboundStreams = 0
        let inboundAdvance = 0
        stats.forEach((r) => {
          if (r.type === 'candidate-pair' && (r.nominated || r.selected)) {
            if (Number.isFinite(r.currentRoundTripTime) && r.currentRoundTripTime > 0.55)
              constrained = true
            return
          }
          if (!['remote-inbound-rtp', 'inbound-rtp', 'outbound-rtp'].includes(r.type)) return
          if (Number.isFinite(r.timestamp)) {
            if (seen.get(r.id) === r.timestamp) return
            seen.set(r.id, r.timestamp)
          }
          if (r.type === 'outbound-rtp') {
            // A bitrate cap can itself report bandwidth limitation even without
            // packet loss. Let native congestion control handle that case.
            if (r.qualityLimitationReason === 'cpu') constrained = true
            return
          }
          if (r.type === 'remote-inbound-rtp' && Number.isFinite(r.fractionLost))
            loss = Math.max(loss, r.fractionLost)
          if (
            r.type === 'inbound-rtp' &&
            Number.isFinite(r.packetsReceived) &&
            Number.isFinite(r.packetsLost)
          ) {
            inboundStreams++
            if (r.packetsReceived > 50) hadInboundPackets = true
            const prev = counters.get(r.id)
            counters.set(r.id, { received: r.packetsReceived, lost: r.packetsLost })
            if (prev) {
              const good = r.packetsReceived - prev.received
              if (good > 0) inboundAdvance += good
              const bad = Math.max(0, r.packetsLost - prev.lost)
              if (good >= 0 && good + bad > 0) inboundLoss = Math.max(inboundLoss, bad / (good + bad))
            }
          }
        })
        if (
          stalled &&
          hadInboundPackets &&
          inboundStreams > 0 &&
          typeof document !== 'undefined' &&
          !document.hidden &&
          pc.getReceivers?.().some((rx) => rx.track?.readyState === 'live' && !rx.track.muted)
        ) {
          if (inboundAdvance === 0) {
            if (++stalledPolls >= 2) {
              stalledPolls = 0
              stalled()
            }
          } else stalledPolls = 0
        } else stalledPolls = 0
        if (constrained || loss >= 0)
          score = Math.min(4, Math.max(0, score + (loss > 0.07 || constrained ? 1 : -1)))
        const next = score === 4 ? 2 : score === 0 ? 0 : score === 2 ? 1 : level
        // Inbound loss is a request to the other sender. Keep the two
        // directions independent when only one side has a slow uplink.
        if (inboundLoss >= 0)
          incomingScore = Math.min(4, Math.max(0, incomingScore + (inboundLoss > 0.07 ? 1 : -1)))
        const cap =
          incomingScore === 4 ? 180 : incomingScore === 2 ? 360 : incomingScore === 0 ? 0 : reception
        const update = next > 0 !== level > 0 || cap !== reception
        reception = cap
        level = next
        if (update) changed(level > 0 || reception > 0, reception)
        tune()
      }
    } catch {
      /* Stats can disappear during a network change. */
    }
    if (!stopped && started === epoch) {
      if (hasMedia()) timer = window.setTimeout(measure, stalledPolls > 0 ? 1200 : pollInterval())
      else idle()
    }
  }
  return {
    refresh(count: number, receive = requested, rate = receiverFps) {
      receiverFps = rate
      peers = count
      requested = receive
      if (!hasMedia()) {
        idle()
        return
      }
      tune()
      if (!timer && !stopped && pc.connectionState === 'connected')
        timer = window.setTimeout(measure, pollInterval())
    },
    stop() {
      stopped = true
      window.clearTimeout(timer)
    },
  }
}
