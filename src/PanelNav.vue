<script setup lang="ts" vapor>
import { ref } from 'vue'
const tabs = [
  ['Backgrounds', 'backdrops'],
  ['Filters', 'filters'],
  ['Appearance', 'adjustments'],
] as const
const current = ref('backdrops')
const nav = ref<HTMLElement>()
function reveal(id: string) {
  const target = document.getElementById(id)
  const pane = target?.closest('.sheet-scroll')
  if (!target || !pane) return
  current.value = id
  const offset = nav.value && pane.contains(nav.value) ? 56 : 12
  const top =
    target.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - offset
  pane.scrollTo({
    top,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
}
</script>
<template>
  <nav
    ref="nav"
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
