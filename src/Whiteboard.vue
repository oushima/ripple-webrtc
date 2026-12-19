<script setup lang="ts" vapor>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ArrowUpRight,
  Download,
  Lock,
  PenTool,
  Square,
  StickyNote as StickyIcon,
  Trash2,
  Undo2,
  X,
} from 'lucide'
import Icon from './Icon.vue'
import type { PeerCursor, StickyNote, Stroke, StrokePoint } from './collab'

const props = defineProps<{
  strokes: Stroke[]
  stickies: StickyNote[]
  cursors: Record<string, PeerCursor>
  readonly?: boolean
}>()

const emit = defineEmits<{
  close: []
  stroke: [stroke: Omit<Stroke, 'id' | 'author' | 'authorName' | 'createdAt'> & { id?: string }]
  undo: []
  clear: []
  upsertSticky: [note: StickyNote]
  deleteSticky: [id: string]
  cursor: [x: number, y: number]
}>()

const PERSONAL_KEY = 'ripple-personal-wb-v1'
const scope = ref<'shared' | 'personal'>('shared')
const personalStrokes = ref<Stroke[]>([])
const personalStickies = ref<StickyNote[]>([])

function loadPersonal() {
  try {
    const raw = localStorage.getItem(PERSONAL_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as { strokes?: Stroke[]; stickies?: StickyNote[] }
    if (Array.isArray(parsed.strokes)) personalStrokes.value = parsed.strokes
    if (Array.isArray(parsed.stickies)) personalStickies.value = parsed.stickies
  } catch {
    /* ignore */
  }
}
function savePersonal() {
  try {
    localStorage.setItem(
      PERSONAL_KEY,
      JSON.stringify({
        strokes: personalStrokes.value.slice(-180),
        stickies: personalStickies.value.slice(-40),
      }),
    )
  } catch {
    /* ignore */
  }
}
loadPersonal()

const activeStrokes = computed(() => (scope.value === 'shared' ? props.strokes : personalStrokes.value))
const activeStickies = computed(() =>
  scope.value === 'shared' ? props.stickies : personalStickies.value,
)
const activeCursors = computed(() => (scope.value === 'shared' ? Object.values(props.cursors) : []))
const locked = computed(() => scope.value === 'shared' && !!props.readonly)

const canvasEl = ref<HTMLCanvasElement>()
const tool = ref<'pen' | 'highlighter' | 'rect' | 'arrow'>('pen')
const color = ref('#10b981')
const palette = ['#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#ef4444', '#ffffff', '#111827']
let draft: StrokePoint[] | null = null
let draftId = ''
let lastLivePush = 0

function paintOne(
  ctx: CanvasRenderingContext2D,
  points: StrokePoint[],
  strokeColor: string,
  strokeTool: Stroke['tool'],
  width: number,
  cw: number,
  ch: number,
  dpr: number,
) {
  if (points.length < 2) return
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = strokeColor
  ctx.globalAlpha = strokeTool === 'highlighter' ? 0.35 : 1
  ctx.lineWidth = (strokeTool === 'highlighter' ? width * 4 : width) * dpr
  const first = points[0]
  const last = points[points.length - 1]
  if (strokeTool === 'rect') {
    ctx.strokeRect(first.x * cw, first.y * ch, (last.x - first.x) * cw, (last.y - first.y) * ch)
  } else if (strokeTool === 'arrow') {
    const x1 = first.x * cw
    const y1 = first.y * ch
    const x2 = last.x * cw
    const y2 = last.y * ch
    const angle = Math.atan2(y2 - y1, x2 - x1)
    const head = 14 * dpr
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.moveTo(x2, y2)
    ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6))
    ctx.moveTo(x2, y2)
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6))
    ctx.stroke()
  } else {
    ctx.beginPath()
    ctx.moveTo(first.x * cw, first.y * ch)
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x * cw, points[i].y * ch)
    ctx.stroke()
  }
  ctx.restore()
}

