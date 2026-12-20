import { ref } from 'vue'
import { token, validId } from './invites'
import { useNearby, type Neighbour } from './nearby'

const numberPattern = /^\d{6}$/
export function cleanNumber(value: string) {
  return value.normalize('NFKC').replace(/[\s-]/g, '')
}
export function clampCode(value: string) {
  return cleanNumber(value).replace(/\D/g, '').slice(0, 6)
}
export function clampCodeOrLink(value: string) {
  const normalized = value.normalize('NFKC')
  if (!/^(?=.*\d)[\d\s-]+$/.test(normalized)) return value
  let digits = 0
  let out = ''
  for (const ch of normalized) {
    if (ch >= '0' && ch <= '9') {
      if (digits >= 6) break
      digits++
      out += ch
    } else if (digits > 0 && digits < 6) {
      out += ch
    }
  }
  return out
}
export function normalizeNumber(input: string) {
  const digits = cleanNumber(input)
  return numberPattern.test(digits) ? digits : ''
}
const hostedPagesOrigins: Record<string, string> = {
  'oushima.github.io': 'https://ripple-webrtc.fly.dev',
  'ripple-unconfigured-signal-origin': '',
}

function resolveSignalOrigin(): string {
  if (import.meta.env.RIPPLE_SIGNAL_ORIGIN) {
    return import.meta.env.RIPPLE_SIGNAL_ORIGIN as string
  }
  if (typeof location !== 'undefined' && location.protocol === 'https:') {
    return hostedPagesOrigins[location.hostname.toLowerCase()] ?? ''
  }
  return ''
}

export const service = resolveSignalOrigin()

export type InviteState = 'idle' | 'calling' | 'ringing' | 'connecting'

export interface PushEndpoint {
  endpoint: string
  keys: { p256dh: string; auth: string }
  declineUrl?: string
}

const PUSH_LINE_STORAGE = 'ripple-line-push-v1'

function readStoredLine(): { key: string; number: string } | undefined {
  try {
    const raw = localStorage.getItem(PUSH_LINE_STORAGE)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as { key?: unknown; number?: unknown }
    if (
      typeof parsed?.key === 'string' &&
      validId(parsed.key) &&
      typeof parsed?.number === 'string' &&
      numberPattern.test(parsed.number)
    ) {
      return { key: parsed.key, number: parsed.number }
    }
  } catch {
    /* Storage may be unavailable in restricted contexts. */
  }
  return undefined
}

function writeStoredLine(entry: { key: string; number: string } | null) {
  try {
    if (entry) localStorage.setItem(PUSH_LINE_STORAGE, JSON.stringify(entry))
    else localStorage.removeItem(PUSH_LINE_STORAGE)
  } catch {
    /* Ignore storage quota or privacy-mode errors. */
  }
}

export function hasStoredPushLine(): boolean {
  return Boolean(readStoredLine())
}

