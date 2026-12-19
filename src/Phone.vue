<script setup lang="ts" vapor>
import { computed, ref, onUnmounted, watch } from 'vue'
import {
  Phone,
  PhoneOff,
  Bell,
  BellOff,
  Volume2,
  Ellipsis,
  Link2,
  SwitchCamera,
  MessageCircle,
} from 'lucide'
import Icon from './Icon.vue'
import MicIcon from './MicIcon.vue'
import CamIcon from './CamIcon.vue'
import Aura from './Aura.vue'
const props = defineProps<{
  stage: 'incoming' | 'answering' | 'ringing' | 'connected' | 'connecting'
  peer: string
  label: string
  video: boolean
  blocked: boolean
  audio: boolean
  lens: string
  facing?: 'user' | 'environment'
  flip: string
  switching: boolean
  warning: string
  recording: boolean
  unread?: number
  ringAction: string
  ringingAudio?: boolean
  test?: boolean
  photo?: string
  bands?: { bass: number; mid: number; high: number; beat: number }
}>()
const emit = defineEmits<{
  answer: []
  ring: []
  end: []
  video: []
  audio: []
  options: []
  route: [button: HTMLElement]
  flip: []
  chooseLens: [lens: 'user' | 'environment']
  retry: []
  invite: []
  chat: []
}>()
const live = computed(() => props.stage === 'connected' || props.stage === 'connecting')
const isBackLens = computed(() => props.facing === 'environment')
const showLensPicker = computed(
  () =>
    !live.value &&
    !(props.video && props.blocked) &&
    (!desktop.value || props.flip === 'Front' || props.flip === 'Back'),
)
const avatarInitials = computed(() => {
  const raw = (props.label || '').trim()
  if (!raw || /^\d+$/.test(raw)) return ''
  const parts = raw.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  return Array.from(raw).slice(0, 2).join('').toUpperCase()
})
const desktopQuery =
  typeof window !== 'undefined'
    ? window.matchMedia(
        '(min-width: 801px) and (min-height: 521px) and (hover: hover) and (pointer: fine)',
      )
    : null
const desktop = ref(desktopQuery?.matches ?? false)
function syncDesktop(e: MediaQueryListEvent) {
  desktop.value = e.matches
}
desktopQuery?.addEventListener('change', syncDesktop)
const time = ref(0)
const clock = computed(
  () =>
    String(Math.floor(time.value / 60)).padStart(2, '0') +
    ':' +
    String(time.value % 60).padStart(2, '0'),
)
let timer = 0,
  base = 0
watch(
  () => props.stage,
  (state) => {
    if (state === 'connected' && !timer) {
      base = Date.now()
      timer = window.setInterval(() => {
        if (!document.hidden) time.value = Math.floor((Date.now() - base) / 1000)
      }, 1000)
    }
  },
  { immediate: true },
)
onUnmounted(() => {
  clearInterval(timer)
  desktopQuery?.removeEventListener('change', syncDesktop)
})
const slider = ref<HTMLButtonElement>()
const offset = ref(0),
  limit = ref(1),
  dragging = ref(false)
let start = 0,
  dragged = false
