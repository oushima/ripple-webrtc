<script setup lang="ts" vapor>
import { nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import {
  Bell,
  Camera,
  Captions,
  ChevronUp,
  CircleDot,
  EllipsisVertical,
  FileText,
  Hand,
  LayoutGrid,
  Maximize,
  Monitor,
  PenTool,
  Phone,
  PictureInPicture2,
  Play,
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
import type { OverlayMode } from './presenterOverlay'
import Icon from './Icon.vue'
import MicIcon from './MicIcon.vue'
import CamIcon from './CamIcon.vue'
import ReactionBar from './ReactionBar.vue'
import DeviceBar from './DeviceBar.vue'

type Tray = 'audio' | 'video' | 'share' | 'reactions' | 'captions' | 'more' | ''

const props = defineProps<{
  devices: ReturnType<typeof useDevices>
  audio: boolean
  video: boolean
  hand: boolean
  presenting: boolean
  sharing: boolean
  shareAudio?: boolean
  overlayMode?: OverlayMode
  hasSecondCamera?: boolean
  anyScreenActive?: boolean
  activeActivity?: '' | 'whiteboard' | 'notes' | 'watch'
  annotating?: boolean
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
  toggleShareAudio: []
  setOverlayMode: [mode: OverlayMode]
  secondCamera: []
  dualMonitor: []
  annotate: []
  activity: [kind: '' | 'whiteboard' | 'notes' | 'watch']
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
    }, 300)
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
            inline
            :camera-on="video"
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
          <div v-else-if="renderedTray === 'share'" key="share" class="dock-more-menu dock-share-menu">
            <div class="dock-more-grid">
              <button
                v-if="sharing"
                type="button"
                :aria-pressed="presenting"
                @click="run(() => $emit('share'))"
              >
                <Icon :icon="presenting ? ScreenShareOff : ScreenShare" /><span>{{
                  presenting ? 'Stop sharing' : 'Share screen'
                }}</span>
              </button>
              <button v-if="hasSecondCamera" type="button" @click="run(() => $emit('secondCamera'))">
                <Icon :icon="Camera" /><span>Extra camera</span>
              </button>
              <button
                v-if="anyScreenActive"
                type="button"
                :aria-pressed="annotating"
                @click="run(() => $emit('annotate'))"
              >
                <Icon :icon="PenTool" /><span>{{ annotating ? 'Stop drawing' : 'Annotate' }}</span>
              </button>
              <button
                type="button"
                :aria-pressed="activeActivity === 'whiteboard'"
                @click="
                  run(() => $emit('activity', activeActivity === 'whiteboard' ? '' : 'whiteboard'))
                "
              >
                <Icon :icon="PenTool" /><span>Whiteboard</span>
              </button>
              <button
                type="button"
                :aria-pressed="activeActivity === 'notes'"
                @click="run(() => $emit('activity', activeActivity === 'notes' ? '' : 'notes'))"
              >
                <Icon :icon="FileText" /><span>Shared notes</span>
              </button>
              <button
                type="button"
                :aria-pressed="activeActivity === 'watch'"
                @click="run(() => $emit('activity', activeActivity === 'watch' ? '' : 'watch'))"
              >
                <Icon :icon="Play" /><span>Watch together</span>
              </button>
            </div>
            <div v-if="sharing" class="dock-share-opts">
              <button
                type="button"
                class="share-chip"
                :aria-pressed="shareAudio"
                @click="$emit('toggleShareAudio')"
              >
                <Icon :icon="shareAudio ? Volume2 : VolumeX" /><span>Tab/system audio</span>
              </button>
              <div
                v-if="presenting"
                class="share-overlay-seg"
                role="radiogroup"
                aria-label="Presenter overlay"
              >
                <button
                  v-for="mode in ['off', 'corner', 'circle'] as const"
                  :key="mode"
                  type="button"
                  role="radio"
                  :aria-checked="overlayMode === mode"
                  @click="$emit('setOverlayMode', mode)"
                >
                  {{ mode === 'off' ? 'No overlay' : mode === 'corner' ? 'Corner cam' : 'Bubble cam' }}
                </button>
              </div>
            </div>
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
              <button
                type="button"
                title="Open call feeds on an extra display"
                @click="run(() => $emit('dualMonitor'))"
              >
                <Icon :icon="Monitor" /><span>Extra display</span>
              </button>
              <button
                type="button"
                title="Backgrounds and effects"
                @click="run(() => $emit('background'))"
              >
                <Icon :icon="Sparkles" /><span>Backgrounds</span>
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
          :aria-label="
            k === 'audio' ? (audio ? 'Mute' : 'Unmute') : video ? 'Stop video' : 'Start video'
          "
          :title="k === 'audio' ? (audio ? 'Mute' : 'Unmute') : video ? 'Stop video' : 'Start video'"
          @click="k === 'audio' ? $emit('audio') : $emit('video')"
        >
          <MicIcon v-if="k === 'audio'" :muted="!audio" /><CamIcon v-else :off="!video" />
        </button>
      </div>
      <button
        type="button"
        :aria-expanded="tray === 'share'"
        :aria-pressed="presenting || !!activeActivity"
        :aria-label="presenting ? 'Sharing & activities' : 'Share & activities'"
        :title="presenting ? 'Sharing & activities' : 'Share & activities'"
        @click="toggle('share')"
      >
        <Icon :icon="presenting ? ScreenShareOff : ScreenShare" />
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
