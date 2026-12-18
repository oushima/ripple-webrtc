<script setup lang="ts" vapor>
import type { useDevices } from './devices'
import PortraitSample from './PortraitSample.vue'
const props = defineProps<{
  devices: ReturnType<typeof useDevices>
  shade: number
  backdrop: string
  mirrored: boolean
}>()
const { effectsEnabled, effect, blur, touch } = props.devices
</script>
<template>
  <figure class="sample-preview" :class="{ mirror: mirrored }">
    <img v-if="effectsEnabled && effect === 'Photo' && backdrop" :src="backdrop" alt="" />
    <PortraitSample
      large
      :effect="effectsEnabled ? effect : 'Original'"
      :settings="effectsEnabled ? touch : undefined"
      :blur="blur"
      :shade="shade"
    />
    <figcaption class="changed" :key="String(mirrored)">
      Sample · What others see · {{ mirrored ? 'Mirrored' : 'Unmirrored' }}
    </figcaption>
  </figure>
</template>
