import { computed, ref, watch, watchEffect, onMounted, onUnmounted, nextTick, type Ref } from 'vue'
import type { Person } from './call'
import { easeOut, layoutSpring, reducedMotion, runMotion, type MotionControls } from './motion'

type Box = { x: number; y: number; width: number; height: number }
function move(tile: HTMLElement, from: Box, to: Box): MotionControls | undefined {
  const delta = {
    x: from.x - to.x,
    y: from.y - to.y,
    width: from.width - to.width,
    height: from.height - to.height,
  }
  if (Object.values(delta).every((n) => Math.abs(n) < 0.1)) return
  // KEEP: never stretch a tile. A FLIP between boxes of different shape drew
  // the avatar as an oval and squashed the name tag (call start: scale
  // 0.978 x 0.308; End call: 1.022 x 3.248). When the aspect ratio changes
  // by more than 15 percent the tile fades and grows in place instead, which
  // keeps every frame undistorted (audit PC-1, motion-02, 17 Dec 2026).
  const sx = from.width / to.width,
    sy = from.height / to.height
  if (to.width && to.height && Math.abs(Math.log(sx / sy)) > 0.15) {
    const inset = 'translate(' + to.width * 0.02 + 'px,' + to.height * 0.02 + 'px) scale(0.96)'
    return runMotion(
      tile,
      { opacity: [0, 1], transform: [inset, 'translate(0px,0px) scale(1,1)'] },
      { duration: 0.32, ease: easeOut },
    )
  }
  const fromTransform =
    'translate(' +
    delta.x +
    'px,' +
    delta.y +
    'px) scale(' +
    Math.max(0.01, sx) +
    ',' +
    Math.max(0.01, sy) +
    ')'
  return runMotion(tile, { transform: [fromTransform, 'translate(0px,0px) scale(1,1)'] }, layoutSpring)
}

// Favor large, similarly shaped tiles. Extra rows scroll instead of shrinking
// the controls out of reach. Two grid tracks per tile allow a centered last row.
function columns(count: number, width: number, height: number) {
  if (count <= 1) return 1
  if (count === 2) return width >= height ? 2 : 1
  if (count === 3 && (width > height * 1.35 || height > width * 1.35)) return width > height ? 3 : 1
  let choice = 1,
    best = Infinity
  for (let c = 1; c <= Math.min(count, Math.max(1, Math.floor(width / 136))); c++) {
    const rows = Math.ceil(count / c)
    const shape = width / c / Math.max(height / rows, 128)
    const score = Math.abs(Math.log(shape / 1.26)) + (rows * c - count) / count
    if (score < best) {
      best = score
      choice = c
    }
  }
  return choice
}

export function sampleSpeaker() {
  const stamps = new WeakMap<RTCRtpReceiver, { source: number; time: number }>()
  const received = new WeakMap<RTCRtpReceiver, { source: number; counter: number }>()
  const levels = new WeakMap<RTCRtpReceiver, { energy: number; duration: number }>()
  async function level(receiver: RTCRtpReceiver) {
    try {
      const source = receiver.getSynchronizationSources?.()[0]
      if (source?.audioLevel != null) {
        const prior = stamps.get(receiver)
        if (
          prior &&
          prior.source === source.source &&
          Number.isFinite(source.timestamp) &&
          source.timestamp <= prior.time
        )
          return 0
        stamps.set(receiver, { source: source.source, time: source.timestamp })
        return source.audioLevel
      }
      const stats = await receiver.getStats()
      let value = 0
      stats.forEach((r) => {
        if (r.type !== 'inbound-rtp') return
        if (r.audioLevel != null) {
          const counter = r.packetsReceived ?? r.timestamp
          if (Number.isFinite(counter)) {
            const prior = received.get(receiver)
            if (prior && prior.source === r.ssrc && prior.counter === counter) return
            received.set(receiver, { source: r.ssrc, counter })
          }
          value = r.audioLevel
          return
        }
        const energy = r.totalAudioEnergy,
          duration = r.totalSamplesDuration
        if (!Number.isFinite(energy) || !Number.isFinite(duration)) return
        const old = levels.get(receiver)
        levels.set(receiver, { energy, duration })
        if (old && duration > old.duration && energy >= old.energy)
          value = Math.sqrt((energy - old.energy) / (duration - old.duration))
      })
      return value
    } catch {
      return 0
    }
  }
  return level
}
function speakerLevels(people: Ref<Person[]>, hidden: Ref<boolean>) {
  const speaker = ref('')
  const talking = ref<string[]>([])
  const level = sampleSpeaker()
  watchEffect((cleanup) => {
    const sources = people.value.filter((p) => p.connected && p.audio === 'on' && p.receiver)
    if (!sources.length) speaker.value = ''
    talking.value = []
    if (hidden.value || !sources.length) return
    let stopped = false,
      timer = 0,
      candidate = '',
      samples = 0
    async function sample() {
      const values = await Promise.all(sources.map((p) => level(p.receiver!)))
      if (stopped) return
      const voices = sources.filter((_, i) => values[i] > 0.025).map((p) => p.id)
      if (voices.join() !== talking.value.join()) talking.value = voices
      const peak = Math.max(...values)
      const id = peak > 0.025 ? sources[values.indexOf(peak)].id : ''
      if (id !== candidate) {
        candidate = id
        samples = 0
      }
      // Debounce transient noises and hold the last speaker during short pauses.
      if (++samples === (id ? 2 : 6)) speaker.value = id
      timer = window.setTimeout(sample, 300)
    }
    void sample()
    cleanup(() => {
      stopped = true
      clearTimeout(timer)
    })
  })
  return { speaker, talking }
}

