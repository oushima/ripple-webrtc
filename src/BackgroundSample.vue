<script setup lang="ts" vapor>
import { computed } from 'vue'
import type { useDevices } from './devices'
import { sceneById } from './backgrounds'
import PortraitSample from './PortraitSample.vue'

const props = defineProps<{
  devices: ReturnType<typeof useDevices>
  shade: number
  backdrop: string
  mirrored: boolean
}>()
const { effectsEnabled, effect, blur, touch, sceneId, studioColor, animatedId } = props.devices

const backdropSrc = computed(() => {
  if (!effectsEnabled.value) return ''
  if (effect.value === 'Photo') return props.backdrop
  if (effect.value === 'Scene') return new URL(sceneById(sceneId.value).file, document.baseURI).href
  return ''
})
</script>
<template>
  <figure class="sample-preview" :class="{ mirror: mirrored }">
    <img v-if="backdropSrc" :src="backdropSrc" alt="" />
    <PortraitSample
      large
      :effect="effectsEnabled ? effect : 'Original'"
      :settings="effectsEnabled ? touch : undefined"
      :blur="blur"
      :shade="shade"
      :studio-color="studioColor"
      :animated-id="animatedId"
    />
    <figcaption class="changed" :key="String(mirrored)">
      Sample · What others see · {{ mirrored ? 'Mirrored' : 'Unmirrored' }}
    </figcaption>
  </figure>
</template>
