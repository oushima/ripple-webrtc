<script setup lang="ts" vapor>
import { computed, ref, onUnmounted } from 'vue'
import { RotateCw, FlipHorizontal, FlipVertical } from 'lucide'
import Icon from './Icon.vue'
export interface Crop {
  x: number
  y: number
  zoom: number
  fx: number
  fy: number
  angle: number
  portrait: boolean
}
const props = defineProps<{ file: File; profile: boolean; portrait: boolean; initial?: Crop }>()
const emit = defineEmits<{ apply: [file: File, crop: Crop]; cancel: [] }>()
const src = URL.createObjectURL(props.file)
const image = ref<HTMLImageElement>()
const width = ref(0),
  height = ref(0),
  zoom = ref(props.initial?.zoom ?? 1),
  angle = ref(props.initial?.angle ?? 0),
  fx = ref(props.initial?.fx ?? 1),
  fy = ref(props.initial?.fy ?? 1)
const x = ref(props.initial?.x ?? 0),
  y = ref(props.initial?.y ?? 0),
  portrait = ref(props.initial?.portrait ?? props.portrait),
  dragging = ref(false)
const error = ref(''),
  saving = ref(false)
let disposed = false
onUnmounted(() => {
  disposed = true
  URL.revokeObjectURL(src)
})
function loaded() {
  const node = image.value
  if (!node || !node.naturalWidth) return
  width.value = node.naturalWidth
  height.value = node.naturalHeight
}
const box = computed(() => {
  const w = props.profile ? 512 : portrait.value ? 540 : 960
  const h = props.profile ? 512 : portrait.value ? 960 : 540
  const turn = angle.value % 180 !== 0
  const a = (turn ? height : width).value || 1,
    b = (turn ? width : height).value || 1
  const scale = Math.max(w / a, h / b) * zoom.value
  const cx = Math.max(0, (a * scale - w) / 2),
    cy = Math.max(0, (b * scale - h) / 2)
  return { w, h, scale, cx, cy, dx: x.value * cx, dy: y.value * cy }
})
const style = computed(() => {
  const { w, h, scale, dx, dy } = box.value
  return {
    width: (100 * width.value * scale) / w + '%',
    left: 50 + (100 * dx) / w + '%',
    top: 50 + (100 * dy) / h + '%',
    transform:
      'translate(-50%, -50%) scale(' + fx.value + ',' + fy.value + ') rotate(' + angle.value + 'deg)',
  }
})
function reset() {
  angle.value = x.value = y.value = 0
  zoom.value = fx.value = fy.value = 1
}
function flip(axis: 'horizontal' | 'vertical') {
  const [direction, offset] = axis === 'horizontal' ? [fx, x] : [fy, y]
  direction.value = -direction.value
  offset.value = -offset.value
}
function rotate() {
  angle.value += 90
  const old = x.value
  x.value = -y.value * fx.value * fy.value
  y.value = old * fx.value * fy.value
}
const bound = (n: number) => Math.max(-1, Math.min(1, n))
const points = new Map<number, { x: number; y: number }>()
function position() {
  const [a, b] = points.values()
  return b
    ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }
    : { x: a.x, y: a.y, d: 0 }
}
function start(e: PointerEvent) {
  if (e.button !== 0 || points.size >= 2) return
  const node = e.currentTarget as HTMLElement
  node.setPointerCapture(e.pointerId)
  points.set(e.pointerId, { x: e.clientX, y: e.clientY })
  dragging.value = true
}
function move(e: PointerEvent) {
  if (!points.has(e.pointerId)) return
  const before = position()
  points.set(e.pointerId, { x: e.clientX, y: e.clientY })
  const after = position()
  const { dx, dy, w, h } = box.value
  const el = e.currentTarget as HTMLElement
  if (before.d) zoom.value = Math.max(1, Math.min(5, (zoom.value * after.d) / before.d))
  const { cx, cy } = box.value
  x.value = cx ? bound((dx + ((after.x - before.x) * w) / el.clientWidth) / cx) : 0
  y.value = cy ? bound((dy + ((after.y - before.y) * h) / el.clientHeight) / cy) : 0
}
function stop(e: PointerEvent) {
  points.delete(e.pointerId)
  dragging.value = points.size > 0
}
async function apply() {
  const node = image.value
  if (!node || !width.value || saving.value) return
  saving.value = true
  try {
    const c = document.createElement('canvas')
    const { w, h, dx, dy, scale } = box.value
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')!
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    // KEEP: remove hidden corners before sharing the circular crop. The
    // profile photo test found original colors in all four corners.
    if (props.profile) {
      ctx.beginPath()
      ctx.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2)
      ctx.clip()
    }
    const crop = {
      x: x.value,
      y: y.value,
      zoom: zoom.value,
      fx: fx.value,
      fy: fy.value,
      angle: angle.value,
      portrait: portrait.value,
    }
    ctx.translate(w / 2 + dx, h / 2 + dy)
    ctx.scale(scale * fx.value, scale * fy.value)
    ctx.rotate((angle.value * Math.PI) / 180)
    ctx.drawImage(node, -width.value / 2, -height.value / 2)
    let blob: Blob | null = null
    if (props.profile) {
      for (const quality of [0.88, 0.82, 0.75, 0.68, 0.58, 0.45]) {
        blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/jpeg', quality))
        if (blob && blob.size <= 44000) break
      }
    } else {
      blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png'))
    }
    if (!blob || (props.profile && blob.size > 44000)) throw Error()
    if (!disposed)
      emit(
        'apply',
        new File([blob], props.profile ? 'avatar.jpg' : 'background.png', { type: blob.type }),
        crop,
      )
  } catch {
    error.value = 'Could not prepare this photo. Try a smaller JPEG or PNG.'
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <div v-if="!error" class="stack photo-editor">
    <div
      class="crop"
      :class="{ circle: profile, tall: !profile && portrait, dragging }"
      :style="{ aspectRatio: box.w + '/' + box.h }"
      role="group"
      aria-label="Move photo using arrow keys"
      tabindex="0"
      @pointerdown="start"
      @pointermove="move"
      @pointerup="stop"
      @pointercancel="stop"
      @lostpointercapture="stop"
      @keydown.left.prevent="x = bound(x - 0.1)"
      @keydown.right.prevent="x = bound(x + 0.1)"
      @keydown.up.prevent="y = bound(y - 0.1)"
      @keydown.down.prevent="y = bound(y + 0.1)"
    >
      <img
        ref="image"
        alt="Photo crop"
        draggable="false"
        :src="src"
        :style="style"
        @load="loaded"
        @error="error = 'This browser could not open the photo. Try JPEG or PNG.'"
      />
    </div>
    <div v-if="!profile" class="layout-choices">
      <button type="button" :aria-pressed="!portrait" @click="portrait = false">Landscape</button>
      <button type="button" :aria-pressed="portrait" @click="portrait = true">Portrait</button>
    </div>
    <label class="filter-slider"
      >Zoom <span>{{ Math.round(zoom * 100) }}%</span
      ><input
        aria-label="Zoom"
        type="range"
        min="1"
        max="5"
        step=".01"
        v-model.number="zoom"
        :style="{ '--level': ((zoom - 1) / 4) * 100 + '%' }"
    /></label>
    <div class="crop-tools">
      <button type="button" @click="rotate"><Icon :icon="RotateCw" />Rotate</button>
      <button type="button" :aria-pressed="fx === -1" @click="flip('horizontal')">
        <Icon :icon="FlipHorizontal" />Flip left/right
      </button>
      <button type="button" :aria-pressed="fy === -1" @click="flip('vertical')">
        <Icon :icon="FlipVertical" />Flip up/down
      </button>
    </div>
    <div class="filter-head">
      <p>Drag to move. Pinch to zoom.</p>
      <button type="button" class="text" @click="reset">Reset</button>
    </div>
  </div>
  <p v-else class="error" role="alert">{{ error }}</p>
  <div class="dial-actions">
    <button type="button" class="pill secondary" @click="emit('cancel')">Cancel</button>
    <button type="button" class="pill primary" :disabled="saving || !width || !!error" @click="apply">
      Use photo
    </button>
  </div>
</template>
