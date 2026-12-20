<script setup lang="ts" vapor>
import { computed, onBeforeUnmount, onMounted, ref, unref } from 'vue'
import { Check, ChevronDown, Mic, Video, Volume2, Sparkles, Settings } from 'lucide'
import Icon from './Icon.vue'
import Choice from './Choice.vue'
import MicMeter from './MicMeter.vue'
import type { useDevices } from './devices'
import { supported } from './effects'

const props = defineProps<{
  devices: ReturnType<typeof useDevices>
  view: 'audio' | 'video' | 'preview'
  settings?: boolean
  inline?: boolean
  cameraOn?: boolean
}>()
const emit = defineEmits<{ speaker: [value: string]; test: []; settings: []; background: [] }>()
const { routes, cameraChoices, listAudio, selectMic, selectCamera, effect, applyEffect } = props.devices
const { inputs, outputs } = routes

type InlinePicker = 'mic' | 'speaker' | 'camera' | ''
const openPicker = ref<InlinePicker>('')
const renderedPicker = ref<InlinePicker>('')
const inlineExpanded = ref(false)
let closeTimer = 0
let openFrame = 0

const cameraActive = computed(() =>
  props.cameraOn !== undefined ? props.cameraOn : props.devices.state.video === 'on',
)

const cameraItems = computed(() =>
  cameraChoices.value.length
    ? cameraChoices.value
    : [{ id: '', label: 'Default camera', selected: true }],
)

const activeMicLabel = computed(() => inputs.value.find((i) => i.selected)?.label || 'Select microphone')
const activeSpeakerLabel = computed(
  () => outputs.value.find((i) => i.selected)?.label || 'Select speaker',
)
const activeCameraLabel = computed(
  () => cameraItems.value.find((i) => i.selected)?.label || 'Select camera',
)

const inlineItems = computed(() => {
  if (renderedPicker.value === 'mic') return inputs.value
  if (renderedPicker.value === 'speaker') return outputs.value
  if (renderedPicker.value === 'camera') return cameraItems.value
  return []
})

const inlineLabel = computed(() => {
  if (renderedPicker.value === 'mic') return 'Select microphone'
  if (renderedPicker.value === 'speaker') return 'Select speaker'
  if (renderedPicker.value === 'camera') return 'Select camera'
  return ''
})

function closeInline() {
  clearTimeout(closeTimer)
  cancelAnimationFrame(openFrame)
  openPicker.value = ''
  inlineExpanded.value = false
  closeTimer = window.setTimeout(() => {
    if (!openPicker.value) renderedPicker.value = ''
  }, 250)
}

function toggleInline(kind: Exclude<InlinePicker, ''>) {
  if (openPicker.value === kind) {
    closeInline()
    return
  }
  clearTimeout(closeTimer)
  cancelAnimationFrame(openFrame)
  const wasOpen = inlineExpanded.value
  openPicker.value = kind
  renderedPicker.value = kind
  void listAudio()
  if (wasOpen) {
    inlineExpanded.value = true
  } else {
    inlineExpanded.value = false
    openFrame = requestAnimationFrame(() => {
      openFrame = requestAnimationFrame(() => {
        if (openPicker.value === kind) inlineExpanded.value = true
      })
    })
  }
}

function chooseInline(id: string) {
  const kind = openPicker.value
  closeInline()
  if (kind === 'mic') void selectMic(id)
  else if (kind === 'speaker') emit('speaker', id)
  else if (kind === 'camera') void selectCamera(id)
}

function toggleBlur() {
  if (!cameraActive.value) return
  const { effectsEnabled, setEffectsEnabled } = props.devices
  applyEffect(effectsEnabled.value && effect.value === 'Blur' ? 'Original' : 'Blur')
  if (!effectsEnabled.value) setEffectsEnabled(true)
}

