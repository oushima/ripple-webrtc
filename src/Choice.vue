<script setup lang="ts" vapor>
import { Check, ChevronDown, type IconNode } from 'lucide'
import Icon from './Icon.vue'
import Popover from './Popover.vue'
const props = defineProps<{
  label: string
  items: { id: string; label: string; selected?: boolean }[]
  icon?: IconNode
  above?: boolean
  compact?: boolean
}>()
const emit = defineEmits<{ choose: [id: string]; open: [] }>()
</script>
<template>
  <Popover :label="label" :above="above" @open="emit('open')">
    <template #trigger="{ toggle, expanded }">
      <button
        type="button"
        class="choice-trigger"
        :class="{ compact }"
        :aria-label="label"
        :title="label"
        aria-haspopup="menu"
        :aria-expanded="expanded"
        @click="toggle"
      >
        <Icon v-if="icon" :icon="icon" /><span>{{
          props.items.find((i) => i.selected)?.label || label
        }}</span
        ><Icon :icon="ChevronDown" />
      </button>
    </template>
    <button
      type="button"
      v-for="item in items"
      :key="item.id"
      role="menuitemradio"
      :aria-checked="!!item.selected"
      @click="emit('choose', item.id)"
    >
      <Icon :icon="Check" :style="{ visibility: item.selected ? 'visible' : 'hidden' }" /><span>{{
        item.label
      }}</span>
    </button>
    <slot />
  </Popover>
</template>
