import { ref, shallowRef } from 'vue'
import type { Person } from './call'
export const stickers = [
  'Smile',
  'Nervous',
  'Heart eyes',
  'Shocked',
  'Cool',
  'Sobbing',
  'Bashful',
  'Lips sealed',
  'Sleeping',
  'Crying',
  'Nervous sweat',
  'Angry',
  'Playful wink',
  'Big grin',
  'Speechless',
  'Sad',
  'Eye roll',
  'Laughing hard',
  'Holding back tears',
  'Giggle',
  'Blushing smile',
  'Wondering',
  'Skeptical',
  'Unimpressed',
  'Panicked',
  'Happy',
  'Soldier',
  'Spitting with laughter',
  'Heartbroken',
  'Smirk',
  'Kiss',
  'Puppy eyes',
  'Laughing',
  'Face mask',
  'Stunned',
  'Tears of joy',
  'Screaming',
  'Sigh',
  'Disappointed',
  'Cheeky',
  'Facepalm',
  'Side-eye',
  'Thinking',
  'Flattered',
  'Double peace',
  'Eating watermelon',
  'Thumbs down',
  'Awkward',
  'Surprised',
  'Bearded',
  'Plotting',
  'Puppy',
  'OK',
  'Slapped',
  'Starstruck',
  'Bored',
  'Awesome',
  'Peeking',
  'Huffing',
  'Silent tears',
  'Cracked up',
  'Lips',
  'Heart',
]
export const quickStickers = [62, 56, 35, 54, 2, 4, 44, 52, 3, 42, 40, 46] as const
const maxBytes = 2 * 1024 * 1024,
  chunk = 12288
