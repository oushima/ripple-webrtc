// Spatial Audio via Web Audio PannerNode (HRTF), mapping each remote participant
// smoothly across a stereo/binaural soundstage according to their grid position.

import { watch, onBeforeUnmount, type Ref } from 'vue'
import type { Person } from './call'

interface PeerSpatialNode {
  source: MediaStreamAudioSourceNode
  panner: PannerNode
  gain: GainNode
  trackId: string
}

export function useSpatialAudio(enabled: Ref<boolean>, people: Ref<Person[]>, muted: Set<string>) {
  let ctx: AudioContext | undefined
  const nodes = new Map<string, PeerSpatialNode>()

  function cleanupAll() {
    for (const item of nodes.values()) {
      try {
        item.source.disconnect()
        item.panner.disconnect()
        item.gain.disconnect()
      } catch {
        /* ignore */
      }
    }
    nodes.clear()
    if (ctx) {
      void ctx.close().catch(() => {})
      ctx = undefined
    }
  }

  function sync() {
    if (!enabled.value || typeof AudioContext === 'undefined') {
      cleanupAll()
      return
    }
    const list = people.value.filter((p) => p.connected && p.stream.getAudioTracks().length > 0)
    if (!list.length) {
      cleanupAll()
      return
    }
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})

    const activeIds = new Set(list.map((p) => p.id))
    for (const [id, node] of nodes) {
      if (!activeIds.has(id)) {
        try {
          node.source.disconnect()
          node.panner.disconnect()
          node.gain.disconnect()
        } catch {
          /* ignore */
        }
        nodes.delete(id)
      }
    }

    const total = list.length
    list.forEach((person, index) => {
      const audioTrack = person.stream.getAudioTracks()[0]
      if (!audioTrack) return
      let item = nodes.get(person.id)
      if (!item || item.trackId !== audioTrack.id) {
        if (item) {
          try {
            item.source.disconnect()
            item.panner.disconnect()
            item.gain.disconnect()
          } catch {
            /* ignore */
          }
        }
        const source = ctx!.createMediaStreamSource(new MediaStream([audioTrack]))
        const panner = ctx!.createPanner()
        panner.panningModel = 'HRTF'
        panner.distanceModel = 'inverse'
        panner.refDistance = 1
        panner.maxDistance = 10
        const gain = ctx!.createGain()
        source.connect(panner)
        panner.connect(gain)
        gain.connect(ctx!.destination)
        item = { source, panner, gain, trackId: audioTrack.id }
        nodes.set(person.id, item)
      }
      // Spread peers naturally across [-2.2 .. +2.2] meters in front of listener (z = -1.6).
      const x = total === 1 ? 0 : ((index / Math.max(1, total - 1)) * 2 - 1) * 2.2
      const t = ctx!.currentTime
      item.panner.positionX.setTargetAtTime(x, t, 0.08)
      item.panner.positionY.setTargetAtTime(0, t, 0.08)
      item.panner.positionZ.setTargetAtTime(-1.6, t, 0.08)
      const silent = muted.has(person.id) || person.audio !== 'on'
      item.gain.gain.setTargetAtTime(silent ? 0 : 1, t, 0.04)
    })
  }

  watch([enabled, people, () => muted.size], sync, { deep: true })
  onBeforeUnmount(cleanupAll)
}
