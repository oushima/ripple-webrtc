<script setup lang="ts" vapor>
// Cancel and Save side by side (Save on the right, in green), for every sheet or form that saves.
withDefaults(defineProps<{ disabled?: boolean; label?: string }>(), { disabled: false, label: 'Save' })
defineEmits<{ cancel: [] }>()
</script>
<template>
  <div class="save-actions">
    <button type="button" class="pill secondary" @click="$emit('cancel')">Cancel</button>
    <button type="submit" class="pill primary" :disabled="disabled">{{ label }}</button>
  </div>
</template>
