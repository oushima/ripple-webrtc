<script setup lang="ts" vapor>
import { computed, ref } from 'vue'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide'
import Icon from './Icon.vue'
import Popover from './Popover.vue'
const props = defineProps<{ day: Date }>()
const emit = defineEmits<{ select: [value: Date] }>()
const month = ref(new Date())
const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
function offset(date: Date, n: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n, 12)
}
const week = computed(() => labels.map((_, i) => offset(props.day, i - props.day.getDay())))
const monthDays = computed(() => {
  const d = new Date(month.value.getFullYear(), month.value.getMonth(), 1, 12)
  return Array.from({ length: 42 }, (_, i) => offset(d, i - d.getDay()))
})
function shift(n: number) {
  month.value = new Date(month.value.getFullYear(), month.value.getMonth() + n, 1, 12)
}
const format = (d: Date) =>
  d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
</script>
<template>
  <div class="calendar-bar">
    <div class="current-day">
      <h2>
        {{ day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) }}
      </h2>
      <Popover calendar label="Calendar" @open="month = day">
        <template #trigger="{ toggle, expanded }"
          ><button type="button" aria-label="Open calendar" :aria-expanded="expanded" @click="toggle">
            <Icon :icon="CalendarDays" /></button
        ></template>
        <div class="month-nav">
          <button type="button" aria-label="Previous month" @click.stop="shift(-1)">
            <Icon :icon="ChevronLeft" /></button
          >{{ month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
          }}<button type="button" aria-label="Next month" @click.stop="shift(1)">
            <Icon :icon="ChevronRight" />
          </button>
        </div>
        <div class="month-grid">
          <small v-for="l in labels" :key="l">{{ l.slice(0, 1) }}</small>
          <button
            type="button"
            v-for="d in monthDays"
            :key="d.getTime()"
            :class="{ dim: d.getMonth() !== month.getMonth() }"
            :aria-label="format(d)"
            :aria-pressed="day.toDateString() === d.toDateString()"
            @click="emit('select', d)"
          >
            {{ d.getDate() }}
          </button>
        </div>
        <button type="button" @click="emit('select', new Date())">Today</button>
      </Popover>
    </div>
    <div class="week-strip">
      <button type="button" aria-label="Previous week" @click="emit('select', offset(day, -7))">
        <Icon :icon="ChevronLeft" />
      </button>
      <button
        v-for="d in week"
        :key="d.getTime()"
        type="button"
        :aria-pressed="day.toDateString() === d.toDateString()"
        :aria-label="format(d)"
        @click="emit('select', d)"
      >
        <span>{{ labels[d.getDay()] }}</span>{{ d.getDate() }}
      </button>
      <button type="button" aria-label="Next week" @click="emit('select', offset(day, 7))">
        <Icon :icon="ChevronRight" />
      </button>
    </div>
  </div>
</template>
