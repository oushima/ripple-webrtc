import { ref } from 'vue'
import { token, validId } from './invites'

// A temporary number is a rendezvous in the signaling service. The actual
// room ID is unrelated and only sent to the selected caller after consent.
export function useDial(join: (room: string) => void) {
  const state = ref<'idle' | 'connecting' | 'listening' | 'ringing' | 'incoming' | 'answering'>('idle')
  const number = ref(''),
    caller = ref(''),
    message = ref('')
  let socket: WebSocket | undefined,
    other = '',
    room = '',
    timer = 0,
    epoch = 0
  function stop(text = '') {
    epoch++
    clearTimeout(timer)
    socket?.close()
    socket = undefined
    room = other = number.value = caller.value = ''
    message.value = text
    state.value = 'idle'
  }
  function limit(ms: number, text: string) {
    clearTimeout(timer)
    timer = window.setTimeout(() => stop(text), ms)
  }
  function send(type: string) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false
    try {
      socket.send(JSON.stringify({ to: other, signal: { type, room, name: caller.value } }))
      return true
    } catch {
      stop('Connection interrupted. Try again.')
      return false
    }
  }
  function accept() {
    if (state.value !== 'incoming') return
    room = token()
    if (send('accept')) {
      state.value = 'answering'
      limit(10000, 'The caller disconnected.')
    }
  }
  function decline() {
    if (state.value === 'incoming') send('decline')
    stop()
  }
  function enter() {
    const value = room
    stop()
    join(value)
  }
  async function start(target = '', name = '') {
    stop()
    const id = token(),
      op = epoch
    const outgoing = Boolean(target)
    const digits = outgoing
      ? target.replace(/[ -]/g, '')
      : String((crypto.getRandomValues(new Uint32Array(1))[0] % 900000000) + 100000000)
    if (!/^[1-9][0-9]{8}$/.test(digits)) {
      stop('Enter a nine-digit Ripple number.')
      return
    }
    if (!crypto.subtle) {
      stop('Open Ripple over HTTPS or localhost to dial.')
      return
    }
    state.value = 'connecting'
    limit(15000, 'The call service did not respond.')
    try {
      const hash = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode('ripple-line-' + digits),
      )
      if (epoch !== op) return
      const line = Array.from(new Uint8Array(hash, 0, 16), (n) => n.toString(16).padStart(2, '0')).join(
        '',
      )
      const url = new URL('/signal', import.meta.env.RIPPLE_SIGNAL_ORIGIN || location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = new WebSocket(url)
      socket = ws
      ws.onopen = () => {
        if (epoch === op) ws.send(JSON.stringify({ type: 'join', id, room: line }))
      }
      ws.onclose = () => {
        if (epoch === op) stop('Connection closed. Try again.')
      }
      ws.onmessage = (e) => {
        if (epoch !== op || typeof e.data !== 'string' || e.data.length > 2048) return
        let m
        try {
          m = JSON.parse(e.data)
        } catch {
          return
        }
        if (m?.type === 'peers' && state.value === 'connecting') {
          if (m.ids !== undefined && !Array.isArray(m.ids)) {
            stop('Invalid call response.')
            return
          }
          if (!outgoing) {
            if (m.ids?.length) {
              stop('Number unavailable. Try again.')
              return
            }
            state.value = 'listening'
            number.value = digits.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')
            limit(300000, 'Number expired. Tap Receive calls for a new one.')
          } else if (m.ids?.length === 1 && validId(m.ids[0])) {
            other = m.ids[0]
            state.value = 'ringing'
            caller.value = name.trim().slice(0, 32) || 'Guest'
            if (send('ring')) limit(30000, 'No answer.')
          } else stop('This number is unavailable or busy.')
          return
        }
        if (m?.type === 'left' && other && m.id === other) {
          stop('The other person disconnected.')
          return
        }
        if (m?.type !== 'signal' || !validId(m.id) || !m.signal) return
        const type = m.signal.type
        if (
          !outgoing &&
          state.value === 'listening' &&
          type === 'ring' &&
          typeof m.signal.name === 'string'
        ) {
          other = m.id
          caller.value = m.signal.name.slice(0, 32).trim() || 'Guest'
          state.value = 'incoming'
          limit(30000, 'Missed call.')
        } else if (other === m.id) {
          if (state.value === 'ringing' && type === 'decline') stop('Call declined.')
          if (state.value === 'ringing' && type === 'accept' && validId(m.signal.room)) {
            room = m.signal.room
            if (send('confirm')) enter()
          }
          if (state.value === 'answering' && type === 'confirm' && m.signal.room === room) enter()
        }
      }
    } catch {
      if (epoch === op) stop('Cannot connect to the call service.')
    }
  }
  return { state, number, caller, message, start, accept, decline, stop }
}
