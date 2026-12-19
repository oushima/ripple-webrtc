<script setup lang="ts" vapor>
import { Check, Play, Square } from 'lucide'
import Icon from './Icon.vue'
import { tones, defaultTone } from './sounds'
import type { useSounds } from './useSounds'
const props = defineProps<{ sound: ReturnType<typeof useSounds> }>()
const { settings, previewing, previewBands, failure } = props.sound
</script>
<template>
  <div class="rows">
    <button
      type="button"
      role="switch"
      :aria-checked="settings.ring"
      @click="settings.ring = !settings.ring"
    >
      Incoming ringtone <i></i>
    </button>
    <button
      type="button"
      role="switch"
      :aria-checked="settings.effects"
      @click="settings.effects = !settings.effects"
    >
      Sound effects <i></i>
    </button>
  </div>
  <label class="sound-slider">
    Volume
    <input
      type="range"
      min="0"
      max="100"
      step="1"
      aria-label="Sound volume"
      :aria-valuetext="settings.volume + ' percent'"
      v-model.number="settings.volume"
      :style="{ '--level': settings.volume + '%' }"
    />
    <span>{{ settings.volume }}%</span>
  </label>
  <p class="sound-info">
    This volume controls ringtones and effects. If a preview is silent, check media volume, Silent Mode
    and the selected speaker.
  </p>
  <div class="sound-heading">
    <h3>Ringtone</h3>
    <button type="button" class="text" @click="sound.choose(defaultTone.name)">Use default</button>
  </div>
  <Transition name="pop"
    ><p v-if="failure" class="error" role="status">{{ failure }}</p></Transition
  >
  <div role="group" aria-label="Ringtones" class="tone-list">
    <div
      v-for="tone in tones"
      :key="tone.name"
      class="tone"
      :class="{ chosen: tone.name === settings.tone, playing: tone.name === previewing }"
      :style="
        previewing === tone.name
          ? {
              '--bass': previewBands.bass.toFixed(3),
              '--mid': previewBands.mid.toFixed(3),
              '--high': previewBands.high.toFixed(3),
              '--beat': previewBands.beat.toFixed(3),
            }
          : undefined
      "
    >
      <span class="tone-aura" aria-hidden="true">
        <i></i><i></i><i></i><span class="tone-beat-wave"></span>
      </span>
      <button
        type="button"
        class="tone-choice"
        :aria-label="tone.name"
        :aria-pressed="tone.name === settings.tone"
        @click="sound.choose(tone.name)"
      >
        <span class="tone-check"
          ><Transition name="pop"><Icon v-if="settings.tone === tone.name" :icon="Check" /></Transition
        ></span>
        <span
          >{{ tone.name
          }}<small
            >{{ tone.description }}{{ tone.name === defaultTone.name ? ' · Default' : '' }}</small
          ></span
        >
      </button>
      <button
        type="button"
        class="preview-tone"
        :aria-label="(previewing === tone.name ? 'Stop preview of ' : 'Preview ') + tone.name"
        @click="sound.preview(tone.name)"
      >
        <Icon :icon="previewing === tone.name ? Square : Play" />
      </button>
    </div>
  </div>
  <p class="sound-info">
    Tap a name to select it or use Play to listen first. Preview works even when ringing is off. Your
    choices stay in this browser.
  </p>
</template>
