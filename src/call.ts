import { computed, ref, shallowReactive, shallowRef } from 'vue'
import type { RecordingEvent } from './recording'
import { stickers, useMessages } from './messages'
import { frameRates, monitor, defaultQuality, resolutions } from './quality'
import { token, encode, validId, type Invitation } from './invites'
import { appRoot } from './route'
import { service as signalService } from './dial'

export type MediaKind = 'audio' | 'video'
export type AuxSlot = 'screen' | 'screen-audio'
export type DeviceState = 'on' | 'off' | 'blocked' | 'paused' | 'unavailable' | 'starting'
export interface BreakoutRoom {
  id: string
  name: string
  room: string
}
export interface WaitingGuest {
  id: string
  name: string
}
export interface RoomPolicy {
  locked?: boolean
  lobby?: boolean
  hasPasscode?: boolean
  disallowUnmute?: boolean
  disableChat?: boolean
  disableVideo?: boolean
  disableScreenShare?: boolean
  lockCollab?: boolean
  spotlight?: string
  host?: string
  cohosts?: string[]
  waiting?: WaitingGuest[]
  breakouts?: BreakoutRoom[]
}
export type ModEvent = { action: string; id?: string; reason?: string }
export interface Presence {
  mirror?: boolean
  callback?: string
  hand?: boolean
  presenting?: boolean
  screenAudio?: boolean
  role?: string
  name: string
  audio: DeviceState
  video: DeviceState
  hidden: boolean
}
export interface Reaction {
  id: number
  sender: string
  name: string
  face: number
  label: string
  mine: boolean
  driftX: number
  tilt: number
}
export interface Person extends Presence {
  photo?: string
  shade: number
  id: string
  stream: MediaStream
  screenStream: MediaStream
  status: string
  weak: boolean
  connected: boolean
  identified?: boolean
  signalMissing?: boolean
  signalRetry?: boolean
  receiver?: RTCRtpReceiver
}
interface Link {
  pc: RTCPeerConnection
  person: Person
  loopback?: boolean
  channel?: RTCDataChannel
  chain: Promise<void>
  retries: number
  retry?: number
  failed: Set<MediaKind>
  waiting?: number
  quality: ReturnType<typeof monitor>
  weak: boolean
  remoteWeak: boolean
  reception: number
  requested: number
  receiverFps: number
  via?: string
  outgoing?: Description
  response?: Description
  offering?: boolean
  presenceDirty?: boolean
  sentPhoto?: string
  rosterDirty?: boolean
  deliveries?: Map<string, { signal?: Signal; candidates: CandidateBatch[] }>
  requestedVia?: string
  localRequest?: string
  sentRequest?: string
  remoteRequest?: string
  queuedCandidates: RTCIceCandidateInit[]
  pendingCandidates: Map<string, RTCIceCandidateInit[]>
  candidateTimer?: number
  lastKeyframeNudge?: number
  sawSrflx?: boolean
  relayApplied?: boolean
  firewallTimer?: number
  abort: AbortController
}
interface Description {
  type: 'offer' | 'answer'
  sdp: string
  request: string
  fresh?: boolean
}
interface CandidateBatch {
  type: 'candidates'
  request: string
  items: RTCIceCandidateInit[]
}
type Signal = Description | { type: 'restart'; fresh?: boolean } | CandidateBatch
const states = ['on', 'off', 'blocked', 'paused', 'unavailable', 'starting']
function isSignal(value: Signal) {
  return (
    value &&
    (value.type === 'restart' ||
      ((value.type === 'offer' || value.type === 'answer') &&
        validId(value.request) &&
        typeof value.sdp === 'string' &&
        value.sdp.length < 60000) ||
      (value.type === 'candidates' &&
        validId(value.request) &&
        Array.isArray(value.items) &&
        value.items.length > 0 &&
        value.items.length <= 32 &&
        value.items.every(
          (item) =>
            item &&
            typeof item.candidate === 'string' &&
            item.candidate.length > 0 &&
            item.candidate.length < 1024 &&
            (item.sdpMid == null || (typeof item.sdpMid === 'string' && item.sdpMid.length < 64)) &&
            (item.sdpMLineIndex == null ||
              (typeof item.sdpMLineIndex === 'number' &&
                Number.isInteger(item.sdpMLineIndex) &&
                item.sdpMLineIndex >= 0 &&
                item.sdpMLineIndex < 16)) &&
            (item.usernameFragment == null ||
              (typeof item.usernameFragment === 'string' && item.usernameFragment.length < 128)),
        )))
  )
}

function enhanceAudioResilience(sdp: string, music = false) {
  const map = /^a=rtpmap:(\d+) opus\/48000\/2\b/im.exec(sdp)
  if (!map) return sdp
  const prefix = 'a=fmtp:' + map[1] + ' '
  return sdp
    .split('\r\n')
    .map((line) => {
      if (!line.startsWith(prefix)) return line
      let next = line
      if (!/\buseinbandfec=/i.test(next)) next += ';useinbandfec=1'
      if (music) {
        if (!/\bstereo=/i.test(next)) next += ';stereo=1'
        if (!/\bsprop-stereo=/i.test(next)) next += ';sprop-stereo=1'
        if (!/\bmaxaveragebitrate=/i.test(next)) next += ';maxaveragebitrate=128000'
      }
      return next
    })
    .join('\r\n')
}

// Assisted calls trickle late STUN/TURN candidates over signaling. Briefly capture
// immediately available local or pre-pooled candidates first so loopback and fast paths
// carry usable candidates inside the initial SDP.
async function quickDescribe(
  link: Pick<Link, 'pc' | 'abort'>,
  desc: RTCSessionDescriptionInit,
  music = false,
) {
  const {
    pc,
    abort: { signal },
  } = link
  signal.throwIfAborted()
  await pc.setLocalDescription(desc)
  signal.throwIfAborted()
  if (pc.iceGatheringState !== 'complete' && !pc.localDescription?.sdp.includes('a=candidate:')) {
    await new Promise<void>((resolve, reject) => {
      function finish() {
        clearTimeout(timer)
        signal.removeEventListener('abort', finish)
        pc.removeEventListener('icegatheringstatechange', check)
        pc.removeEventListener('icecandidate', onCandidate)
        if (signal.aborted) reject(signal.reason)
        else resolve()
      }
      function check() {
        if (pc.iceGatheringState === 'complete' || pc.localDescription?.sdp.includes('a=candidate:'))
          finish()
      }
      function onCandidate(e: RTCPeerConnectionIceEvent) {
        if (!e.candidate || e.candidate.candidate) finish()
      }
      const timer = setTimeout(finish, 80)
      signal.addEventListener('abort', finish, { once: true })
      pc.addEventListener('icegatheringstatechange', check)
      pc.addEventListener('icecandidate', onCandidate)
    })
  }
  if (!pc.localDescription) throw Error('No local description')
  return enhanceAudioResilience(pc.localDescription.sdp, music)
}

// KEEP: collect the final local description. The direct invitation is a single
// message, so a snapshot taken before ICE completes drops late candidates.
// Covered by the cross-context call without signaling in calls.spec.ts.
async function describe(
  link: Pick<Link, 'pc' | 'abort'>,
  desc: RTCSessionDescriptionInit,
  music = false,
) {
  const {
    pc,
    abort: { signal },
  } = link
  signal.throwIfAborted()
  const renegotiating = !!pc.currentLocalDescription
  await pc.setLocalDescription(desc)
  signal.throwIfAborted()
  const hasCandidates = () => Boolean(pc.localDescription?.sdp.includes('a=candidate:'))
  // KEEP: on restart Chromium can still report the last round as complete
  // with no candidates in the new offer. Wait for the new gathering event.
  // Covered by the simultaneous outage test.
  if (
    pc.iceGatheringState !== 'complete' ||
    ((desc.type === 'offer' || renegotiating) && !hasCandidates())
  ) {
    await new Promise<void>((resolve, reject) => {
      let settleTimer = 0
      function finish() {
        clearTimeout(timer)
        clearTimeout(settleTimer)
        signal.removeEventListener('abort', finish)
        pc.removeEventListener('icegatheringstatechange', changed)
        pc.removeEventListener('icecandidate', onCandidate)
        if (signal.aborted) reject(signal.reason)
        else if (pc.iceGatheringState === 'complete' || hasCandidates() || desc.type === 'answer')
          resolve()
        else reject(Error('Gathering timed out'))
      }
      function changed() {
        if (pc.iceGatheringState === 'complete') finish()
      }
      function onCandidate(e: RTCPeerConnectionIceEvent) {
        if (!e.candidate) {
          finish()
          return
        }
        if (/\btyp (?:srflx|relay)\b/.test(e.candidate.candidate) && !settleTimer)
          settleTimer = window.setTimeout(finish, 1200)
      }
      const timer = setTimeout(finish, 8000)
      signal.addEventListener('abort', finish, { once: true })
      pc.addEventListener('icegatheringstatechange', changed)
      pc.addEventListener('icecandidate', onCandidate)
    })
  }
  // KEEP: WebKit can already have an ICE pair when its answer includes
  // zero candidates. Rejecting that answer tore down a working route in
  // the reverse browser pairing test. Only a fresh offer needs candidates.
  if (
    !pc.localDescription ||
    (desc.type === 'offer' && !pc.localDescription.sdp.includes('a=candidate:'))
  )
    throw Error('No network candidates')
  return enhanceAudioResilience(pc.localDescription.sdp, music)
}