onMounted(() => void listAudio())
onBeforeUnmount(() => {
  clearTimeout(closeTimer)
  cancelAnimationFrame(openFrame)
})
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
            :items="cameraItems"
            @open="listAudio()"
            @choose="selectCamera"
          />
        </div>
      </div>
    </template>
  </div>
  <div v-else-if="inline" class="device-bar-wrap" :class="{ 'has-inline-open': inlineExpanded }">
    <div class="dock-inline-collapse" :class="{ open: inlineExpanded }">
      <div class="dock-inline-inner">
        <div v-if="renderedPicker" class="dock-inline-list" role="menu" :aria-label="inlineLabel">
          <button
            v-for="item in inlineItems"
            :key="item.id || item.label"
            type="button"
            role="menuitemradio"
            :aria-checked="!!item.selected"
            @click="chooseInline(item.id)"
          >
            <Icon :icon="Check" :style="{ visibility: item.selected ? 'visible' : 'hidden' }" />
            <span>{{ item.label }}</span>
          </button>
          <div v-if="renderedPicker === 'mic'" class="dock-inline-foot">
            <MicMeter :track="props.devices.micTrack" :device-id="() => String(unref(routes.micId))" />
          </div>
          <div v-else-if="renderedPicker === 'speaker'" class="dock-inline-foot">
            <button role="menuitem" type="button" class="dock-inline-action" @click="emit('test')">
              <Icon :icon="Volume2" /><span>Test speakers</span>
            </button>
          </div>
        </div>
      </div>
    </div>
    <div class="device-bar" :class="'device-bar-' + view">
      <template v-if="view !== 'video'">
        <div class="menu-anchor">
          <button
            type="button"
            class="choice-trigger compact"
            aria-label="Select microphone"
            title="Select microphone"
            aria-haspopup="menu"
            :aria-expanded="openPicker === 'mic'"
            @click="toggleInline('mic')"
          >
            <Icon :icon="Mic" /><span>{{ activeMicLabel }}</span
            ><Icon :icon="ChevronDown" />
          </button>
        </div>
        <div class="menu-anchor">
          <button
            type="button"
            class="choice-trigger compact"
            aria-label="Select speaker"
            title="Select speaker"
            aria-haspopup="menu"
            :aria-expanded="openPicker === 'speaker'"
            @click="toggleInline('speaker')"
          >
            <Icon :icon="Volume2" /><span>{{ activeSpeakerLabel }}</span
            ><Icon :icon="ChevronDown" />
          </button>
        </div>
      </template>
      <template v-if="view !== 'audio'">
        <div class="menu-anchor">
          <button
            type="button"
            class="choice-trigger compact"
            aria-label="Select camera"
            title="Select camera"
            aria-haspopup="menu"
            :aria-expanded="openPicker === 'camera'"
            @click="toggleInline('camera')"
          >
            <Icon :icon="Video" /><span>{{ activeCameraLabel }}</span
            ><Icon :icon="ChevronDown" />
          </button>
        </div>
        <button
          v-if="view === 'video' && supported"
          type="button"
          class="blur-quick-btn"
          :disabled="!cameraActive"
          :aria-pressed="cameraActive && devices.effectsEnabled.value && effect === 'Blur'"
          :title="cameraActive ? 'Blur background' : 'Turn on camera to blur background'"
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
        v-if="view !== 'preview'"
        type="button"
        class="gear"
        aria-label="Device settings"
        @click="emit('settings')"
      >
        <Icon :icon="Settings" />
      </button>
    </div>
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
        :items="cameraItems"
        @open="listAudio()"
        @choose="selectCamera"
      />
      <button
        v-if="view === 'video' && supported"
        type="button"
        class="blur-quick-btn"
        :disabled="!cameraActive"
        :aria-pressed="cameraActive && devices.effectsEnabled.value && effect === 'Blur'"
        :title="cameraActive ? 'Blur background' : 'Turn on camera to blur background'"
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
      v-if="view !== 'preview'"
      type="button"
      class="gear"
      aria-label="Device settings"
      @click="emit('settings')"
    >
      <Icon :icon="Settings" />
    </button>
  </div>
</template>
