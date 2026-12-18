<script setup lang="ts" vapor>
import { computed, ref } from 'vue'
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
const direction = ref(1)
function navigate(n: number) {
  direction.value = n
  emit('select', offset(props.day, n * 7))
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
      <Popover calendar label="Calendar">
        <template #trigger="{ toggle, expanded }"
          ><button type="button" aria-label="Open calendar" :aria-expanded="expanded" @click="toggle">
            <Icon :icon="CalendarDays" /></button
        ></template>
        <MonthPicker :day="day" @select="emit('select', $event)" />
      </Popover>
    </div>
    <div class="week-strip" :style="{ '--week-shift': direction * 12 + 'px' }">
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
</template>