function draw() {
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
  for (const s of activeStrokes.value) paintOne(ctx, s.points, s.color, s.tool, s.width, cw, ch, dpr)
  if (draft && draft.length > 1) paintOne(ctx, draft, color.value, tool.value, 3, cw, ch, dpr)
}

watch([activeStrokes, scope], draw, { deep: true, flush: 'post' })

function norm(e: PointerEvent): StrokePoint {
  const rect = canvasEl.value!.getBoundingClientRect()
  return {
    x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
    y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
  }
}

function down(e: PointerEvent) {
  if (e.button !== 0 || locked.value) return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  const pt = norm(e)
  draft = [pt]
  draftId = 's_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36)
  lastLivePush = 0
  if (scope.value === 'shared') emit('cursor', pt.x, pt.y)
  draw()
}
function move(e: PointerEvent) {
  const pt = norm(e)
  if (scope.value === 'shared') emit('cursor', pt.x, pt.y)
  if (!draft || locked.value) return
  if (tool.value === 'rect' || tool.value === 'arrow') draft = [draft[0], pt]
  else draft.push(pt)
  draw()
  // Stream live in-progress stroke every ~45ms so everyone watches each person draw in real time.
  const now = performance.now()
  if (scope.value === 'shared' && draft.length >= 2 && now - lastLivePush >= 45) {
    lastLivePush = now
    emit('stroke', {
      id: draftId,
      target: 'board',
      tool: tool.value,
      color: color.value,
      width: 3,
      points: draft.slice(),
    })
  }
}
function up() {
  if (!draft) return
  if (draft.length >= 2 && !locked.value) {
    if (scope.value === 'shared') {
      emit('stroke', {
        id: draftId,
        target: 'board',
        tool: tool.value,
        color: color.value,
        width: 3,
        points: draft.slice(),
      })
    } else {
      personalStrokes.value = [
        ...personalStrokes.value.slice(-180),
        {
          id: draftId,
          author: 'self',
          authorName: 'You',
          target: 'board',
          tool: tool.value,
          color: color.value,
          width: 3,
          points: draft.slice(),
          createdAt: Date.now(),
        },
      ]
      savePersonal()
    }
  }
  draft = null
  draftId = ''
  draw()
}

function handleUndo() {
  if (locked.value) return
  if (scope.value === 'shared') emit('undo')
  else {
    personalStrokes.value = personalStrokes.value.slice(0, -1)
    savePersonal()
  }
}
function handleClear() {
  if (locked.value) return
  if (scope.value === 'shared') emit('clear')
  else {
    personalStrokes.value = []
    personalStickies.value = []
    savePersonal()
  }
}

function addSticky() {
  if (locked.value) return
  const colors = ['#fef08a', '#bbf7d0', '#bfdbfe', '#fbcfe8']
  const note: StickyNote = {
    id: Math.random().toString(36).slice(2, 10),
    author: 'self',
    text: 'Idea...',
    x: 0.14 + Math.random() * 0.45,
    y: 0.16 + Math.random() * 0.4,
    color: colors[activeStickies.value.length % colors.length],
  }
  if (scope.value === 'shared') emit('upsertSticky', note)
  else {
    personalStickies.value = [...personalStickies.value.slice(-40), note]
    savePersonal()
  }
}

function editSticky(note: StickyNote, text: string) {
  if (locked.value) return
  const next = { ...note, text: text.slice(0, 240) }
  if (scope.value === 'shared') emit('upsertSticky', next)
  else {
    personalStickies.value = personalStickies.value.map((n) => (n.id === note.id ? next : n))
    savePersonal()
  }
}

function removeSticky(id: string) {
  if (locked.value) return
  if (scope.value === 'shared') emit('deleteSticky', id)
  else {
    personalStickies.value = personalStickies.value.filter((n) => n.id !== id)
    savePersonal()
  }
}

