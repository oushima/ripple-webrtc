<script setup lang="ts" vapor>
import { nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import {
  Bell,
  Captions,
  ChevronUp,
  CircleDot,
  EllipsisVertical,
  Gauge,
  Hand,
  LayoutGrid,
  Maximize,
  Phone,
  PictureInPicture2,
  ScreenShare,
  ScreenShareOff,
  Settings,
  Smile,
  Sparkles,
  UserRound,
  UserRoundPlus,
  Volume2,
  VolumeX,
} from 'lucide'
import type { Person } from './call'
import type { useDevices } from './devices'
import Icon from './Icon.vue'
import MicIcon from './MicIcon.vue'
import CamIcon from './CamIcon.vue'
import ReactionBar from './ReactionBar.vue'
import DeviceBar from './DeviceBar.vue'

type Tray = 'audio' | 'video' | 'reactions' | 'captions' | 'more' | ''

const props = defineProps<{
  devices: ReturnType<typeof useDevices>
  audio: boolean
  video: boolean
  hand: boolean
  presenting: boolean
  sharing: boolean
  manual: boolean
  reply: boolean
  recording: boolean
  recordable: boolean
  canExpand: boolean
  pipSupported: boolean
  soundSupported: boolean
  people: Person[]
  muted: Set<string>
  testing: boolean
  captions: boolean
}>()

const emit = defineEmits<{
  audio: []
  video: []
  invite: []
  end: []
  raise: []
  share: []
  react: [face: number]
  background: []
  speaker: [value: string]
  test: []
  settings: [tab: string]
  caption: []
  language: []
  layout: []
  fullscreen: []
  popOut: []
  displayName: []
  audioDevices: []
  sounds: []
  quality: []
  record: []
  mutePerson: [id: string]
}>()

const tray = ref<Tray>('')
const renderedTray = ref<Tray>('')
const trayHeight = ref('0px')
const trayWrap = ref<HTMLElement>()
const trayContent = ref<HTMLElement>()
const root = ref<HTMLElement>()
let unmountTimer = 0
let frameId = 0
let morphPending = false
let resizeObserver: ResizeObserver | undefined

function measureTray() {
  if (!tray.value || !trayContent.value || morphPending) return
  const h = Math.ceil(trayContent.value.getBoundingClientRect().height)
  if (h > 0) trayHeight.value = `${h}px`
}

watch(tray, async (next, prev) => {
  clearTimeout(unmountTimer)
  cancelAnimationFrame(frameId)
  if (next) {
    morphPending = true
    const startH = prev && trayWrap.value ? Math.ceil(trayWrap.value.getBoundingClientRect().height) : 0
    trayHeight.value = `${startH}px`
    renderedTray.value = next
    await nextTick()
    void trayWrap.value?.offsetHeight
    frameId = requestAnimationFrame(() => {
      morphPending = false
      if (tray.value === next) measureTray()
    })
  } else {
    morphPending = false
    if (trayWrap.value) {
      trayHeight.value = `${Math.ceil(trayWrap.value.getBoundingClientRect().height)}px`
      void trayWrap.value.offsetHeight
    }
    trayHeight.value = '0px'
    unmountTimer = window.setTimeout(() => {
      if (!tray.value) renderedTray.value = ''
    }, 280)
  }
})

function toggle(t: Tray) {
  tray.value = tray.value === t ? '' : t
}
function outside(e: Event) {
  if (e.target instanceof Node && !root.value?.contains(e.target)) tray.value = ''
}
function escape(e: KeyboardEvent) {
  if (e.key === 'Escape' && tray.value) tray.value = ''
}
onMounted(() => {
  document.addEventListener('pointerdown', outside)
  document.addEventListener('keydown', escape)
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => measureTray())
    if (trayContent.value) resizeObserver.observe(trayContent.value)
  }
})
onBeforeUnmount(() => {
  clearTimeout(unmountTimer)
  cancelAnimationFrame(frameId)
  resizeObserver?.disconnect()
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('keydown', escape)
})
function run(fn: () => void) {
  tray.value = ''
  fn()
}
function openDeviceSettings() {
  const tab = tray.value === 'video' ? 'Video' : 'Audio'
  tray.value = ''
  emit('settings', tab)
}
function pressMore() {
  if (props.recording) {
    tray.value = ''
    emit('record')
  } else {
    toggle('more')
  }
}
</script>
<template>
  <div ref="root" class="call-dock" :class="{ morphed: !!tray }">
    <div
      ref="trayWrap"
      class="dock-tray-collapse"
      :class="{ open: !!tray }"
      :style="{ height: trayHeight }"
      :aria-hidden="!tray"
      :inert="!tray"
    >
      <div
        ref="trayContent"
        class="dock-tray"
        :class="{
          'more-tray': renderedTray === 'more',
          'reactions-tray': renderedTray === 'reactions',
        }"
      >
        <template v-if="renderedTray">
          <DeviceBar
            v-if="renderedTray === 'audio' || renderedTray === 'video'"
            :key="renderedTray"
            :view="renderedTray"
            :devices="devices"
            @test="$emit('test')"
            @background="run(() => $emit('background'))"
            @speaker="$emit('speaker', $event)"
            @settings="openDeviceSettings"
          />
          <ReactionBar
            v-else-if="renderedTray === 'reactions'"
            key="reactions"
            @choose="$emit('react', $event)"
          />
          <div v-else-if="renderedTray === 'captions'" key="captions" class="caption-tray">
            <button type="button" @click="run(() => $emit('caption'))">
              <Icon :icon="Captions" />{{ captions ? 'Turn off captions' : 'Turn on captions' }}
            </button>
            <button type="button" @click="run(() => $emit('language'))">
              <Icon :icon="Settings" />Caption settings
            </button>
          </div>
          <div v-else-if="renderedTray === 'more'" key="more" class="dock-more-menu">
            <div class="dock-more-grid">
              <button type="button" @click="run(() => $emit('layout'))">
                <Icon :icon="LayoutGrid" /><span>Adjust view</span>
              </button>
              <button v-if="canExpand" type="button" @click="run(() => $emit('fullscreen'))">
                <Icon :icon="Maximize" /><span>Full screen</span>
              </button>
              <button v-if="pipSupported" type="button" @click="run(() => $emit('popOut'))">
                <Icon :icon="PictureInPicture2" /><span>Pop out call</span>
              </button>
              <button v-if="!presenting" type="button" @click="run(() => $emit('background'))">
                <Icon :icon="Sparkles" /><span>Backgrounds and effects</span>
              </button>
              <button type="button" @click="run(() => $emit('displayName'))">
                <Icon :icon="UserRound" /><span>Display name</span>
              </button>
              <button type="button" @click="run(() => $emit('audioDevices'))">
                <Icon :icon="Volume2" /><span>Audio devices</span>
              </button>
              <button v-if="soundSupported" type="button" @click="run(() => $emit('sounds'))">
                <Icon :icon="Bell" /><span>Sounds</span>
              </button>
              <button type="button" @click="run(() => $emit('quality'))">
                <Icon :icon="Gauge" /><span>Call quality</span>
              </button>
              <button v-if="recordable" type="button" @click="run(() => $emit('record'))">
                <Icon :icon="CircleDot" /><span>Record call</span>
              </button>
            </div>
            <div v-if="people.length && !testing" class="dock-more-people">
              <span class="dock-more-label">Sound on this device</span>
              <div class="dock-people-chips">
                <button
                  type="button"
                  v-for="person in people"
                  :key="person.id"
                  :aria-pressed="muted.has(person.id)"
                  @click="$emit('mutePerson', person.id)"
                >
                  <Icon :icon="muted.has(person.id) ? VolumeX : Volume2" /><span>{{ person.name }}</span>
                </button>
              </div>
            </div>
          </div>
        </template>
      </div>
    </div>
    <div class="dock-row controls">
      <div
        class="split-control"
        v-for="k in ['audio', 'video'] as const"
        :key="k"
        :class="{ stopped: k === 'audio' ? !audio : !video }"
      >
        <button
          type="button"
          :aria-expanded="tray === k"
          :aria-label="k === 'audio' ? 'Audio options' : 'Video options'"
          :title="k === 'audio' ? 'Audio options' : 'Video options'"
          @click="toggle(k)"
        >
          <Icon :icon="ChevronUp" />
        </button>
        <button
          type="button"
          :disabled="k === 'video' && presenting"
          :aria-label="
            k === 'audio' ? (audio ? 'Mute' : 'Unmute') : video ? 'Stop video' : 'Start video'
          "
          :title="
            k === 'audio'
              ? audio
                ? 'Mute'
                : 'Unmute'
              : presenting
                ? 'Stop presenting to use your camera'
                : video
                  ? 'Stop video'
                  : 'Start video'
          "
          @click="k === 'audio' ? $emit('audio') : $emit('video')"
        >
          <MicIcon v-if="k === 'audio'" :muted="!audio" /><CamIcon v-else :off="!video" />
        </button>
      </div>
      <button
        type="button"
        v-if="sharing"
        :aria-pressed="presenting"
        :aria-label="presenting ? 'Stop presenting' : 'Present now'"
        :title="presenting ? 'Stop presenting' : 'Present now'"
        @click="$emit('share')"
      >
        <Icon :icon="presenting ? ScreenShareOff : ScreenShare" />
      </button>
      <button
        v-else
        type="button"
        title="Background"
        aria-label="Background"
        @click="$emit('background')"
      >
        <Icon :icon="Sparkles" />
      </button>
      <button
        type="button"
        title="Send a reaction"
        aria-label="Send a reaction"
        :aria-expanded="tray === 'reactions'"
        @click="toggle('reactions')"
      >
        <Icon :icon="Smile" />
      </button>
      <button
        type="button"
        title="Captions"
        aria-label="Captions"
        :aria-expanded="tray === 'captions'"
        :aria-pressed="captions"
        @click="toggle('captions')"
      >
        <Icon :icon="Captions" />
      </button>
      <button
        type="button"
        :title="hand ? 'Lower hand' : 'Raise hand'"
        :aria-pressed="hand"
        :aria-label="hand ? 'Lower hand' : 'Raise hand'"
        @click="$emit('raise')"
      >
        <Icon :icon="Hand" />
      </button>
      <button
        type="button"
        class="dock-more"
        :aria-label="recording ? 'Recording' : 'Call options'"
        title="More options"
        :aria-expanded="tray === 'more'"
        @click="pressMore"
      >
        <Icon :icon="recording ? CircleDot : EllipsisVertical" />
      </button>
      <button
        type="button"
        class="dock-end end"
        aria-label="End call"
        title="End call"
        @click="$emit('end')"
      >
        <Icon :icon="Phone" />
      </button>
    </div>
    <button
      v-if="manual"
      type="button"
      class="invite-control manual-invite"
      :aria-label="reply ? 'Show reply' : 'Invite someone'"
      @click="$emit('invite')"
    >
      <Icon :icon="UserRoundPlus" />{{ reply ? 'Reply' : 'Invite' }}
    </button>
  </div>
</template>
