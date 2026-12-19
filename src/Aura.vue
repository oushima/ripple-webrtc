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
import { painter, type AuraBands } from './aura'
import { resolvedTheme } from './theme'
const props = defineProps<{ slotIndex: number; paused: boolean; dark?: boolean; bands?: AuraBands }>()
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
  const snapshotBands = (): AuraBands | undefined =>
    props.bands
      ? {
          bass: props.bands.bass,
          mid: props.bands.mid,
          high: props.bands.high,
          beat: props.bands.beat,
        }
      : undefined
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let visible = true
  const isDark = () => Boolean(props.dark) || resolvedTheme.value === 'dark'
  if (canvas.transferControlToOffscreen && typeof Worker !== 'undefined') {
    const surface = canvas.transferControlToOffscreen()
    port = sharedWorker()
    users++
    port.postMessage(
      {
        id,
        canvas: surface,
        slot: props.slotIndex,
        dark: isDark(),
        moving: !document.hidden && !props.paused && !reduced.matches,
        reduced: reduced.matches,
        bands: snapshotBands(),
      },
      [surface],
    )
  }
  function refresh() {
    const dark = isDark()
    const moving = visible && !document.hidden && !props.paused && !reduced.matches
    if (port)
      port.postMessage({
        id,
        slot: props.slotIndex,
        dark,
        moving,
        reduced: reduced.matches,
        bands: snapshotBands(),
      })
    else if (canvas) {
      clearTimeout(timer)
      if (slot !== props.slotIndex || darkMode !== dark) {
        slot = props.slotIndex
        darkMode = dark
        paint = painter(canvas, slot, dark)
      }
      const tick = () => {
        paint?.(reduced.matches ? 0 : performance.timeOrigin + performance.now(), snapshotBands())
        if (moving) timer = window.setTimeout(tick, 42)
      }
      tick()
    }
  }
  if (!port) refresh()
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    refresh()
  })
  observer.observe(canvas)
  document.addEventListener('visibilitychange', refresh)
  reduced.addEventListener('change', refresh)
  const stop = watch(() => [props.paused, props.slotIndex, props.dark, resolvedTheme.value], refresh)
  const stopBands = watch(
    () => [props.bands?.bass, props.bands?.mid, props.bands?.high, props.bands?.beat],
    () => {
      if (port) port.postMessage({ id, bandsOnly: true, bands: snapshotBands() })
    },
  )
  dispose = () => {
    stop()
    stopBands()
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
