<script setup lang="ts" vapor>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { Mic } from 'lucide'
import Icon from './Icon.vue'
const props = defineProps<{ track: () => MediaStreamTrack | undefined; deviceId: () => string }>()
const level = ref(0)
let context: AudioContext | undefined,
  frame = 0,
  borrowed: MediaStream | undefined,
  alive = true
onMounted(async () => {
  let track = props.track()
  if (!track || track.readyState !== 'live') {
    // The microphone is off: listen briefly so the level can show it works.
    try {
      const id = props.deviceId()
      borrowed = await navigator.mediaDevices.getUserMedia({
        audio: id ? { deviceId: { ideal: id } } : true,
      })
      track = borrowed.getAudioTracks()[0]
    } catch {
      return
    }
  }
  if (!alive || !track) return stop()
  context = new AudioContext()
  const analyser = context.createAnalyser()
  analyser.fftSize = 512
  context.createMediaStreamSource(new MediaStream([track])).connect(analyser)
  const data = new Uint8Array(analyser.fftSize)
  const tick = () => {
    analyser.getByteTimeDomainData(data)
    let peak = 0
    for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128)
    // Rise fast, fall slowly, and lift quiet speech so it is visible.
    const next = Math.min(1, Math.sqrt(peak) * 1.1)
    level.value = next > level.value ? next : level.value * 0.85 + next * 0.15
    frame = requestAnimationFrame(tick)
  }
  tick()
})
function stop() {
  cancelAnimationFrame(frame)
  borrowed?.getTracks().forEach((t) => t.stop())
  borrowed = undefined
  void context?.close()
  context = undefined
}
onBeforeUnmount(() => {
  alive = false
  stop()
})
</script>
<template>
  <div class="mic-meter" role="group" aria-label="Microphone level" @click.stop>
    <Icon :icon="Mic" />
    <div class="mic-meter-track"><i :style="{ transform: `scaleX(${level})` }"></i></div>
  </div>
</template>
