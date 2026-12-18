<script setup lang="ts" vapor>
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide'
import Icon from './Icon.vue'
// The month calendar used inside a Popover: by the date strip on Meetings and by the date field
// when scheduling, so both pick a day the same way.
const props = defineProps<{ day: Date }>()
const emit = defineEmits<{ select: [value: Date] }>()
const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const month = ref(new Date(props.day))
watch(
  () => props.day,
  (d) => (month.value = new Date(d)),
)
function offset(date: Date, n: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n, 12)
}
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
      :aria-current="d.toDateString() === new Date().toDateString() ? 'date' : undefined"
      @click="emit('select', d)"
    >
      {{ d.getDate() }}
    </button>
  </div>
  <button type="button" @click="emit('select', new Date())">Today</button>
</template>
