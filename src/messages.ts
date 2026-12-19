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
  maxDocBytes = 15 * 1024 * 1024,
  maxVideoBytes = 20 * 1024 * 1024,
  maxBufferedBytes = 32 * 1024 * 1024,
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
const allowedImageMimes = new Set(['image/gif', 'image/png', 'image/jpeg', 'image/webp'])
export type ImageMime = 'image/gif' | 'image/png' | 'image/jpeg' | 'image/webp'
const allowedVideoMimes = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg'])
export type VideoMime = 'video/mp4' | 'video/webm' | 'video/quicktime' | 'video/ogg'
const blockedDocExt = /\.(exe|bat|cmd|com|msi|scr|vbs|pif|cpl|jar|dmg|pkg|app)$/i

function validPng(data: Uint8Array) {
  if (data.length < 24 || data.length > maxBytes) return false
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  for (let i = 0; i < 8; i++) if (data[i] !== sig[i]) return false
  if (String.fromCharCode(data[12], data[13], data[14], data[15]) !== 'IHDR') return false
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const w = view.getUint32(16)
  const h = view.getUint32(20)
  return w > 0 && h > 0 && w <= 4096 && h <= 4096
}

function validJpeg(data: Uint8Array) {
  if (data.length < 16 || data.length > maxBytes || data[0] !== 0xff || data[1] !== 0xd8) return false
  let i = 2
  while (i + 3 < data.length) {
    if (data[i] !== 0xff) return false
    while (i < data.length && data[i] === 0xff) i++
    if (i >= data.length) return false
    const marker = data[i++]
    if (marker === 0xd9 || marker === 0xda) return false
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue
    if (i + 1 >= data.length) return false
    const len = (data[i] << 8) | data[i + 1]
    if (len < 2 || i + len > data.length) return false
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (len < 7) return false
      const h = (data[i + 3] << 8) | data[i + 4]
      const w = (data[i + 5] << 8) | data[i + 6]
      return w > 0 && h > 0 && w <= 4096 && h <= 4096
    }
    i += len
  }
  return false
}

function validWebp(data: Uint8Array) {
  if (data.length < 24 || data.length > maxBytes) return false
  const tag = (o: number) => String.fromCharCode(data[o], data[o + 1], data[o + 2], data[o + 3])
  if (tag(0) !== 'RIFF' || tag(8) !== 'WEBP') return false
  const chunkTag = tag(12)
  if (chunkTag === 'VP8X' && data.length >= 30) {
    const w = 1 + (data[24] | (data[25] << 8) | (data[26] << 16))
    const h = 1 + (data[27] | (data[28] << 8) | (data[29] << 16))
    return w > 0 && h > 0 && w <= 4096 && h <= 4096
  }
  if (
    chunkTag === 'VP8 ' &&
    data.length >= 30 &&
    data[23] === 0x9d &&
    data[24] === 0x01 &&
    data[25] === 0x2a
  ) {
    const w = (data[26] | (data[27] << 8)) & 0x3fff
    const h = (data[28] | (data[29] << 8)) & 0x3fff
    return w > 0 && h > 0 && w <= 4096 && h <= 4096
  }
  if (chunkTag === 'VP8L' && data.length >= 25 && data[20] === 0x2f) {
    const bits = data[21] | (data[22] << 8) | (data[23] << 16) | (data[24] << 24)
    const w = (bits & 0x3fff) + 1
    const h = ((bits >> 14) & 0x3fff) + 1
    return w > 0 && h > 0 && w <= 4096 && h <= 4096
  }
  return false
}

export function detectImageMime(data: Uint8Array): ImageMime | undefined {
  if (data.length >= 6 && /^GIF8[79]a$/.test(String.fromCharCode(...data.slice(0, 6))))
    return 'image/gif'
  if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47)
    return 'image/png'
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8) return 'image/jpeg'
  if (
    data.length >= 12 &&
    String.fromCharCode(data[0], data[1], data[2], data[3]) === 'RIFF' &&
    String.fromCharCode(data[8], data[9], data[10], data[11]) === 'WEBP'
  )
    return 'image/webp'
  return undefined
}

export function detectVideoMime(data: Uint8Array, hinted?: string): VideoMime | undefined {
  if (data.length < 12 || data.length > maxVideoBytes) return undefined
  if (data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3) return 'video/webm'
  if (String.fromCharCode(data[4], data[5], data[6], data[7]) === 'ftyp') {
    const brand = String.fromCharCode(data[8], data[9], data[10], data[11])
    if (brand === 'qt  ' || hinted === 'video/quicktime') return 'video/quicktime'
    return 'video/mp4'
  }
  if (String.fromCharCode(data[0], data[1], data[2], data[3]) === 'OggS') return 'video/ogg'
  return undefined
}

