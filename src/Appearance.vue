<script setup lang="ts" vapor>
import type { useDevices } from './devices'
import PortraitSample from './PortraitSample.vue'
import { FILTERS, filterSettings, type FilterPreset } from './filters'
const props = defineProps<{ devices: ReturnType<typeof useDevices> }>()
const { touch, adjust, reset } = props.devices
const selected = (v: FilterPreset) =>
  v[1] === touch.Polish && v[2] === touch.Lighting && v[3] === touch.Warmth
function apply(v: FilterPreset) {
  const next = selected(v) && v[0] !== 'None' ? FILTERS[0] : v
  Object.assign(touch, filterSettings(next))
  props.devices.applyEffect(props.devices.effect.value)
}
</script>
<template>
  <section id="filters" class="filter-presets">
    <h3>Filters</h3>
    <div class="choices">
      <button
        type="button"
        v-for="v in FILTERS"
        :key="v[0]"
        :aria-pressed="selected(v)"
        @click="apply(v)"
      >
        <span class="sample-thumb"><PortraitSample :settings="filterSettings(v)" /></span>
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
