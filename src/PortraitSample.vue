<script lang="ts">
import { ref } from 'vue'
import type { Sample } from './sample.worker'
export const sampleFailed = ref(false)
let worker: Worker | undefined
let counter = 0
const nextView = () => ++counter
const views = new Map<number, (frame: ImageBitmap) => void>()

// Shared static render cache + in-flight deduplication so identical thumbnails
// (Original, Blur, Natural..Portrait) are never recalculated across tabs or reopens.
const staticCache = new Map<string, HTMLCanvasElement>()
const pendingKeys = new Map<string, Set<number>>()
const MAX_CACHE = 40

function cacheKey(job: Sample) {
  const s = job.settings
  return `${job.large ? 1 : 0}|${job.effect}|${job.blur}|${job.shade}|${job.studioColor ?? ''}|${job.animatedId ?? ''}|${s.Polish}|${s.Lighting}|${s.Warmth}`
}

function storeCache(key: string, frame: ImageBitmap) {
  if (staticCache.size >= MAX_CACHE) {
    const oldest = staticCache.keys().next().value
    if (oldest) staticCache.delete(oldest)
  }
  const copy = document.createElement('canvas')
  copy.width = frame.width
  copy.height = frame.height
  copy.getContext('2d')?.drawImage(frame, 0, 0)
  staticCache.set(key, copy)
}

function stop(failed: boolean) {
  worker?.terminate()
  worker = undefined
  pendingKeys.clear()
  sampleFailed.value = failed
}

function renderer() {
  const service = new Worker(new URL('./sample.worker.ts', import.meta.url), { type: 'module' })
  service.onmessage = ({ data: { id, frame, key } }) => {
    if (worker === service) {
      if (!frame) return stop(true)
      if (key) {
        storeCache(key, frame)
        const waiting = pendingKeys.get(key)
        pendingKeys.delete(key)
        if (waiting) {
          for (const viewId of waiting) views.get(viewId)?.(frame)
        } else {
          views.get(id)?.(frame)
        }
      } else {
        views.get(id)?.(frame)
      }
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
import { blitThumbnail, subscribeCameraFrames, type SharedCameraFrame } from './cameraThumb'

const props = defineProps<
  Partial<Omit<Sample, 'base' | 'id'>> & {
    liveStream?: MediaStream
    liveMirror?: boolean
    liveBlur?: boolean
  }
>()
const surface = ref<HTMLCanvasElement>()
const liveSurface = ref<HTMLCanvasElement>()
function initialCacheKey() {
  if (props.large && (props.effect === 'Aura' || props.effect === 'Animated')) return undefined
  const s = props.settings ?? { Polish: 0, Lighting: 0, Warmth: 0 }
  return `${props.large ? 1 : 0}|${props.effect ?? 'Original'}|${props.blur ?? 12}|${props.shade ?? 0}|${props.studioColor ?? ''}|${props.animatedId ?? ''}|${s.Polish}|${s.Lighting}|${s.Warmth}`
}
const initialKey = initialCacheKey()
const state = ref<'loading' | 'ready' | 'failed'>(
  !sampleFailed.value && initialKey && staticCache.has(initialKey) ? 'ready' : 'loading',
)
const liveReady = ref(false)
const id = nextView()
let pending: (Sample & { key?: string }) | undefined
let busy = false
let job: Sample | undefined
let timer = 0
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

function animate() {
  clearTimeout(timer)
  if (
    !job ||
    !props.large ||
    (props.effect !== 'Aura' && props.effect !== 'Animated') ||
    reduced.matches ||
    document.hidden
  )
    return
  pending = { ...job, time: performance.timeOrigin + performance.now() }
  send()
  timer = window.setTimeout(animate, 48)
}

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
    if (pending) return send()
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(frame, 0, 0)
    state.value = 'ready'
  })
  watchEffect(() => {
    if (sampleFailed.value) {
      pending = undefined
      busy = false
      state.value = 'failed'
      return
    }
    job = {
      id,
      base: new URL('.', document.baseURI).href,
      large: !!props.large,
      effect: props.effect ?? 'Original',
      shade: props.shade ?? 0,
      blur: props.blur ?? 12,
      studioColor: props.studioColor,
      animatedId: props.animatedId,
      settings: props.settings ? { ...props.settings } : { Polish: 0, Lighting: 0, Warmth: 0 },
    }
    const cacheable = !(props.large && (props.effect === 'Aura' || props.effect === 'Animated'))
    const key = cacheable ? cacheKey(job) : undefined
    if (key) {
      const cached = staticCache.get(key)
      if (cached) {
        ctx.globalCompositeOperation = 'copy'
        ctx.drawImage(cached, 0, 0)
        state.value = 'ready'
        return
      }
      const inFlight = pendingKeys.get(key)
      if (inFlight) {
        inFlight.add(id)
        return
      }
      pendingKeys.set(key, new Set([id]))
    }
    try {
      worker ??= renderer()
    } catch {
      if (key) pendingKeys.delete(key)
      stop(true)
      state.value = 'failed'
      return
    }
    pending = key ? { ...job, key } : job
    send()
    animate()
  })

  // Optimal shared live-camera blitting when camera is active (no per-block video decode/blur).
  let lastLiveFrame: SharedCameraFrame | undefined
  let liveCtx: CanvasRenderingContext2D | null = null
  const liveOptions = () => ({
    blur: !!(props.liveBlur || props.effect === 'Blur'),
    settings: props.settings ? { ...props.settings } : undefined,
    mirror: !!props.liveMirror,
  })
  watchEffect((cleanup) => {
    const stream = props.liveStream
    const el = liveSurface.value
    if (!stream || !el) {
      lastLiveFrame = undefined
      liveCtx = null
      liveReady.value = false
      return
    }
    const lctx = el.getContext('2d', { alpha: false })
    if (!lctx) return
    liveCtx = lctx
    const unsub = subscribeCameraFrames(stream, (frame) => {
      lastLiveFrame = frame
      blitThumbnail(lctx, frame, liveOptions())
      if (!liveReady.value) liveReady.value = true
    })
    cleanup(() => {
      unsub()
      lastLiveFrame = undefined
      liveCtx = null
      if (!props.liveStream) liveReady.value = false
    })
  })
  watchEffect(() => {
    const opts = liveOptions()
    if (liveCtx && lastLiveFrame) blitThumbnail(liveCtx, lastLiveFrame, opts)
  })

  document.addEventListener('visibilitychange', animate)
  reduced.addEventListener('change', animate)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  document.removeEventListener('visibilitychange', animate)
  reduced.removeEventListener('change', animate)
  views.delete(id)
  for (const waiting of pendingKeys.values()) waiting.delete(id)
  if (!views.size) stop(false)
})
</script>
<template>
  <canvas
    ref="surface"
    class="portrait-sample"
    :class="{ ready: state === 'ready', mirror: !!liveMirror }"
    aria-hidden="true"
    :width="large ? 640 : 256"
    :height="large ? 360 : 144"
  ></canvas>
  <canvas
    v-if="!large && liveStream"
    ref="liveSurface"
    class="portrait-live"
    :class="{ ready: liveReady }"
    aria-hidden="true"
    width="256"
    height="144"
  ></canvas>
  <span v-if="large && state === 'failed'" class="sample-error">Preview unavailable</span>
</template>
