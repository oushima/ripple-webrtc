<script setup lang="ts" vapor>
import { computed, ref, watchEffect } from 'vue'
import { RotateCcw, X } from 'lucide'
import type { useDevices } from './devices'
import type { Effect } from './effects'
import { supported } from './effects'
import { FILTERS, filterSettings, type FilterPreset } from './filters'
import BackgroundPicker from './BackgroundPicker.vue'
import BackgroundSample from './BackgroundSample.vue'
import Icon from './Icon.vue'
import PortraitSample from './PortraitSample.vue'

type Tab = 'backgrounds' | 'filters' | 'appearance'

const PRESET_FILTERS = FILTERS.slice(1) as readonly FilterPreset[]

const props = defineProps<{
  devices: ReturnType<typeof useDevices>
  shade: number
  videoLive: boolean
  mirrorForOthers: boolean
  backdrop?: string
  hasPhoto?: boolean
  backgroundResult?: File
}>()

const emit = defineEmits<{
  'update:mirrorForOthers': [value: boolean]
  choosePhoto: [file: File]
  editPhoto: []
  removePhoto: []
  close: []
}>()

const tab = ref<Tab>('backgrounds')
const livePlayer = ref<HTMLVideoElement>()
const livePlayerReady = ref(false)
const { effect, effectsEnabled, touch, adjust, reset, preview, rawVideo, state } = props.devices
const liveCamera = computed(() =>
  props.videoLive || state.video === 'starting' ? rawVideo.value : undefined,
)

// Remember last active background & filter so the header toggles restore cleanly.
const lastBackground = ref<Exclude<Effect, 'Original' | 'Aura'>>('Blur')
const lastFilter = ref<FilterPreset>(PRESET_FILTERS[0])

const backgroundOn = computed(() => effectsEnabled.value && effect.value !== 'Original')
const filterOn = computed(
  () => effectsEnabled.value && (touch.Polish > 0 || touch.Lighting > 0 || touch.Warmth > 0),
)

watchEffect(() => {
  if (
    effect.value === 'Blur' ||
    effect.value === 'Photo' ||
    effect.value === 'Studio' ||
    effect.value === 'Scene' ||
    effect.value === 'Animated'
  ) {
    lastBackground.value = effect.value
  }
})

watchEffect((cleanup) => {
  const el = livePlayer.value
  const stream = props.videoLive ? preview.value : undefined
  if (!el || !stream) {
    livePlayerReady.value = false
    if (el) el.srcObject = null
    return
  }
  el.srcObject = stream
  const onReady = () => {
    if (el.videoWidth > 0) livePlayerReady.value = true
  }
  el.addEventListener('loadeddata', onReady)
  el.addEventListener('playing', onReady)
  void el.play().catch(() => {})
  cleanup(() => {
    el.removeEventListener('loadeddata', onReady)
    el.removeEventListener('playing', onReady)
  })
})

function toggleBackgroundSwitch() {
  if (backgroundOn.value) {
    props.devices.applyEffect('Original')
    return
  }
  if (!effectsEnabled.value) props.devices.setEffectsEnabled(true)
  if (lastBackground.value === 'Photo') {
    if (props.backgroundResult) props.devices.applyEffect('Photo', props.backgroundResult)
    else props.devices.applyEffect('Blur')
  } else {
    props.devices.applyEffect(lastBackground.value)
  }
}

const isFilterSelected = (v: FilterPreset) =>
  effectsEnabled.value && v[1] === touch.Polish && v[2] === touch.Lighting && v[3] === touch.Warmth

function toggleFilterSwitch() {
  if (filterOn.value) {
    Object.assign(touch, filterSettings(FILTERS[0]))
    props.devices.applyEffect(props.devices.effect.value)
    return
  }
  if (!effectsEnabled.value) props.devices.setEffectsEnabled(true)
  Object.assign(touch, filterSettings(lastFilter.value))
  props.devices.applyEffect(props.devices.effect.value)
}

function applyFilter(v: FilterPreset) {
  if (isFilterSelected(v)) {
    Object.assign(touch, filterSettings(FILTERS[0]))
    props.devices.applyEffect(props.devices.effect.value)
    return
  }
  lastFilter.value = v
  if (!effectsEnabled.value) props.devices.setEffectsEnabled(true)
  Object.assign(touch, filterSettings(v))
  props.devices.applyEffect(props.devices.effect.value)
}
</script>

