<script setup lang="ts" vapor>
import { onMounted, onBeforeUnmount, ref } from 'vue'
import {
  ChevronUp,
  Video,
  VideoOff,
  Smile,
  Hand,
  EllipsisVertical,
  Phone,
  ScreenShare,
  ScreenShareOff,
  Captions,
  UserRoundPlus,
  Sparkles,
  Settings,
  CircleDot,
} from 'lucide'
import type { useDevices } from './devices'
import Icon from './Icon.vue'
import MicIcon from './MicIcon.vue'
import ReactionBar from './ReactionBar.vue'
import DeviceBar from './DeviceBar.vue'
type Tray = 'audio' | 'video' | 'reactions' | 'captions' | ''
defineProps<{
  devices: ReturnType<typeof useDevices>
  audio: boolean
  video: boolean
  hand: boolean
  presenting: boolean
  sharing: boolean
  emojis: string[]
  manual: boolean
  reply: boolean
  recording: boolean
  captions: boolean
  optionsOpen?: boolean
}>()
const emit = defineEmits<{
  audio: []
  video: []
  invite: []
  end: []
  more: []
  raise: []
  share: []
  react: [value: string]
  background: []
  speaker: [value: string]
  test: []
  settings: [tab: string]
  caption: []
  language: []
}>()
const tray = ref<Tray>('')
const root = ref<HTMLElement>()
function toggle(t: Tray) {
  tray.value = tray.value === t ? '' : t
}
function outside(e: Event) {
  if (e.target instanceof Node && !root.value?.contains(e.target)) tray.value = ''
}
function escape(e: KeyboardEvent) {
  if (e.key === 'Escape') tray.value = ''
}
onMounted(() => {
  document.addEventListener('pointerdown', outside)
  document.addEventListener('keydown', escape)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('keydown', escape)
})
function action(key: 'background' | 'caption' | 'language' | 'more') {
  tray.value = ''
  if (key === 'background') emit('background')
  if (key === 'caption') emit('caption')
  if (key === 'language') emit('language')
  if (key === 'more') emit('more')
}
function openDeviceSettings() {
  emit('settings', tray.value === 'video' ? 'Video' : 'Audio')
  tray.value = ''
}
</script>
<template>
  <div ref="root" class="call-dock">
    <Transition name="menu">
      <div class="dock-tray" v-if="tray" :key="tray">
        <DeviceBar
          v-if="tray === 'audio' || tray === 'video'"
          :view="tray"
          :devices="devices"
          @test="$emit('test')"
          @background="action('background')"
          @speaker="$emit('speaker', $event)"
          @settings="openDeviceSettings"
        />
        <ReactionBar
          v-else-if="tray === 'reactions'"
          :emojis="emojis"
          @choose="$emit('react', $event)"
        />
        <div v-else class="caption-tray">
          <button type="button" @click="action('caption')">
            <Icon :icon="Captions" />{{ captions ? 'Turn off captions' : 'Turn on captions' }}
          </button>
          <button type="button" @click="action('language')">
            <Icon :icon="Settings" />Caption settings
          </button>
        </div>
      </div>
    </Transition>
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
          <MicIcon v-if="k === 'audio'" :muted="!audio" /><Icon
            v-else
            :icon="video ? Video : VideoOff"
          />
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
        :aria-expanded="!!optionsOpen"
        aria-haspopup="menu"
        @click="action('more')"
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