export type LayoutMode = 'Auto' | 'Grid' | 'Speaker'
const initialDock = {
  right: true,
  bottom: true,
  large: false,
  tucked: false,
  freeX: null as number | null,
  freeY: null as number | null,
}
export type SelfView = typeof initialDock & {
  left: number
  top: number
  width: number
  height: number
  minX: number
  maxX: number
  minY: number
  maxY: number
  tuckRightOnly: boolean
  size: number
  style: Record<string, string>
}

export function useLayout(
  people: Ref<Person[]>,
  active: Ref<boolean>,
  hidden: Ref<boolean>,
  board: Ref<HTMLElement | undefined>,
  chrome?: Ref<boolean>,
  suppressMotion?: Ref<boolean>,
) {
  const mode = ref<LayoutMode>('Auto')
  const pins = ref<string[]>([])
  const { speaker, talking } = speakerLevels(people, hidden)
  const corner = ref({ ...initialDock })
  function dock(
    right: boolean,
    bottom: boolean,
    large: boolean,
    tucked = false,
    freeX: number | null = null,
    freeY: number | null = null,
  ) {
    corner.value = { right, bottom, large, tucked, freeX, freeY }
  }
  const previousSpeaker = ref('')
  const viewport = ref({ width: 0, height: 0 })
  const boardBox = ref({
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    stageWidth: 0,
    rightGapTop: null as number | null,
    rightGapBottom: null as number | null,
  })
  const screen = ref({
    width: typeof window !== 'undefined' ? window.innerWidth : 0,
    height: typeof window !== 'undefined' ? window.innerHeight : 0,
  })
  const measureBoard = () => {
    const el = board.value
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    let rightGapTop: number | null = null
    let rightGapBottom: number | null = null
    const sideRail = el.parentElement?.querySelector<HTMLElement>(':scope > .compact-side-rail')
    const stageWidth =
      sideRail && el.parentElement ? Math.round(el.parentElement.clientWidth) : Math.round(rect.width)
    if (sideRail) {
      const topTools = sideRail.querySelector<HTMLElement>(':scope > .compact-top-tools')
      const controls = sideRail.querySelector<HTMLElement>(':scope > .controls')
      if (topTools && controls) {
        const topH = topTools.offsetHeight
        const bottomH = controls.offsetHeight
        if (topH > 0 && bottomH > 0) {
          rightGapTop = Math.round(rect.top + topH + 8)
          rightGapBottom = Math.round(rect.bottom - bottomH - 8)
        }
      }
    }
    const prev = boardBox.value
    if (
      Math.abs(prev.left - rect.left) >= 0.5 ||
      Math.abs(prev.top - rect.top) >= 0.5 ||
      Math.abs(prev.width - rect.width) >= 0.5 ||
      Math.abs(prev.height - rect.height) >= 0.5 ||
      prev.stageWidth !== stageWidth ||
      prev.rightGapTop !== rightGapTop ||
      prev.rightGapBottom !== rightGapBottom
    ) {
      boardBox.value = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        stageWidth,
        rightGapTop,
        rightGapBottom,
      }
    }
  }
  const updateScreen = () => {
    screen.value = { width: window.innerWidth, height: window.innerHeight }
    measureBoard()
  }
  onMounted(() => window.addEventListener('resize', updateScreen, { passive: true }))
  onUnmounted(() => window.removeEventListener('resize', updateScreen))
  const count = computed(() => 1 + people.value.filter((p) => p.connected).length)
  const ids = computed(() => people.value.map((p) => p.id))
  const featured = computed(() => {
    if (!ids.value.length) return []
    if (pins.value.length) return pins.value
    if (mode.value !== 'Speaker') return []
    const available = people.value.filter((p) => p.connected).map((p) => p.id)
    if (!available.length) return []
    const last = available.includes(previousSpeaker.value) ? previousSpeaker.value : available[0]
    return [available.includes(speaker.value) ? speaker.value : last]
  })
  watch(speaker, (id) => {
    if (id) previousSpeaker.value = id
  })
  watch(ids, (list) => {
    pins.value = pins.value.filter((id) => id === 'self' || list.includes(id))
    if (!list.length) {
      pins.value = []
      previousSpeaker.value = ''
      dock(true, true, false)
    }
  })
  function revealTop() {
    void nextTick(() => {
      board.value?.scrollTo({
        top: 0,
        left: 0,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    })
  }
  function pin(id: string) {
    if (!pins.value.includes(id)) revealTop()
    pins.value = pins.value.includes(id)
      ? pins.value.filter((p) => p !== id)
      : [...pins.value.slice(-1), id]
  }
  function select(value: LayoutMode) {
    mode.value = value
    pins.value = []
    revealTop()
  }
  // KEEP: lens dimensions must not rearrange a two-person call. Size
  // the board from its viewport and keep the same players (focus.spec.ts).
  const inset = computed<SelfView | undefined>(() => {
    const { width, height } = viewport.value
    const bx = boardBox.value
    const layoutWidth = bx.stageWidth || width
    const peers = people.value
    if (
      mode.value !== 'Auto' ||
      pins.value.length ||
      !active.value ||
      layoutWidth < 240 ||
      height < 152 ||
      peers.length > 4 ||
      (peers.length > 1 && height < 332 && layoutWidth < 530) ||
      (peers.length > 2 && height < 240) ||
      !peers.some((p) => p.video === 'on' || p.video === 'paused')
    )
      return
    const { right, bottom, large, tucked, freeX, freeY } = corner.value
    const sw = screen.value.width || width
    const bLeft = bx.width > 0 ? bx.left : 0
    const bTop = bx.height > 0 ? bx.top : 0
    const bWidth = bx.width > 0 ? bx.width : width
    const bHeight = bx.height > 0 ? bx.height : height
    const margin = sw < 520 ? 10 : 14
    const group = peers.length > 1
    const ratio = peers.length > 1 ? 1 : bWidth > bHeight ? 1.32 : 0.78
    const w = Math.round(
      Math.min(
        bWidth * (large ? 0.5 : 0.31),
        group ? Math.max(bWidth, bHeight) * (large ? 0.36 : 0.265) : Infinity,
        bHeight * (large ? 0.54 : 0.38) * ratio,
        Math.max(72, (bHeight - margin * 2) * ratio),
        large ? 272 : 176,
      ),
    )
    const h = Math.round(w / ratio)
    const minX = Math.round(bLeft + margin)
    const maxX = Math.max(minX, Math.round(bLeft + bWidth - w - margin))
    const minY = Math.round(bTop + margin)
    const maxY = Math.max(minY, Math.round(bTop + bHeight - h - margin))
    const clampX = (v: number) => Math.max(minX, Math.min(maxX, Math.round(v)))
    const clampY = (v: number) => Math.max(minY, Math.min(maxY, Math.round(v)))
    const untuckedLeft = freeX !== null ? clampX(freeX) : right ? maxX : minX
    let top = freeY !== null ? clampY(freeY) : bottom ? maxY : minY
    const peek = 30
    const tuckRightOnly = bx.rightGapTop !== null && bx.rightGapBottom !== null
    // On mobile compact-call, PiP can ONLY be minimized into the right-side gap
    // between the top tools pill and the bottom vertical dock so it never overlaps either.
    const effectiveRight = tuckRightOnly && tucked ? true : right
    let finalH = h
    if (tucked && tuckRightOnly && bx.rightGapTop !== null && bx.rightGapBottom !== null) {
      const gapAvail = Math.max(54, bx.rightGapBottom - bx.rightGapTop)
      finalH = Math.min(h, gapAvail)
      if (gapAvail <= finalH + 16) {
        top = Math.round(bx.rightGapTop + (gapAvail - finalH) / 2)
      } else {
        top = Math.max(bx.rightGapTop, Math.min(bx.rightGapBottom - finalH, top))
      }
    }
    const left = tucked ? (effectiveRight ? sw - peek : -(w - peek)) : untuckedLeft
    return {
      right: effectiveRight,
      bottom,
      large,
      tucked,
      freeX,
      freeY,
      left,
      top,
      width: w,
      height: finalH,
      tuckRightOnly,
      size: w + 2 * margin,
      minX,
      minY,
      maxX,
      maxY,
      style: {
        left: left + 'px',
        top: top + 'px',
        width: w + 'px',
        height: finalH + 'px',
      },
    }
  })
  const grid = computed(() => {
    const { width, height } = viewport.value
    // Use the stable stage width for column/layout decisions so toggling the mobile
    // right-side vertical capsule never reflows a 2x3 grid into 1x6.
    const layoutWidth = boardBox.value.stageWidth || width
    const head = featured.value.length
    // Keep four remote players stationary while only the bottom row scrolls.
    // All videos stay in the same board so moving a tile never reopens a stream.
    if (
      mode.value === 'Auto' &&
      !head &&
      ids.value.length > 4 &&
      layoutWidth >= 260 &&
      height >= 360 &&
      layoutWidth < height * 1.35 &&
      people.value.some((p) => p.video === 'on' || p.video === 'paused')
    ) {
      const overflow = ['self', ...ids.value.slice(4)]
      const gap = board.value ? parseFloat(getComputedStyle(board.value).columnGap) || 0 : 8
      const half = (width - gap) / 2
      const slots = new Map<string, Record<string, string>>()
      ids.value.slice(0, 4).forEach((id, i) => {
        const x = i % 2 ? half + gap : 0
        slots.set(id, {
          gridColumn: '1 / -1',
          gridRow: String(1 + Math.floor(i / 2)),
          width: half + 'px',
          left: x + 'px',
          marginLeft: x + 'px',
          justifySelf: 'start',
          position: 'sticky',
        })
      })
      overflow.forEach((id, i) => slots.set(id, { gridColumn: String(i + 1), gridRow: '3' }))
      return {
        strip: true,
        slots,
        style: {
          gridTemplateColumns: 'repeat(' + overflow.length + ', minmax(136px,1fr))',
          gridTemplateRows: 'repeat(2,minmax(0,1fr)) ' + Math.min(164, Math.floor(height * 0.27)) + 'px',
        },
      }
    }
    const floating = inset.value
    const members = floating ? ids.value : ['self', ...ids.value]
    const rest = members.length - head
    const wide = layoutWidth >= height * 1.22
    const side = wide && head === 1 && rest <= 3
    const focusRows = head === 2 && layoutWidth >= 400 ? 1 : head
    // Reserve room beside the group, so even an expanded preview cannot
    // cover the controls of a participant in the next row (grid.spec.ts).
    const group = floating && rest > 1 ? floating : undefined
    const horizontal = layoutWidth > height
    const rowInset = group && !horizontal ? group.size + 'px ' : ''
    const colInset = group && horizontal ? group.size + 'px ' : ''
    const cols = group && rest >= 3 ? 2 : columns(rest, layoutWidth, head ? height * 0.48 : height)
    const rows = Math.ceil(rest / cols)
    const tracks = side ? 'minmax(0, 2fr) minmax(0, 1fr)' : 'repeat(' + cols * 2 + ',minmax(0,1fr))'
    const min = floating || members.length === 1 ? 0 : layoutWidth < 600 ? 100 : 128
    const main = focusRows
      ? 'repeat(' +
        focusRows +
        ',minmax(' +
        Math.max(min, Math.floor((height * 0.45) / focusRows)) +
        'px,2fr)) '
      : ''
    const tail = rows ? 'repeat(' + rows + ',minmax(' + min + 'px,1fr))' : ''
    const style = {
      gridTemplateColumns: group?.right ? tracks + ' ' + colInset : colInset + tracks,
      gridTemplateRows: side
        ? 'repeat(' + rest + ',minmax(108px,1fr))'
        : group?.bottom
          ? main + tail + ' ' + rowInset
          : rowInset + main + tail,
    }
    const slots = new Map<string, { gridColumn: string; gridRow: string }>()
    let offset = 0
    for (const id of members) {
      const focus = featured.value.indexOf(id)
      if (focus >= 0) {
        const paired = head === 2 && focusRows === 1
        slots.set(id, {
          gridColumn: side ? '1' : paired ? 1 + focus * cols + ' / span ' + cols : '1 / -1',
          gridRow: side ? '1 / -1' : String(paired ? 1 : focus + 1),
        })
      } else {
        const row = Math.floor(offset / cols)
        const inset = row === rows - 1 ? (cols - (rest % cols)) % cols : 0
        slots.set(id, {
          gridColumn: side
            ? '2'
            : 1 + 2 * (offset % cols) + inset + (colInset && !group?.right ? 1 : 0) + ' / span 2',
          gridRow: String(
            side ? offset + 1 : focusRows + row + 1 + (rowInset && !group?.bottom ? 1 : 0),
          ),
        })
        offset++
      }
    }
    return { style, slots, strip: false }
  })
  let observer: ResizeObserver | undefined
  onMounted(() => {
    observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) {
        viewport.value = { width, height }
        measureBoard()
      }
    })
    if (board.value) {
      observer.observe(board.value)
      measureBoard()
    }
    watch(board, (node) => {
      observer?.disconnect()
      if (node) {
        observer?.observe(node)
        measureBoard()
      }
    })
  })
  watch([active, () => chrome?.value], () => {
    void nextTick(measureBoard)
  })
  onUnmounted(() => observer?.disconnect())
  // KEEP: move existing video elements, never remount or reorder streams when
  // speaker or pin changes. The team layout test checks identity and geometry.
  const running = new Map<HTMLElement, MotionControls>()
  function stopMotion() {
    for (const controls of running.values()) controls.cancel()
    running.clear()
  }
  const onMotionChange = () => {
    if (reducedMotion.matches) stopMotion()
  }
  onMounted(() => reducedMotion.addEventListener('change', onMotionChange))
  onUnmounted(() => {
    reducedMotion.removeEventListener('change', onMotionChange)
    stopMotion()
  })
  // KEEP: freeze departures at their displayed bounds. Using the last grid slot
  // jumped 218 px in all three engines in the mixed batch test in grid.spec.ts.
  const positions = new WeakMap<Element, Box>()
  function freezeExit(tile: Element) {
    if (!(tile instanceof HTMLElement) || !board.value) return
    const box = positions.get(tile) ?? {
      x: tile.offsetLeft,
      y: tile.offsetTop,
      width: tile.offsetWidth,
      height: tile.offsetHeight,
    }
    tile.style.setProperty('--exit-x', box.x + 'px')
    tile.style.setProperty('--exit-y', box.y + 'px')
    tile.style.setProperty('--exit-w', box.width + 'px')
    tile.style.setProperty('--exit-h', box.height + 'px')
  }
  const tiles = (el: HTMLElement) =>
    Array.from(el.querySelectorAll<HTMLElement>('.tile:not(.pop-leave-active)'))
  let pending = false
  // KEEP: chrome (a side panel opening) is watched here so the tiles are
  // measured before the board shrinks. Seen only through the board's
  // ResizeObserver, before equalled after and the tile jumped from 1330x748
  // to 1030x579 in one frame (audit motion-03, 17 Dec 2026).
  watch(
    [
      active,
      ids,
      featured,
      viewport,
      inset,
      () => chrome?.value,
      () => grid.value.style.gridTemplateColumns,
    ],
    () => {
      const el = board.value
      if (!el || pending) return
      const local = el.querySelector<HTMLElement>('.tile.local')
      if (reducedMotion.matches || suppressMotion?.value) {
        local?.classList.remove('dragging-pip')
        local?.style.removeProperty('translate')
        stopMotion()
        return
      }
      pending = true
      const before = new Map<HTMLElement, DOMRect>()
      const bounds = el.getBoundingClientRect()
      for (const tile of tiles(el)) {
        const rect = tile.getBoundingClientRect()
        positions.set(tile, {
          x: rect.left - bounds.left + el.scrollLeft,
          y: rect.top - bounds.top + el.scrollTop,
          width: rect.width,
          height: rect.height,
        })
        before.set(tile, rect)
      }
      // Capture the released drag position (while translate is still applied)
      // before transferring motion cleanly to the single layout spring.
      local?.classList.remove('dragging-pip')
      local?.style.removeProperty('translate')
      stopMotion()
      void nextTick(() => {
        pending = false
        if (el !== board.value || reducedMotion.matches) return
        const targets = tiles(el).map((tile) => ({ tile, to: tile.getBoundingClientRect() }))
        for (const { tile, to } of targets) {
          if (!to.width || !to.height) continue
          const from = before.get(tile) ?? {
            x: to.x + to.width * 0.04,
            y: to.y + to.height * 0.04,
            width: to.width * 0.92,
            height: to.height * 0.92,
          }
          if (!from.width || !from.height) continue
          const controls = move(tile, from, to)
          if (controls) running.set(tile, controls)
        }
      })
    },
  )
  return { mode, pins, featured, speaker, talking, inset, dock, grid, count, pin, select, freezeExit }
}
