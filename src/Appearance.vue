<script setup lang="ts" vapor>
import type { useDevices } from './devices'
import PortraitSample from './PortraitSample.vue'
const props = defineProps<{ devices: ReturnType<typeof useDevices> }>()
const filters = [
  ['Natural', 0, 0, 0],
  ['Soft', 60, 10, 5],
  ['Studio', 15, 38, 12],
  ['Golden', 10, 10, 75],
  ['Daylight', 0, 25, 0],
  ['Glow', 60, 36, 32],
  ['Sunset', 28, 18, 98],
  ['Portrait', 32, 8, 24],
] as const
const { touch, adjust, reset } = props.devices
function settings([, Polish, Lighting, Warmth]: (typeof filters)[number]) {
  return { Polish, Lighting, Warmth }
}
const selected = (v: (typeof filters)[number]) =>
  v[1] === touch.Polish && v[2] === touch.Lighting && v[3] === touch.Warmth
function apply(v: (typeof filters)[number]) {
  Object.assign(touch, settings(v))
  props.devices.applyEffect(props.devices.effect.value)
}
</script>
<template>
  <section id="filters" class="filter-presets">
    <h3>Filters</h3>
    <div class="choices">
      <button
        type="button"
        v-for="v in filters"
        :key="v[0]"
        :aria-pressed="selected(v)"
        @click="apply(v)"
      >
        <span class="sample-thumb"><PortraitSample :settings="settings(v)" /></span>
        {{ v[0] }}
      </button>
    </div>
  </section>
  <section id="adjustments">
    <div class="filter-head">
      <h3>Appearance</h3>
      <button type="button" class="text" @click="reset">Reset</button>
    </div>
    <label class="filter-slider" v-for="key in ['Polish', 'Lighting', 'Warmth'] as const" :key="key"
      >{{ key }} <span>{{ touch[key] }}%</span>
      <input
        type="range"
        min="0"
        max="100"
        :aria-label="key"
        :value="touch[key]"
        :style="{ '--level': touch[key] + '%' }"
        @input="adjust(key, Number(($event.target as HTMLInputElement).value))"
      />
    </label>
    <p>
      Polish softens fine detail. Everyone sees these adjustments. Effects use up to 640 pixels on the
      long edge.
    </p>
  </section>
</template>
