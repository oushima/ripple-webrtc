<script setup lang="ts" vapor>
import { nextTick, onBeforeUnmount } from 'vue'
import { ChevronLeft, ChevronRight, Maximize2, Minimize2 } from 'lucide'
import Icon from './Icon.vue'
import type { SelfView } from './layout'
import { layoutSpring, runMotion } from './motion'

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
      baseDx: number
      baseDy: number
      dx: number
      dy: number
      lastX: number
      lastT: number
      vx: number
      moved: boolean
    }
  | undefined
let suppress = false
let suppressTimer = 0

function down(e: PointerEvent) {
  if (e.button !== 0 || !e.isPrimary || drag) return
  const handle = e.currentTarget as HTMLElement
  const tile = handle.parentElement!
  const v = props.view
  // Capture live visual offset if catching the tile mid-spring so there is zero jump.
  const rect = tile.getBoundingClientRect()
  const baseDx = Math.round(rect.left - v.left)
  const baseDy = Math.round(rect.top - v.top)
  for (const anim of tile.getAnimations()) anim.cancel()
  if (Math.abs(baseDx) > 0.5 || Math.abs(baseDy) > 0.5) {
    tile.style.translate = baseDx + 'px ' + baseDy + 'px'
  } else {
    tile.style.removeProperty('translate')
  }
  handle.setPointerCapture(e.pointerId)
  suppress = false
  clearTimeout(suppressTimer)
  tile.classList.add('dragging-pip')
  drag = {
    id: e.pointerId,
    tile,
    x: e.clientX,
    y: e.clientY,
    baseDx,
    baseDy,
    dx: baseDx,
    dy: baseDy,
    lastX: e.clientX,
    lastT: e.timeStamp,
    vx: 0,
    moved: false,
  }
}

function move(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId) return
  const view = props.view
  const rawX = e.clientX - drag.x
  const rawY = e.clientY - drag.y
  if (!drag.moved && Math.hypot(rawX, rawY) < 5) return
  drag.moved = true
  const dt = Math.max(1, e.timeStamp - drag.lastT)
  drag.vx = (e.clientX - drag.lastX) / dt
  drag.lastX = e.clientX
  drag.lastT = e.timeStamp
  const x = drag.baseDx + rawX
  const y = drag.baseDy + rawY
  // Allow dragging past allowed tuck edges so the user gets smooth tactile feedback.
  const overshoot = Math.round(view.width * 0.65)
  const leftOvershoot = view.tuckRightOnly ? 0 : overshoot
  drag.dx = Math.max(
    view.minX - leftOvershoot - view.left,
    Math.min(x, view.maxX + overshoot - view.left),
  )
  drag.dy = Math.max(view.minY - view.top, Math.min(y, view.maxY - view.top))
  drag.tile.style.translate = drag.dx + 'px ' + drag.dy + 'px'
}

function settleInPlace(tile: HTMLElement, dx: number, dy: number) {
  tile.classList.remove('dragging-pip')
  tile.style.removeProperty('translate')
  if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
    runMotion(tile, { transform: [`translate(${dx}px, ${dy}px)`, 'translate(0px, 0px)'] }, layoutSpring)
  }
}

function up(e: PointerEvent) {
  if (!drag || drag.id !== e.pointerId) return
  if (e.type === 'pointerup') move(e)
  const { tile, dx, dy, vx, moved } = drag
  drag = undefined
  if (!moved) {
    settleInPlace(tile, dx, dy)
    return
  }
  suppress = true
  clearTimeout(suppressTimer)
  suppressTimer = window.setTimeout(() => {
    suppress = false
  }, 400)
  const v = props.view
  const nextX = v.left + dx
  const nextY = Math.max(v.minY, Math.min(v.maxY, v.top + dy))
  const isRight = nextX > (v.minX + v.maxX) / 2
  const isBottom = nextY > (v.minY + v.maxY) / 2

  let targetRight = isRight
  const targetBottom = isBottom
  let targetTucked = false
  let targetFreeX: number | null
  const targetFreeY: number | null = Math.round(nextY)

  if (v.tucked) {
    // Swiping inward untucks the PiP.
    const pulledIn = v.right ? dx < -28 || vx < -0.35 : dx > 28 || vx > 0.35
    targetRight = v.right
    targetTucked = !pulledIn
    targetFreeX = pulledIn ? null : v.freeX
  } else {
    // Tuck when pushed past an allowed edge or flicked briskly into it.
    const tuckLeft =
      !v.tuckRightOnly && (nextX < v.minX - v.width * 0.28 || (nextX <= v.minX + 12 && vx < -0.55))
    const tuckRight = nextX > v.maxX + v.width * 0.28 || (nextX >= v.maxX - 12 && vx > 0.55)
    if (tuckLeft || tuckRight) {
      targetRight = tuckRight
      targetTucked = true
      targetFreeX = null
    } else {
      // Snap cleanly to edges when dropped close; otherwise keep exact free position inside board.
      const snapEdge = 20
      const clampedX = Math.max(v.minX, Math.min(v.maxX, Math.round(nextX)))
      targetFreeX = nextX <= v.minX + snapEdge ? null : nextX >= v.maxX - snapEdge ? null : clampedX
    }
  }

  const unchanged =
    targetRight === v.right &&
    targetBottom === v.bottom &&
    targetTucked === v.tucked &&
    targetFreeX === v.freeX &&
    targetFreeY === v.freeY

  if (unchanged) {
    settleInPlace(tile, dx, dy)
    return
  }

  // Keep tile.style.translate intact while emitting so layout.ts captures the exact
  // released position before running its single GPU layoutSpring FLIP.
  emit('dock', targetRight, targetBottom, v.large, targetTucked, targetFreeX, targetFreeY)
  void nextTick(() => {
    if (tile.classList.contains('dragging-pip')) {
      tile.classList.remove('dragging-pip')
      tile.style.removeProperty('translate')
    }
  })
}

function click(e: MouseEvent) {
  if (suppress && e.detail !== 0) {
    suppress = false
    clearTimeout(suppressTimer)
    return
  }
  suppress = false
  clearTimeout(suppressTimer)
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
  if (e.key === 'ArrowLeft' && !v.right && v.freeX === null && !v.tuckRightOnly) {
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
  clearTimeout(suppressTimer)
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