export function validImage(data: Uint8Array, mime: string) {
  if (mime === 'image/gif') return validGif(data)
  if (mime === 'image/png') return validPng(data)
  if (mime === 'image/jpeg') return validJpeg(data)
  if (mime === 'image/webp') return validWebp(data)
  return false
}

function sanitizeFilename(name: string): string {
  const base = Array.from(name.replace(/[/\\]/g, '_'))
    .filter((c) => {
      const code = c.charCodeAt(0)
      return code >= 32 && code !== 127
    })
    .join('')
    .trim()
  return (base || 'document').slice(0, 120)
}

export async function prepareChatImage(file: File): Promise<File> {
  const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name)
  if (isGif) return file
  if (
    file.size <= maxBytes &&
    (file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/webp')
  ) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (validImage(bytes, file.type)) return file
  }
  // Compress/downscale large pasted screenshots (e.g. Retina PNGs > 2 MB) to JPEG within budget.
  const bitmap = await createImageBitmap(file)
  try {
    const maxDim = 1600
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
    const w = Math.max(1, Math.round(bitmap.width * scale))
    const h = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0, w, h)
    for (const quality of [0.86, 0.72, 0.56]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', quality),
      )
      if (blob && blob.size <= maxBytes) {
        return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
      }
    }
    throw Error('Image too large')
  } finally {
    bitmap.close()
  }
}

export interface ChatPoll {
  id: string
  question: string
  options: string[]
  multiple: boolean
  votes: Record<string, number[]>
}

export type AttachmentKind = 'image' | 'video' | 'file'

type Content = {
  text?: string
  face?: number
  url?: string
  mime?: string
  size?: number
  filename?: string
  kind?: AttachmentKind
  poll?: ChatPoll
}
export type Message = Content & { key: number; name: string; mine: boolean }
const pause = (time: number) => new Promise((resolve) => setTimeout(resolve, time))

