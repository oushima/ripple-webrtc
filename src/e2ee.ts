// Verifiable End-to-End Security (100% client-side, $0 to run):
// 1. Short Authentication String (SAS) 6-emoji + hex Safety Number derived from
//    the sorted local + remote DTLS certificate fingerprints of active peer connections.
// 2. Optional WebRTC Encoded Transform E2EE (AES-256-GCM frame encryption via
//    createEncodedStreams on Chromium/WebKit when a shared room passphrase is set).

const SAS_EMOJIS = [
  '🌿',
  '🌊',
  '🔥',
  '⚡',
  '🌙',
  '☀️',
  '⭐',
  '🌈',
  '🦊',
  '🐳',
  '🦉',
  '🦋',
  '🐢',
  '🐝',
  '🐙',
  '🦄',
  '🍎',
  '🍋',
  '🍉',
  '🍒',
  '🥑',
  '🌶️',
  '🍯',
  '🥨',
  '🎸',
  '🎺',
  '🎻',
  '🎹',
  '🎯',
  '🧭',
  '⚓',
  '🚀',
  '💎',
  '🔑',
  '🛡️',
  '🔮',
  '🎈',
  '🧩',
  '📚',
  '🏆',
  '🏔️',
  '🏝️',
  '🌋',
  '🌵',
  '🌻',
  '🍄',
  '🍁',
  '❄️',
  '🚲',
  '⛵',
  '🚂',
  '✈️',
  '🛸',
  '⏰',
  '💡',
  '📷',
  '🎲',
  '♟️',
  '🎨',
  '🎭',
  '🧬',
  '🧲',
  '🔔',
  '🎁',
]

export interface SafetyNumber {
  emojis: string[]
  hex: string
  peerCount: number
}

function extractFingerprints(sdp?: string): string[] {
  if (!sdp) return []
  const matches = sdp.match(/^a=fingerprint:\S+\s+([0-9A-Fa-f:]+)/gm) ?? []
  return matches.map((line) => line.replace(/^a=fingerprint:\S+\s+/, '').toUpperCase())
}

export async function computeSafetyNumber(
  connections: { pc: RTCPeerConnection }[],
  roomId = '',
): Promise<SafetyNumber | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null
  const prints = new Set<string>()
  for (const { pc } of connections) {
    for (const fp of extractFingerprints(pc.localDescription?.sdp)) prints.add(fp)
    for (const fp of extractFingerprints(pc.remoteDescription?.sdp)) prints.add(fp)
  }
  if (!prints.size) return null
  const material = [...prints].sort().join('|') + (roomId ? '|' + roomId : '')
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(material)),
  )
  const emojis: string[] = []
  for (let i = 0; i < 6; i++) {
    emojis.push(SAS_EMOJIS[digest[i] % SAS_EMOJIS.length])
  }
  const hexGroups: string[] = []
  for (let i = 0; i < 16; i += 2) {
    hexGroups.push(digest[i].toString(16).padStart(2, '0') + digest[i + 1].toString(16).padStart(2, '0'))
  }
  return {
    emojis,
    hex: hexGroups.join(' ').toUpperCase(),
    peerCount: connections.length,
  }
}

export const encodedTransformSupported =
  typeof RTCRtpSender !== 'undefined' &&
  'createEncodedStreams' in RTCRtpSender.prototype &&
  typeof crypto !== 'undefined' &&
  !!crypto.subtle

async function deriveKey(passphrase: string, salt: string): Promise<CryptoKey> {
  const enc = new TextEncoder()
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode('ripple-e2ee-v1:' + (salt || 'default')),
      iterations: 60000,
      hash: 'SHA-256',
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

type EncodedFrame = { data: ArrayBuffer }
type EncodedStreams = {
  readable: ReadableStream<EncodedFrame>
  writable: WritableStream<EncodedFrame>
}
type LegacyEncodedEndpoint = {
  createEncodedStreams?: () => EncodedStreams
}

const MAGIC = 0x52 // 'R' frame tag
const wrapped = new WeakSet<object>()

export async function applyEncodedE2EE(
  connections: { pc: RTCPeerConnection }[],
  passphrase: string,
  salt: string,
): Promise<boolean> {
  if (!encodedTransformSupported || !passphrase.trim()) return false
  const key = await deriveKey(passphrase.trim(), salt)
  let applied = false

  for (const { pc } of connections) {
    for (const sender of pc.getSenders()) {
      const ep = sender as unknown as LegacyEncodedEndpoint
      if (!ep.createEncodedStreams || wrapped.has(sender)) continue
      try {
        const { readable, writable } = ep.createEncodedStreams()
        wrapped.add(sender)
        let counter = 0
        const transform = new TransformStream<EncodedFrame, EncodedFrame>({
          async transform(frame, controller) {
            try {
              const iv = new Uint8Array(12)
              const view = new DataView(iv.buffer)
              view.setUint32(0, ++counter)
              view.setUint32(4, Date.now() >>> 0)
              const cipher = new Uint8Array(
                await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, frame.data),
              )
              const out = new Uint8Array(1 + 12 + cipher.byteLength)
              out[0] = MAGIC
              out.set(iv, 1)
              out.set(cipher, 13)
              frame.data = out.buffer
            } catch {
              /* pass through on error */
            }
            controller.enqueue(frame)
          },
        })
        void readable
          .pipeThrough(transform)
          .pipeTo(writable)
          .catch(() => {})
        applied = true
      } catch {
        /* ignore if already transformed */
      }
    }
    for (const receiver of pc.getReceivers()) {
      const ep = receiver as unknown as LegacyEncodedEndpoint
      if (!ep.createEncodedStreams || wrapped.has(receiver)) continue
      try {
        const { readable, writable } = ep.createEncodedStreams()
        wrapped.add(receiver)
        const transform = new TransformStream<EncodedFrame, EncodedFrame>({
          async transform(frame, controller) {
            const bytes = new Uint8Array(frame.data)
            if (bytes.byteLength > 29 && bytes[0] === MAGIC) {
              try {
                const iv = bytes.slice(1, 13)
                const cipher = bytes.slice(13)
                frame.data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher)
              } catch {
                /* drop undecryptable frame silently when keys mismatch */
                return
              }
            }
            controller.enqueue(frame)
          },
        })
        void readable
          .pipeThrough(transform)
          .pipeTo(writable)
          .catch(() => {})
        applied = true
      } catch {
        /* ignore */
      }
    }
  }
  return applied
}
