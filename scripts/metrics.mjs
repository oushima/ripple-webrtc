// Functions passed to Playwright run in the test page and must be self-contained.
export function instrument(forceRelay) {
  window.paintDelays = []
  document.addEventListener(
    'click',
    () => {
      const t = performance.now()
      requestAnimationFrame(() => window.paintDelays.push(performance.now() - t))
    },
    true,
  )
  window.peers = new Set()
  window.tracks = new Set()
  window.attachments = new Set()
  const source = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'srcObject')
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
    ...source,
    set(stream) {
      source.set.call(this, stream)
      if (stream) window.attachments.add(this)
      else window.attachments.delete(this)
    },
  })
  const clone = MediaStreamTrack.prototype.clone
  MediaStreamTrack.prototype.clone = function () {
    const track = clone.call(this)
    window.tracks.add(track)
    return track
  }
  const captureCanvas = HTMLCanvasElement.prototype.captureStream
  HTMLCanvasElement.prototype.captureStream = function (...args) {
    const stream = captureCanvas.apply(this, args)
    for (const track of stream.getTracks()) window.tracks.add(track)
    return stream
  }
  const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  navigator.mediaDevices.getUserMedia = async (options) => {
    const media = await capture(options)
    for (const t of media.getTracks()) window.tracks.add(t)
    return media
  }
  window.RTCPeerConnection = class extends RTCPeerConnection {
    constructor(config) {
      super(forceRelay ? { ...config, iceTransportPolicy: 'relay' } : config)
      window.peers.add(this)
    }
  }
}

export function remainingMedia() {
  const tracks = new Set(window.tracks)
  let openPeers = 0
  for (const peer of window.peers) {
    if (peer.signalingState !== 'closed') openPeers++
    for (const sender of peer.getSenders()) if (sender.track) tracks.add(sender.track)
  }
  const liveTracks = Array.from(tracks).filter((t) => t.readyState !== 'ended').length
  const attached = window.attachments.size
  window.tracks.clear()
  window.peers.clear()
  return { liveTracks, openPeers, attached }
}

export function summarizeStats(rows) {
  const counts = {
    frames: 0,
    packets: 0,
    bytes: 0,
    lost: 0,
    rttMs: null,
    jitterMs: null,
    candidate: null,
  }
  const selected = new Set()
  const nominated = []
  for (const r of rows.values()) {
    if (r.type === 'inbound-rtp') {
      counts.bytes += r.bytesReceived ?? 0
      counts.frames += r.framesDecoded ?? 0
      counts.lost += r.packetsLost ?? 0
      if (r.kind === 'audio') {
        counts.packets += r.packetsReceived
        if (r.jitter != null) counts.jitterMs = Math.round(r.jitter * 1000)
      }
    }
    if (r.type === 'transport' && r.selectedCandidatePairId) selected.add(r.selectedCandidatePairId)
    if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') nominated.push(r)
  }
  // KEEP: nomination is not selection. If older engines leave the route
  // ambiguous, the relay check must fail instead of guessing the last pair.
  const pair =
    selected.size === 1
      ? rows.get([...selected][0])
      : !selected.size && nominated.length === 1
        ? nominated[0]
        : null
  if (pair) {
    counts.candidate = rows.get(pair.localCandidateId)?.candidateType ?? null
    if (pair.currentRoundTripTime != null) counts.rttMs = Math.round(pair.currentRoundTripTime * 1000)
  }
  return counts
}

export function verifyRelay(first, last) {
  if (first.candidate !== 'relay' || last.candidate !== 'relay')
    throw Error('Both samples must use a selected TURN relay')
}

export function cpuDelta(before, after) {
  const start = new Map(before.map((p) => [p.id, p.cpuTime]))
  let seconds = 0
  for (const p of after) {
    const elapsed = p.cpuTime - (start.get(p.id) ?? 0)
    if (elapsed < 0) return null
    start.delete(p.id)
    seconds += elapsed
  }
  // An exited process has no final counter. Do not invent a total.
  return start.size ? null : Math.round(seconds * 100) / 100
}

export function previewFrames(first, last, ms) {
  const total = last.totalVideoFrames - first.totalVideoFrames
  const dropped = last.droppedVideoFrames - first.droppedVideoFrames
  if (total < 0 || dropped < 0 || dropped > total) throw Error('Preview counters reset during sample')
  return {
    totalFrames: total,
    droppedFrames: dropped,
    previewFps: Math.round(((total - dropped) * 100000) / ms) / 100,
  }
}
