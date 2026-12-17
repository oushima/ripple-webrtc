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
const props = defineProps<{ slotIndex: number; paused: boolean }>()
const el = ref<HTMLCanvasElement>()
const id = identifiers.next++
onMounted(() => {
  const canvas = el.value
  if (!canvas?.transferControlToOffscreen) return
  const surface = canvas.transferControlToOffscreen()
  const port = sharedWorker()
  users++
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let visible = false
  function refresh() {
    port.postMessage({
      id,
      slot: props.slotIndex,
      moving: visible && !document.hidden && !props.paused && !reduced.matches,
    })
  }
  port.postMessage({ id, canvas: surface, slot: props.slotIndex, moving: false }, [surface])
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    refresh()
  })
  observer.observe(canvas)
  document.addEventListener('visibilitychange', refresh)
  reduced.addEventListener('change', refresh)
  const stop = watch(() => [props.paused, props.slotIndex], refresh)
  dispose = () => {
    stop()
    observer.disconnect()
    document.removeEventListener('visibilitychange', refresh)
    reduced.removeEventListener('change', refresh)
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
