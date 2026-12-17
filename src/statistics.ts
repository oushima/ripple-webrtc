import type { Person } from './call'

// Only display media counters. Do not retain candidate addresses, SDP or device IDs.
export function sampleConnection() {
  const previous = new WeakMap<
    RTCPeerConnection,
    Map<string, { time: number; bytes: number; frames: number; packets: number; lost: number }>
  >()
  return async ({ person, pc }: { person: Person; pc: RTCPeerConnection }) => {
    const incoming: string[] = [],
      outgoing: string[] = []
    const metrics: string[] = []
    try {
      const rows = await pc.getStats()
      const last = previous.get(pc)
      const current = new Map()
      previous.set(pc, current)
      let packets = 0,
        lost = 0,
        jitter: number | undefined
      rows.forEach((row) => {
        if (row.type === 'transport') {
          const pair = rows.get(row.selectedCandidatePairId)
          if (!pair) return
          const route = rows.get(pair.localCandidateId)?.candidateType
          const remote = rows.get(pair.remoteCandidateId)?.candidateType
          if (route === 'relay' || remote === 'relay') metrics.push('Relayed')
          else if (route && remote) metrics.push('Direct')
          if (Number.isFinite(pair.currentRoundTripTime))
            metrics.push('Ping ' + Math.round(pair.currentRoundTripTime * 1000) + ' ms')
        }
        const inbound = row.type === 'inbound-rtp'
        if (!inbound && row.type !== 'outbound-rtp') return
        const video = (row.kind ?? row.mediaType) === 'video'
        const bytes = inbound ? row.bytesReceived : row.bytesSent
        const frames = inbound ? row.framesDecoded : row.framesEncoded
        if (!bytes) return
        const codec = rows.get(row.codecId)?.mimeType?.split('/')[1]
        const old = last?.get(row.id)
        const values = [video ? 'Video' : 'Audio']
        if (codec) values.push(codec)
        current.set(row.id, {
          time: row.timestamp,
          bytes,
          frames,
          packets: row.packetsReceived,
          lost: row.packetsLost,
        })
        if (old && row.timestamp > old.time && bytes === old.bytes) return
        if (old && row.timestamp > old.time && bytes >= old.bytes) {
          const elapsed = row.timestamp - old.time
          if (bytes > old.bytes && video && row.frameWidth && row.frameHeight)
            values.push(row.frameWidth + ' × ' + row.frameHeight)
          if (video && Number.isFinite(frames) && Number.isFinite(old.frames) && frames >= old.frames)
            values.push(Math.round((1000 * (frames - old.frames)) / elapsed) + ' fps')
          values.push(Math.round((8 * (bytes - old.bytes)) / elapsed) + ' kbps')
          if (
            inbound &&
            row.packetsReceived >= old.packets &&
            Number.isFinite(row.packetsLost - old.lost)
          ) {
            packets += row.packetsReceived - old.packets
            lost += Math.max(0, row.packetsLost - old.lost)
          }
        }
        if (inbound && Number.isFinite(row.jitter)) jitter = Math.max(row.jitter, jitter ?? 0)
        if (video && !inbound && ['cpu', 'bandwidth'].includes(row.qualityLimitationReason))
          values.push(row.qualityLimitationReason === 'cpu' ? 'CPU limited' : 'Bandwidth limited')
        ;(inbound ? incoming : outgoing).push(values.join(' · '))
      })
      if (packets + lost) metrics.push(((100 * lost) / (packets + lost)).toFixed(1) + '% loss')
      if (jitter != null) metrics.push(Math.round(jitter * 1000) + ' ms jitter')
    } catch {
      metrics.push('Statistics unavailable')
    }
    return { id: person.id, name: person.name, network: metrics.join(' · '), incoming, outgoing }
  }
}
export type Reading = Awaited<ReturnType<ReturnType<typeof sampleConnection>>>
