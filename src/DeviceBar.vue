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
  <div v-if="settings" class="rows settings-device-card">
    <template v-if="view !== 'video'">
      <div class="setting-row">
        <div class="setting-row-copy">
          <span>Microphone</span>
          <small>Input device used during calls.</small>
        </div>
        <div class="setting-row-control">
          <Choice
            compact
            label="Select microphone"
            :icon="Mic"
            :items="inputs"
            @open="listAudio()"
            @choose="selectMic"
          >
            <MicMeter :track="props.devices.micTrack" :device-id="() => String(unref(routes.micId))" />
          </Choice>
        </div>
      </div>
      <div class="setting-row">
        <div class="setting-row-copy">
          <span>Speaker</span>
          <small>Audio output for voices and ringtones.</small>
        </div>
        <div class="setting-row-control">
          <Choice
            compact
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
        </div>
      </div>
    </template>
    <template v-if="view !== 'audio'">
      <div class="setting-row">
        <div class="setting-row-copy">
          <span>Camera</span>
          <small>Video input for calls and preview.</small>
        </div>
        <div class="setting-row-control">
          <Choice
            compact
            label="Select camera"
            :icon="Video"
            :items="
              cameraChoices.length
                ? cameraChoices
                : [{ id: '', label: 'Default camera', selected: true }]
            "
            @open="listAudio()"
            @choose="selectCamera"
          />
        </div>
      </div>
    </template>
  </div>
  <div v-else class="device-bar" :class="'device-bar-' + view">
    <template v-if="view !== 'video'">
      <Choice
        compact
        :above="view === 'audio'"
        label="Select microphone"
        :icon="Mic"
        :items="inputs"
        @open="listAudio()"
        @choose="selectMic"
      >
        <MicMeter :track="props.devices.micTrack" :device-id="() => String(unref(routes.micId))" />
      </Choice>
      <Choice
        compact
        :above="view === 'audio'"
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
      <Choice
        compact
        :above="view === 'video'"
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
        v-if="view === 'video' && supported"
        :aria-pressed="devices.effectsEnabled.value && effect === 'Blur'"
        @click="toggleBlur"
      >
        Blur background
      </button>
      <button
        type="button"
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
      v-if="view !== 'preview'"
      class="gear"
      aria-label="Device settings"
      @click="emit('settings')"
    >
      <Icon :icon="Settings" />
    </button>
  </div>
</template>
