<script setup lang="ts" vapor>
import { computed } from 'vue'
import { UserRound } from 'lucide'
import Icon from './Icon.vue'

const props = defineProps<{
  photo?: string
  name?: string
}>()

const initial = computed(() => (props.name?.trim().substring(0, 1) || '').toUpperCase())
</script>

<template>
  <img v-if="photo" :src="photo" alt="" />
  <span v-else-if="initial">{{ initial }}</span>
  <Icon v-else :icon="UserRound" />
</template>
