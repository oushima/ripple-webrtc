<script setup lang="ts" vapor>
import { Check } from 'lucide'
import Icon from './Icon.vue'
// A short list of choices shown flat, one row each, with a check on the chosen one (as iOS
// Settings shows a few options), instead of a dropdown.
defineProps<{ label: string; items: { id: string; label: string; selected?: boolean }[] }>()
const emit = defineEmits<{ choose: [id: string] }>()
</script>
<template>
  <div class="rows option-list" role="radiogroup" :aria-label="label">
    <button
      v-for="item in items"
      :key="item.id"
      type="button"
      role="radio"
      :aria-checked="!!item.selected"
      @click="emit('choose', item.id)"
    >
      <span>{{ item.label }}</span><Icon v-if="item.selected" :icon="Check" class="option-check" />
    </button>
  </div>
</template>