<template>
  <div class="dock-effects-tray">
    <div class="dock-tray-head">
      <div class="dock-seg" role="tablist" aria-label="Effect categories">
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'backgrounds'"
          @click="tab = 'backgrounds'"
        >
          Backgrounds
        </button>
        <button type="button" role="tab" :aria-selected="tab === 'filters'" @click="tab = 'filters'">
          Filters
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'appearance'"
          @click="tab = 'appearance'"
        >
          Appearance
        </button>
      </div>
      <div class="dock-effects-toggles">
        <button
          v-if="supported && tab === 'backgrounds'"
          type="button"
          role="switch"
          class="dock-chip-toggle"
          :aria-checked="backgroundOn"
          @click="toggleBackgroundSwitch"
        >
          <span>Background</span><i></i>
        </button>
        <button
          v-else-if="supported && tab === 'filters'"
          type="button"
          role="switch"
          class="dock-chip-toggle"
          :aria-checked="filterOn"
          @click="toggleFilterSwitch"
        >
          <span>Filter</span><i></i>
        </button>
        <button
          v-else-if="supported"
          type="button"
          role="switch"
          class="dock-chip-toggle"
          :aria-checked="effectsEnabled"
          @click="devices.setEffectsEnabled(!effectsEnabled)"
        >
          <span>Effects</span><i></i>
        </button>
        <button
          type="button"
          role="switch"
          class="dock-chip-toggle"
          :aria-checked="mirrorForOthers"
          @click="emit('update:mirrorForOthers', !mirrorForOthers)"
        >
          <span>Mirror</span><i></i>
        </button>
      </div>
      <button type="button" class="dock-tray-close" aria-label="Close effects" @click="emit('close')">
        <Icon :icon="X" />
      </button>
    </div>

    <div class="dock-effects-body" :class="{ 'has-preview': tab === 'appearance' }">
      <div v-if="tab === 'appearance'" class="dock-effects-sample">
        <div class="dock-sample-stack">
          <BackgroundSample
            :devices="devices"
            :shade="shade"
            :backdrop="backdrop ?? ''"
            :mirrored="mirrorForOthers"
          />
          <video
            ref="livePlayer"
            class="dock-live-video"
            :class="{ ready: livePlayerReady && videoLive, mirror: mirrorForOthers }"
            autoplay
            muted
            playsinline
            aria-hidden="true"
          ></video>
        </div>
        <span class="dock-sample-label">{{ videoLive ? 'Live preview' : 'Preview' }}</span>
      </div>

      <div class="dock-effects-panel">
        <BackgroundPicker
          v-if="tab === 'backgrounds'"
          compact
          :devices="devices"
          :shade="shade"
          :video-live="videoLive"
          :mirrored="mirrorForOthers"
          :backdrop="backdrop"
          :has-photo="hasPhoto"
          :background-result="backgroundResult"
          @choose-photo="emit('choosePhoto', $event)"
          @edit-photo="emit('editPhoto')"
          @remove-photo="emit('removePhoto')"
        />

        <div v-else-if="tab === 'filters'" class="dock-filters-strip">
          <button
            v-for="v in PRESET_FILTERS"
            :key="v[0]"
            type="button"
            class="dock-thumb-btn"
            :aria-pressed="isFilterSelected(v)"
            @click="applyFilter(v)"
          >
            <span class="dock-thumb-frame">
              <PortraitSample
                :settings="filterSettings(v)"
                :live-stream="liveCamera"
                :live-mirror="mirrorForOthers"
              />
            </span>
            <span>{{ v[0] }}</span>
          </button>
        </div>

        <div
          v-else
          class="dock-appearance-grid"
          :class="{ bypassed: supported && !effectsEnabled }"
          :inert="supported && !effectsEnabled"
        >
          <label
            v-for="key in ['Polish', 'Lighting', 'Warmth'] as const"
            :key="key"
            class="dock-slider-item"
          >
            <span class="dock-slider-meta"
              ><span>{{ key }}</span
              ><b>{{ touch[key] }}%</b></span
            >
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
          <button type="button" class="dock-mini-pill reset-btn" @click="reset">
            <Icon :icon="RotateCcw" /><span>Reset</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
