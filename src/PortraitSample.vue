<script lang="ts">
import { ref } from 'vue'
import type { Sample } from './sample.worker'
export const sampleFailed = ref(false)
let worker: Worker | undefined
let counter = 0
const nextView = () => ++counter
const views = new Map<number, (frame: ImageBitmap) => void>()

function stop(failed: boolean) {
  worker?.terminate()
  worker = undefined
  sampleFailed.value = failed
}

function renderer() {
  const service = new Worker(new URL('./sample.worker.ts', import.meta.url), { type: 'module' })
  service.onmessage = ({ data: { id, frame } }) => {
    if (worker === service) {
      if (!frame) return stop(true)
      views.get(id)?.(frame)
    }
    frame?.close()
  }
  service.onerror = () => {
    if (worker === service) stop(true)
  }
  return service
}
</script>
<script setup lang="ts" vapor>
import { onMounted, onBeforeUnmount, watchEffect } from 'vue'

const props = defineProps<Partial<Omit<Sample, 'base' | 'id'>>>()
const surface = ref<HTMLCanvasElement>()
const state = ref<'loading' | 'ready' | 'failed'>('loading')
const id = nextView()
let pending: Sample | undefined
let busy = false

function send() {
  if (!worker || busy || !pending) return
  worker.postMessage(pending)
  pending = undefined
  busy = true
}

onMounted(() => {
  const ctx = surface.value!.getContext('2d')
  if (!ctx) {
    state.value = 'failed'
    return
  }
  views.set(id, (frame) => {
    busy = false
    // Slider drags retain just the latest request while a frame is rendering.
    if (pending) return send()
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(frame, 0, 0)
    state.value = 'ready'
  })
  watchEffect(() => {
    // A single retry replaces the failed worker and redraws every mounted view.
    if (sampleFailed.value) {
      pending = undefined
      busy = false
      state.value = 'failed'
      return
    }
    try {
      worker ??= renderer()
    } catch {
      stop(true)
      state.value = 'failed'
      return
    }
    pending = {
      id,
      base: new URL('.', document.baseURI).href,
      large: !!props.large,
      effect: props.effect ?? 'Original',
      shade: props.shade ?? 0,
      blur: props.blur ?? 12,
      settings: props.settings ? { ...props.settings } : { Polish: 0, Lighting: 0, Warmth: 0 },
    }
    send()
  })
})
onBeforeUnmount(() => {
  views.delete(id)
  if (!views.size) stop(false)
})
</script>
<template>
  <canvas
    ref="surface"
    class="portrait-sample"
    :class="{ ready: state === 'ready' }"
    aria-hidden="true"
    :width="large ? 640 : 256"
    :height="large ? 360 : 144"
  ></canvas>
  <span v-if="large && state === 'failed'" class="sample-error">Preview unavailable</span>
</template>
