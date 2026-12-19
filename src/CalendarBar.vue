<script setup lang="ts" vapor>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide'
import Icon from './Icon.vue'
import Popover from './Popover.vue'
import MonthPicker from './MonthPicker.vue'
const props = defineProps<{ day: Date }>()
const emit = defineEmits<{ select: [value: Date] }>()
const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
function offset(date: Date, n: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n, 12)
}
const week = computed(() => labels.map((_, i) => offset(props.day, i - props.day.getDay())))
const direction = ref(0)
let shiftTimer = 0
function navigate(n: number) {
  clearTimeout(shiftTimer)
  direction.value = n
  emit('select', offset(props.day, n * 7))
  shiftTimer = window.setTimeout(() => {
    direction.value = 0
  }, 450)
}
const format = (d: Date) =>
  d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

const compact = ref(typeof window !== 'undefined' && window.matchMedia('(max-width: 800px)').matches)
const expanded = ref(false)
const root = ref<HTMLElement>()
const morphWrap = ref<HTMLElement>()
const morphInner = ref<HTMLElement>()
const morphHeight = ref('auto')
let settleTimer = 0
let mediaQuery: MediaQueryList | undefined

function onMediaChange(e: MediaQueryListEvent) {
  compact.value = e.matches
  if (!e.matches) {
    expanded.value = false
    morphHeight.value = 'auto'
  }
}

async function setExpanded(next: boolean) {
  if (expanded.value === next) return
  clearTimeout(settleTimer)
  const wrap = morphWrap.value
  if (wrap) {
    morphHeight.value = `${Math.ceil(wrap.getBoundingClientRect().height)}px`
    void wrap.offsetHeight
  }
  expanded.value = next
  await nextTick()
  const inner = morphInner.value
  if (wrap && inner) {
    const target = Math.ceil(inner.getBoundingClientRect().height)
    morphHeight.value = `${target}px`
    settleTimer = window.setTimeout(() => {
      morphHeight.value = 'auto'
    }, 300)
  } else {
    morphHeight.value = 'auto'
  }
}

function toggleExpanded() {
  void setExpanded(!expanded.value)
}

function pickFromMonth(d: Date) {
  clearTimeout(shiftTimer)
  direction.value = 0
  emit('select', d)
  void setExpanded(false)
}

function onOutside(e: PointerEvent) {
  if (!expanded.value) return
  if (e.target instanceof Node && !root.value?.contains(e.target)) void setExpanded(false)
}

function onKeydown(e: KeyboardEvent) {
  if (expanded.value && e.key === 'Escape') {
    e.preventDefault()
    void setExpanded(false)
  }
}

watch(compact, (isCompact) => {
  if (!isCompact) {
    expanded.value = false
    morphHeight.value = 'auto'
  }
})

onMounted(() => {
  mediaQuery = window.matchMedia('(max-width: 800px)')
  compact.value = mediaQuery.matches
  mediaQuery.addEventListener('change', onMediaChange)
  document.addEventListener('pointerdown', onOutside, true)
  document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  clearTimeout(settleTimer)
  clearTimeout(shiftTimer)
  mediaQuery?.removeEventListener('change', onMediaChange)
  document.removeEventListener('pointerdown', onOutside, true)
  document.removeEventListener('keydown', onKeydown)
})
</script>
<template>
  <div class="calendar-bar-slot" :class="{ morphed: compact && expanded }">
    <div ref="root" class="calendar-bar" :class="{ morphed: compact && expanded }">
      <div class="current-day">
        <h2>
          {{ day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) }}
        </h2>
        <button
          v-if="compact"
          type="button"
          class="calendar-toggle"
          aria-label="Open calendar"
          :aria-expanded="expanded"
          @click="toggleExpanded"
        >
          <Icon :icon="CalendarDays" />
        </button>
        <Popover v-else calendar label="Calendar">
          <template #trigger="{ toggle, expanded: popExpanded }"
            ><button
              type="button"
              aria-label="Open calendar"
              :aria-expanded="popExpanded"
              @click="toggle"
            >
              <Icon :icon="CalendarDays" /></button
          ></template>
          <MonthPicker :day="day" @select="emit('select', $event)" />
        </Popover>
      </div>
      <div v-if="compact" ref="morphWrap" class="calendar-morph" :style="{ height: morphHeight }">
        <div ref="morphInner" class="calendar-morph-inner">
          <div v-if="expanded" class="calendar-month-panel" role="region" aria-label="Calendar">
            <MonthPicker :day="day" @select="pickFromMonth" />
          </div>
          <div
            v-else
            class="week-strip"
            :class="{ shifting: direction !== 0 }"
            :style="{ '--week-shift': direction * 12 + 'px' }"
          >
            <button type="button" aria-label="Previous week" @click="navigate(-1)">
              <Icon :icon="ChevronLeft" />
            </button>
            <button
              v-for="d in week"
              :key="d.getTime()"
              type="button"
              :aria-pressed="day.toDateString() === d.toDateString()"
              :aria-current="d.toDateString() === new Date().toDateString() ? 'date' : undefined"
              :aria-label="format(d)"
              @click="emit('select', d)"
            >
              <span>{{ labels[d.getDay()] }}</span>{{ d.getDate() }}
            </button>
            <button type="button" aria-label="Next week" @click="navigate(1)">
              <Icon :icon="ChevronRight" />
            </button>
          </div>
        </div>
      </div>
      <div
        v-else
        class="week-strip"
        :class="{ shifting: direction !== 0 }"
        :style="{ '--week-shift': direction * 12 + 'px' }"
      >
        <button type="button" aria-label="Previous week" @click="navigate(-1)">
          <Icon :icon="ChevronLeft" />
        </button>
        <button
          v-for="d in week"
          :key="d.getTime()"
          type="button"
          :aria-pressed="day.toDateString() === d.toDateString()"
          :aria-current="d.toDateString() === new Date().toDateString() ? 'date' : undefined"
          :aria-label="format(d)"
          @click="emit('select', d)"
        >
          <span>{{ labels[d.getDay()] }}</span>{{ d.getDate() }}
        </button>
        <button type="button" aria-label="Next week" @click="navigate(1)">
          <Icon :icon="ChevronRight" />
        </button>
      </div>
    </div>
  </div>
</template>
