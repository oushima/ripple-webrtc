<script setup lang="ts" vapor>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Maximize2, Minimize2, PenTool, Trash2, Undo2, Volume2, VolumeX, Sparkles, X } from 'lucide'
import Icon from './Icon.vue'
import type { Stroke, StrokePoint } from './collab'

export interface ScreenFeed {
  id: string
  name: string
  stream: MediaStream
  local: boolean
  hasAudio: boolean
}

const props = defineProps<{
  screens: ScreenFeed[]
  annotating: boolean
  strokes: Stroke[]
  readonly?: boolean
}>()

const emit = defineEmits<{
  toggleAnnotate: []
  stopLocal: []
  stroke: [stroke: Omit<Stroke, 'id' | 'author' | 'authorName' | 'createdAt'> & { id?: string }]
  undo: []
  clear: []
}>()

const selectedId = ref('')
const audioMuted = ref(false)
const stageEl = ref<HTMLElement>()
const videoEl = ref<HTMLVideoElement>()
const audioEl = ref<HTMLAudioElement>()
const canvasEl = ref<HTMLCanvasElement>()
const isFullscreen = ref(false)

const tool = ref<'pen' | 'highlighter' | 'laser'>('pen')
const color = ref('#34d399')
const palette = ['#34d399', '#60a5fa', '#fbbf24', '#f472b6', '#f87171', '#ffffff']
let draft: StrokePoint[] | null = null
let draftId = ''
let lastLivePush = 0

const current = computed(() => {
  return props.screens.find((s) => s.id === selectedId.value) ?? props.screens[0]
})

watch(
  () => props.screens,
  (list) => {
    if (!list.length) selectedId.value = ''
    else if (!list.some((s) => s.id === selectedId.value)) selectedId.value = list[0].id
  },
  { immediate: true },
)

watch(
  [videoEl, current],
  ([el, feed]) => {
    if (!el) return
    if (!feed) {
      el.srcObject = null
      return
    }
    const videoOnly = new MediaStream(feed.stream.getVideoTracks())
    el.srcObject = videoOnly
    void el.play().catch(() => {})
  },
  { flush: 'post' },
)

watch(
  [audioEl, current, audioMuted],
  ([el, feed, muted]) => {
    if (!el) return
    if (!feed || feed.local || !feed.stream.getAudioTracks().length) {
      el.srcObject = null
      return
    }
    el.srcObject = new MediaStream(feed.stream.getAudioTracks())
    el.muted = muted
    void el.play().catch(() => {})
  },
  { flush: 'post' },
)

function drawAll() {
  const canvas = canvasEl.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const cw = Math.max(1, Math.round(rect.width * dpr))
  const ch = Math.max(1, Math.round(rect.height * dpr))
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw
    canvas.height = ch
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, cw, ch)

  const paintStroke = (
    points: StrokePoint[],
    strokeColor: string,
    strokeTool: Stroke['tool'],
    width: number,
  ) => {
    if (points.length < 2) return
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = strokeColor
    ctx.globalAlpha = strokeTool === 'highlighter' ? 0.38 : strokeTool === 'laser' ? 0.9 : 1
    ctx.lineWidth = (strokeTool === 'highlighter' ? width * 3.6 : width) * dpr
    if (strokeTool === 'laser') {
      ctx.shadowColor = strokeColor
      ctx.shadowBlur = 12 * dpr
    }
    ctx.beginPath()
    ctx.moveTo(points[0].x * cw, points[0].y * ch)
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x * cw, points[i].y * ch)
    ctx.stroke()
    ctx.restore()
  }

  for (const s of props.strokes) paintStroke(s.points, s.color, s.tool, s.width)
  if (draft && draft.length > 1) paintStroke(draft, color.value, tool.value, 3.5)
}

watch(() => props.strokes, drawAll, { deep: true, flush: 'post' })

function normPoint(e: PointerEvent): StrokePoint {
  const rect = canvasEl.value!.getBoundingClientRect()
  return {
    x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
    y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
  }
}

function onPointerDown(e: PointerEvent) {
  if (!props.annotating || props.readonly || e.button !== 0) return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  draft = [normPoint(e)]
  draftId = 'a_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36)
  lastLivePush = 0
  drawAll()
}
function onPointerMove(e: PointerEvent) {
  if (!draft) return
  draft.push(normPoint(e))
  drawAll()
  const now = performance.now()
  if (draft.length >= 2 && now - lastLivePush >= 45) {
    lastLivePush = now
    emit('stroke', {
      id: draftId,
      target: 'screen',
      tool: tool.value,
      color: color.value,
      width: 3.5,
      points: draft.slice(),
    })
  }
}
function onPointerUp() {
  if (!draft) return
  if (draft.length >= 2) {
    emit('stroke', {
      id: draftId,
      target: 'screen',
      tool: tool.value,
      color: color.value,
      width: 3.5,
      points: draft.slice(),
    })
  }
  draft = null
  draftId = ''
  drawAll()
}

