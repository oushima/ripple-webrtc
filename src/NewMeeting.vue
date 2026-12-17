<script setup lang="ts" vapor>
import { CalendarDays, Link2, Video } from 'lucide'
import Icon from './Icon.vue'
import Popover from './Popover.vue'
defineProps<{ signal: boolean }>()
defineEmits<{ create: [mode: 'share' | 'schedule' | 'instant' | 'direct'] }>()
</script>
<template>
  <Popover label="New meeting" align="start">
    <template #trigger="{ toggle, expanded }">
      <button
        type="button"
        class="new-action"
        aria-label="New meeting"
        aria-haspopup="menu"
        :aria-expanded="expanded"
        @click="toggle"
      >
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
    <button role="menuitem" type="button" v-if="signal" @click="$emit('create', 'share')">
      <Icon :icon="Link2" />Create a meeting for later
    </button>
    <button role="menuitem" type="button" @click="$emit('create', 'instant')">
      <Icon :icon="Video" />Start an instant meeting
    </button>
    <button role="menuitem" type="button" v-if="signal" @click="$emit('create', 'schedule')">
      <Icon :icon="CalendarDays" />Schedule a meeting
    </button>
    <button role="menuitem" type="button" v-if="!signal" @click="$emit('create', 'direct')">
      <Icon :icon="Link2" />Use an invitation
    </button>
  </Popover>
</template>
