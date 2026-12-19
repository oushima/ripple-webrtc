<script setup lang="ts" vapor>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { paintAnimatedBackground, type AnimatedId } from './backgrounds'

const props = defineProps<{
  id: AnimatedId
  mirror?: boolean
}>()

const surface = ref<HTMLCanvasElement>()
let timer = 0
let raf = 0
let visible = true
let observer: IntersectionObserver | undefined
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

function paint(time: number) {
  const el = surface.value
  if (!el) return
  const ctx = el.getContext('2d', { alpha: false })
  if (!ctx) return
  paintAnimatedBackground(ctx, props.id, el.width, el.height, time)
}

function stop() {
  clearTimeout(timer)
  cancelAnimationFrame(raf)
  timer = 0
  raf = 0
}

function schedule() {
  stop()
  if (reduced.matches || document.hidden || !visible) {
    paint(0)
    return
  }
  const tick = () => {
    paint(performance.timeOrigin + performance.now())
    if (!reduced.matches && !document.hidden && visible) {
      timer = window.setTimeout(() => {
        raf = requestAnimationFrame(tick)
      }, 66)
    }
  }
  raf = requestAnimationFrame(tick)
}

onMounted(() => {
  const el = surface.value
  if (el && typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) schedule()
      else stop()
    })
    observer.observe(el)
  }
  document.addEventListener('visibilitychange', schedule)
  reduced.addEventListener('change', schedule)
  schedule()
})

watch(
  () => props.id,
  () => schedule(),
)

onBeforeUnmount(() => {
  stop()
  observer?.disconnect()
  document.removeEventListener('visibilitychange', schedule)
  reduced.removeEventListener('change', schedule)
})
</script>
<template>
  <canvas
    ref="surface"
    class="animated-bg-preview"
    :class="{ mirror }"
    width="256"
    height="144"
    aria-hidden="true"
  ></canvas>
</template>
