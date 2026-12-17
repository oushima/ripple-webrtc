<script setup lang="ts" vapor>
defineProps<{ muted: boolean }>()
</script>
<template>
  <svg
    class="icon mic-icon"
    :class="{ muted }"
    aria-hidden="true"
    viewBox="0 0 24 24"
    stroke="currentColor"
    fill="none"
    stroke-width="2.1"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <g class="mic-body">
      <path d="M9 10V5a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0Z" />
      <path d="M5 10a7 7 0 0 0 14 0M12 17v5" />
    </g>
    <path class="mic-slash" d="M2.5 2.5l19 19" />
  </svg>
</template>
