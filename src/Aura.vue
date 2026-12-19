<script lang="ts">
let worker: Worker | undefined
let users = 0
const identifiers = { next: 0 }
function sharedWorker() {
  return (worker ??= new Worker(new URL('./aura.worker.ts', import.meta.url), { type: 'module' }))
}
</script>
<script setup lang="ts" vapor>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { painter } from './aura'
import { resolvedTheme } from './theme'
const props = defineProps<{ slotIndex: number; paused: boolean }>()
const el = ref<HTMLCanvasElement>()
const id = identifiers.next++
onMounted(() => {
  const canvas = el.value
  if (!canvas) return
  let port: Worker | undefined,
    paint: ReturnType<typeof painter> | undefined,
    timer = 0,
    slot = -1,
    darkMode: boolean | undefined
  if (canvas.transferControlToOffscreen && typeof Worker !== 'undefined') {
    const surface = canvas.transferControlToOffscreen()
    port = sharedWorker()
    users++
    port.postMessage(
      {
        id,
        canvas: surface,
        slot: props.slotIndex,
        dark: resolvedTheme.value === 'dark',
        moving: false,
      },
      [surface],
    )
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let visible = false
  function refresh() {
    const dark = resolvedTheme.value === 'dark'
    const moving = visible && !document.hidden && !props.paused && !reduced.matches
    if (port) port.postMessage({ id, slot: props.slotIndex, dark, moving, reduced: reduced.matches })
    else if (canvas) {
      clearTimeout(timer)
      if (slot !== props.slotIndex || darkMode !== dark) {
        slot = props.slotIndex
        darkMode = dark
        paint = painter(canvas, slot, dark)
      }
      const tick = () => {
        paint?.(reduced.matches ? 0 : performance.timeOrigin + performance.now())
        if (moving) timer = window.setTimeout(tick, 42)
      }
      tick()
    }
  }
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    refresh()
  })
  observer.observe(canvas)
  document.addEventListener('visibilitychange', refresh)
  reduced.addEventListener('change', refresh)
  const stop = watch(() => [props.paused, props.slotIndex, resolvedTheme.value], refresh)
  dispose = () => {
    stop()
    observer.disconnect()
    document.removeEventListener('visibilitychange', refresh)
    reduced.removeEventListener('change', refresh)
    clearTimeout(timer)
    if (!port) return
    port.postMessage({ id, remove: true })
    if (--users === 0) {
      worker?.terminate()
      worker = undefined
    }
  }
})
let dispose: (() => void) | undefined
onBeforeUnmount(() => dispose?.())
</script>
<template><canvas class="aura" ref="el" aria-hidden="true"></canvas></template>
