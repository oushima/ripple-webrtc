<script setup lang="ts" vapor>
defineProps<{ emojis: string[] }>()
defineEmits<{ choose: [emoji: string] }>()
</script>
<template>
  <div class="reaction-strip">
    <button
      type="button"
      v-for="e in emojis"
      :key="e"
      :aria-label="'React ' + e"
      @click="$emit('choose', e)"
    >
      {{ e }}
    </button>
  </div>
</template>
