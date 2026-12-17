<script setup lang="ts" vapor>
import { onBeforeUnmount } from 'vue'
import { Maximize2, Minimize2 } from 'lucide'
import Icon from './Icon.vue'
import type { SelfView } from './layout'

const props = defineProps<{ view: SelfView }>()
const emit = defineEmits<{ dock: [right: boolean, bottom: boolean, large: boolean] }>()
let drag:
  | { id: number; tile: HTMLElement; x: number; y: number; dx: number; dy: number; moved: boolean }
  | undefined
let suppress = false
function down(e: PointerEvent) {
  if (e.button !== 0 || !e.isPrimary || drag) return
  const handle = e.currentTarget as HTMLElement
  const tile = handle.parentElement!
  handle.setPointerCapture(e.pointerId)
  suppress = false
  drag = { id: e.pointerId, tile, x: e.clientX, y: e.clientY, dx: 0, dy: 0, moved: false }
}
function move(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId) return
  const view = props.view
  const x = e.clientX - drag.x,
    y = e.clientY - drag.y
  if (!drag.moved && Math.hypot(x, y) < 5) return
  drag.moved = true
  drag.dx = Math.max(view.minX - view.left, Math.min(x, view.maxX - view.left))
  drag.dy = Math.max(view.minY - view.top, Math.min(y, view.maxY - view.top))
  drag.tile.style.translate = drag.dx + 'px ' + drag.dy + 'px'
}
function up(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId) return
  if (e.type === 'pointerup') move(e)
  const { dx, dy, moved } = drag
  drag = undefined
  if (!moved) return
  suppress = true
  const v = props.view
  emit('dock', v.left + dx > (v.minX + v.maxX) / 2, v.top + dy > (v.minY + v.maxY) / 2, v.large)
}
function click(e: MouseEvent) {
  if (!suppress || e.detail === 0) emit('dock', props.view.right, props.view.bottom, !props.view.large)
  suppress = false
}
function key(e: KeyboardEvent) {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
  e.preventDefault()
  const v = props.view
  emit(
    'dock',
    e.key === 'ArrowRight' || (e.key !== 'ArrowLeft' && v.right),
    e.key === 'ArrowDown' || (e.key !== 'ArrowUp' && v.bottom),
    v.large,
  )
}
onBeforeUnmount(() => {
  drag?.tile.style.removeProperty('translate')
})
</script>
<template>
  <button
    type="button"
    class="view-handle"
    :aria-label="view.large ? 'Reduce self-view' : 'Enlarge self-view'"
    title="Drag or use the arrow keys to move. Tap to resize."
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
    @lostpointercapture="up"
    @click="click"
    @keydown="key"
  >
    <Icon :icon="view.large ? Minimize2 : Maximize2" />
  </button>
</template>