// Only a small, inline JPEG is a profile image. Never resolve a peer-supplied URL.
function validPhoto(value: unknown): value is string {
  if (value === '') return true
  if (
    typeof value !== 'string' ||
    value.length > 60000 ||
    !/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(value)
  )
    return false
  const jpeg = atob(value.slice(23))
  const word = (i: number) => jpeg.charCodeAt(i) * 256 + jpeg.charCodeAt(i + 1)
  for (let i = 2; i + 9 < jpeg.length && jpeg.charCodeAt(i) === 255;) {
    const type = jpeg.charCodeAt(i + 1)
    if (type === 192 || type === 194) {
      const height = word(i + 5)
      const width = word(i + 7)
      return width === height && (width === 512 || width === 128)
    }
    const n = word(i + 2)
    if (n < 2 || type === 218) return false
    i += n + 2
  }
  return false
}
export function useCall(
  local: () => Presence,
  track: (kind: MediaKind) => MediaStreamTrack | null,
  settings = defaultQuality(),
  showPhoto = () => true,
  auxTrack: (slot: AuxSlot) => MediaStreamTrack | null = () => null,
) {
  const musicMode = ref(false)
  const roomPolicy = ref<RoomPolicy>({})
  const waitingInLobby = ref(false)
  const roomDenied = ref('')
  const joinPasscode = ref('')
  const joinHostToken = ref('')
  const modHandlers = new Set<(ev: ModEvent) => void>()
  const channelHandlers = new Map<
    string,
    (person: Person, channel: RTCDataChannel, signal: AbortSignal) => void
  >()
  const controlHandlers = new Set<(person: Person, msg: Record<string, unknown>) => void>()
  const people = shallowRef<Person[]>([])
  const messages = useMessages(
    () => people.value,
    () => testing.value,
  )
  const photo = ref('')
  function sharePhoto(link: Link) {
    if (!showPhoto()) return
    if ((link.sentPhoto ?? '') === photo.value) return
    if (send(link, { kind: 'photo', photo: photo.value })) link.sentPhoto = photo.value
  }
  function setPhoto(value: string) {
    photo.value = value
    for (const link of links.values()) sharePhoto(link)
  }
  const shade = ref(0)
  let assigned = false
  function nextShade() {
    const taken = new Set(people.value.map((p) => p.shade))
    taken.add(shade.value)
    let i = 0
    while (taken.has(i)) i++
    return i
  }
  const links = new Map<string, Link>()
  const departed = new Set<string>()
  const present = new Set<string>()
  const expiries = new Map<string, number>()
  function clearExpiry(id: string) {
    clearTimeout(expiries.get(id))
    expiries.delete(id)
  }
  function markAbsent(id: string) {
    const missing = links.get(id)
    if (!missing || missing.loopback) return
    missing.person.signalMissing = true
    if (expiries.has(id)) return
    // KEEP: the departure deadline belongs to the member, not the current
    // transport. The crashed-member test forces renewal during the grace period.
    expiries.set(
      id,
      window.setTimeout(() => {
        expiries.delete(id)
        const link = links.get(id)
        if (link && !present.has(id) && link.channel?.readyState !== 'open') drop(id)
      }, 30000),
    )
  }
  const testing = ref(false)
  const active = ref(false),
    assisted = ref(false),
    online = ref(false)
  const output = ref(''),
    busy = ref(false),
    answering = ref(false),
    notice = ref(''),
    problem = ref('')
  let self = '',
    room = '',
    pending = '',
    replyTo = '',
    generation = 0,
    servers: RTCIceServer[] = []
  let relayServers: RTCIceServer[] = [],
    relayExpiresAt = 0,
    relayStatus: 'idle' | 'pending' | 'ready' | 'unavailable' | 'quota' = 'idle',
    relayTimeout = 0,
    serverSupportsTurn = false,
    serverSupportsPong = false,
    pongTimer = 0,
    lastNetworkRestart = 0
  const hasTurnServer = (list: RTCIceServer[]) =>
    list.some((entry) => {
      const urls = Array.isArray(entry.urls) ? entry.urls : [entry.urls]
      return urls.some((u) => typeof u === 'string' && /^turns?:/i.test(u))
    })
  const activeServers = () =>
    relayServers.length && Date.now() < relayExpiresAt ? [...servers, ...relayServers] : servers
  function validRelayServers(raw: unknown): RTCIceServer[] {
    if (!Array.isArray(raw)) return []
    const result: RTCIceServer[] = []
    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue
      const item = entry as { urls?: unknown; username?: unknown; credential?: unknown }
      if (
        typeof item.username !== 'string' ||
        !item.username ||
        item.username.length > 256 ||
        typeof item.credential !== 'string' ||
        !item.credential ||
        item.credential.length > 256
      )
        continue
      const rawUrls = Array.isArray(item.urls) ? item.urls : [item.urls]
      const urls = rawUrls.filter(
        (u): u is string => typeof u === 'string' && u.length < 256 && /^turns?:/i.test(u),
      )
      if (urls.length) {
        result.push({ urls: urls.slice(0, 16), username: item.username, credential: item.credential })
        if (result.length >= 4) break
      }
    }
    return result
  }
  let socket: WebSocket | undefined,
    reconnect: number | undefined,
    attempt = 0
  let pendingProbe: AbortController | undefined
  let joinTimeout = 0
  let lastSocketActivity = 0
  let terminal = false
  const reconnecting = ref(false)
  const connectionNotice = computed(() => {
    if (notice.value) return notice.value
    if (!assisted.value) return ''
    if (reconnecting.value) return 'Reconnecting to the call service.'
    const peer = people.value.find((p) => p.signalRetry || p.signalMissing)
    return peer ? 'Reconnecting to the call service for ' + (peer.name || 'a participant') + '.' : ''
  })
  let localBus: BroadcastChannel | undefined
  const current = (link: Link) => links.get(link.person.id) === link
  const recipients = () => links.size - (pending && links.has(pending) ? 1 : 0)
  let groupRoom = false
  function publish() {
    if (links.size > 1) groupRoom = true
    if (!active.value) {
      people.value = []
      return
    }
    for (const link of links.values()) link.quality.refresh(recipients())
    people.value = Array.from(links.values())
      .filter((l) => l.person.id !== pending)
      .map((l) => l.person)
  }
  function drop(id: string, replace = false) {
    const link = links.get(id)
    if (!link) return
    links.delete(id)
    if (active.value && !replace && !assisted.value) departed.add(id)
    link.abort.abort()
    link.quality.stop()
    clearTimeout(link.retry)
    clearTimeout(link.candidateTimer)
    clearTimeout(link.firewallTimer)
    if (!replace) clearExpiry(id)
    clearTimeout(link.waiting)
    if (!replace && answering.value && link.person.id === replyTo) {
      answering.value = false
      output.value = ''
    }
    link.channel?.close()
    link.pc.close()
    if (id === pending) {
      pending = ''
      output.value = ''
    }
    if (
      notice.value.startsWith('If the network') ||
      notice.value.startsWith('No direct route') ||
      notice.value.startsWith('Monthly relay allowance')
    )
      notice.value = ''
    if (!replace) publish()
    if (testing.value && !replace) hangup?.()
  }
  function send(link: Link, data: { kind: string; [key: string]: unknown }) {
    const dc = link.channel
    if (dc?.readyState !== 'open') return false
    // KEEP: congestion must not permanently hide a live mic or camera.
    // Send the newest state on drain, skipping intermediate toggles.
    // KEEP: withdrawing consent must still reach a busy peer. The recording
    // test saturates the control channel immediately before Stop.
    if (
      dc.bufferedAmount >= 131072 &&
      data.kind !== 'bye' &&
      !(data.kind === 'record' && data.event === 'stop')
    ) {
      if (data.kind === 'state') link.presenceDirty = true
      if (data.kind === 'meet') link.rosterDirty = true
      return false
    }
    try {
      dc.send(JSON.stringify(data))
      if (data.kind === 'state') link.presenceDirty = false
      return true
    } catch {
      if (current(link) && active.value) recover(link)
      return false
    }
  }
  function stateFor(link: Link) {
    const state = local()
    return {
      ...state,
      callback: assisted.value && !groupRoom && links.size === 1 ? state.callback : undefined,
      signalRetry: reconnecting.value,
      shade: shade.value,
      receiveFps: settings.receiveFps,
      receive: link.reception
        ? Math.min(settings.receive || Infinity, link.reception)
        : settings.receive,
      weak: link.weak,
      audio: link.failed.has('audio') ? 'unavailable' : state.audio,
      video: link.failed.has('video') ? 'unavailable' : link.requested === -1 ? 'off' : state.video,
    }
  }
  const reactions = shallowRef<Reaction[]>([])
  let sequence = 0
  const expiry = new Set<number>()
  const driftOffsets = [-26, 20, -10, 28, -2, -20, 14, 6]
  const tiltOffsets = [-8, 7, -5, 9, -4, 6]
  function react(face: number, person?: Person) {
    if (!active.value || !Number.isInteger(face) || face < 0 || face >= stickers.length) return
    if (!person) for (const link of links.values()) send(link, { kind: 'reaction', face })
    const id = ++sequence
    reactions.value = [
      ...reactions.value.slice(-11),
      {
        id,
        sender: person ? person.id : 'self',
        name: person?.name || 'You',
        face,
        label: stickers[face],
        mine: !person,
        driftX: driftOffsets[id % driftOffsets.length],
        tilt: tiltOffsets[id % tiltOffsets.length],
      },
    ]
    const timer = window.setTimeout(() => {
      expiry.delete(timer)
      reactions.value = reactions.value.filter((r) => r.id !== id)
    }, 2900)
    expiry.add(timer)
  }
  let receiveRecording: ((from: Person, id: string, event: RecordingEvent) => void) | undefined
  function recordEvent(to: string, id: string, event: RecordingEvent) {
    const link = links.get(to)
    if (!link) return false
    const sent = send(link, { kind: 'record', id, event })
    if (!sent && event === 'stop') link.channel?.close()
    return sent
  }
  function update() {
    for (const link of links.values()) send(link, { kind: 'state', ...stateFor(link) })
  }
  function serial(link: Link, action: () => Promise<void>) {
    link.chain = link.chain
      .then(async () => {
        if (current(link)) await action()
      })
      .catch(() => {
        if (current(link) && !healthy(link)) {
          link.person.status = 'Connection interrupted'
          recover(link)
        }
      })
  }
  function source(link: Link, kind: MediaKind) {
    return kind === 'video' && link.requested === -1 ? null : track(kind)
  }
  function transceiverFor(pc: RTCPeerConnection, kind: MediaKind, index = 0) {
    let seen = 0
    for (const t of pc.getTransceivers()) {
      if (t.receiver.track.kind === kind) {
        if (seen === index) return t
        seen++
      }
    }
    return undefined
  }
  function replaceAux(slot: AuxSlot, only?: Link) {
    const kind: MediaKind = slot === 'screen' ? 'video' : 'audio'
    const targets = only ? [only] : Array.from(links.values())
    for (const link of targets) if (current(link)) send(link, { kind: 'state', ...stateFor(link) })
    for (const link of targets)
      serial(link, async () => {
        const trans = transceiverFor(link.pc, kind, 1)
        if (!trans) return
        try {
          const next = auxTrack(slot)
          if (trans.direction !== 'sendrecv') trans.direction = 'sendrecv'
          if (trans.sender.track !== next) await trans.sender.replaceTrack(next)
          if (next && trans.sender.getParameters && trans.sender.setParameters) {
            const params = trans.sender.getParameters()
            if (params.encodings?.length && params.encodings[0].active === false) {
              params.encodings[0].active = true
              await trans.sender.setParameters(params).catch(() => {})
            }
          }
        } catch {
          // Aux slot unavailable on legacy peer; ignore silently.
        }
        if (current(link)) send(link, { kind: 'state', ...stateFor(link) })
      })
  }
  function sendControl(payload: Record<string, unknown>, targetId?: string) {
    const msg = { kind: 'ctrl', ...payload }
    if (targetId) {
      const link = links.get(targetId)
      return link ? send(link, msg) : false
    }
    let any = false
    for (const link of links.values()) if (send(link, msg)) any = true
    return any
  }
  function retune() {
    for (const link of links.values()) link.quality.refresh(recipients(), link.requested)
    update()
  }
  function replace(kind: MediaKind, only?: Link) {
    const targets = only ? [only] : Array.from(links.values())
    for (const link of targets) if (current(link)) send(link, { kind: 'state', ...stateFor(link) })
    for (const link of targets)
      serial(link, async () => {
        const trans = transceiverFor(link.pc, kind, 0)
        if (trans) {
          try {
            const next = source(link, kind)
            if (trans.direction !== 'sendrecv') trans.direction = 'sendrecv'
            if (trans.sender.track !== next) await trans.sender.replaceTrack(next)
            if (next && trans.sender.getParameters && trans.sender.setParameters) {
              const params = trans.sender.getParameters()
              if (params.encodings?.length && params.encodings[0].active === false) {
                params.encodings[0].active = true
                await trans.sender.setParameters(params).catch(() => {})
              }
            }
            if (!current(link)) return
            link.failed.delete(kind)
            link.quality.refresh(recipients())
            if (
              next &&
              assisted.value &&
              link.pc.signalingState === 'stable' &&
              trans.currentDirection &&
              trans.currentDirection !== 'sendrecv'
            ) {
              if (self < link.person.id) startOffer(link)
              else transmit(link.person.id, { type: 'restart' })
            }
          } catch {
            if (!current(link)) return
            link.failed.add(kind)
            notice.value = 'Could not send ' + kind + ' to a participant. Toggle the device to retry.'
          }
        }
        if (current(link)) send(link, { kind: 'state', ...stateFor(link) })
        if (
          notice.value.startsWith('Could not send') &&
          !Array.from(links.values()).some((l) => l.failed.size)
        )
          notice.value = ''
      })
  }
  function requestVideo(id: string) {
    const link = links.get(id)
    if (link && healthy(link)) send(link, { kind: 'keyframe' })
  }
  function transmit(to: string, signal: Signal, via?: string) {
    const forward = (through?: Link) =>
      !!through && through.person.id !== to && send(through, { kind: 'route', to, signal })
    if (via && forward(links.get(via))) return true
    // A live socket only reaches peers still registered on the broker.
    if (socket?.readyState === WebSocket.OPEN && present.has(to)) {
      socket.send(JSON.stringify({ to, signal }))
      return true
    }
    // KEEP: use the introducing peer first. A random peer may not know a
    // new arrival. The one-sided outage test also covers this fallback.
    const introducer = links.get(links.get(to)?.via ?? '')
    if (forward(introducer)) return true
    for (const peer of links.values())
      if (peer !== introducer && peer.person.id !== via && forward(peer)) return true
    return false
  }
  function hasRoute(id: string) {
    return (
      (online.value && present.has(id)) ||
      Array.from(links.values()).some((l) => l.person.id !== id && l.channel?.readyState === 'open')
    )
  }
  function flushCandidates(link: Link, via?: string) {
    clearTimeout(link.candidateTimer)
    link.candidateTimer = undefined
    if (
      !current(link) ||
      !assisted.value ||
      !link.localRequest ||
      link.sentRequest !== link.localRequest ||
      !link.queuedCandidates.length
    )
      return
    const batch = link.queuedCandidates.splice(0, 16)
    if (
      !transmit(
        link.person.id,
        { type: 'candidates', request: link.localRequest, items: batch },
        via ?? link.via,
      )
    ) {
      link.queuedCandidates.unshift(...batch)
      return
    }
    if (link.queuedCandidates.length)
      link.candidateTimer = window.setTimeout(() => flushCandidates(link), 60)
  }
  async function applyPendingCandidates(link: Link, request: string) {
    const items = link.pendingCandidates.get(request)
    link.pendingCandidates.clear()
    if (!items?.length) return
    for (const item of items) {
      if (!current(link) || link.remoteRequest !== request) return
      await link.pc.addIceCandidate(item).catch(() => {})
    }
  }
  async function offer(link: Link, restart = false) {
    const pc = link.pc
    if (!restart) {
      for (const kind of ['audio', 'video'] as const) {
        const t = pc.addTransceiver(kind, { direction: 'sendrecv' })
        await t.sender.replaceTrack(source(link, kind))
      }
      const screenVideo = pc.addTransceiver('video', { direction: 'sendrecv' })
      await screenVideo.sender.replaceTrack(auxTrack('screen'))
      const screenAudio = pc.addTransceiver('audio', { direction: 'sendrecv' })
      await screenAudio.sender.replaceTrack(auxTrack('screen-audio'))
      bindChannel(link, pc.createDataChannel('ripple'))
      messages.attach(link.person, pc.createDataChannel('ripple-chat'), link.abort.signal)
      const collabChannel = pc.createDataChannel('ripple-collab')
      channelHandlers.get('ripple-collab')?.(link.person, collabChannel, link.abort.signal)
    } else {
      let audioIdx = 0
      let videoIdx = 0
      for (const t of pc.getTransceivers()) {
        t.direction = 'sendrecv'
        const kind = t.receiver.track.kind as MediaKind
        const next =
          kind === 'audio'
            ? audioIdx++ === 0
              ? source(link, 'audio')
              : auxTrack('screen-audio')
            : videoIdx++ === 0
              ? source(link, 'video')
              : auxTrack('screen')
        if (t.sender.track !== next) await t.sender.replaceTrack(next).catch(() => {})
      }
    }
    const desc = await pc.createOffer({ iceRestart: restart })
    return assisted.value
      ? quickDescribe(link, desc, musicMode.value)
      : describe(link, desc, musicMode.value)
  }
  async function answer(link: Link, sdp: string, request?: string) {
    const pc = link.pc
    if (pc.signalingState === 'have-remote-offer')
      await pc.setLocalDescription({ type: 'rollback' }).catch(() => {})
    await pc.setRemoteDescription({ type: 'offer', sdp })
    if (request) {
      link.remoteRequest = request
      await applyPendingCandidates(link, request)
    }
    // KEEP: reuse the incoming slots, even for an initially silent participant.
    // Adding new transceivers here breaks turning the camera on after joining.
    let audioIdx = 0
    let videoIdx = 0
    for (const t of pc.getTransceivers()) {
      t.direction = 'sendrecv'
      const kind = t.receiver.track.kind as MediaKind
      const next =
        kind === 'audio'
          ? audioIdx++ === 0
            ? source(link, 'audio')
            : auxTrack('screen-audio')
          : videoIdx++ === 0
            ? source(link, 'video')
            : auxTrack('screen')
      await t.sender.replaceTrack(next)
    }
    const desc = await pc.createAnswer()
    if (request) {
      link.localRequest = request
      link.sentRequest = undefined
      link.queuedCandidates.length = 0
      clearTimeout(link.candidateTimer)
      link.candidateTimer = undefined
    }
    return assisted.value
      ? quickDescribe(link, desc, musicMode.value)
      : describe(link, desc, musicMode.value)
  }
  function healthy(link: Link) {
    return (
      link.pc.connectionState === 'connected' &&
      !['disconnected', 'failed', 'closed'].includes(link.pc.iceConnectionState) &&
      link.channel?.readyState === 'open'
    )
  }
  function restored(link: Link) {
    if (!healthy(link)) return
    clearTimeout(link.retry)
    clearTimeout(link.waiting)
    clearTimeout(link.firewallTimer)
    link.retry = undefined
    link.firewallTimer = undefined
    link.retries = 0
    link.person.connected = true
    link.person.status = ''
  }
  function applyRelayToLink(link: Link) {
    if (!current(link) || healthy(link) || !relayServers.length) return
    if (link.relayApplied && Date.now() < relayExpiresAt) return
    link.relayApplied = true
    clearTimeout(link.firewallTimer)
    link.firewallTimer = undefined
    const iceServers = activeServers()
    let configured = false
    if (typeof link.pc.setConfiguration === 'function') {
      try {
        link.pc.setConfiguration({
          iceServers,
          bundlePolicy: 'max-bundle',
          iceCandidatePoolSize: assisted.value && iceServers.length ? 4 : 0,
        })
        configured = true
      } catch {
        configured = false
      }
    }
    const id = link.person.id
    if (self < id) {
      if (!configured) {
        const replacement = renew(link)
        if (replacement) {
          replacement.relayApplied = true
          startOffer(replacement, false, true)
          recover(replacement)
        }
        return
      }
      if (link.pc.signalingState === 'stable') {
        link.outgoing = undefined
        startOffer(link, true)
      } else {
        recover(link, true)
      }
    } else {
      transmit(id, { type: 'restart', fresh: !configured })
    }
  }
  function armFirewallCheck(link: Link, delay = 3000) {
    if (
      !current(link) ||
      !assisted.value ||
      !serverSupportsTurn ||
      testing.value ||
      link.loopback ||
      healthy(link) ||
      hasTurnServer(servers) ||
      link.firewallTimer
    )
      return
    if (link.relayApplied && Date.now() < relayExpiresAt) return
    link.firewallTimer = window.setTimeout(() => {
      link.firewallTimer = undefined
      if (current(link) && !healthy(link)) escalateRelay(link)
    }, delay)
  }
  function escalateRelay(link: Link) {
    const relayValid = relayServers.length > 0 && Date.now() < relayExpiresAt
    if (
      !current(link) ||
      !assisted.value ||
      !serverSupportsTurn ||
      testing.value ||
      link.loopback ||
      healthy(link) ||
      (link.relayApplied && relayValid) ||
      hasTurnServer(servers)
    )
      return
    if (relayStatus === 'quota' || relayStatus === 'unavailable') return
    if (relayValid) {
      applyRelayToLink(link)
      return
    }
    if (relayStatus === 'pending') return
    if (!online.value || socket?.readyState !== WebSocket.OPEN) return
    link.relayApplied = false
    relayStatus = 'pending'
    clearTimeout(relayTimeout)
    relayTimeout = window.setTimeout(() => {
      if (relayStatus === 'pending') relayStatus = 'unavailable'
    }, 5000)
    try {
      socket.send(JSON.stringify({ type: 'turn' }))
    } catch {
      clearTimeout(relayTimeout)
      relayStatus = 'unavailable'
    }
  }
  function renew(link: Link) {
    const { id, name, role, photo: peerPhoto, identified, callback, shade } = link.person
    const retries = link.retries
    drop(id, true)
    const fresh = admit(id, link.via)
    if (!fresh) {
      clearExpiry(id)
      publish()
      return
    }
    fresh.retries = retries
    Object.assign(fresh.person, {
      name,
      role,
      photo: peerPhoto,
      identified,
      callback,
      shade,
      status: 'Reconnecting',
    })
    deadline(fresh)
    return fresh
  }
  // KEEP: an ICE connection without the control channel is incomplete.
  // Recovery tests close a transport and also remove signaling during a call.
  function recover(link: Link, immediate = false) {
    if (!current(link) || link.loopback || link.person.id === pending || healthy(link)) return
    if (link.retry) {
      if (!immediate) return
      clearTimeout(link.retry)
    }
    link.person.status = 'Reconnecting'
    link.person.connected = false
    link.retry = window.setTimeout(
      () => {
        link.retry = undefined
        if (!current(link)) return
        if (healthy(link)) {
          restored(link)
          return
        }
        if (link.offering) {
          recover(link)
          return
        }
        const id = link.person.id
        const route = hasRoute(id)
        if (link.retries++ >= 6 || !route) {
          link.person.status = 'Connection lost'
          if (!assisted.value)
            notice.value =
              'If the network changed, remove the disconnected participant and send a new invite.'
          else if (route && !link.person.signalMissing && !notice.value)
            notice.value =
              relayStatus === 'quota'
                ? 'Monthly relay allowance reached and no direct route between your networks. Try another network or configure a TURN relay in Settings.'
                : 'No direct route between your networks. Try another network or configure a TURN relay in Settings.'
          return
        }
        // KEEP: regather from a new socket after two unsuccessful restarts.
        // A prolonged relay outage can strand the old offer with no candidates.
        const fresh =
          link.retries >= 3 ||
          link.pc.signalingState === 'closed' ||
          link.channel?.readyState === 'closed' ||
          (link.pc.connectionState === 'connected' && link.channel?.readyState !== 'open') ||
          (self < id && link.pc.signalingState !== 'stable' && !link.outgoing)
        if (self < id) {
          if (fresh) {
            const replacement = renew(link)
            if (replacement) {
              startOffer(replacement, false, true)
              recover(replacement)
            }
            return
          }
          startOffer(link, true, false, true)
        } else transmit(id, { type: 'restart', fresh })
        recover(link)
      },
      immediate ? 100 : link.retries === 0 ? 350 : Math.min(8000, 2000 * link.retries),
    )
  }
  function startOffer(link: Link, restart = false, fresh = false, retry = false, via?: string) {
    // Coalesce a simultaneous restart request. Retries reuse the same SDP.
    if (link.offering) return
    if (link.outgoing) {
      if (retry && transmit(link.person.id, link.outgoing, via)) {
        link.sentRequest = link.outgoing.request
        flushCandidates(link, via)
      }
      return
    }
    link.offering = true
    serial(link, async () => {
      try {
        if (link.pc.signalingState !== 'stable') return
        const request = token()
        link.localRequest = request
        link.sentRequest = undefined
        link.remoteRequest = undefined
        link.queuedCandidates.length = 0
        clearTimeout(link.candidateTimer)
        link.candidateTimer = undefined
        const sdp = await offer(link, restart)
        if (!current(link)) return
        link.queuedCandidates = link.queuedCandidates.filter(
          (c) => !c.candidate || !sdp.includes(c.candidate),
        )
        link.outgoing = { type: 'offer', sdp, request, fresh }
        const targetVia = link.requestedVia ?? via
        link.requestedVia = undefined
        if (transmit(link.person.id, link.outgoing, targetVia)) {
          link.sentRequest = request
          if (link.queuedCandidates.length && !link.candidateTimer)
            link.candidateTimer = window.setTimeout(() => flushCandidates(link, targetVia), 60)
        } else recover(link)
      } finally {
        link.offering = false
      }
    })
  }
  function receive(id: string, signal: Signal, via?: string) {
    if (!validId(id) || self === id || departed.has(id) || !isSignal(signal)) return
    let link = links.get(id)
    if (!link && signal.type === 'offer' && id < self && !(via && assisted.value)) {
      link = admit(id, via)
      if (link) deadline(link)
    }
    if (!link) return
    if (signal.type === 'candidates') {
      if (link.remoteRequest === signal.request && link.pc.remoteDescription) {
        for (const item of signal.items) void link.pc.addIceCandidate(item).catch(() => {})
      } else {
        let bucket = link.pendingCandidates.get(signal.request)
        if (!bucket) {
          if (link.pendingCandidates.size >= 4) {
            const oldest = link.pendingCandidates.keys().next().value
            if (oldest) link.pendingCandidates.delete(oldest)
          }
          bucket = []
          link.pendingCandidates.set(signal.request, bucket)
        }
        for (const item of signal.items) if (bucket.length < 64) bucket.push(item)
      }
      return
    }
    if (signal.type === 'restart' && self < id) {
      if (link.outgoing) {
        if (via && transmit(id, link.outgoing, via)) {
          link.sentRequest = link.outgoing.request
          flushCandidates(link, via)
        }
        return
      }
      if (link.offering) {
        link.requestedVia = via
        return
      }
      if (signal.fresh) {
        const replacement = renew(link)
        if (replacement) {
          startOffer(replacement, false, true, false, via)
          recover(replacement)
        }
      } else startOffer(link, true, false, false, via)
      return
    }
    if (signal.type === 'offer' && id < self) {
      if (link.response?.request === signal.request) {
        if (transmit(id, link.response, via)) {
          link.sentRequest = signal.request
          flushCandidates(link, via)
        }
        return
      }
      const pair = signal.fresh ? renew(link) : link
      if (!pair) return
      serial(pair, async () => {
        if (pair.response?.request === signal.request) {
          if (transmit(id, pair.response, via)) {
            pair.sentRequest = signal.request
            flushCandidates(pair, via)
          }
          return
        }
        const sdp = await answer(pair, signal.sdp, signal.request)
        if (!current(pair)) return
        pair.queuedCandidates = pair.queuedCandidates.filter(
          (c) => !c.candidate || !sdp.includes(c.candidate),
        )
        pair.response = { type: 'answer', sdp, request: signal.request }
        if (transmit(id, pair.response, via)) {
          pair.sentRequest = signal.request
          if (pair.queuedCandidates.length && !pair.candidateTimer)
            pair.candidateTimer = window.setTimeout(() => flushCandidates(pair, via), 60)
        } else recover(pair)
      })
    }
    const pair = link
    if (signal.type === 'answer' && self < id)
      serial(pair, async () => {
        if (pair.outgoing?.request !== signal.request || pair.pc.signalingState !== 'have-local-offer')
          return
        await pair.pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp })
        pair.outgoing = undefined
        pair.remoteRequest = signal.request
        await applyPendingCandidates(pair, signal.request)
      })
  }
  function meet(id: string, via?: string) {
    if (!validId(id) || id === self || departed.has(id)) return
    const link = links.get(id)
    if (link) {
      clearExpiry(id)
      link.person.signalMissing = false
      if (online.value && !healthy(link)) {
        if (link.person.status === 'Connection lost' || link.person.status === 'Reconnecting') {
          link.retries = 0
          recover(link, true)
        } else if (self < id && link.person.status === 'Connecting') {
          if (link.outgoing) {
            if (transmit(id, link.outgoing, via)) {
              link.sentRequest = link.outgoing.request
              flushCandidates(link, via)
            }
          } else if (
            !link.offering &&
            link.pc.signalingState === 'stable' &&
            !link.pc.currentRemoteDescription
          ) {
            startOffer(link)
          }
        }
      }
    } else {
      const pair = admit(id, via)
      if (!pair) return
      deadline(pair)
      if (self < id) startOffer(pair)
    }
  }
  function admit(id: string, via?: string) {
    try {
      const pair = create(id)
      pair.via = via
      return pair
    } catch {
      notice.value =
        'The browser could not open another connection. Close unused tabs or calls and try again.'
    }
  }
  function deadline(link: Link) {
    clearTimeout(link.waiting)
    armFirewallCheck(link, 3500)
    link.waiting = window.setTimeout(() => {
      if (!current(link) || healthy(link)) return
      if (assisted.value) {
        recover(link, true)
        return
      }
      link.person.status = 'Connection lost'
      if (link.person.id === replyTo && answering.value) {
        answering.value = false
        output.value = ''
      }
      notice.value =
        'No direct route. Try the same Wi-Fi or configure STUN or TURN, then exchange a new invite.'
    }, 30000)
  }
  function bindChannel(link: Link, dc: RTCDataChannel) {
    if (link.channel) {
      dc.close()
      return
    }
    link.channel = dc
    dc.bufferedAmountLowThreshold = 65536
    dc.onbufferedamountlow = () => {
      if (!current(link)) return
      if (link.presenceDirty) send(link, { kind: 'state', ...stateFor(link) })
      sharePhoto(link)
      if (link.rosterDirty) {
        link.rosterDirty = false
        const ids = Array.from(links.values())
          .filter((other) => other !== link && other.channel?.readyState === 'open')
          .map((other) => other.person.id)
        if (ids.length) send(link, { kind: 'meet', ids })
      }
      if (link.deliveries)
        for (const [from, entry] of link.deliveries) {
          if (!links.has(from)) {
            link.deliveries.delete(from)
            continue
          }
          if (entry.signal) {
            if (!send(link, { kind: 'delivery', from, signal: entry.signal })) break
            entry.signal = undefined
          }
          while (entry.candidates.length) {
            if (!send(link, { kind: 'delivery', from, signal: entry.candidates[0] })) break
            entry.candidates.shift()
          }
          if (!entry.signal && !entry.candidates.length) link.deliveries.delete(from)
          else break
        }
    }
    dc.onopen = () => {
      if (!current(link)) return
      clearTimeout(link.waiting)
      restored(link)
      if (
        notice.value.startsWith('No direct route') ||
        notice.value.startsWith('If the network') ||
        notice.value.startsWith('Monthly relay allowance')
      )
        notice.value = ''
      if (link.person.id === pending || (answering.value && link.person.id === replyTo)) {
        pending = ''
        output.value = ''
        answering.value = false
        publish()
      }
      send(link, { kind: 'state', ...stateFor(link) })
      sharePhoto(link)
      if (!assisted.value) {
        // Each endpoint tells its new neighbor which peers it can introduce.
        // Overlapping invitations then converge even if different people sent them.
        const ids: string[] = []
        for (const other of links.values()) {
          if (other === link || other.channel?.readyState !== 'open') continue
          ids.push(other.person.id)
          if (!link.via) send(other, { kind: 'meet', ids: [link.person.id] })
        }
        if (ids.length) send(link, { kind: 'meet', ids })
      }
    }
    dc.onclose = () => {
      if (!current(link)) return
      if (online.value && !present.has(link.person.id)) markAbsent(link.person.id)
      if (assisted.value || hasRoute(link.person.id)) recover(link)
      else drop(link.person.id)
    }
    let lastReaction = -Infinity
    dc.onmessage = ({ data }) => {
      if (!current(link) || typeof data !== 'string' || data.length > 65536) return
      try {
        const msg = JSON.parse(data)
        if (msg?.kind === 'reaction') {
          if (
            Number.isInteger(msg.face) &&
            msg.face >= 0 &&
            msg.face < stickers.length &&
            performance.now() - lastReaction >= 250
          ) {
            lastReaction = performance.now()
            react(msg.face, link.person)
          }
          return
        }
        if (msg?.kind === 'photo') {
          if (validPhoto(msg.photo)) link.person.photo = msg.photo
          return
        }
        if (msg?.kind === 'keyframe') {
          const now = performance.now()
          if (now - (link.lastKeyframeNudge ?? -Infinity) < 2500) return
          link.lastKeyframeNudge = now
          serial(link, async () => {
            const activeTrack = source(link, 'video')
            if (!activeTrack || activeTrack.readyState !== 'live') return
            const trans = link.pc.getTransceivers().find((t) => t.receiver.track.kind === 'video')
            if (!trans) return
            if (trans.direction !== 'sendrecv') trans.direction = 'sendrecv'
            await trans.sender.replaceTrack(null).catch(() => {})
            if (!current(link)) return
            await trans.sender.replaceTrack(source(link, 'video')).catch(() => {})
            if (current(link)) {
              link.quality.refresh(recipients())
              send(link, { kind: 'state', ...stateFor(link) })
            }
          })
          return
        }
        if (msg?.kind === 'ctrl') {
          for (const handler of controlHandlers) handler(link.person, msg)
          return
        }
        if (
          msg?.kind === 'record' &&
          validId(msg.id) &&
          ['request', 'agree', 'started', 'stop'].includes(msg.event)
        ) {
          receiveRecording?.(link.person, msg.id, msg.event)
          return
        }
        if (
          msg?.kind === 'state' &&
          typeof msg.name === 'string' &&
          states.includes(msg.audio) &&
          states.includes(msg.video)
        ) {
          if (Number.isSafeInteger(msg.shade) && msg.shade >= 0 && msg.shade < 2 ** 31) {
            link.person.shade = msg.shade
            // Concurrent invitations can pick the same free shade. The higher
            // peer id moves once and announces the new shade to the whole call.
            if (shade.value === msg.shade && self > link.person.id) {
              shade.value = nextShade()
              update()
            }
          }
          const receive =
            msg.receive === -1 || resolutions.includes(msg.receive) ? Number(msg.receive) : 0
          const rate = frameRates.includes(msg.receiveFps) ? Number(msg.receiveFps) : 0
          if (link.requested !== receive || rate !== link.receiverFps) {
            link.receiverFps = rate
            const paused = link.requested === -1 || receive === -1
            link.requested = receive
            link.quality.refresh(recipients(), receive, rate)
            if (paused) replace('video', link)
          }
          link.remoteWeak = msg.weak === true
          Object.assign(link.person, {
            weak: link.weak || link.remoteWeak,
            name: msg.name.slice(0, 65).trim() || 'Guest',
            role: typeof msg.role === 'string' ? msg.role.slice(0, 40).trim() : '',
            identified: true,
            audio: msg.audio,
            video: msg.video,
            hidden: msg.hidden === true,
            mirror: msg.mirror === true,
            callback:
              typeof msg.callback === 'string' && /^\d{6}$/.test(msg.callback)
                ? msg.callback
                : undefined,
            hand: msg.hand === true,
            presenting: msg.presenting === true,
            screenAudio: msg.screenAudio === true,
            signalRetry: assisted.value && msg.signalRetry === true,
          })
        } else if (msg?.kind === 'bye') {
          drop(link.person.id)
          if (msg.reload === false) hangup?.()
        } else if (!assisted.value && msg?.kind === 'meet' && Array.isArray(msg.ids)) {
          for (const id of msg.ids) meet(id, link.person.id)
        } else if (msg?.kind === 'route' && msg.to !== link.person.id && isSignal(msg.signal)) {
          const target = links.get(msg.to)
          if (
            target &&
            target.channel?.readyState === 'open' &&
            !send(target, { kind: 'delivery', from: link.person.id, signal: msg.signal })
          ) {
            // At most the latest negotiation per sender is needed after drain.
            target.deliveries ??= new Map()
            const existing = target.deliveries.get(link.person.id) ?? { candidates: [] }
            if (msg.signal.type === 'candidates') {
              if (existing.candidates.length < 8) existing.candidates.push(msg.signal)
            } else {
              existing.signal = msg.signal
              existing.candidates = []
            }
            target.deliveries.set(link.person.id, existing)
          }
        } else if (msg?.kind === 'delivery' && msg.from !== link.person.id) {
          const known = links.get(msg.from)
          if (
            !assisted.value ||
            (known && (!online.value || !healthy(known) || msg.signal?.type === 'candidates'))
          )
            receive(msg.from, msg.signal, link.person.id)
        }
      } catch {
        return
      }
    }
  }
  function create(id: string, loopback = false, overrideServers?: RTCIceServer[]): Link {
    if (links.has(id)) throw Error('Duplicate participant')
    const currentServers = overrideServers ?? activeServers()
    const pc = new RTCPeerConnection({
      iceServers: currentServers,
      bundlePolicy: 'max-bundle',
      iceCandidatePoolSize: !loopback && assisted.value && currentServers.length ? 4 : 0,
    })
    const person = shallowReactive<Person>({
      id,
      stream: new MediaStream(),
      screenStream: new MediaStream(),
      name: 'Guest',
      shade: nextShade(),
      audio: 'off',
      video: 'off',
      hidden: false,
      connected: false,
      status: 'Connecting',
      weak: false,
    })
    const quality = monitor(
      pc,
      (weak, reception) => {
        link.reception = reception
        link.weak = weak
        person.weak = weak || link.remoteWeak
        update()
      },
      settings,
      () => {
        if (
          current(link) &&
          !testing.value &&
          !link.loopback &&
          !document.hidden &&
          (person.audio === 'on' || person.video === 'on')
        ) {
          probeSocket()
          recover(link, true)
        }
      },
    )
    const link: Link = {
      pc,
      loopback,
      // KEEP: wait for the viewer's preference before attaching any video.
      // The audio-only join and recovery test checks every replacement.
      requested: -1,
      receiverFps: 0,
      reception: 0,
      abort: new AbortController(),
      person,
      chain: Promise.resolve(),
      retries: 0,
      failed: new Set(),
      quality,
      weak: false,
      remoteWeak: false,
      queuedCandidates: [],
      pendingCandidates: new Map(),
      relayApplied: relayServers.length > 0 && Date.now() < relayExpiresAt,
    }
    links.set(id, link)
    publish()
    pc.onicecandidate = ({ candidate }) => {
      if (!current(link) || !assisted.value || link.loopback) return
      if (candidate?.candidate && / typ (srflx|prflx|relay)\b/.test(candidate.candidate))
        link.sawSrflx = true
      if (pc.localDescription?.sdp) {
        const updatedSdp = enhanceAudioResilience(pc.localDescription.sdp, musicMode.value)
        if (link.outgoing && link.outgoing.request === link.localRequest)
          link.outgoing = { ...link.outgoing, sdp: updatedSdp }
        if (link.response && link.response.request === link.localRequest)
          link.response = { ...link.response, sdp: updatedSdp }
      }
      if (!candidate || !candidate.candidate || !link.localRequest) return
      const json = candidate.toJSON()
      if (!json.candidate) return
      if (link.queuedCandidates.length < 64) link.queuedCandidates.push(json)
      if (link.sentRequest === link.localRequest && !link.candidateTimer)
        link.candidateTimer = window.setTimeout(() => flushCandidates(link), 60)
    }
    pc.onicegatheringstatechange = () => {
      if (!current(link) || !assisted.value || link.loopback) return
      // If STUN produced zero server-reflexive candidates, UDP is likely blocked by a firewall.
      if (pc.iceGatheringState === 'complete' && !link.sawSrflx && !healthy(link) && servers.length > 0)
        escalateRelay(link)
    }
    pc.ondatachannel = ({ channel }) => {
      if (channel.label === 'ripple-chat') messages.attach(person, channel, link.abort.signal)
      else if (channel.label === 'ripple') bindChannel(link, channel)
      else if (channelHandlers.has(channel.label))
        channelHandlers.get(channel.label)!(person, channel, link.abort.signal)
      else channel.close()
    }
    pc.ontrack = ({ track, receiver }) => {
      if (testing.value || link.loopback) return // The far end of a local loopback supplies its decoded track.
      const existing =
        track.kind === 'video'
          ? person.stream.getVideoTracks().length
          : person.stream.getAudioTracks().length
      if (existing === 0) {
        person.stream.addTrack(track)
        if (track.kind === 'audio') person.receiver = receiver
      } else {
        person.screenStream.addTrack(track)
      }
      track.onunmute = () => {
        if (current(link)) quality.refresh(recipients())
      }
    }
    pc.oniceconnectionstatechange = () => {
      if (!current(link)) return
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        restored(link)
      } else if (pc.iceConnectionState === 'checking') {
        armFirewallCheck(link, 3000)
      } else if (pc.iceConnectionState === 'failed') {
        person.connected = false
        probeSocket()
        escalateRelay(link)
        recover(link, true)
      } else if (pc.iceConnectionState === 'disconnected') {
        person.connected = false
        probeSocket()
        armFirewallCheck(link, 3000)
        recover(link)
      }
    }
    pc.onconnectionstatechange = () => {
      if (!current(link)) return
      if (pc.connectionState === 'connected') {
        restored(link)
        quality.refresh(recipients())
        send(link, { kind: 'state', ...stateFor(link) })
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        person.connected = false
        recover(link)
      }
    }
    return link
  }
  const service = signalService
  function retrySignal() {
    clearTimeout(joinTimeout)
    clearTimeout(reconnect)
    online.value = false
    present.clear()
    if (!reconnecting.value) {
      reconnecting.value = true
      update()
    }
    // A signaling interruption need not interrupt a working media path.
    // Retry quickly, then back off and wait for an online event if offline.
    if (navigator.onLine !== false) {
      const delay = Math.min(5000, 250 * 2 ** Math.min(5, attempt++))
      reconnect = window.setTimeout(connect, delay)
    }
  }
  async function connect() {
    if (!active.value || !assisted.value || terminal || pendingProbe || socket) return
    clearTimeout(reconnect)
    const epoch = generation
    const control = new AbortController()
    pendingProbe = control
    const timeout = window.setTimeout(() => control.abort(), 8000)
    try {
      const probe = await fetch(
        service ? service + '/healthz' : import.meta.env.RIPPLE_LOCAL_SIGNAL ? '/healthz' : appRoot,
        {
          credentials: 'omit',
          redirect: 'error',
          method: 'HEAD',
          cache: 'no-store',
          signal: control.signal,
        },
      )
      if (epoch !== generation || control !== pendingProbe) return
      if (probe.status >= 500 || probe.status === 408 || probe.status === 429)
        throw Error('Temporary service failure')
      if (!probe.ok || probe.headers.get('X-Ripple-Signaling') !== '1') {
        terminal = true
        notice.value =
          'This site has no signaling service. Leave and turn off self-hosted signaling to share a direct invite.'
        return
      }
      serverSupportsTurn = probe.headers.get('X-Ripple-Turn') === '1'
    } catch {
      if (epoch === generation && pendingProbe === control) retrySignal()
      return
    } finally {
      clearTimeout(timeout)
      if (pendingProbe === control) pendingProbe = undefined
    }
    const url = new URL('/signal', service || location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    let ws: WebSocket
    try {
      ws = new WebSocket(url)
    } catch {
      retrySignal()
      return
    }
    socket = ws
    joinTimeout = window.setTimeout(() => {
      if (socket !== ws || online.value) return
      socket = undefined
      ws.close()
      retrySignal()
    }, 8000)
    ws.onopen = () => {
      if (socket === ws && generation === epoch) {
        lastSocketActivity = Date.now()
        const payload: Record<string, string> = { type: 'join', room, id: self }
        if (joinPasscode.value) payload.passcode = joinPasscode.value
        if (joinHostToken.value) payload.hostToken = joinHostToken.value
        const myName = local().name?.trim()
        if (myName) payload.name = myName.slice(0, 48)
        ws.send(JSON.stringify(payload))
      }
    }
    ws.onmessage = ({ data }) => {
      if (socket !== ws) return
      lastSocketActivity = Date.now()
      let msg
      try {
        msg = JSON.parse(data)
      } catch {
        return
      }
      if (!msg || typeof msg !== 'object') return
      if (msg.type === 'waiting') {
        clearTimeout(joinTimeout)
        waitingInLobby.value = true
        roomDenied.value = ''
        return
      }
      if (msg.type === 'room-denied') {
        clearTimeout(joinTimeout)
        waitingInLobby.value = false
        roomDenied.value = String(msg.reason || 'denied')
        terminal = true
        return
      }
      if (msg.type === 'room-state') {
        if (msg.policy && typeof msg.policy === 'object') roomPolicy.value = msg.policy as RoomPolicy
        return
      }
      if (msg.type === 'mod-event') {
        const ev: ModEvent = {
          action: String(msg.action || ''),
          id: typeof msg.id === 'string' ? msg.id : undefined,
          reason: typeof msg.reason === 'string' ? msg.reason : undefined,
        }
        if (ev.action === 'kicked' || ev.action === 'ended-all') terminal = true
        for (const fn of modHandlers) fn(ev)
        return
      }
      if (msg.type !== 'peers' && msg.type !== 'turn' && msg.type !== 'pong' && !validId(msg.id)) return
      if (msg.type === 'pong') {
        clearTimeout(pongTimer)
        pongTimer = 0
        return
      }
      if (msg.type === 'turn') {
        clearTimeout(relayTimeout)
        if (msg.available) {
          const parsed = validRelayServers(msg.iceServers)
          if (parsed.length) {
            relayServers = parsed
            relayExpiresAt = Date.now() + 25 * 60 * 1000
            relayStatus = 'ready'
            for (const link of links.values()) {
              if (link.person.id !== pending && !healthy(link)) applyRelayToLink(link)
            }
          } else {
            relayStatus = 'unavailable'
          }
        } else {
          relayStatus = msg.reason === 'quota' ? 'quota' : 'unavailable'
        }
        return
      }
      if (msg.type === 'peers') {
        if (msg.ids !== undefined && (!Array.isArray(msg.ids) || !msg.ids.every(validId))) return
        clearTimeout(joinTimeout)
        waitingInLobby.value = false
        roomDenied.value = ''
        online.value = true
        attempt = 0
        serverSupportsPong = Boolean(msg.pong)
        if (msg.turn) serverSupportsTurn = true
        if (msg.policy && typeof msg.policy === 'object') roomPolicy.value = msg.policy as RoomPolicy
        if (reconnecting.value) {
          reconnecting.value = false
          update()
        }
        const ids = new Set<string>(msg.ids ?? [])
        if (!assigned) {
          shade.value = ids.size
          assigned = true
        }
        present.clear()
        for (const id of ids) present.add(id)
        for (const id of links.keys()) if (!ids.has(id)) markAbsent(id)
        for (const id of ids) meet(id)
      }
      if (msg.type === 'joined') {
        present.add(msg.id)
        meet(msg.id)
      }
      if (msg.type === 'signal') receive(msg.id, msg.signal)
      if (msg.type === 'left') {
        present.delete(msg.id)
        markAbsent(msg.id)
      }
    }
    ws.onclose = (e) => {
      if (socket !== ws) return
      clearTimeout(joinTimeout)
      clearTimeout(pongTimer)
      pongTimer = 0
      socket = undefined
      online.value = false
      present.clear()
      if (e.code === 1008) {
        terminal = true
        notice.value = 'The signaling service has reached its room limit. Try again later.'
        return
      }
      retrySignal()
    }
  }
  function cancelProbe() {
    pendingProbe?.abort()
    pendingProbe = undefined
  }
  function offline() {
    if (!assisted.value || terminal) return
    cancelProbe()
    const old = socket
    socket = undefined
    old?.close()
    retrySignal()
  }
  function probeSocket(timeoutMs = 1200) {
    if (
      !assisted.value ||
      terminal ||
      !serverSupportsPong ||
      pongTimer ||
      !socket ||
      socket.readyState !== WebSocket.OPEN
    )
      return
    const ws = socket
    pongTimer = window.setTimeout(() => {
      pongTimer = 0
      if (socket !== ws || !active.value || !assisted.value || terminal) return
      // Half-open TCP socket after a Wi-Fi <-> cellular switch: force immediate reconnect.
      socket = undefined
      online.value = false
      present.clear()
      ws.close()
      cancelProbe()
      attempt = 0
      void connect()
    }, timeoutMs)
    try {
      ws.send(JSON.stringify({ type: 'ping' }))
    } catch {
      clearTimeout(pongTimer)
      pongTimer = 0
      if (socket === ws) {
        socket = undefined
        online.value = false
        present.clear()
        ws.close()
        retrySignal()
      }
    }
  }
  function foreground() {
    if (!document.hidden) wake()
  }
  function networkChanged() {
    retune()
    wake()
    if (!active.value || !assisted.value || testing.value) return
    const now = Date.now()
    if (now - lastNetworkRestart < 2000) return
    lastNetworkRestart = now
    // Proactive make-before-break ICE restart: media stays on the old path
    // while WebRTC gathers candidates on the new interface and switches over.
    for (const link of links.values()) {
      if (link.loopback || link.person.id === pending || !healthy(link)) continue
      if (link.pc.signalingState !== 'stable') continue
      if (self < link.person.id) startOffer(link, true)
      else transmit(link.person.id, { type: 'restart', fresh: false })
      armFirewallCheck(link, 3000)
    }
  }
  function wake() {
    if (socket && (socket.readyState === WebSocket.CLOSING || socket.readyState === WebSocket.CLOSED)) {
      const old = socket
      socket = undefined
      online.value = false
      present.clear()
      old.close()
    }
    probeSocket()
    const broken: Link[] = []
    if (!testing.value) {
      for (const link of links.values()) {
        if (link.loopback || link.person.id === pending || healthy(link)) continue
        if (
          ['failed', 'disconnected', 'closed'].includes(link.pc.connectionState) ||
          ['failed', 'disconnected', 'closed'].includes(link.pc.iceConnectionState) ||
          ['Connection lost', 'Reconnecting', 'Connection interrupted'].includes(link.person.status) ||
          (link.pc.connectionState === 'connected' && link.channel?.readyState !== 'open')
        )
          broken.push(link)
      }
    }
    if (
      assisted.value &&
      !terminal &&
      socket?.readyState === WebSocket.OPEN &&
      broken.length > 0 &&
      lastSocketActivity > 0 &&
      Date.now() - lastSocketActivity > 15000
    ) {
      const old = socket
      socket = undefined
      online.value = false
      present.clear()
      old.close()
    }
    if (assisted.value && !online.value && !socket && !terminal) {
      cancelProbe()
      attempt = 0
      void connect()
    }
    for (const link of broken) {
      link.retries = 0
      if (
        notice.value.startsWith('No direct route') ||
        notice.value.startsWith('If the network') ||
        notice.value.startsWith('Monthly relay allowance')
      )
        notice.value = ''
      recover(link, true)
    }
    update()
  }
  let hangup: (() => void) | undefined
  function leave(reload = false) {
    generation++
    active.value = false
    testing.value = false
    online.value = false
    assisted.value = false
    output.value = ''
    notice.value = ''
    problem.value = ''
    busy.value = false
    answering.value = false
    roomPolicy.value = {}
    waitingInLobby.value = false
    roomDenied.value = ''
    joinPasscode.value = ''
    joinHostToken.value = ''
    clearTimeout(reconnect)
    clearTimeout(joinTimeout)
    terminal = false
    reconnecting.value = false
    cancelProbe()
    window.removeEventListener('offline', offline)
    document.removeEventListener('visibilitychange', foreground)
    window.removeEventListener('focus', foreground)
    window.removeEventListener('online', wake)
    window.removeEventListener('pageshow', wake)
    ;(navigator as Navigator & { connection?: EventTarget }).connection?.removeEventListener?.(
      'change',
      networkChanged,
    )
    localBus?.close()
    localBus = undefined
    for (const [id, link] of links) {
      send(link, { kind: 'bye', reload })
      drop(id)
    }
    messages.clear()
    expiry.forEach((t) => clearTimeout(t))
    expiry.clear()
    reactions.value = []
    departed.clear()
    present.clear()
    socket?.close()
    socket = undefined
    lastSocketActivity = 0
    replyTo = ''
    shade.value = 0
    assigned = false
    pending = ''
    servers = []
    relayServers = []
    relayExpiresAt = 0
    relayStatus = 'idle'
    serverSupportsTurn = false
    serverSupportsPong = false
    clearTimeout(relayTimeout)
    relayTimeout = 0
    clearTimeout(pongTimer)
    pongTimer = 0
    lastNetworkRestart = 0
    attempt = 0
  }
  function begin(config: RTCIceServer[], useServer: boolean, invite?: Invitation) {
    leave()
    groupRoom = false
    room = invite?.room ?? token()
    self = invite?.type === 'offer' ? invite.to : token()
    if (invite?.type === 'offer')
      shade.value =
        Number.isSafeInteger(invite.shade) && invite.shade! > 0 && invite.shade! < 2 ** 31
          ? invite.shade!
          : 1
    servers = config
    active.value = true
    assisted.value = useServer
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', foreground)
    window.addEventListener('focus', foreground)
    window.addEventListener('online', wake)
    window.addEventListener('pageshow', wake)
    ;(navigator as Navigator & { connection?: EventTarget }).connection?.addEventListener?.(
      'change',
      networkChanged,
    )
    if (useServer) connect()
    else if (typeof BroadcastChannel !== 'undefined') {
      try {
        localBus = new BroadcastChannel('ripple-' + room)
      } catch {
        return
      }
      const bus = localBus
      bus.onmessage = async ({ data }) => {
        if (bus !== localBus || data?.room !== room || data.to !== self) return
        if (data.type === 'answer' && data.from === pending) {
          if ((await accept(data)) && bus === localBus)
            bus.postMessage({ type: 'delivered', room, from: self, to: data.from })
        } else if (data.type === 'delivered' && answering.value && data.from === replyTo) {
          answering.value = false
          output.value = ''
        }
      }
    }
  }
  async function connectLoopbackPeer(iceServers: RTCIceServer[], shadeIndex?: number, labelSuffix = '') {
    const epoch = generation
    const id = token()
    const link = create(id, true, iceServers)
    const me = local()
    const baseName = me.name.slice(0, 65).trim() || 'Guest'
    link.person.name = labelSuffix ? `${baseName} ${labelSuffix}` : baseName
    link.person.role = me.role?.slice(0, 40).trim() || ''
    if (shadeIndex !== undefined) link.person.shade = shadeIndex
    const pc = new RTCPeerConnection({ iceServers, bundlePolicy: 'max-bundle' })
    link.abort.signal.addEventListener('abort', () => pc.close(), { once: true })
    link.requested = settings.receive
    link.receiverFps = settings.receiveFps
    pc.ontrack = ({ track, receiver }) => {
      if (track.kind === 'video') link.person.stream.addTrack(track)
      else link.person.receiver = receiver
    }
    const loopbackChannels: RTCDataChannel[] = []
    link.abort.signal.addEventListener(
      'abort',
      () => {
        loopbackChannels.forEach((ch) => ch.close())
        loopbackChannels.length = 0
      },
      { once: true },
    )
    pc.ondatachannel = ({ channel }) => {
      loopbackChannels.push(channel)
      if (channel.label !== 'ripple') return
      channel.onmessage = ({ data }) => {
        if (!current(link) || channel.readyState !== 'open') return
        const message = JSON.parse(data)
        if (message.kind === 'photo') channel.send(data)
        if (message.kind === 'state')
          channel.send(
            JSON.stringify({
              ...message,
              name: link.person.name,
              shade: link.person.shade,
              audio: 'off',
              video: message.receive === -1 ? 'off' : local().video,
            }),
          )
      }
    }
    let candidates = 0
    const wire = (from: RTCPeerConnection, to: RTCPeerConnection) => {
      from.onicecandidate = ({ candidate }) => {
        if (!current(link)) return
        if (candidate) candidates++
        void to.addIceCandidate(candidate).catch(() => {})
      }
    }
    wire(link.pc, pc)
    wire(pc, link.pc)
    for (const kind of ['audio', 'video'] as const) {
      const t = link.pc.addTransceiver(kind, { direction: 'sendrecv' })
      await t.sender.replaceTrack(source(link, kind))
    }
    bindChannel(link, link.pc.createDataChannel('ripple'))
    messages.attach(link.person, link.pc.createDataChannel('ripple-chat'), link.abort.signal)
    const offerDesc = await link.pc.createOffer()
    await link.pc.setLocalDescription(offerDesc)
    if (!current(link)) return { ok: true, id }
    await pc.setRemoteDescription(link.pc.localDescription!)
    const answerDesc = await pc.createAnswer()
    await pc.setLocalDescription(answerDesc)
    if (!current(link)) return { ok: true, id }
    await link.pc.setRemoteDescription(pc.localDescription!)
    if (!current(link)) return { ok: true, id }
    deadline(link)
    const ok = await new Promise<boolean>((resolve) => {
      let done = false
      const finish = (value: boolean) => {
        if (done) return
        done = true
        clearTimeout(timer)
        link.abort.signal.removeEventListener('abort', onAbort)
        link.pc.removeEventListener('icegatheringstatechange', check)
        pc.removeEventListener('icegatheringstatechange', check)
        link.pc.removeEventListener('connectionstatechange', check)
        pc.removeEventListener('connectionstatechange', check)
        resolve(value)
      }
      const onAbort = () => finish(true)
      const check = () => {
        if (link.pc.connectionState === 'connected' || pc.connectionState === 'connected') {
          finish(true)
        } else if (
          link.pc.connectionState === 'failed' ||
          pc.connectionState === 'failed' ||
          (link.pc.iceGatheringState === 'complete' &&
            pc.iceGatheringState === 'complete' &&
            candidates === 0 &&
            !link.pc.localDescription?.sdp.includes('a=candidate:') &&
            !pc.localDescription?.sdp.includes('a=candidate:'))
        ) {
          finish(false)
        }
      }
      const timer = setTimeout(() => finish(candidates > 0), 6000)
      link.abort.signal.addEventListener('abort', onAbort, { once: true })
      link.pc.addEventListener('icegatheringstatechange', check)
      pc.addEventListener('icegatheringstatechange', check)
      link.pc.addEventListener('connectionstatechange', check)
      pc.addEventListener('connectionstatechange', check)
      check()
    })
    if (generation !== epoch) return { ok: true, id }
    return { ok, id }
  }
  async function addSelfPeer(fallbackServers: RTCIceServer[] = []): Promise<boolean> {
    if (!active.value) return false
    const existingLoopbacks = Array.from(links.values()).filter((l) => l.loopback).length
    const suffix = existingLoopbacks > 0 ? String(existingLoopbacks + 1) : ''
    const shadeIndex = existingLoopbacks === 0 ? 1 : ((existingLoopbacks + 1) % 6) + 1
    try {
      const first = await connectLoopbackPeer([], shadeIndex, suffix)
      if (first.ok) return true
      drop(first.id)
      if (fallbackServers.length) {
        const second = await connectLoopbackPeer(fallbackServers, shadeIndex, suffix)
        if (second.ok) return true
        drop(second.id)
      }
      return false
    } catch {
      return false
    }
  }
  // KEEP: own-code calls never transmit a dial, SDP, or a microphone return
  // feed. The local receiver decodes the real sender in dial.spec.ts.
  async function testCall(fallbackServers: RTCIceServer[] = []) {
    const attempt = async (iceServers: RTCIceServer[]) => {
      begin(iceServers, false)
      testing.value = true
      const { ok } = await connectLoopbackPeer(iceServers, 1, '')
      return ok
    }
    try {
      if (await attempt([])) return
      if (fallbackServers.length && (await attempt(fallbackServers))) return
      throw Error('No local test route')
    } catch {
      if (!testing.value) return
      const mediaOff = !track('audio') && !track('video')
      hangup?.()
      notice.value = mediaOff
        ? 'Test call needs camera, microphone, or STUN access on this browser.'
        : 'Test call couldn’t connect on this device.'
    }
  }
  async function invite() {
    if (busy.value || !active.value || answering.value || assisted.value) return
    if (pending) drop(pending)
    const epoch = generation
    busy.value = true
    problem.value = ''
    try {
      pending = token()
      const to = pending
      const link = create(to)
      const sdp = await offer(link)
      const code = await encode({ type: 'offer', from: self, to, room, sdp, shade: nextShade() })
      if (epoch === generation) output.value = location.origin + appRoot + '#ripple=' + code
    } catch {
      if (epoch === generation) {
        if (pending) drop(pending)
        problem.value = 'Could not create an invitation. Check your network and server settings.'
      }
    } finally {
      if (epoch === generation) busy.value = false
    }
  }
  async function accept(data: Invitation) {
    if (data.type !== 'answer' || data.room !== room || data.to !== self || data.from !== pending)
      return false
    const link = links.get(pending)
    if (!link || link.pc.signalingState !== 'have-local-offer') return false
    try {
      await link.pc.setRemoteDescription({ type: 'answer', sdp: data.sdp })
      if (current(link)) {
        pending = ''
        output.value = ''
        problem.value = ''
        deadline(link)
        publish()
      }
      return true
    } catch {
      return false
    }
  }
  async function join(data: Invitation, config: RTCIceServer[]) {
    if (data.type === 'answer') return false
    begin(config, data.type === 'room', data)
    if (data.type === 'room') return true
    const epoch = generation
    busy.value = true
    answering.value = true
    replyTo = data.from
    try {
      const link = create(data.from)
      const sdp = await answer(link, data.sdp)
      if (!current(link)) return false
      deadline(link)
      const reply = { type: 'answer', from: self, to: data.from, room, sdp } as const
      const code = await encode(reply)
      if (epoch === generation && answering.value) {
        output.value = code
        try {
          localBus?.postMessage(reply)
        } catch {
          /* The manual reply remains available. */
        }
      }
      return epoch === generation
    } catch {
      if (epoch === generation) leave()
      return false
    } finally {
      if (epoch === generation) busy.value = false
    }
  }
  return {
    people,
    messages,
    react,
    reactions,
    recordEvent,
    onHangup: (handler: () => void) => {
      hangup = handler
    },
    onRecording: (handler: NonNullable<typeof receiveRecording>) => {
      receiveRecording = handler
    },
    shade,
    active,
    assisted,
    online,
    busy,
    notice: connectionNotice,
    clearNotice: () => {
      notice.value = ''
    },
    problem,
    output,
    answering,
    begin,
    testing,
    testCall,
    addSelfPeer,
    photo,
    setPhoto,
    rejoinRoom: () => (assisted.value ? room : ''),
    invite,
    accept,
    join,
    leave,
    drop,
    update,
    retune,
    connections: () => Array.from(links.values(), (link) => ({ person: link.person, pc: link.pc })),
    replace,
    replaceAux,
    sendControl,
    onControl: (handler: (person: Person, msg: Record<string, unknown>) => void) => {
      controlHandlers.add(handler)
      return () => controlHandlers.delete(handler)
    },
    onChannel: (
      label: string,
      handler: (person: Person, channel: RTCDataChannel, signal: AbortSignal) => void,
    ) => {
      channelHandlers.set(label, handler)
    },
    musicMode,
    roomPolicy,
    waitingInLobby,
    roomDenied,
    joinPasscode,
    setHostToken: (tok?: string) => {
      joinHostToken.value = tok && validId(tok) ? tok : ''
    },
    sendMod: (mod: Record<string, unknown>) => {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'mod', mod }))
        return true
      }
      return false
    },
    onModEvent: (handler: (ev: ModEvent) => void) => {
      modHandlers.add(handler)
      return () => modHandlers.delete(handler)
    },
    retryWithPasscode: (passcode: string) => {
      joinPasscode.value = passcode.trim()
      roomDenied.value = ''
      waitingInLobby.value = false
      terminal = false
      void connect()
    },
    selfId: () => self,
    requestVideo,
  }
}
