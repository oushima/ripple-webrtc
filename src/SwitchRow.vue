<script setup lang="ts" vapor>
defineProps<{ label: string; description?: string; checked: boolean; disabled?: boolean }>()
defineEmits<{ change: [value: boolean] }>()
</script>
<template>
  <button
    type="button"
    role="switch"
    class="option-row"
    :aria-label="label"
    :disabled="disabled"
    :aria-checked="checked"
    @click="$emit('change', !checked)"
  >
    <span
      >{{ label }}<small v-if="description">{{ description }}</small></span
    ><i></i>
  </button>
</template>
