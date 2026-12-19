<script setup lang="ts" vapor>
import { computed, ref } from 'vue'
import { ImagePlus, Palette, Sparkles } from 'lucide'
import type { useDevices } from './devices'
import {
  ANIMATED_BACKGROUNDS,
  SCENES,
  STUDIO_SWATCHES,
  studioCssGradient,
  type AnimatedId,
  type SceneId,
} from './backgrounds'
import AnimatedBgPreview from './AnimatedBgPreview.vue'
import Icon from './Icon.vue'
import PortraitSample from './PortraitSample.vue'

const props = defineProps<{
  devices: ReturnType<typeof useDevices>
  shade: number
  videoLive?: boolean
  mirrored?: boolean
  backdrop?: string
  hasPhoto?: boolean
  backgroundResult?: File
  compact?: boolean
}>()

const emit = defineEmits<{
  choosePhoto: [file: File]
  editPhoto: []
  removePhoto: []
}>()

const fileInput = ref<HTMLInputElement>()
const { effect, blur, effectsEnabled, sceneId, studioColor, animatedId, rawVideo, state } = props.devices
const liveCamera = computed(() =>
  props.videoLive || state.video === 'starting' ? rawVideo.value : undefined,
)

const active = computed(() => effectsEnabled.value)
const isBlur = computed(() => active.value && effect.value === 'Blur')
const isStudio = computed(() => active.value && effect.value === 'Studio')
const isPhoto = computed(() => active.value && effect.value === 'Photo')
const isScene = (id: SceneId) => active.value && effect.value === 'Scene' && sceneId.value === id
const isAnimated = (id: AnimatedId) =>
  active.value && effect.value === 'Animated' && animatedId.value === id

const studioStyle = computed(() => ({ background: studioCssGradient(studioColor.value) }))
const isCustomStudioColor = computed(
  () => !STUDIO_SWATCHES.some((s) => s.color.toLowerCase() === studioColor.value.toLowerCase()),
)

const sceneSrc = (file: string) => new URL(file, document.baseURI).href

function ensureEnabled() {
  if (!effectsEnabled.value) props.devices.setEffectsEnabled(true)
}

function toggleBlur() {
  if (isBlur.value) {
    props.devices.applyEffect('Original')
    return
  }
  ensureEnabled()
  props.devices.applyEffect('Blur')
}

function toggleStudio() {
  if (isStudio.value) {
    props.devices.applyEffect('Original')
    return
  }
  ensureEnabled()
  props.devices.applyStudio()
}

function togglePhoto() {
  if (isPhoto.value) {
    props.devices.applyEffect('Original')
    return
  }
  ensureEnabled()
  if (props.backgroundResult) props.devices.applyEffect('Photo', props.backgroundResult)
  else fileInput.value?.click()
}

function toggleScene(id: SceneId) {
  if (isScene(id)) {
    props.devices.applyEffect('Original')
    return
  }
  ensureEnabled()
  props.devices.applyScene(id)
}

function toggleAnimated(id: AnimatedId) {
  if (isAnimated(id)) {
    props.devices.applyEffect('Original')
    return
  }
  ensureEnabled()
  props.devices.applyAnimated(id)
}

function pickStudioColor(color: string) {
  ensureEnabled()
  if (effect.value !== 'Studio') props.devices.applyStudio(color)
  else props.devices.setStudioColor(color)
}

function onCustomColor(event: Event) {
  const value = (event.target as HTMLInputElement).value
  if (value) pickStudioColor(value)
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  if (f) emit('choosePhoto', f)
}
</script>

