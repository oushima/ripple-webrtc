<script setup lang="ts" vapor>
import SwitchRow from './SwitchRow.vue'
import type { LayoutMode } from './layout'

defineProps<{
  mode: LayoutMode
  pins: string[]
  fill: boolean
  audioOnly: boolean
  togetherMode?: boolean
  count: number
}>()
defineEmits<{
  choose: [view: LayoutMode]
  'update:fill': [value: boolean]
  'update:audioOnly': [value: boolean]
  'update:togetherMode': [value: boolean]
}>()

const descriptions: Record<LayoutMode, string> = {
  Auto: 'Adapts automatically with a floating self-view in 1-on-1 calls and a filmstrip in groups.',
  Grid: 'Shows everyone in equal-sized tiles side by side.',
  Speaker: 'Spotlights whoever is speaking above a row of everyone else.',
}
</script>
<template>
  <div class="call-layout-panel">
    <section class="layout-section">
      <h3>Layout</h3>
      <div class="layout-grid" role="group" aria-label="Call layout">
        <button
          type="button"
          class="layout-choice"
          v-for="view in ['Auto', 'Grid', 'Speaker'] as const"
          :key="view"
          :aria-pressed="!pins.length && mode === view"
          @click="$emit('choose', view)"
        >
          <span class="layout-preview" aria-hidden="true">
            <svg v-if="view === 'Auto'" viewBox="0 0 88 54" fill="none">
              <rect class="lp-tile" x="3" y="3" width="82" height="48" rx="7" />
              <circle class="lp-avatar" cx="38" cy="23" r="6.5" />
              <path class="lp-avatar" d="M27 39c1.8-5 6-7.5 11-7.5s9.2 2.5 11 7.5" />
              <rect class="lp-pip" x="55" y="29" width="25" height="17" rx="4.5" />
              <circle class="lp-accent" cx="75.5" cy="33.5" r="2" />
            </svg>
            <svg v-else-if="view === 'Grid'" viewBox="0 0 88 54" fill="none">
              <rect class="lp-tile" x="3" y="3" width="39" height="22" rx="5.5" />
              <rect class="lp-tile" x="46" y="3" width="39" height="22" rx="5.5" />
              <rect class="lp-tile" x="3" y="29" width="39" height="22" rx="5.5" />
              <rect class="lp-tile" x="46" y="29" width="39" height="22" rx="5.5" />
              <circle class="lp-avatar" cx="22.5" cy="14" r="3.6" />
              <circle class="lp-avatar" cx="65.5" cy="14" r="3.6" />
              <circle class="lp-avatar" cx="22.5" cy="40" r="3.6" />
              <circle class="lp-avatar" cx="65.5" cy="40" r="3.6" />
            </svg>
            <svg v-else viewBox="0 0 88 54" fill="none">
              <rect class="lp-tile lp-main" x="3" y="3" width="82" height="31" rx="6" />
              <circle class="lp-avatar" cx="44" cy="15.5" r="4.8" />
              <path class="lp-avatar" d="M35.5 28c1.4-3.7 4.7-5.5 8.5-5.5s7.1 1.8 8.5 5.5" />
              <rect class="lp-accent" x="72" y="8" width="8" height="3.2" rx="1.6" />
              <rect class="lp-tile" x="3" y="38" width="25" height="13" rx="3.5" />
              <rect class="lp-tile" x="31.5" y="38" width="25" height="13" rx="3.5" />
              <rect class="lp-tile" x="60" y="38" width="25" height="13" rx="3.5" />
            </svg>
          </span>
          <span class="layout-choice-label">{{ view }}</span>
        </button>
      </div>
      <p class="layout-hint">{{ descriptions[mode] }}</p>
    </section>

    <section class="layout-section">
      <h3>Display</h3>
      <div class="rows">
        <SwitchRow
          label="Fill video tiles"
          description="Turn off to see the full camera frame as devices rotate."
          :checked="fill"
          @change="$emit('update:fill', $event)"
        />
        <SwitchRow
          label="Together mode"
          description="Place everyone in a shared virtual studio scene."
          :checked="!!togetherMode"
          @change="$emit('update:togetherMode', $event)"
        />
        <SwitchRow
          label="Audio only"
          description="Turn off incoming video on this device."
          :checked="audioOnly"
          @change="$emit('update:audioOnly', $event)"
        />
      </div>
    </section>

    <section class="layout-section">
      <h3>Connection</h3>
      <div class="rows">
        <div class="layout-stat">
          <strong>{{ count === 1 ? '1 person' : count + ' people' }} connected</strong>
          <small v-if="count > 1">
            A full call with {{ count }} people uses {{ (count * (count - 1)) / 2 }}
            {{ count === 2 ? 'connection' : 'connections' }}. Your device connects to {{ count - 1 }}
            {{ count === 2 ? 'person' : 'people' }}.
          </small>
          <small v-else>
            Peer-to-peer mesh with no fixed limit. Turn off video or effects in larger groups.
          </small>
        </div>
      </div>
    </section>
  </div>
</template>
