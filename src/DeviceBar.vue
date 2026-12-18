<script setup lang="ts" vapor>
import { onMounted, unref } from 'vue'
import { Mic, Video, Volume2, Sparkles, Settings } from 'lucide'
import Icon from './Icon.vue'
import Choice from './Choice.vue'
import MicMeter from './MicMeter.vue'
import type { useDevices } from './devices'
import { supported } from './effects'
const props = defineProps<{
  devices: ReturnType<typeof useDevices>
  view: 'audio' | 'video' | 'preview'
  settings?: boolean
}>()
const emit = defineEmits<{ speaker: [value: string]; test: []; settings: []; background: [] }>()
const { routes, cameraChoices, listAudio, selectMic, selectCamera, effect, applyEffect } = props.devices
const { inputs, outputs } = routes
onMounted(() => void listAudio())
function toggleBlur() {
  const { effectsEnabled, setEffectsEnabled } = props.devices
  applyEffect(effectsEnabled.value && effect.value === 'Blur' ? 'Original' : 'Blur')
  if (!effectsEnabled.value) setEffectsEnabled(true)
}
</script>
<template>
  <div class="device-bar" :class="{ stacked: settings }">
    <template v-if="view !== 'video'">
      <label v-if="settings">Microphone</label>
      <Choice
        :compact="!settings"
        :above="view === 'audio' && !settings"
        label="Select microphone"
        :icon="Mic"
        :items="inputs"
        @open="listAudio()"
        @choose="selectMic"
      >
        <MicMeter :track="props.devices.micTrack" :device-id="() => String(unref(routes.micId))" />
      </Choice>
      <label v-if="settings">Speaker</label>
      <Choice
        :compact="!settings"
        :above="view === 'audio' && !settings"
        label="Select speaker"
        :icon="Volume2"
        :items="outputs"
        @open="listAudio()"
        @choose="emit('speaker', $event)"
      >
        <button role="menuitem" type="button" @click="emit('test')">
          <Icon :icon="Volume2" />Test speakers
        </button>
      </Choice>
    </template>
    <template v-if="view !== 'audio'">
      <label v-if="settings">Camera</label>
      <Choice
        :compact="!settings"
        :above="view === 'video' && !settings"
        label="Select camera"
        :icon="Video"
        :items="
          cameraChoices.length ? cameraChoices : [{ id: '', label: 'Default camera', selected: true }]
        "
        @open="listAudio()"
        @choose="selectCamera"
      />
      <button
        type="button"
        v-if="view === 'video' && !settings && supported"
        :aria-pressed="devices.effectsEnabled.value && effect === 'Blur'"
        @click="toggleBlur"
      >
        Blur background
      </button>
      <!-- In Settings, Effects is a category of its own in the side menu. -->
      <button
        type="button"
        v-if="!settings"
        class="effects-link"
        @click="emit('background')"
        title="Backgrounds and effects"
        aria-label="Backgrounds and effects"
      >
        <Icon :icon="Sparkles" /><span>Effects</span>
      </button>
    </template>
    <button
      type="button"
      v-if="view !== 'preview' && !settings"
      class="gear"
      aria-label="Device settings"
      @click="emit('settings')"
    >
      <Icon :icon="Settings" />
    </button>
  </div>
</template>
