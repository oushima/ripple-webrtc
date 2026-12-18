<script setup lang="ts" vapor>
import { ref } from 'vue'
const tabs = [
  ['Backgrounds', 'backdrops'],
  ['Filters', 'filters'],
  ['Appearance', 'adjustments'],
] as const
const current = ref('backdrops')
function reveal(id: string) {
  const target = document.getElementById(id)
  const pane = target?.closest('.sheet-scroll')
  if (!target || !pane) return
  current.value = id
  const top = target.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - 56
  pane.scrollTo({
    top,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
}
</script>
<template>
  <nav
    class="effects-sections"
    aria-label="Video effects"
    :style="{ '--index': tabs.findIndex(([, id]) => id === current) }"
  >
    <button
      type="button"
      v-for="[title, id] in tabs"
      :key="id"
      :aria-pressed="current === id"
      @click="reveal(id)"
    >
      {{ title }}
    </button>
  </nav>
</template>
