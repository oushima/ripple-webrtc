import { ref } from 'vue'
import { token, validId } from './invites'

const wordPattern = /^[a-z]{4,10}$/
export const service = import.meta.env.RIPPLE_SIGNAL_ORIGIN as string

// A line socket has no media. Only the server can pair two reserved words.
export function useDial(join: (room: string, peer: string, word: string) => void) {
  const state = ref<'offline' | 'connecting' | 'ready' | 'ringing' | 'incoming' | 'answering'>('offline')
  const word = ref(''),
    peer = ref(''),
    message = ref('')
  let socket: WebSocket | undefined,
    wanted = false,
    request = '',
    retry = 0,
    timer = 0
  function clear(next: typeof state.value, reason = '') {
    clearTimeout(timer)
    state.value = next
    peer.value = request = ''
    message.value = reason
  }
  function disconnect() {
    clearTimeout(timer)
    const prev = socket
    socket = undefined
    word.value = ''
    prev?.close()
  }
  function stop() {
    wanted = false
    disconnect()
    clear('offline')
  }
  function lost() {
    disconnect()
    clear('offline', 'Reconnecting')
    if (wanted) timer = window.setTimeout(connect, Math.min(15000, 1000 * 2 ** Math.min(4, retry++)))
  }
  function send(type: string, to?: string) {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      lost()
      return false
    }
    try {
      socket.send(JSON.stringify({ type, id: request, word: to }))
      return true
    } catch {
      lost()
      return false
    }
  }
  function cancel() {
    if (!request) return
    if (send(state.value === 'incoming' ? 'decline' : 'cancel')) clear('ready')
  }
  function timeout() {
    clearTimeout(timer)
    timer = window.setTimeout(() => {
      cancel()
      message.value = 'No answer.'
    }, 47000)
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
        if (socket === ws) ws.send(JSON.stringify({ type: 'listen' }))
      }
      ws.onclose = () => {
        if (socket === ws) lost()
      }
      ws.onmessage = (e) => {
        if (ws !== socket || typeof e.data !== 'string' || e.data.length > 1024) return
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
          typeof m.word === 'string' &&
          wordPattern.test(m.word)
        ) {
          retry = 0
          word.value = m.word
          clear('ready')
          return
        }
        if (!validId(m.id)) return
        if (m.type === 'incoming' && typeof m.word === 'string' && wordPattern.test(m.word)) {
          if (state.value !== 'ready') {
            ws.send(JSON.stringify({ type: 'decline', id: m.id }))
            return
          }
          request = m.id
          peer.value = m.word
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
        if (
          m.type === 'answered' &&
          validId(m.room) &&
          m.word === peer.value &&
          ['ringing', 'answering'].includes(state.value)
        ) {
          const recipient = peer.value,
            mine = word.value
          stop()
          join(m.room, recipient, mine)
          return
        }
        const feedback: Record<string, string> = {
          declined: 'Call declined.',
          cancelled: 'Call cancelled.',
          expired: 'No answer.',
          unavailable: 'That word is offline or busy.',
          slow: 'Wait a few seconds before dialing again.',
        }
        if (Object.hasOwn(feedback, m.type)) clear('ready', feedback[m.type])
      }
    } catch {
      lost()
    }
  }
  function listen() {
    wanted = true
    if (!socket) connect()
  }
  function start(input: string) {
    if (state.value !== 'ready') return
    const target = input.trim().toLowerCase()
    if (!wordPattern.test(target)) {
      message.value = 'Enter the word from the other person’s screen.'
      return
    }
    if (target === word.value) {
      message.value = 'That’s your word. Enter someone else’s.'
      return
    }
    request = token()
    peer.value = target
    message.value = ''
    if (send('dial', target)) {
      state.value = 'ringing'
      timeout()
    }
  }
  function accept() {
    if (state.value === 'incoming' && send('accept')) state.value = 'answering'
  }
  function wake() {
    if (wanted && socket?.readyState === WebSocket.CLOSED) lost()
    if (wanted && !socket) connect()
  }
  return { state, word, peer, message, start, accept, cancel, listen, stop, wake }
}
