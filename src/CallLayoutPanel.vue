<script setup lang="ts" vapor>
import { PictureInPicture2, LayoutGrid, GalleryVerticalEnd } from 'lucide'
import Icon from './Icon.vue'
import SwitchRow from './SwitchRow.vue'
import type { LayoutMode } from './layout'

defineProps<{
  mode: LayoutMode
  pins: string[]
  fill: boolean
  audioOnly: boolean
  count: number
}>()
defineEmits<{
  choose: [view: LayoutMode]
  'update:fill': [value: boolean]
  'update:audioOnly': [value: boolean]
}>()

const descriptions: Record<LayoutMode, string> = {
  Auto: 'Floating self-view in small calls; swipeable bottom row in larger calls.',
  Grid: 'Equal-sized video tiles for everyone in the call.',
  Speaker: 'Spotlights the person currently speaking.',
}
</script>
<template>
  <div class="call-layout-panel">
    <h3>Layout</h3>
    <div class="rows layout-card">
      <div class="layout-seg" role="group" aria-label="Call layout">
        <button
          type="button"
          v-for="view in ['Auto', 'Grid', 'Speaker'] as const"
          :key="view"
          :aria-pressed="!pins.length && mode === view"
          @click="$emit('choose', view)"
        >
          <Icon
            :icon="
              view === 'Auto' ? PictureInPicture2 : view === 'Grid' ? LayoutGrid : GalleryVerticalEnd
            "
          /><span>{{ view }}</span>
        </button>
      </div>
      <p class="layout-hint">{{ descriptions[mode] }}</p>
    </div>
    <h3>Display</h3>
    <div class="rows">
      <SwitchRow
        label="Fill video tiles"
        description="Turn off to see the full camera frame as devices rotate."
        :checked="fill"
        @change="$emit('update:fill', $event)"
      />
      <SwitchRow
        label="Audio only"
        description="Turn off incoming video on this device."
        :checked="audioOnly"
        @change="$emit('update:audioOnly', $event)"
      />
    </div>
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
  </div>
</template>