function retire(el: Element) {
  if (el instanceof HTMLElement) {
    el.inert = true
    el.setAttribute('aria-hidden', 'true')
  }
}
function down(e: PointerEvent) {
  if (!slider.value || !e.isPrimary || e.button !== 0) return
  start = e.clientX
  dragged = false
  // KEEP: the two cap centers are one track height short of its width.
  // Subtracting 64 pushed the thumb into the far edge (dial.spec.ts).
  limit.value = Math.max(1, slider.value.clientWidth - slider.value.clientHeight)
  dragging.value = true
  slider.value.setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!dragging.value || !e.isPrimary) return
  if (Math.abs(e.clientX - start) > 5) dragged = true
  offset.value = Math.max(0, Math.min(limit.value, e.clientX - start))
}
function up(e: PointerEvent) {
  if (!dragging.value || !e.isPrimary) return
  move(e)
  dragging.value = false
  if (e.type === 'pointerup' && offset.value > limit.value * 0.76) {
    dragged = true
    emit('answer')
  }
  offset.value = 0
}
function click(e: MouseEvent) {
  if (!dragged || e.detail === 0) emit('answer')
  dragged = false
}
</script>
<template>
  <section
    class="phone-screen"
    :class="{ connected: live, desktop, 'has-video': video }"
    aria-label="Phone call"
  >
    <div
      class="phone-wash"
      :class="{ 'ring-beat': ringingAudio && (stage === 'incoming' || stage === 'ringing') }"
      :style="
        ringingAudio && bands
          ? {
              '--bass': bands.bass.toFixed(3),
              '--mid': bands.mid.toFixed(3),
              '--high': bands.high.toFixed(3),
              '--beat': bands.beat.toFixed(3),
            }
          : undefined
      "
    >
      <Aura
        :slot-index="0"
        :paused="video"
        dark
        :bands="ringingAudio && (stage === 'incoming' || stage === 'ringing') ? bands : undefined"
      />
      <span class="phone-beat-aura" aria-hidden="true">
        <i></i><i></i><i></i><span class="phone-beat-wave"></span>
      </span>
    </div>
    <div class="identity">
      <div role="status" :key="stage + (test ? '-test' : '')" class="phone-state">
        {{
          stage === 'connected'
            ? clock
            : stage === 'incoming'
              ? test
                ? 'Test call'
                : 'Incoming call'
              : stage === 'answering'
                ? 'Answering'
                : stage === 'ringing'
                  ? 'Calling'
                  : 'Connecting'
        }}
      </div>
      <h1 dir="auto" :key="label || peer">{{ label || peer || 'Guest' }}</h1>
      <span v-if="label && peer && label !== peer" class="phone-address">{{ peer }}</span>
      <span class="phone-camera" :key="video ? lens : stage === 'connected' ? 'off-live' : 'off'">{{
        blocked && video
          ? 'Preview unavailable'
          : video
            ? lens === 'Front' || lens === 'Back'
              ? lens + ' camera'
              : lens
            : stage === 'connected'
              ? 'Your camera isn’t visible to others'
              : 'Your camera won’t be visible to others when you connect'
      }}</span>
      <div
        v-if="showLensPicker"
        class="phone-lens-switch"
        :class="{ back: isBackLens }"
        role="group"
        aria-label="Camera lens"
      >
        <span class="phone-lens-thumb" aria-hidden="true"></span>
        <button
          type="button"
          :class="{ active: !isBackLens }"
          :aria-pressed="!isBackLens"
          :aria-label="!isBackLens ? 'Front camera' : 'Switch camera to Front'"
          :disabled="switching"
          @click="emit('chooseLens', 'user')"
        >
          Front
        </button>
        <button
          type="button"
          :class="{ active: isBackLens }"
          :aria-pressed="isBackLens"
          :aria-label="isBackLens ? 'Back camera' : 'Switch camera to Back'"
          :disabled="switching"
          @click="emit('chooseLens', 'environment')"
        >
          Back
        </button>
      </div>
      <Transition name="pop"
        ><p v-if="warning" :key="warning" role="status" class="phone-warning">
          {{ warning }}
        </p></Transition
      >
      <slot />
    </div>
    <div v-if="!video" class="phone-avatar" aria-hidden="true">
      <img v-if="photo" :src="photo" alt="" />
      <span v-else-if="avatarInitials" class="phone-avatar-initials">{{ avatarInitials }}</span>
      <svg v-else class="phone-avatar-fallback" viewBox="0 0 100 100" fill="currentColor">
        <circle cx="50" cy="36" r="17" />
        <path d="M17 86C17 51 83 51 83 86A49 49 0 0 1 17 86Z" />
      </svg>
    </div>
    <Transition name="swap" @before-leave="retire">
      <div class="phone-buttons" :key="live ? 'active' : 'ring'">
        <button v-if="video && blocked" type="button" class="phone-flip" @click="emit('retry')">
          Retry camera
        </button>
        <button
          v-else-if="!live && video && flip && !showLensPicker"
          type="button"
          class="phone-flip"
          :aria-label="'Switch camera to ' + flip"
          :disabled="switching"
          @click="emit('flip')"
        >
          <Icon :icon="SwitchCamera" />{{ flip }}
        </button>
        <div class="phone-actions">
          <button
            type="button"
            aria-label="Audio devices"
            aria-haspopup="dialog"
            @click="emit('route', $event.currentTarget as HTMLElement)"
          >
            <i><Icon :icon="Volume2" /></i>Audio
          </button>
          <button
            type="button"
            :class="{ off: !video }"
            :aria-label="video ? 'Stop video' : 'Start video'"
            :aria-pressed="video"
            @click="emit('video')"
          >
            <i><CamIcon :off="!video" /></i>Camera
          </button>
          <button
            type="button"
            :class="{ off: !audio }"
            :aria-label="audio ? 'Mute' : 'Unmute'"
            :aria-pressed="!audio"
            @click="emit('audio')"
          >
            <i><MicIcon :muted="!audio" /></i
            ><span class="changed" :key="String(audio)">{{ audio ? 'Mute' : 'Unmute' }}</span>
          </button>
          <template v-if="live">
            <button type="button" aria-label="Call options" @click="emit('options')">
              <i><Icon :icon="Ellipsis" /></i>{{ recording ? 'Recording' : 'More' }}
            </button>
            <button type="button" aria-label="End call" class="reject" @click="emit('end')">
              <i><Icon :icon="PhoneOff" /></i>End
            </button>
            <button type="button" aria-label="Share link" @click="emit('invite')">
              <i><Icon :icon="Link2" /></i>Share link
            </button>
          </template>
        </div>
        <button v-if="live" type="button" class="phone-chat" @click="emit('chat')">
          <Icon :icon="MessageCircle" /> Chat<Transition name="pop"
            ><span class="unread" v-if="unread">{{ Math.min(99, unread) }}</span></Transition
          >
        </button>
        <template v-else-if="desktop && stage === 'incoming'">
          <div class="ring-primary">
            <button type="button" class="decline-phone" @click="emit('end')">
              <Icon :icon="PhoneOff" />Decline
            </button>
            <button type="button" class="answer-phone" @click="emit('answer')">
              <Icon :icon="Phone" />Answer
            </button>
          </div>
          <button v-if="ringAction" type="button" class="quiet-ring" @click="emit('ring')">
            <Icon :icon="ringAction === 'Silence' ? BellOff : Bell" /><span :key="ringAction">{{
              ringAction
            }}</span>
          </button>
        </template>
        <template v-else>
          <button
            v-if="stage === 'incoming'"
            type="button"
            aria-label="Answer"
            class="answer-slider"
            :class="{ dragging }"
            ref="slider"
            @pointerdown="down"
            @pointermove="move"
            @pointerup="up"
            @pointercancel="up"
            @click="click"
          >
            <i :style="{ transform: 'translateX(' + offset + 'px)' }"
              ><svg
                class="icon answer-handset"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path
                  d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2Z"
                /></svg
            ></i>
            <span :style="{ opacity: 1 - offset / limit }">slide to answer</span>
          </button>
          <div class="ring-actions">
            <button v-if="ringAction" type="button" class="quiet-ring" @click="emit('ring')">
              <Icon :icon="ringAction === 'Silence' ? BellOff : Bell" /><span :key="ringAction">{{
                ringAction
              }}</span>
            </button>
            <button type="button" class="decline-phone" @click="emit('end')">
              <Icon :icon="PhoneOff" />{{ stage === 'incoming' ? 'Decline' : 'Cancel' }}
            </button>
          </div>
        </template>
      </div>
    </Transition>
  </section>
</template>