async function toggleFullscreen() {
  if (!stageEl.value) return
  try {
    if (document.fullscreenElement === stageEl.value) await document.exitFullscreen()
    else await stageEl.value.requestFullscreen()
  } catch {
    /* ignore */
  }
}
function onFsChange() {
  isFullscreen.value = !!stageEl.value && document.fullscreenElement === stageEl.value
  drawAll()
}
if (typeof document !== 'undefined') {
  document.addEventListener('fullscreenchange', onFsChange)
  window.addEventListener('resize', drawAll)
  onBeforeUnmount(() => {
    document.removeEventListener('fullscreenchange', onFsChange)
    window.removeEventListener('resize', drawAll)
  })
}
</script>

<template>
  <section ref="stageEl" class="screen-stage" aria-label="Shared screen">
    <div class="screen-stage-bar">
      <div class="screen-tabs" role="tablist" aria-label="Shared screens">
        <button
          v-for="feed in screens"
          :key="feed.id"
          type="button"
          role="tab"
          class="screen-tab"
          :aria-selected="current?.id === feed.id"
          @click="selectedId = feed.id"
        >
          <span>{{ feed.local ? 'Your screen' : `${feed.name}'s screen` }}</span>
        </button>
      </div>
      <div class="screen-stage-actions">
        <button
          v-if="current && !current.local && current.hasAudio"
          type="button"
          class="stage-chip"
          :aria-pressed="audioMuted"
          :title="audioMuted ? 'Unmute screen audio' : 'Mute screen audio'"
          @click="audioMuted = !audioMuted"
        >
          <Icon :icon="audioMuted ? VolumeX : Volume2" />
        </button>
        <button
          v-if="!readonly"
          type="button"
          class="stage-chip"
          :aria-pressed="annotating"
          title="Annotate shared screen"
          @click="emit('toggleAnnotate')"
        >
          <Icon :icon="PenTool" /><span>Annotate</span>
        </button>
        <button
          type="button"
          class="stage-chip"
          :title="isFullscreen ? 'Exit fullscreen' : 'Fullscreen'"
          @click="toggleFullscreen"
        >
          <Icon :icon="isFullscreen ? Minimize2 : Maximize2" />
        </button>
        <button
          v-if="current?.local"
          type="button"
          class="stage-chip danger"
          title="Stop sharing"
          @click="emit('stopLocal')"
        >
          <Icon :icon="X" /><span>Stop</span>
        </button>
      </div>
    </div>

    <div class="screen-viewport">
      <video ref="videoEl" autoplay muted playsinline class="screen-video"></video>
      <audio ref="audioEl" autoplay></audio>
      <canvas
        ref="canvasEl"
        class="screen-annotate-canvas"
        :class="{ active: annotating }"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
      ></canvas>
    </div>

    <Transition name="pop">
      <div v-if="annotating" class="annotate-toolbar" role="toolbar" aria-label="Annotation tools">
        <button type="button" class="stage-chip" :aria-pressed="tool === 'pen'" @click="tool = 'pen'">
          <Icon :icon="PenTool" />Pen
        </button>
        <button
          type="button"
          class="stage-chip"
          :aria-pressed="tool === 'highlighter'"
          @click="tool = 'highlighter'"
        >
          Highlight
        </button>
        <button
          type="button"
          class="stage-chip"
          :aria-pressed="tool === 'laser'"
          @click="tool = 'laser'"
        >
          <Icon :icon="Sparkles" />Laser
        </button>
        <div class="swatch-row">
          <button
            v-for="c in palette"
            :key="c"
            type="button"
            class="swatch"
            :class="{ selected: color === c }"
            :style="{ background: c }"
            :aria-label="'Color ' + c"
            @click="color = c"
          ></button>
        </div>
        <button type="button" class="stage-chip" title="Undo" @click="emit('undo')">
          <Icon :icon="Undo2" />
        </button>
        <button type="button" class="stage-chip" title="Clear all" @click="emit('clear')">
          <Icon :icon="Trash2" />
        </button>
      </div>
    </Transition>
  </section>
</template>
