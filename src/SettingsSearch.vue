<script setup lang="ts" vapor>
import { Search, X } from 'lucide'
import Icon from './Icon.vue'

defineProps<{
  modelValue: string
  placeholder?: string
  variant?: 'desktop' | 'mobile'
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  submit: []
}>()
</script>

<template>
  <div :class="variant === 'mobile' ? 'mobile-settings-search' : 'settings-search'">
    <Icon :icon="Search" />
    <input
      type="search"
      :value="modelValue"
      :placeholder="placeholder ?? 'Search settings'"
      aria-label="Search settings"
      autocomplete="off"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
      @keydown.enter.prevent="emit('submit')"
    />
    <button
      v-if="modelValue"
      type="button"
      class="settings-search-clear"
      aria-label="Clear search"
      @click="emit('update:modelValue', '')"
    >
      <Icon :icon="X" />
    </button>
  </div>
</template>
