import { ref } from 'vue'
import { token, validId } from './invites'
import { useNearby, type Neighbour } from './nearby'

const numberPattern = /^\d{6}$/
export function cleanNumber(value: string) {
  return value.normalize('NFKC').replace(/[\s-]/g, '')
}
export function normalizeNumber(input: string) {
  const digits = cleanNumber(input)
  return numberPattern.test(digits) ? digits : ''
}
export const service = import.meta.env.RIPPLE_SIGNAL_ORIGIN as string

// A line socket has no media. Only the server can pair two reserved codes.
export function useDial(
  join: (room: string, peer: string, label: string, alias: string) => void,
  feedback: (event: 'unavailable' | 'noAnswer') => void,
) {
  const state = ref<'offline' | 'connecting' | 'ready' | 'busy' | 'ringing' | 'incoming' | 'answering'>(
    'offline',
  )
  const callerName = ref(''),
    number = ref(''),
    peer = ref(''),
    message = ref('')
  let socket: WebSocket | undefined,
    wanted = false,
    occupied = false,
    key = '',
    previous = '',
    busyId = '',
    request = '',
    retry = 0,
    timer = 0
  const nearby = useNearby(transmit)
  let selectedNearby = false
  function clear(next: typeof state.value, reason = '') {
    clearTimeout(timer)
    state.value = next
    selectedNearby = false
    callerName.value = peer.value = request = ''
    message.value = reason
  }
  function disconnect() {
    clearTimeout(timer)
    nearby.stop('', false)
    const prev = socket
    socket = undefined
    busyId = ''
    number.value = ''
    if (prev?.readyState === WebSocket.CONNECTING) prev.onopen = () => prev.close()
    else prev?.close()
  }
  function stop() {
    wanted = occupied = false
    key = previous = ''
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
      if (send('busy', undefined, undefined, busyId)) clear('busy')
    } else if (!occupied && busyId) {
      if (send('available', undefined, undefined, busyId)) {
        busyId = ''
        clear('ready')
      }
    }
  }
  function cancel() {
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
          clear('ready')
          availability()
          return
        }
        if (!validId(m.id)) return
        if (m.type.startsWith('nearby')) {
          nearby.receive(m)
          return
        }
        if (m.type === 'incoming' && typeof m.number === 'string' && numberPattern.test(m.number)) {
          if (occupied || state.value !== 'ready') {
            ws.send(JSON.stringify({ type: 'decline', id: m.id }))
            return
          }
          request = m.id
          peer.value = m.number
          callerName.value = typeof m.name === 'string' ? m.name.slice(0, 65).trim() : ''
          message.value = ''
          state.value = 'incoming'
          timeout()
          return
        }
        if (m.type === 'answered' && m.id !== request) {
          lost()
          return
        }
        if (request !== m.id) return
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
          join(m.room, recipient, label, alias)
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
    key ||= token()
    occupied = busy
    if (!socket) connect()
    else availability()
  }
  function start(input: string, name: string) {
    if (state.value !== 'ready') return
    const target = normalizeNumber(input)
    if (!numberPattern.test(target)) {
      message.value = 'Enter the six digits on the other person’s screen.'
      return
    }
    if (target === number.value) {
      peer.value = target
      callerName.value = name.trim().slice(0, 65)
      state.value = 'incoming'
      message.value = ''
      timeout()
      return
    }
    request = token()
    peer.value = target
    message.value = ''
    if (send('dial', target, name.trim().slice(0, 65))) {
      state.value = 'ringing'
      timeout()
    }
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
  function wake() {
    if (wanted && (socket?.readyState === WebSocket.CLOSED || socket?.readyState === WebSocket.CLOSING))
      lost()
    if (wanted && !socket) connect()
  }
  return {
    state,
    number,
    callerName,
    peer,
    message,
    nearby,
    dialNearby,
    start,
    accept,
    cancel,
    listen,
    stop,
    wake,
  }
}
