<script setup lang="ts" vapor>
defineProps<{ off: boolean }>()
</script>
<template>
  <svg
    class="icon cam-icon"
    :class="{ muted: off }"
    aria-hidden="true"
    viewBox="0 0 24 24"
    stroke="currentColor"
    fill="none"
    stroke-width="2.1"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <g class="cam-body">
      <path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />
      <rect x="2" y="6" width="14" height="12" rx="2" />
    </g>
    <path class="cam-slash" d="M2.5 2.5l19 19" />
  </svg>
</template>