<template>
  <div class="bg-picker" :class="{ compact }">
    <div class="bg-section">
      <div class="bg-section-head">
        <span>Scenes</span>
      </div>
      <div class="bg-grid">
        <button type="button" class="bg-card" :aria-pressed="isPhoto" @click="togglePhoto">
          <span class="bg-thumb">
            <img
              v-if="backdrop"
              :src="backdrop"
              alt=""
              class="photo-thumb"
              :class="{ mirror: mirrored }"
            />
            <Icon v-else :icon="ImagePlus" />
          </span>
          <span class="bg-label">Photo</span>
        </button>

        <button type="button" class="bg-card" :aria-pressed="isBlur" @click="toggleBlur">
          <span class="bg-thumb">
            <PortraitSample
              effect="Blur"
              :shade="shade"
              :live-stream="liveCamera"
              :live-mirror="mirrored"
            />
          </span>
          <span class="bg-label">Blur</span>
        </button>

        <button type="button" class="bg-card" :aria-pressed="isStudio" @click="toggleStudio">
          <span class="bg-thumb bg-studio-swatch" :style="studioStyle"></span>
          <span class="bg-label">Studio</span>
        </button>

        <button
          v-for="scene in SCENES"
          :key="scene.id"
          type="button"
          class="bg-card"
          :aria-pressed="isScene(scene.id)"
          @click="toggleScene(scene.id)"
        >
          <span class="bg-thumb">
            <img
              :src="sceneSrc(scene.file)"
              alt=""
              loading="lazy"
              decoding="async"
              :class="{ mirror: mirrored }"
            />
          </span>
          <span class="bg-label">{{ scene.label }}</span>
        </button>
      </div>

      <input
        ref="fileInput"
        hidden
        type="file"
        accept="image/*,video/mp4,video/webm"
        aria-label="Choose a photo or video"
        @change="onFileChange"
      />

      <div v-if="isBlur" class="bg-control-row bg-blur-row">
        <label>
          <span>Blur strength</span>
          <input
            v-model.number="blur"
            type="range"
            min="4"
            max="28"
            aria-label="Blur strength"
            :style="{ '--level': ((blur - 4) / 24) * 100 + '%' }"
          />
          <b>{{ Math.round(((blur - 4) / 24) * 100) }}%</b>
        </label>
      </div>

      <div v-else-if="isStudio" class="bg-control-row bg-color-row">
        <span class="bg-control-label">Backdrop color</span>
        <div class="bg-swatches" role="group" aria-label="Studio backdrop color">
          <button
            v-for="swatch in STUDIO_SWATCHES"
            :key="swatch.label"
            type="button"
            class="bg-color-dot"
            :style="{ background: studioCssGradient(swatch.color) }"
            :aria-label="swatch.label"
            :title="swatch.label"
            :aria-pressed="studioColor.toLowerCase() === swatch.color.toLowerCase()"
            @click="pickStudioColor(swatch.color)"
          ></button>
          <label
            class="bg-color-dot bg-color-custom"
            :class="{ active: isCustomStudioColor }"
            :style="isCustomStudioColor ? { background: studioColor } : undefined"
            title="Custom color"
          >
            <Icon :icon="Palette" />
            <input
              type="color"
              :value="studioColor"
              aria-label="Custom backdrop color"
              @input="onCustomColor"
            />
          </label>
        </div>
      </div>

      <div v-else-if="hasPhoto && isPhoto" class="bg-control-row bg-photo-row">
        <button type="button" class="bg-action-pill" @click="emit('editPhoto')">Edit photo</button>
        <button type="button" class="bg-action-pill" @click="fileInput?.click()">Replace photo</button>
        <button type="button" class="bg-action-pill subtle" @click="emit('removePhoto')">Remove</button>
      </div>
    </div>

    <div class="bg-section">
      <div class="bg-section-head">
        <Icon :icon="Sparkles" />
        <span>Animated</span>
      </div>
      <div class="bg-grid">
        <button
          v-for="anim in ANIMATED_BACKGROUNDS"
          :key="anim.id"
          type="button"
          class="bg-card"
          :aria-pressed="isAnimated(anim.id)"
          @click="toggleAnimated(anim.id)"
        >
          <span class="bg-thumb">
            <AnimatedBgPreview :id="anim.id" :mirror="mirrored" />
          </span>
          <span class="bg-label">{{ anim.label }}</span>
        </button>
      </div>
    </div>
  </div>
</template>
