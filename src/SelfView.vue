<script setup lang="ts" vapor>
import { onBeforeUnmount } from 'vue'
import { ChevronLeft, ChevronRight, Maximize2, Minimize2 } from 'lucide'
import Icon from './Icon.vue'
import type { SelfView } from './layout'

const props = defineProps<{ view: SelfView }>()
const emit = defineEmits<{
  dock: [
    right: boolean,
    bottom: boolean,
    large: boolean,
    tucked?: boolean,
    freeX?: number | null,
    freeY?: number | null,
  ]
}>()

let drag:
  | {
      id: number
      tile: HTMLElement
      x: number
      y: number
      dx: number
      dy: number
      lastX: number
      lastT: number
      vx: number
      moved: boolean
    }
  | undefined
let suppress = false

function down(e: PointerEvent) {
  if (e.button !== 0 || !e.isPrimary || drag) return
  const handle = e.currentTarget as HTMLElement
  const tile = handle.parentElement!
  handle.setPointerCapture(e.pointerId)
  suppress = false
  tile.classList.add('dragging-pip')
  drag = {
    id: e.pointerId,
    tile,
    x: e.clientX,
    y: e.clientY,
    dx: 0,
    dy: 0,
    lastX: e.clientX,
    lastT: e.timeStamp,
    vx: 0,
    moved: false,
  }
}

function move(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId) return
  const view = props.view
  const x = e.clientX - drag.x
  const y = e.clientY - drag.y
  if (!drag.moved && Math.hypot(x, y) < 5) return
  drag.moved = true
  const dt = Math.max(1, e.timeStamp - drag.lastT)
  drag.vx = (e.clientX - drag.lastX) / dt
  drag.lastX = e.clientX
  drag.lastT = e.timeStamp
  // Allow dragging past left/right viewport edges so the user can tuck the PiP cleanly.
  const overshoot = Math.round(view.width * 0.72)
  drag.dx = Math.max(view.minX - overshoot - view.left, Math.min(x, view.maxX + overshoot - view.left))
  drag.dy = Math.max(view.minY - view.top, Math.min(y, view.maxY - view.top))
  drag.tile.style.translate = drag.dx + 'px ' + drag.dy + 'px'
}

function up(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId) return
  if (e.type === 'pointerup') move(e)
  const { tile, dx, dy, vx, moved } = drag
  drag = undefined
  tile.classList.remove('dragging-pip')
  tile.style.removeProperty('translate')
  if (!moved) return
  suppress = true
  const v = props.view
  const nextX = v.left + dx
  const nextY = Math.max(v.minY, Math.min(v.maxY, v.top + dy))
  const isRight = nextX > (v.minX + v.maxX) / 2
  const isBottom = nextY > (v.minY + v.maxY) / 2

  if (v.tucked) {
    // Swiping inward untucks the PiP.
    const pulledIn = v.right ? dx < -28 || vx < -0.35 : dx > 28 || vx > 0.35
    if (pulledIn) {
      emit('dock', v.right, isBottom, v.large, false, null, nextY)
    } else {
      emit('dock', v.right, isBottom, v.large, true, v.freeX, nextY)
    }
    return
  }

  // Tuck when pushed 30%+ past either side edge or flicked briskly into the edge.
  const tuckLeft = nextX < v.minX - v.width * 0.28 || (nextX <= v.minX + 12 && vx < -0.55)
  const tuckRight = nextX > v.maxX + v.width * 0.28 || (nextX >= v.maxX - 12 && vx > 0.55)
  if (tuckLeft || tuckRight) {
    emit('dock', tuckRight, isBottom, v.large, true, null, nextY)
    return
  }

  // Snap cleanly to edges when dropped close; otherwise keep exact free viewport position!
  const snapEdge = 20
  const snappedX =
    nextX <= v.minX + snapEdge ? null : nextX >= v.maxX - snapEdge ? null : Math.round(nextX)
  emit('dock', isRight, isBottom, v.large, false, snappedX, Math.round(nextY))
}

function click(e: MouseEvent) {
  if (suppress && e.detail !== 0) {
    suppress = false
    return
  }
  suppress = false
  const v = props.view
  if (v.tucked) {
    emit('dock', v.right, v.bottom, v.large, false, null, v.freeY)
    return
  }
  emit('dock', v.right, v.bottom, !v.large, false, v.freeX, v.freeY)
}

function tuckEdge() {
  const v = props.view
  emit('dock', v.right, v.bottom, v.large, !v.tucked, v.tucked ? null : v.freeX, v.freeY)
}

function key(e: KeyboardEvent) {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
  e.preventDefault()
  const v = props.view
  if (v.tucked) {
    if ((v.right && e.key === 'ArrowLeft') || (!v.right && e.key === 'ArrowRight')) {
      emit('dock', v.right, v.bottom, v.large, false, null, v.freeY)
    }
    return
  }
  if (e.key === 'ArrowRight' && v.right && v.freeX === null) {
    emit('dock', true, v.bottom, v.large, true, null, v.freeY)
    return
  }
  if (e.key === 'ArrowLeft' && !v.right && v.freeX === null) {
    emit('dock', false, v.bottom, v.large, true, null, v.freeY)
    return
  }
  emit(
    'dock',
    e.key === 'ArrowRight' || (e.key !== 'ArrowLeft' && v.right),
    e.key === 'ArrowDown' || (e.key !== 'ArrowUp' && v.bottom),
    v.large,
    false,
    null,
    null,
  )
}

onBeforeUnmount(() => {
  drag?.tile.classList.remove('dragging-pip')
  drag?.tile.style.removeProperty('translate')
})
</script>
<template>
  <button
    type="button"
    class="view-handle"
    :class="{ tucked: view.tucked, 'edge-right': view.right, 'edge-left': !view.right }"
    :aria-label="view.tucked ? 'Show self-view' : view.large ? 'Reduce self-view' : 'Enlarge self-view'"
    :title="
      view.tucked
        ? 'Tap or swipe to restore self-view'
        : 'Drag anywhere or past an edge to hide. Tap to resize.'
    "
    @pointerdown="down"
    @pointermove="move"
    @pointerup="up"
    @pointercancel="up"
    @lostpointercapture="up"
    @click="click"
    @keydown="key"
  >
    <span v-if="view.tucked" class="pip-edge-tab" aria-hidden="true">
      <Icon :icon="view.right ? ChevronLeft : ChevronRight" />
    </span>
    <Icon v-else :icon="view.large ? Minimize2 : Maximize2" />
  </button>
  <button
    v-if="!view.tucked"
    type="button"
    class="tile-pill tile-tuck"
    aria-label="Hide self-view to edge"
    title="Hide to screen edge"
    @pointerdown.stop
    @click.stop="tuckEdge"
  >
    <Icon :icon="view.right ? ChevronRight : ChevronLeft" />
  </button>
</template>