export function useMessages(participants?: () => Person[], selfTest?: () => boolean) {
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
    let attachments = next.reduce((sum, m) => sum + Number(!!m.url), 0)
    while (next.length > 100 || attachments > 16) {
      const old =
        attachments > 16
          ? next.splice(
              next.findIndex((m) => !!m.url),
              1,
            )[0]
          : next.shift()!
      if (old.url) attachments--
      remove(old)
    }
    log.value = next
    if (from && !open.value) unread.value++
  }

  function applyPollVote(pollId: string, voterId: string, choices: number[]) {
    const idx = log.value.findIndex((m) => m.poll?.id === pollId)
    if (idx === -1) return
    const target = log.value[idx]
    const poll = target.poll!
    const valid = [...new Set(choices)].filter(
      (i) => Number.isInteger(i) && i >= 0 && i < poll.options.length,
    )
    const normalized = poll.multiple ? valid : valid.slice(0, 1)
    const nextVotes = { ...poll.votes }
    if (normalized.length) nextVotes[voterId] = normalized
    else delete nextVotes[voterId]
    const nextLog = log.value.slice()
    nextLog[idx] = { ...target, poll: { ...poll, votes: nextVotes } }
    log.value = nextLog
  }

  function attach(person: Person, dc: RTCDataChannel, signal: AbortSignal) {
    if (channels.has(person.id) || signal.aborted) {
      dc.close()
      return
    }
    channels.set(person.id, { person, dc })
    dc.binaryType = 'arraybuffer'
    let incoming: Uint8Array<ArrayBuffer> | undefined,
      incomingMime = 'image/gif',
      incomingKind: AttachmentKind = 'image',
      incomingName: string | undefined,
      offset = 0,
      timer = 0,
      from = 0,
      count = 0
    function discard() {
      clearTimeout(timer)
      if (incoming) buffered -= incoming.length
      incoming = undefined
      incomingMime = 'image/gif'
      incomingKind = 'image'
      incomingName = undefined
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
          if (typeof msg?.text === 'string' && msg.text.length <= 2000 && msg.text.trim()) {
            add({ text: msg.text }, person)
          } else if (Number.isInteger(msg?.face) && msg.face >= 0 && msg.face < stickers.length) {
            add({ face: msg.face }, person)
          } else if (
            msg?.poll &&
            typeof msg.poll.id === 'string' &&
            msg.poll.id.length <= 64 &&
            typeof msg.poll.question === 'string' &&
            msg.poll.question.trim().length > 0 &&
            msg.poll.question.length <= 240 &&
            Array.isArray(msg.poll.options) &&
            msg.poll.options.length >= 2 &&
            msg.poll.options.length <= 6 &&
            msg.poll.options.every(
              (o: unknown) => typeof o === 'string' && o.trim().length > 0 && o.length <= 120,
            )
          ) {
            add(
              {
                poll: {
                  id: msg.poll.id,
                  question: msg.poll.question.trim(),
                  options: msg.poll.options.map((o: string) => o.trim()),
                  multiple: Boolean(msg.poll.multiple),
                  votes: {},
                },
              },
              person,
            )
          } else if (
            msg?.pollVote &&
            typeof msg.pollVote.id === 'string' &&
            Array.isArray(msg.pollVote.choices)
          ) {
            applyPollVote(
              msg.pollVote.id,
              person.id,
              msg.pollVote.choices.filter((c: unknown): c is number => Number.isInteger(c)),
            )
          } else if (Number.isSafeInteger(msg?.size) && msg.size >= 1) {
            const kind: AttachmentKind =
              msg.kind === 'video' ? 'video' : msg.kind === 'file' ? 'file' : 'image'
            const limit = kind === 'video' ? maxVideoBytes : kind === 'file' ? maxDocBytes : maxBytes
            const minSize = kind === 'image' ? 14 : 1
            const mime =
              typeof msg.mime === 'string' && msg.mime.length <= 120
                ? msg.mime
                : kind === 'image'
                  ? 'image/gif'
                  : 'application/octet-stream'
            const mimeOk =
              kind === 'image'
                ? allowedImageMimes.has(mime)
                : kind === 'video'
                  ? allowedVideoMimes.has(mime)
                  : true
            const fname = typeof msg.filename === 'string' ? sanitizeFilename(msg.filename) : undefined
            const safeName = !fname || !blockedDocExt.test(fname)
            if (
              msg.size >= minSize &&
              msg.size <= limit &&
              buffered + msg.size <= maxBufferedBytes &&
              mimeOk &&
              safeName
            ) {
              incoming = new Uint8Array(msg.size)
              incomingMime = mime
              incomingKind = kind
              incomingName = fname
              buffered += msg.size
              timer = window.setTimeout(discard, Math.max(30000, Math.ceil((msg.size / 65536) * 2000)))
            }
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
          if (incomingKind === 'image') {
            if (validImage(incoming, incomingMime))
              add(
                {
                  url: URL.createObjectURL(new Blob([incoming], { type: incomingMime })),
                  mime: incomingMime,
                  kind: 'image',
                  size: incoming.length,
                  filename: incomingName,
                },
                person,
              )
          } else if (incomingKind === 'video') {
            const detected = detectVideoMime(incoming, incomingMime)
            if (detected)
              add(
                {
                  url: URL.createObjectURL(new Blob([incoming], { type: detected })),
                  mime: detected,
                  kind: 'video',
                  size: incoming.length,
                  filename: incomingName ?? 'video.mp4',
                },
                person,
              )
          } else {
            add(
              {
                url: URL.createObjectURL(new Blob([incoming], { type: 'application/octet-stream' })),
                mime: incomingMime,
                kind: 'file',
                size: incoming.length,
                filename: incomingName ?? 'document',
              },
              person,
            )
          }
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
    const budget = bytes ? Math.max(25000, Math.ceil((bytes.length / 65536) * 2000)) : 25000
    const until = performance.now() + budget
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
    const loopbackLocal = !recipients.length && Boolean(selfTest?.())
    const skipped = !loopbackLocal && recipients.length !== (participants?.().length ?? channels.size)
    if (!recipients.length && !loopbackLocal) {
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
    const isGifAttempt = !!file && (file.type === 'image/gif' || /\.gif$/i.test(file.name))
    const isVideoAttempt =
      !!file && (file.type.startsWith('video/') || /\.(mp4|webm|mov|ogv|m4v)$/i.test(file.name))
    const isImageAttempt =
      !!file &&
      !isVideoAttempt &&
      (file.type.startsWith('image/') || /\.(gif|png|jpe?g|webp)$/i.test(file.name))
    let failureMsg = isGifAttempt
      ? 'Choose a valid GIF up to 2 MB, 1024 pixels per side and 240 frames. Large animations may need fewer frames.'
      : isImageAttempt
        ? 'Choose or paste a valid PNG, JPEG, WebP, or GIF image up to 2 MB.'
        : isVideoAttempt
          ? 'Choose a valid MP4, WebM, MOV, or Ogg video up to 20 MB.'
          : 'Choose a document up to 15 MB.'
    try {
      let data: Uint8Array<ArrayBuffer> | undefined
      let mime = 'image/gif'
      let kind: AttachmentKind = 'image'
      let filename: string | undefined

      if (file) {
        filename = sanitizeFilename(file.name)
        if (isImageAttempt) {
          if (file.size > maxBytes) throw Error()
          data = new Uint8Array(await file.arrayBuffer())
          if (id !== epoch) return
          const detected = detectImageMime(data)
          if (!detected || (isGifAttempt && detected !== 'image/gif') || !validImage(data, detected))
            throw Error()
          mime = detected
          kind = 'image'
        } else if (isVideoAttempt) {
          if (file.size > maxVideoBytes) throw Error()
          data = new Uint8Array(await file.arrayBuffer())
          if (id !== epoch) return
          const detected = detectVideoMime(data, file.type)
          if (!detected) throw Error()
          mime = detected
          kind = 'video'
        } else {
          if (blockedDocExt.test(filename)) {
            failureMsg = 'Executable files cannot be shared in chat.'
            throw Error()
          }
          if (file.size === 0 || file.size > maxDocBytes) throw Error()
          data = new Uint8Array(await file.arrayBuffer())
          if (id !== epoch) return
          mime = file.type || 'application/octet-stream'
          kind = 'file'
        }
      }

      const packet = JSON.stringify(
        data
          ? kind === 'image'
            ? mime === 'image/gif'
              ? { size: data.length }
              : { size: data.length, mime }
            : { size: data.length, mime, kind, filename }
          : content,
      )
      const results = loopbackLocal
        ? [true]
        : await Promise.all(
            recipients.map(({ dc, person }) =>
              person.connected ? deliver(person, dc, packet, data, id) : false,
            ),
          )
      if (id !== epoch) return
      if (results.some(Boolean)) {
        add(
          data
            ? {
                url: URL.createObjectURL(
                  new Blob([data], {
                    type: kind === 'file' ? 'application/octet-stream' : mime,
                  }),
                ),
                mime,
                kind,
                size: data.length,
                filename,
              }
            : content,
        )
        if (content.text !== undefined) draft.value = ''
      }
      if (skipped || results.includes(false))
        error.value = 'Some people disconnected or could not receive this message.'
    } catch {
      if (id === epoch) error.value = failureMsg
    } finally {
      if (id === epoch) sending.value = false
    }
  }

  async function sendPoll(question: string, options: string[], multiple = false) {
    const cleanQ = question.trim().slice(0, 240)
    const cleanOpts = options
      .map((o) => o.trim().slice(0, 120))
      .filter(Boolean)
      .slice(0, 6)
    if (!cleanQ || cleanOpts.length < 2) {
      error.value = 'Add a question and at least two options.'
      return false
    }
    const pollId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    const poll: ChatPoll = {
      id: pollId,
      question: cleanQ,
      options: cleanOpts,
      multiple,
      votes: {},
    }
    await send({ poll })
    return !error.value
  }

  function votePoll(pollId: string, optionIndex: number) {
    const target = log.value.find((m) => m.poll?.id === pollId)?.poll
    if (!target || optionIndex < 0 || optionIndex >= target.options.length) return
    const current = target.votes.me ?? []
    let nextChoices: number[]
    if (target.multiple) {
      nextChoices = current.includes(optionIndex)
        ? current.filter((i) => i !== optionIndex)
        : [...current, optionIndex]
    } else {
      nextChoices = current.includes(optionIndex) ? [] : [optionIndex]
    }
    applyPollVote(pollId, 'me', nextChoices)
    const packet = JSON.stringify({ pollVote: { id: pollId, choices: nextChoices } })
    for (const { dc, person } of channels.values()) {
      if (person.connected && dc.readyState === 'open') {
        try {
          dc.send(packet)
        } catch {
          // ignore dropped peer during vote broadcast
        }
      }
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
  return { log, unread, open, error, sending, draft, attach, clear, send, sendPoll, votePoll }
}
export type Messages = ReturnType<typeof useMessages>
