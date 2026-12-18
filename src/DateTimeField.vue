<script setup lang="ts" vapor>
import { computed } from 'vue'
import { CalendarDays, Clock } from 'lucide'
import Icon from './Icon.vue'
import Popover from './Popover.vue'
import Choice from './Choice.vue'
import MonthPicker from './MonthPicker.vue'
// Date and time for scheduling, built from the app's own calendar and dropdown instead of the
// browser's date picker (owner, 18 Dec 2026). The value stays "YYYY-MM-DDTHH:MM" in local time.
const value = defineModel<string>({ required: true })
const day = computed(() => new Date(value.value.slice(0, 10) + 'T12:00'))
const time = computed(() => value.value.slice(11, 16))
const pad = (n: number) => String(n).padStart(2, '0')
const dateKey = (d: Date) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
function setDay(d: Date) {
  value.value = dateKey(d) + 'T' + time.value
}
function setTime(t: string) {
  value.value = value.value.slice(0, 11) + t
}
const label = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return new Date(2000, 0, 1, h, m).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}
// Every quarter hour, plus the current value when it falls between them.
const times = computed(() => {
  const slots = Array.from({ length: 96 }, (_, i) => pad(Math.floor(i / 4)) + ':' + pad((i % 4) * 15))
  if (!slots.includes(time.value)) slots.push(time.value)
  return slots.sort().map((t) => ({ id: t, label: label(t), selected: t === time.value }))
})
</script>
<template>
  <div class="date-time">
    <Popover calendar label="Date">
      <template #trigger="{ toggle, expanded }"
        ><button
          type="button"
          class="choice-trigger"
          aria-label="Date"
          aria-haspopup="dialog"
          :aria-expanded="expanded"
          @click="toggle"
        >
          <Icon :icon="CalendarDays" /><span>{{
            day.toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })
          }}</span>
        </button></template
      >
      <MonthPicker :day="day" @select="setDay" />
    </Popover>
    <Choice label="Time" :icon="Clock" :items="times" @choose="setTime" />
  </div>
</template>