// A line socket has no media. Only the server can pair two reserved codes.
export function useDial(
  join: (room: string, peer: string, label: string, alias: string, hostToken?: string) => void,
  feedback: (event: 'unavailable' | 'noAnswer') => void,
  inviteAnswered?: (room: string, peer: string) => void,
  onAutoAnswer?: () => void,
  onWaitingSwitch?: (room: string, peer: string, label: string, hostToken?: string) => void,
) {
  const state = ref<'offline' | 'connecting' | 'ready' | 'busy' | 'ringing' | 'incoming' | 'answering'>(
    'offline',
  )
  const callerName = ref(''),
    number = ref(''),
    vapid = ref(''),
    peer = ref(''),
    message = ref(''),
    inviteState = ref<InviteState>('idle'),
    invitePeer = ref(''),
    inviteMessage = ref(''),
    inviteStartedAt = ref(0),
    waitingCall = ref<{ id: string; number: string; name: string } | null>(null)
  let socket: WebSocket | undefined,
    wanted = false,
    occupied = false,
    callWaitingEnabled = true,
    waitingMergeRoom = '',
    waitingTimer = 0,
    key = '',
    previous = '',
    busyId = '',
    request = '',
    inviteRequest = '',
    retry = 0,
    timer = 0,
    ackTimer = 0,
    pendingDial: { target: string; name: string; retried: boolean } | undefined,
    inviteTimer = 0,
    inviteAckTimer = 0,
    inviteConnectTimer = 0,
    pushSub: PushEndpoint | null = null,
    persistEnabled = false,
    ownsPushLine = false,
    claimingPushLine = false,
    releasePushLineLock: (() => void) | undefined,
    pendingRingAction: { action: 'answer' | 'decline'; id?: string; until: number } | undefined

  const claimWaiters: Array<(stored?: { key: string; number: string }) => void> = []

  function releaseLineLock() {
    releasePushLineLock?.()
    releasePushLineLock = undefined
    ownsPushLine = false
  }

  function claimPushLine(done?: (stored?: { key: string; number: string }) => void) {
    if (ownsPushLine) {
      done?.(readStoredLine())
      return
    }
    if (!window.isSecureContext || !navigator.locks?.request) {
      ownsPushLine = true
      done?.(readStoredLine())
      return
    }
    if (done) claimWaiters.push(done)
    if (claimingPushLine) return
    claimingPushLine = true
    let settled = false
    const finish = (stored?: { key: string; number: string }) => {
      if (settled) return
      settled = true
      const pending = claimWaiters.splice(0)
      for (const cb of pending) cb(stored)
    }
    void navigator.locks
      .request('ripple-push-line', { ifAvailable: true }, async (lock) => {
        claimingPushLine = false
        if (!lock) {
          finish(undefined)
          return
        }
        ownsPushLine = true
        finish(readStoredLine())
        await new Promise<void>((resolve) => {
          releasePushLineLock = resolve
        })
        ownsPushLine = false
      })
      .catch(() => {
        claimingPushLine = false
        finish(undefined)
      })
  }
  const nearby = useNearby(transmit)
  let selectedNearby = false
  function clearWaiting() {
    clearTimeout(waitingTimer)
    waitingTimer = 0
    waitingMergeRoom = ''
    waitingCall.value = null
  }
  function clearInvite(reason = '') {
    clearTimeout(inviteTimer)
    clearTimeout(inviteAckTimer)
    clearTimeout(inviteConnectTimer)
    inviteState.value = 'idle'
    invitePeer.value = inviteRequest = ''
    inviteStartedAt.value = 0
    inviteMessage.value = reason
  }
  function clear(next: typeof state.value, reason = '') {
    clearTimeout(timer)
    clearTimeout(ackTimer)
    ackTimer = 0
    state.value = next
    selectedNearby = false
    callerName.value = peer.value = request = ''
    message.value = reason
  }
  function disconnect() {
    clearTimeout(timer)
    clearTimeout(ackTimer)
    ackTimer = 0
    clearInvite()
    clearWaiting()
    nearby.stop('', false)
    const prev = socket
    socket = undefined
    busyId = ''
    number.value = ''
    if (prev?.readyState === WebSocket.CONNECTING) prev.onopen = () => prev.close()
    else prev?.close()
  }
  function stop(forget = false) {
    wanted = occupied = false
    key = previous = ''
    vapid.value = ''
    pushSub = null
    pendingDial = undefined
    pendingRingAction = undefined
    if (forget && ownsPushLine) writeStoredLine(null)
    releaseLineLock()
    disconnect()
    clear('offline')
  }
  function lost() {
    disconnect()
    clear('offline', 'Reconnecting')
    if (wanted) timer = window.setTimeout(connect, Math.min(15000, 1000 * 2 ** Math.min(4, retry++)))
  }
  function send(type: string, to?: string, name?: string, id = request) {
    return transmit({ type, id, number: to, name })
  }
  function transmit(payload: object) {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      lost()
      return false
    }
    try {
      socket.send(JSON.stringify(payload))
      return true
    } catch {
      lost()
      return false
    }
  }
  function availability() {
    if (!number.value) return
    if (occupied && !busyId) {
      busyId = token()
      if (transmit({ type: 'busy', id: busyId, waiting: callWaitingEnabled })) clear('busy')
    } else if (!occupied && busyId) {
      clearInvite()
      clearWaiting()
      if (send('available', undefined, undefined, busyId)) {
        busyId = ''
        clear('ready')
      }
    }
  }
  function setCallWaiting(enabled: boolean) {
    callWaitingEnabled = enabled
    if (occupied && busyId && socket?.readyState === WebSocket.OPEN) {
      transmit({ type: 'busy', id: busyId, waiting: callWaitingEnabled })
    }
  }
  function answerWaiting(mergeRoom = '') {
    const w = waitingCall.value
    if (!w) return
    waitingMergeRoom = mergeRoom
    transmit({ type: 'accept', id: w.id, room: mergeRoom || undefined })
  }
  function declineWaiting() {
    const w = waitingCall.value
    if (!w) return
    transmit({ type: 'decline', id: w.id })
    clearWaiting()
  }
  function cancel() {
    pendingDial = undefined
    if (state.value === 'incoming' && !request) return clear('ready')
    if (!request) return
    if (send(state.value === 'incoming' ? 'decline' : 'cancel')) clear('ready')
  }
  function expire(local: boolean) {
    const caller = state.value === 'ringing' || !request
    if (local && request && !send('cancel')) return
    clear('ready', caller ? 'No answer.' : 'Missed call.')
    if (caller) feedback('noAnswer')
  }
  function timeout() {
    clearTimeout(timer)
    // The server expires a ring at 45 seconds. Allow two seconds for delivery.
    timer = window.setTimeout(() => expire(true), 47000)
  }
  function connect() {
    if (!wanted || socket) return
    state.value = 'connecting'
    clearTimeout(timer)
    try {
      const url = new URL('/signal', service || location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = new WebSocket(url)
      socket = ws
      timer = window.setTimeout(lost, 17000)
      ws.onopen = () => {
        if (socket === ws) ws.send(JSON.stringify({ type: 'listen', id: key, number: previous }))
      }
      ws.onclose = () => {
        if (socket === ws) lost()
      }
      ws.onmessage = (e) => {
        if (
          ws !== socket ||
          typeof e.data !== 'string' ||
          e.data.length > (nearby.stage.value === 'connecting' ? 65536 : 1024)
        )
          return
        let m
        try {
          m = JSON.parse(e.data)
        } catch {
          return
        }
        if (!m || typeof m.type !== 'string') return
        if (
          m.type === 'ready' &&
          state.value === 'connecting' &&
          typeof m.number === 'string' &&
          numberPattern.test(m.number)
        ) {
          retry = 0
          previous = number.value = m.number
          vapid.value = typeof m.vapid === 'string' ? m.vapid : ''
          if (persistEnabled && ownsPushLine && validId(key)) {
            writeStoredLine({ key, number: m.number })
          }
          clear('ready')
          if (pushSub) {
            transmit({ type: 'push', id: token(), push: pushSub })
          }
          availability()
          if (!occupied && pendingDial) {
            const resume = pendingDial
            pendingDial = undefined
            if (resume.target !== m.number) start(resume.target, resume.name, resume.retried)
          }
          return
        }
        if (!validId(m.id)) return
        if (m.type.startsWith('nearby')) {
          nearby.receive(m)
          return
        }
        if (m.type === 'incoming' && typeof m.number === 'string' && numberPattern.test(m.number)) {
          if (occupied && m.waiting && callWaitingEnabled && !waitingCall.value) {
            ws.send(JSON.stringify({ type: 'ring-ack', id: m.id }))
            waitingCall.value = {
              id: m.id,
              number: m.number,
              name: typeof m.name === 'string' ? m.name.slice(0, 65).trim() : '',
            }
            clearTimeout(waitingTimer)
            waitingTimer = window.setTimeout(clearWaiting, 47000)
            return
          }
          if (occupied || state.value !== 'ready') {
            ws.send(JSON.stringify({ type: 'decline', id: m.id }))
            return
          }
          ws.send(JSON.stringify({ type: 'ring-ack', id: m.id }))
          request = m.id
          peer.value = m.number
          callerName.value = typeof m.name === 'string' ? m.name.slice(0, 65).trim() : ''
          message.value = ''
          if (pendingRingAction) {
            const queued = pendingRingAction
            pendingRingAction = undefined
            if (Date.now() <= queued.until && (!queued.id || queued.id === m.id)) {
              if (queued.action === 'decline') {
                send('decline')
                clear('ready')
                return
              }
              if (queued.action === 'answer') {
                if (send('accept')) {
                  state.value = 'answering'
                  timeout()
                }
                return
              }
            }
          }
          state.value = 'incoming'
          timeout()
          return
        }
        if (waitingCall.value && m.id === waitingCall.value.id) {
          const w = waitingCall.value
          if (m.type === 'answered' && validId(m.room)) {
            const merged = waitingMergeRoom && waitingMergeRoom === m.room
            const hostTok = validId(m.hostToken) ? m.hostToken : undefined
            clearWaiting()
            if (!merged) onWaitingSwitch?.(m.room, w.number, w.name, hostTok)
            return
          }
          if (['cancelled', 'expired', 'declined', 'unavailable'].includes(m.type)) {
            clearWaiting()
            return
          }
        }
        if (inviteRequest && m.id === inviteRequest) {
          clearTimeout(inviteAckTimer)
          if (m.type === 'ringing') {
            inviteState.value = 'ringing'
            return
          }
          if (m.type === 'answered') {
            const room = validId(m.room) ? m.room : ''
            const recipient =
              typeof m.number === 'string' && numberPattern.test(m.number) ? m.number : ''
            clearTimeout(inviteTimer)
            clearTimeout(inviteConnectTimer)
            inviteRequest = ''
            inviteState.value = 'connecting'
            inviteConnectTimer = window.setTimeout(() => {
              if (inviteState.value === 'connecting') clearInvite()
            }, 4500)
            if (room) inviteAnswered?.(room, recipient)
            return
          }
          if (m.type === 'expired') {
            clearInvite('No answer.')
            feedback('noAnswer')
            return
          }
          const messages: Record<string, string> = {
            declined: 'Call declined.',
            cancelled: 'Call cancelled.',
            unavailable: 'That code is offline or busy.',
            slow: 'Wait a few seconds before dialing again.',
          }
          if (Object.hasOwn(messages, m.type)) {
            clearInvite(messages[m.type])
            if (m.type !== 'cancelled') feedback('unavailable')
          }
          return
        }
        if (m.type === 'answered' && m.id !== request) {
          lost()
          return
        }
        if (request !== m.id) return
        clearTimeout(ackTimer)
        ackTimer = 0
        pendingDial = undefined
        if (m.type === 'ringing') return
        if (m.type === 'expired') return expire(false)
        if (
          m.type === 'answered' &&
          validId(m.room) &&
          typeof m.number === 'string' &&
          numberPattern.test(m.number) &&
          (selectedNearby || m.number === peer.value) &&
          ['ringing', 'answering'].includes(state.value)
        ) {
          const recipient = m.number,
            label = callerName.value
          busyId = request
          occupied = true
          const alias = typeof m.name === 'string' ? m.name.slice(0, 65) : ''
          const hostTok = validId(m.hostToken) ? m.hostToken : undefined
          join(m.room, recipient, label, alias, hostTok)
          if (state.value === 'ringing' || state.value === 'answering') clear('busy')
          return
        }
        const messages: Record<string, string> = {
          declined: 'Call declined.',
          cancelled: 'Call cancelled.',
          unavailable: 'That code is offline or busy.',
          slow: 'Wait a few seconds before dialing again.',
        }
        if (Object.hasOwn(messages, m.type)) {
          const caller = state.value === 'ringing'
          clear('ready', messages[m.type])
          if (caller) feedback('unavailable')
        }
      }
    } catch {
      lost()
    }
  }
  function listen(busy = false) {
    wanted = true
    occupied = busy
    if (!key) {
      const candidate = readStoredLine()
      if (candidate) {
        persistEnabled = true
        claimPushLine((stored) => {
          if (!wanted) return
          if (stored) {
            key = stored.key
            previous = stored.number
          } else {
            key ||= token()
          }
          if (!socket) connect()
          else availability()
        })
        return
      }
      key = token()
    }
    if (!socket) connect()
    else availability()
  }
  function setPush(sub: PushEndpoint | null) {
    const changed = JSON.stringify(pushSub) !== JSON.stringify(sub)
    pushSub = sub
    if (!changed) return
    if (socket?.readyState === WebSocket.OPEN && number.value) {
      transmit({ type: 'push', id: token(), push: sub ?? undefined })
    }
  }
  function persistLine(enabled: boolean) {
    persistEnabled = enabled
    if (!enabled) {
      if (ownsPushLine) writeStoredLine(null)
      releaseLineLock()
      return
    }
    claimPushLine(() => {
      if (persistEnabled && ownsPushLine && validId(key) && numberPattern.test(number.value)) {
        writeStoredLine({ key, number: number.value })
      }
    })
  }
  function queueRingAction(action: 'answer' | 'decline', promptId?: string) {
    if (state.value === 'incoming' && (!promptId || promptId === request)) {
      pendingRingAction = undefined
      if (action === 'decline') cancel()
      else if (action === 'answer') onAutoAnswer?.()
      return
    }
    pendingRingAction = { action, id: promptId || undefined, until: Date.now() + 15000 }
  }
  function start(input: string, name: string, retried = false) {
    if (state.value !== 'ready') return
    const target = normalizeNumber(input)
    if (!numberPattern.test(target)) {
      message.value = 'Enter the six digits on the other person’s screen.'
      return
    }
    const trimmed = name.trim().slice(0, 65)
    if (target === number.value) {
      pendingDial = undefined
      peer.value = target
      callerName.value = trimmed
      state.value = 'incoming'
      message.value = ''
      timeout()
      return
    }
    request = token()
    peer.value = target
    message.value = ''
    pendingDial = { target, name: trimmed, retried }
    if (send('dial', target, trimmed)) {
      state.value = 'ringing'
      timeout()
      clearTimeout(ackTimer)
      ackTimer = window.setTimeout(() => {
        const saved = pendingDial
        pendingDial = undefined
        if (!saved || saved.retried || state.value !== 'ringing') return
        retry = 0
        disconnect()
        pendingDial = { ...saved, retried: true }
        clear('offline', 'Reconnecting')
        if (wanted) connect()
      }, 4000)
    } else pendingDial = undefined
  }
  function dialNearby(person: Neighbour) {
    if (
      state.value !== 'ready' ||
      nearby.stage.value !== 'visible' ||
      !nearby.people.value.some((p) => p.id === person.id)
    )
      return
    request = token()
    selectedNearby = true
    callerName.value = person.name
    peer.value = ''
    message.value = ''
    if (transmit({ type: 'dial-nearby', id: request, to: person.id })) {
      state.value = 'ringing'
      timeout()
    }
  }
  function accept() {
    if (state.value === 'incoming' && send('accept')) state.value = 'answering'
  }
  function invite(input: string, name: string, room: string) {
    if (inviteState.value !== 'idle') return false
    const target = normalizeNumber(input)
    if (!numberPattern.test(target)) {
      inviteMessage.value = 'Enter the six digits on the other person’s screen.'
      return false
    }
    if (target === number.value) {
      inviteMessage.value = 'That’s your own code.'
      return false
    }
    if (!socket || socket.readyState !== WebSocket.OPEN || !validId(room)) {
      inviteMessage.value = 'Signaling is offline. Check your connection.'
      return false
    }
    if (!busyId) {
      occupied = true
      availability()
    }
    if (!busyId) {
      inviteMessage.value = 'Signaling is offline. Check your connection.'
      return false
    }
    inviteRequest = token()
    invitePeer.value = target
    inviteMessage.value = ''
    inviteStartedAt.value = Date.now()
    if (
      transmit({
        type: 'dial',
        id: inviteRequest,
        number: target,
        name: name.trim().slice(0, 65),
        room,
      })
    ) {
      inviteState.value = 'calling'
      clearTimeout(inviteTimer)
      clearTimeout(inviteAckTimer)
      clearTimeout(inviteConnectTimer)
      inviteAckTimer = window.setTimeout(() => {
        if (inviteState.value !== 'calling' || !inviteRequest) return
        clearInvite('Connection interrupted. Try dialing again.')
        lost()
      }, 4000)
      inviteTimer = window.setTimeout(() => {
        if (inviteRequest) transmit({ type: 'cancel', id: inviteRequest })
        clearInvite('No answer.')
        feedback('noAnswer')
      }, 47000)
      return true
    }
    clearInvite('Signaling is offline. Check your connection.')
    return false
  }
  function cancelInvite() {
    if (inviteRequest) transmit({ type: 'cancel', id: inviteRequest })
    if (inviteState.value !== 'idle' || inviteRequest) clearInvite()
  }
  function wake() {
    retry = 0
    if (wanted && (socket?.readyState === WebSocket.CLOSED || socket?.readyState === WebSocket.CLOSING))
      lost()
    if (wanted && !socket) connect()
  }
  return {
    state,
    number,
    vapid,
    callerName,
    peer,
    message,
    inviteState,
    invitePeer,
    inviteMessage,
    inviteStartedAt,
    waitingCall,
    answerWaiting,
    declineWaiting,
    setCallWaiting,
    nearby,
    dialNearby,
    start,
    invite,
    cancelInvite,
    clearInvite,
    accept,
    cancel,
    listen,
    setPush,
    persistLine,
    queueRingAction,
    stop,
    wake,
  }
}
