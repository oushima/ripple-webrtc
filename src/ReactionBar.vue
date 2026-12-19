<script setup lang="ts" vapor>
import { ref } from 'vue'
import { Plus, X } from 'lucide'
import Icon from './Icon.vue'
import { quickStickers, stickers } from './messages'
defineEmits<{ choose: [face: number] }>()
const expanded = ref(false)
</script>
<template>
  <div class="reaction-picker" :class="{ expanded }">
    <div v-if="!expanded" class="reaction-strip" role="group" aria-label="Quick sticker reactions">
      <button
        type="button"
        v-for="i in quickStickers"
        :key="i"
        :aria-label="'React ' + stickers[i]"
        :title="stickers[i]"
        @click="$emit('choose', i)"
      >
        <svg viewBox="0 0 100 100" class="sticker" :class="'pose-' + (i % 4)" aria-hidden="true">
          <use :href="'#face-' + i" />
        </svg>
      </button>
      <button
        type="button"
        class="reaction-more"
        aria-label="All stickers"
        title="All stickers"
        :aria-expanded="expanded"
        @click="expanded = true"
      >
        <Icon :icon="Plus" />
      </button>
    </div>
    <div v-else class="reaction-all" role="group" aria-label="All sticker reactions">
      <div class="reaction-all-head">
        <span>Stickers</span>
        <button
          type="button"
          class="reaction-collapse"
          aria-label="Fewer stickers"
          title="Fewer stickers"
          @click="expanded = false"
        >
          <Icon :icon="X" />
        </button>
      </div>
      <div class="reaction-grid">
        <button
          type="button"
          v-for="(label, i) in stickers"
          :key="label"
          :aria-label="'React ' + label"
          :title="label"
          @click="$emit('choose', i)"
        >
          <svg viewBox="0 0 100 100" class="sticker" :class="'pose-' + (i % 4)" aria-hidden="true">
            <use :href="'#face-' + i" />
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>
