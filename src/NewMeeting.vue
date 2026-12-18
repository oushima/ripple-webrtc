<script setup lang="ts" vapor>
// New on Meetings opens "Schedule a meeting" straight away (owner, 18 Dec 2026). Instant calls
// and invitations live on the Calls tab.
defineProps<{ signal: boolean }>()
defineEmits<{ create: [mode: 'share' | 'schedule' | 'instant' | 'direct'] }>()
</script>
<template>
  <button type="button" class="new-action" aria-label="New meeting" @click="$emit('create', 'schedule')">
    <svg
      class="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      aria-hidden="true"
    >
      <path d="M3 5H17V19H3Z M17 11L22 7V17L17 13M6 12H14M10 8V16" /></svg
    ><span>New</span>
  </button>
</template>
