import { gzipSync, gunzipSync } from 'fflate'

export function token() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('')
}
export function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value)
}
export type Invitation =
  | { room: string; type: 'room' }
  | { room: string; type: 'offer' | 'answer'; from: string; to: string; sdp: string; shade?: number }

export function compact(room: string) {
  if (!validId(room)) throw Error('Invalid room')
  return btoa(String.fromCharCode(...room.match(/../g)!.map((pair) => Number.parseInt(pair, 16))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .slice(0, 22)
}
export async function encode(data: Invitation) {
  const bytes = gzipSync(new TextEncoder().encode(JSON.stringify(data)), { mtime: 0 })
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}
// Detect accidental corruption of an invite in transit. A gzip checksum
// provides no proof of the caller's identity.
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value
})
function checksum(data: Uint8Array) {
  let crc = 0xffffffff
  for (const value of data) crc = (crc >>> 8) ^ crcTable[(crc ^ value) & 255]
  return ~crc >>> 0
}
export async function decode(text: string): Promise<Invitation> {
  const raw = text
    .trim()
    .split('#')
    .pop()!
    .replace(/^ripple=/, '')
  if (/^[a-zA-Z0-9_-]{21}[AQgw]$/.test(raw)) {
    const room = Array.from(atob(raw.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
      c.charCodeAt(0).toString(16).padStart(2, '0'),
    ).join('')
    return { type: 'room', room }
  }
  if (!/^[a-zA-Z0-9_-]{1,64000}$/.test(raw)) throw Error('Invalid code')
  const bytes = Uint8Array.from(atob(raw.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  )
  if (bytes.length < 18) throw Error('Incomplete code')
  const footer = new DataView(bytes.buffer, bytes.length - 8)
  const size = footer.getUint32(4, true)
  if (size > 65536) throw Error('Invalid size')
  const decoded = gunzipSync(bytes, { out: new Uint8Array(size + 1) })
  if (decoded.length !== size) throw Error('Truncated invitation')
  if (checksum(decoded) !== footer.getUint32(0, true)) throw Error('Damaged invitation')
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(decoded))
  if (validId(data?.room)) {
    if (data.type === 'room') return { room: data.room, type: 'room' }
    if (
      ['offer', 'answer'].includes(data.type) &&
      typeof data.sdp === 'string' &&
      data.sdp.startsWith('v=0') &&
      validId(data.from) &&
      validId(data.to) &&
      data.from !== data.to
    )
      return data
  }
  throw Error('Invalid invitation')
}

export const defaultStunUrls = [
  'stun:stun.cloudflare.com:3478',
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:3478',
  'stun:global.stun.twilio.com:3478',
].join('\n')

export function iceConfig(
  enabled: boolean,
  urls: string,
  user: string,
  credential: string,
): RTCIceServer[] {
  if (!enabled) return []
  const servers = urls.trim().split(/\s+/)
  if (servers.length > 6) throw Error('Use up to six server addresses.')
  for (const entry of servers) {
    const parts =
      /^(stun|turn|turns):([a-z0-9.-]+|\[[0-9a-f:]+\])(?::(\d{1,5}))?(?:\?transport=(tcp|udp))?$/i.exec(
        entry,
      )
    if (!parts) throw Error('Use one STUN or TURN address per line.')
    const [, protocol, host, port, transport] = parts
    const scheme = protocol.toLowerCase()
    if (
      (port !== undefined && (Number(port) < 1 || Number(port) > 65535)) ||
      (scheme === 'stun' && transport) ||
      (scheme === 'turns' && transport?.toLowerCase() === 'udp')
    )
      throw Error('Check the port and transport for each server.')
    if (
      !host.startsWith('[') &&
      (host.length > 253 ||
        host
          .replace(/\.$/, '')
          .split('.')
          .some((s) => !/^([a-z\d]|[a-z\d][a-z\d-]{0,61}[a-z\d])$/i.test(s)))
    )
      throw Error('Check the server hostname.')
    try {
      new URL('https://' + host)
    } catch {
      throw Error('Check the server address.')
    }
  }
  const stuns: string[] = []
  const turns: RTCIceServer[] = []
  for (const url of servers) {
    if (/^turn/i.test(url)) {
      if (!user.trim() || !credential) throw Error('Enter the TURN username and password.')
      turns.push({ urls: url, username: user.trim(), credential })
    } else stuns.push(url)
  }
  const out: RTCIceServer[] = []
  if (stuns.length) out.push({ urls: stuns.length === 1 ? stuns[0] : stuns })
  out.push(...turns)
  return out
}
