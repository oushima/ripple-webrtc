<script setup lang="ts" vapor>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ChevronUp } from 'lucide'
import Icon from './Icon.vue'
import { quickStickers, stickers } from './messages'

const emit = defineEmits<{ choose: [face: number] }>()

const quickSet = new Set<number>(quickStickers)
const orderedStickers: number[] = [
  ...quickStickers,
  ...stickers.map((_, i) => i).filter((i) => !quickSet.has(i)),
]

const expanded = ref(false)
const showGrid = ref(false)
const gridOpen = ref(false)
const collapsing = ref(false)
const carousel = ref<HTMLElement>()
const fadeLeft = ref(false)
const fadeRight = ref(false)

let dragging = false
let dragged = false
let dragPointer = -1
let startX = 0
let startScroll = 0
let collapseTimer = 0
let expandFrame = 0
let resizeObserver: ResizeObserver | undefined

function updateFades() {
  const el = carousel.value
  if (!el) {
    fadeLeft.value = false
    fadeRight.value = false
    return
  }
  fadeLeft.value = el.scrollLeft > 4
  fadeRight.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
}

function onWheel(e: WheelEvent) {
  const el = carousel.value
  if (!el || el.scrollWidth <= el.clientWidth) return
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
    e.preventDefault()
    el.scrollLeft += e.deltaY
    updateFades()
  }
}

function onPointerDown(e: PointerEvent) {
  if (e.pointerType !== 'mouse' || e.button !== 0 || !carousel.value) return
  dragging = true
  dragged = false
  dragPointer = e.pointerId
  startX = e.clientX
  startScroll = carousel.value.scrollLeft
}

function onPointerMove(e: PointerEvent) {
  if (!dragging || e.pointerId !== dragPointer || !carousel.value) return
  const dx = e.clientX - startX
  if (!dragged && Math.abs(dx) > 5) {
    dragged = true
    carousel.value.setPointerCapture(e.pointerId)
  }
  if (dragged) {
    carousel.value.scrollLeft = startScroll - dx
    updateFades()
  }
}

function onPointerEnd(e: PointerEvent) {
  if (!dragging || e.pointerId !== dragPointer) return
  dragging = false
  dragPointer = -1
  if (carousel.value?.hasPointerCapture(e.pointerId)) carousel.value.releasePointerCapture(e.pointerId)
  if (dragged) window.setTimeout(() => (dragged = false), 0)
}

function pick(face: number, e?: MouseEvent) {
  if (dragged) return
  ;(e?.currentTarget as HTMLElement | null)?.blur()
  emit('choose', face)
}

function observeCarousel() {
  resizeObserver?.disconnect()
  if (carousel.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(updateFades)
    resizeObserver.observe(carousel.value)
  }
  updateFades()
}

function toggleExpanded() {
  clearTimeout(collapseTimer)
  cancelAnimationFrame(expandFrame)
  if (!expanded.value) {
    collapsing.value = false
    showGrid.value = true
    expanded.value = true
    gridOpen.value = false
    expandFrame = requestAnimationFrame(() => {
      expandFrame = requestAnimationFrame(() => {
        if (expanded.value) gridOpen.value = true
      })
    })
    return
  }
  expanded.value = false
  gridOpen.value = false
  collapsing.value = true
  collapseTimer = window.setTimeout(() => {
    if (!expanded.value) {
      collapsing.value = false
      showGrid.value = false
    }
  }, 300)
}

onMounted(() => {
  observeCarousel()
})

onBeforeUnmount(() => {
  clearTimeout(collapseTimer)
  cancelAnimationFrame(expandFrame)
  resizeObserver?.disconnect()
})
</script>
<template>
  <div class="reaction-picker" :class="{ expanded, collapsing }">
    <div class="reaction-head">
      <div
        class="reaction-strip"
        role="group"
        aria-label="Quick sticker reactions"
        :aria-hidden="expanded"
        :inert="expanded"
      >
        <div
          ref="carousel"
          class="reaction-carousel"
          :class="{ 'fade-left': fadeLeft, 'fade-right': fadeRight }"
          @scroll="updateFades"
          @wheel="onWheel"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerEnd"
          @pointercancel="onPointerEnd"
        >
          <button
            type="button"
            v-for="i in orderedStickers"
            :key="i"
            :aria-label="'React ' + stickers[i]"
            :title="stickers[i]"
            @click="pick(i, $event)"
          >
            <svg viewBox="0 0 100 100" class="sticker" :class="'pose-' + (i % 4)" aria-hidden="true">
              <use :href="'#face-' + i" />
            </svg>
          </button>
        </div>
      </div>
      <div class="reaction-all-head" :aria-hidden="!expanded">
        <span>Stickers</span>
      </div>
      <button
        type="button"
        class="reaction-toggle"
        :aria-label="expanded ? 'Fewer stickers' : 'All stickers'"
        :title="expanded ? 'Fewer stickers' : 'All stickers'"
        :aria-expanded="expanded"
        @click="toggleExpanded"
      >
        <Icon :icon="ChevronUp" />
      </button>
    </div>
    <div
      v-if="showGrid"
      class="reaction-all"
      :class="{ open: gridOpen }"
      role="group"
      aria-label="All sticker reactions"
      :aria-hidden="!expanded"
      :inert="!expanded"
    >
      <div class="reaction-all-inner">
        <div class="reaction-grid">
          <button
            type="button"
            v-for="(label, i) in stickers"
            :key="label"
            :aria-label="'React ' + label"
            :title="label"
            @click="pick(i, $event)"
          >
            <svg viewBox="0 0 100 100" class="sticker" :class="'pose-' + (i % 4)" aria-hidden="true">
              <use :href="'#face-' + i" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