function exportPng() {
  const src = canvasEl.value
  if (!src) return
  const out = document.createElement('canvas')
  out.width = src.width
  out.height = src.height
  const ctx = out.getContext('2d')!
  ctx.fillStyle = '#14171c'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.drawImage(src, 0, 0)
  const a = document.createElement('a')
  a.href = out.toDataURL('image/png')
  a.download = `ripple-${scope.value}-whiteboard-${new Date().toISOString().slice(0, 10)}.png`
  a.click()
}

onMounted(() => {
  draw()
  window.addEventListener('resize', draw)
})
onBeforeUnmount(() => window.removeEventListener('resize', draw))
</script>

<template>
  <section class="activity-stage whiteboard-stage" aria-label="Collaborative whiteboard">
    <div class="activity-header">
      <div class="activity-title">
        <Icon :icon="PenTool" /><strong>Whiteboard</strong>
        <div class="scope-switch" role="tablist" aria-label="Whiteboard scope">
          <button type="button" role="tab" :aria-selected="scope === 'shared'" @click="scope = 'shared'">
            Shared
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="scope === 'personal'"
            @click="scope = 'personal'"
          >
            Personal
          </button>
        </div>
        <span v-if="locked" class="activity-lock-badge"><Icon :icon="Lock" />View only</span>
      </div>
      <div class="activity-tools">
        <template v-if="!locked">
          <button type="button" class="stage-chip" :aria-pressed="tool === 'pen'" @click="tool = 'pen'">
            <Icon :icon="PenTool" />
          </button>
          <button
            type="button"
            class="stage-chip"
            :aria-pressed="tool === 'highlighter'"
            title="Highlighter"
            @click="tool = 'highlighter'"
          >
            Hi
          </button>
          <button
            type="button"
            class="stage-chip"
            :aria-pressed="tool === 'rect'"
            title="Rectangle"
            @click="tool = 'rect'"
          >
            <Icon :icon="Square" />
          </button>
          <button
            type="button"
            class="stage-chip"
            :aria-pressed="tool === 'arrow'"
            title="Arrow"
            @click="tool = 'arrow'"
          >
            <Icon :icon="ArrowUpRight" />
          </button>
          <button type="button" class="stage-chip" title="Add sticky note" @click="addSticky">
            <Icon :icon="StickyIcon" />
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
          <button type="button" class="stage-chip" title="Undo" @click="handleUndo">
            <Icon :icon="Undo2" />
          </button>
          <button type="button" class="stage-chip" title="Clear board" @click="handleClear">
            <Icon :icon="Trash2" />
          </button>
        </template>
        <button type="button" class="stage-chip" title="Export PNG" @click="exportPng">
          <Icon :icon="Download" />
        </button>
        <button type="button" class="stage-chip danger" title="Close whiteboard" @click="emit('close')">
          <Icon :icon="X" />
        </button>
      </div>
    </div>

    <div class="whiteboard-surface">
      <canvas
        ref="canvasEl"
        class="whiteboard-canvas"
        :class="{ readonly: locked }"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="up"
      ></canvas>
      <div
        v-for="note in activeStickies"
        :key="note.id"
        class="wb-sticky"
        :style="{ left: note.x * 100 + '%', top: note.y * 100 + '%', background: note.color }"
      >
        <button
          v-if="!locked"
          type="button"
          class="wb-sticky-del"
          aria-label="Delete sticky note"
          @click="removeSticky(note.id)"
        >
          <Icon :icon="X" />
        </button>
        <textarea
          :value="note.text"
          :readonly="locked"
          aria-label="Sticky note text"
          @input="editSticky(note, ($event.target as HTMLTextAreaElement).value)"
        ></textarea>
      </div>
      <div
        v-for="c in activeCursors"
        :key="c.id"
        class="wb-cursor"
        :style="{ left: c.x * 100 + '%', top: c.y * 100 + '%', '--cursor-color': c.color }"
      >
        <span>{{ c.name }}</span>
      </div>
    </div>
  </section>
</template>
