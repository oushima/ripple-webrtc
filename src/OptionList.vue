<script setup lang="ts" vapor>
import { Check } from 'lucide'
import Icon from './Icon.vue'
// Renders either an Antigravity-style inline segmented control (compact, 2-4 choices)
// or a clean grouped radio list for longer lists (like languages).
defineProps<{
  label: string
  items: { id: string; label: string; selected?: boolean }[]
  segmented?: boolean
}>()
const emit = defineEmits<{ choose: [id: string] }>()
</script>
<template>
  <div
    :class="segmented ? 'segmented-control' : 'rows option-list'"
    role="radiogroup"
    :aria-label="label"
  >
    <button
      v-for="item in items"
      :key="item.id"
      type="button"
      role="radio"
      :aria-checked="!!item.selected"
      @click="emit('choose', item.id)"
    >
      <span>{{ item.label }}</span><Icon
        v-if="!segmented && item.selected"
        :icon="Check"
        class="option-check"
      />
    </button>
  </div>
</template>