// Validate the full GIF block structure before handing it to the browser.
// Bound decoded work as well as file size, including partial-frame animations.
export function validGif(data: Uint8Array) {
  if (
    data.length < 14 ||
    data.length > maxBytes ||
    !/^GIF8[79]a$/.test(String.fromCharCode(...data.slice(0, 6)))
  )
    return false
  const word = (p: number) => data[p] + 256 * data[p + 1]
  const w = word(6),
    h = word(8)
  if (!w || !h || w > 1024 || h > 1024) return false
  const colors = (flags: number) => (flags & 128 ? 6 << (flags & 7) : 0)
  let i = 13 + colors(data[10]),
    frames = 0
  while (i < data.length) {
    const block = data[i++]
    if (block === 59) return frames > 0 && i === data.length
    if (block === 33) {
      i++
    } else if (block === 44) {
      if (
        i + 10 > data.length ||
        !word(i + 4) ||
        !word(i + 6) ||
        word(i) + word(i + 4) > w ||
        word(i + 2) + word(i + 6) > h
      )
        return false
      if (++frames > 240 || w * h * frames > 24000000) return false
      i += 9 + colors(data[i + 8])
      if (i + 1 >= data.length || data[i] < 2 || data[i] > 8 || !data[i + 1]) return false
      i++
    } else return false
    while (i < data.length && data[i]) i += 1 + data[i]
    i++
  }
  return false
}
type Content = { text?: string; face?: number; url?: string; size?: number }
type Message = Content & { key: number; name: string; mine: boolean }
const pause = (time: number) => new Promise((resolve) => setTimeout(resolve, time))
export function useMessages(participants?: () => Person[]) {
  const log = shallowRef<Message[]>([]),
    unread = ref(0),
    open = ref(false),
    sending = ref(false),
    error = ref(''),
    draft = ref('')
  const attempts: number[] = []
  const channels = new Map<string, { dc: RTCDataChannel; person: Person }>()
  let serial = 0,
    epoch = 0,
    buffered = 0
  function remove(m: Content) {
    if (m.url) URL.revokeObjectURL(m.url)
  }
  function add(item: Content, from?: Person) {
    const next = [
      ...log.value,
      { ...item, key: ++serial, name: from ? from.name.trim() || 'Guest' : 'You', mine: !from },
    ]
    let images = next.reduce((sum, m) => sum + Number(!!m.url), 0)
    while (next.length > 100 || images > 4) {
      const old =
        images > 4
          ? next.splice(
              next.findIndex((m) => !!m.url),
              1,
            )[0]
          : next.shift()!
      if (old.url) images--
      remove(old)
    }
    log.value = next
    if (from && !open.value) unread.value++
  }
  function attach(person: Person, dc: RTCDataChannel, signal: AbortSignal) {
    if (channels.has(person.id) || signal.aborted) {
      dc.close()
      return
    }
    channels.set(person.id, { person, dc })
    dc.binaryType = 'arraybuffer'
    let incoming: Uint8Array<ArrayBuffer> | undefined,
      offset = 0,
      timer = 0,
      from = 0,
      count = 0
    function discard() {
      clearTimeout(timer)
      if (incoming) buffered -= incoming.length
      incoming = undefined
      offset = 0
    }
    function detach() {
      discard()
      if (channels.get(person.id)?.dc === dc) channels.delete(person.id)
      dc.onmessage = null
      dc.onclose = null
      dc.close()
    }
    signal.addEventListener('abort', detach, { once: true })
    dc.onclose = detach
    dc.onmessage = ({ data }) => {
      if (!person.connected || signal.aborted) return
      if (typeof data === 'string') {
        discard()
        if (data.length > 12032) return
        if (performance.now() - from > 2000) {
          count = 0
          from = performance.now()
        }
        if (++count > 40) return
        try {
          const msg = JSON.parse(data)
          if (typeof msg?.text === 'string' && msg.text.length <= 2000 && msg.text.trim())
            add({ text: msg.text }, person)
          else if (Number.isInteger(msg?.face) && msg.face >= 0 && msg.face < stickers.length)
            add({ face: msg.face }, person)
          else if (
            Number.isSafeInteger(msg?.size) &&
            msg.size >= 14 &&
            msg.size <= maxBytes &&
            buffered + msg.size <= 4 * maxBytes
          ) {
            incoming = new Uint8Array(msg.size)
            buffered += msg.size
            timer = window.setTimeout(discard, 30000)
          }
        } catch {
          return
        }
      } else if (data instanceof ArrayBuffer && incoming) {
        if (!data.byteLength || data.byteLength > chunk || offset + data.byteLength > incoming.length) {
          discard()
          return
        }
        incoming.set(new Uint8Array(data), offset)
        offset += data.byteLength
        if (offset === incoming.length) {
          if (validGif(incoming))
            add({ url: URL.createObjectURL(new Blob([incoming], { type: 'image/gif' })) }, person)
          discard()
        }
      }
    }
  }
  async function deliver(
    person: Person,
    dc: RTCDataChannel,
    body: string,
    bytes: Uint8Array<ArrayBuffer> | undefined,
    id: number,
  ) {
    const until = performance.now() + 25000
    try {
      for (let i = -chunk; i < (bytes?.length ?? 0); i += chunk) {
        while (
          person.connected &&
          dc.readyState === 'open' &&
          dc.bufferedAmount > 65536 &&
          epoch === id &&
          performance.now() < until
        )
          await pause(32)
        if (!person.connected || dc.readyState !== 'open' || epoch !== id || performance.now() >= until)
          return false
        if (i < 0) dc.send(body)
        else dc.send(bytes!.subarray(i, i + chunk))
      }
      return true
    } catch {
      return false
    }
  }
  async function send(content: Content, file?: File) {
    if (sending.value) return
    const recipients = [...channels.values()].filter(
      ({ dc, person }) => person.connected && dc.readyState === 'open',
    )
    const skipped = recipients.length !== (participants?.().length ?? channels.size)
    if (!recipients.length) {
      error.value = 'Wait for someone to connect.'
      return
    }
    const now = performance.now()
    while (attempts.length && now - attempts[0] > 2100) attempts.shift()
    if (attempts.length >= 36) {
      error.value = 'Sending too fast. Try again in a moment.'
      return
    }
    attempts.push(now)
    const id = epoch
    error.value = ''
    sending.value = true
    try {
      if (file && file.size > maxBytes) throw Error()
      const data = file ? new Uint8Array(await file.arrayBuffer()) : undefined
      if (id !== epoch) return
      if (data && !validGif(data)) throw Error()
      const packet = JSON.stringify(data ? { size: data.length } : content)
      const results = await Promise.all(
        recipients.map(({ dc, person }) =>
          person.connected ? deliver(person, dc, packet, data, id) : false,
        ),
      )
      if (id !== epoch) return
      if (results.some(Boolean)) {
        add(data ? { url: URL.createObjectURL(new Blob([data], { type: 'image/gif' })) } : content)
        if (content.text !== undefined) draft.value = ''
      }
      if (skipped || results.includes(false))
        error.value = 'Some people disconnected or could not receive this message.'
    } catch {
      if (id === epoch)
        error.value =
          'Choose a valid GIF up to 2 MB, 1024 pixels per side and 240 frames. Large animations may need fewer frames.'
    } finally {
      if (id === epoch) sending.value = false
    }
  }
  function clear() {
    epoch++
    log.value.forEach(remove)
    log.value = []
    draft.value = error.value = ''
    sending.value = open.value = false
    unread.value = 0
    attempts.length = 0
    channels.clear()
  }
  return { log, unread, open, error, sending, draft, attach, clear, send }
}
export type Messages = ReturnType<typeof useMessages>
