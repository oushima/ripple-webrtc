<script setup lang="ts" vapor>
import { computed, ref, watchEffect, watch, onBeforeUnmount } from 'vue'
import { PictureInPicture2, Shrink, Pencil, MicOff, Volume2, VolumeX, X, Pin, PinOff } from 'lucide'
import Aura from './Aura.vue'
import { hue } from './aura'
import Icon from './Icon.vue'
import SelfViewHandle from './SelfView.vue'
import type { SelfView } from './layout'
import { appleMobile } from './effects'
import { usePicture } from './picture'
import type { Presence } from './call'
const props = defineProps<{
  shade: number
  black: boolean
  user: Presence
  stream?: MediaStream
  local?: boolean
  inset?: SelfView
  mirror?: boolean
  viewer?: HTMLCanvasElement
  mirrorOut?: boolean
  status?: string
  weak?: boolean
  cell?: Record<string, string>
  featured?: boolean
  pinned?: boolean
  pinnable?: boolean
  speaking?: boolean
  member?: string
  testCall?: boolean
  photo?: string
  silenced?: boolean
  fill?: boolean
  swapping?: boolean
  lens?: string
  displayName?: string
  role?: string
  sink?: string
}>()
const emit = defineEmits<{
  rename: []
  remove: []
  pin: []
  mute: []
  retry: []
  swapped: []
  routeError: []
  playbackBlocked: [blocked: boolean]
  dock: [right: boolean, bottom: boolean, large: boolean]
}>()
const player = ref<HTMLVideoElement>()
const sound = ref<HTMLAudioElement>()
const surface = ref<HTMLCanvasElement>()
// KEEP: iOS Safari showed a blank native layer despite advancing decoded
// frames. The simulator preview test checks actual portrait and landscape pixels.
// KEEP: test calls have a second, independent decoder. Safari can show
// its native layer as a blank tile even with live frames (focus.spec.ts).
const projectPreview = (props.local || props.testCall) && appleMobile
watchEffect(
  (cleanup) => {
    // KEEP: route one decoded player to the visible surface. Opening
    // Background used to attach a second video (phone-video.spec.ts).
    const canvas = props.viewer ?? surface.value,
      video = player.value
    if (!canvas || !video || !playing.value || !props.stream) return
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return
    let frame = 0,
      last = -1,
      visible = true,
      cancelled = false
    const paint = () => {
      if (
        cancelled ||
        !visible ||
        document.hidden ||
        video.readyState < 2 ||
        !video.videoWidth ||
        !video.videoHeight ||
        video.currentTime === last
      )
        return
      const factor = Math.min(1, 768 / Math.max(video.videoWidth, video.videoHeight))
      const w = Math.round(video.videoWidth * factor),
        h = Math.round(video.videoHeight * factor)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      ctx.drawImage(video, 0, 0, w, h)
      last = video.currentTime
    }
    const next = () => {
      if (cancelled) return
      paint()
      if (video.requestVideoFrameCallback) frame = video.requestVideoFrameCallback(next)
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) paint()
    })
    observer.observe(canvas)
    video.addEventListener('timeupdate', paint)
    next()
    cleanup(() => {
      cancelled = true
      observer.disconnect()
      if (frame) video.cancelVideoFrameCallback(frame)
      video.removeEventListener('timeupdate', paint)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    })
  },
  { flush: 'post' },
)
// KEEP: never play into the default speaker while a saved headset is
// still being selected (audio-routes.spec.ts).
const routingPending = ref(false)
watchEffect(
  () => {
    if (sound.value)
      sound.value.muted = routingPending.value || !!props.silenced || props.user.audio !== 'on'
  },
  { flush: 'sync' },
)
let routing = Promise.resolve()
watch(
  [sound, () => props.sink],
  ([el, next], _, cleanup) => {
    if (!el) return
    const id = next || ''
    let stale = false
    cleanup(() => {
      stale = true
    })
    if (!el.setSinkId) {
      routingPending.value = false
      return
    }
    if (!routingPending.value && el.sinkId === id) return
    routingPending.value = true
    routing = routing.then(async () => {
      if (stale) return
      try {
        if (el.sinkId !== id) await el.setSinkId(id)
        if (!stale) routingPending.value = false
      } catch {
        if (!stale) emit('routeError')
      }
    })
  },
  { flush: 'sync' },
)
const still = ref<HTMLCanvasElement>()
const held = ref(false)
const heldMirror = ref(false)
let resetStill = 0,
  waiting = 0,
  prior: MediaStream | undefined
function releaseStill() {
  held.value = false
  prior = undefined
  clearTimeout(waiting)
  clearTimeout(resetStill)
  const c = still.value
  if (!c) return
  const clear = () => {
    c.width = 1
    c.height = 1
  }
  if (!props.stream || matchMedia('(prefers-reduced-motion: reduce)').matches) clear()
  else resetStill = window.setTimeout(clear, 230)
}
watch(
  () => props.swapping,
  (swap) => {
    if (!swap) {
      releaseStill()
      return
    }
    clearTimeout(resetStill)
    const video = player.value,
      c = still.value
    prior = props.stream
    if (video && c && video.readyState >= 2 && video.videoWidth) {
      const ratio = Math.min(1, 768 / Math.max(video.videoWidth, video.videoHeight))
      c.width = Math.round(video.videoWidth * ratio)
      c.height = Math.round(video.videoHeight * ratio)
      heldMirror.value = !!props.mirror
      c.getContext('2d')?.drawImage(video, 0, 0, c.width, c.height)
      held.value = true
    }
    waiting = window.setTimeout(() => {
      if (props.swapping) {
        emit('swapped')
        blockedVideo.value = true
      }
    }, 6500)
  },
  { flush: 'sync' },
)
onBeforeUnmount(() => {
  clearTimeout(waiting)
  clearTimeout(resetStill)
})
function ready() {
  const el = player.value
  if (!el?.srcObject || el.paused || !el.videoWidth || el.readyState < 2) return
  if (props.swapping && (el.srcObject === prior || el.srcObject !== props.stream)) return
  blockedVideo.value = false
  playing.value = true
  if (props.swapping) emit('swapped')
}
const blockedAudio = ref(false)
const blockedVideo = ref(false)
watch(blockedVideo, (value) => {
  if (props.local) emit('playbackBlocked', value)
})
const tap = computed(() => blockedVideo.value || (blockedAudio.value && props.user.audio === 'on'))
const playing = ref(false)
const videoOn = computed(
  () => held.value || ((props.user.video === 'on' || props.user.video === 'paused') && playing.value),
)
const {
  available: canPopOut,
  active: poppedOut,
  pending: changingWindow,
  error: windowError,
  toggle: toggleWindow,
} = usePicture(player, () => !props.local && videoOn.value)
const label = computed(() => (props.local ? 'You' : props.user.name || 'Guest'))
const initials = computed(() =>
  (props.local ? props.displayName || '' : props.user.name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => Array.from(s)[0] ?? '')
    .join('')
    .toUpperCase(),
)
const statusText = computed(() => {
  if (windowError.value) return windowError.value
  if (props.status) return props.status
  if (props.user.video === 'on' && !playing.value && !blockedVideo.value && !props.swapping)
    return 'Starting camera'
  if (props.weak) return props.testCall ? 'Reduced quality' : 'Poor connection'
  if (props.user.hidden && !props.local) return 'In another app'
  const labels: string[] = []
  for (const kind of ['video', 'audio'] as const) {
    if (kind === 'video' && props.swapping) continue
    const device = kind === 'video' ? 'Camera' : 'Mic'
    switch (props.user[kind]) {
      case 'paused':
        labels.push(device + ' paused')
        break
      case 'blocked':
        labels.push(device + ' blocked')
        break
      case 'unavailable':
        labels.push(device + ' unavailable')
        break
      case 'starting':
        labels.push('Starting ' + device.toLowerCase())
        break
    }
  }
  return labels.join(', ')
})
// KEEP: a silent negotiated video slot can hold the play promise open in
// audio-only calls. Independent outputs let a tap resume audio immediately.
// Guarded by the blocked-playback test, including late video.
function bind(kind: 'audio' | 'video') {
  const output = kind === 'video' ? player : sound
  const blocked = kind === 'video' ? blockedVideo : blockedAudio
  async function play() {
    const el = output.value
    const stream = el?.srcObject
    if (!el || !(stream instanceof MediaStream) || !stream.active) return
    try {
      await el.play()
      if (el.srcObject === stream) {
        blocked.value = false
        if (kind === 'video') ready()
      }
    } catch (e) {
      if (el.srcObject === stream && ((e as Error).name !== 'AbortError' || el.paused))
        blocked.value = true
    }
  }
  // KEEP: watch the media identity, not the entire presence object. Updating
  // a name or microphone used to pause the live camera on every change.
  // KEEP: transient capture pauses and a sender's muted audio must not
  // detach and recreate the remote player (audio-routes.spec.ts).
  let heard: MediaStream | undefined
  const enabled = computed(() => {
    const state = props.user[kind]
    return (
      state === 'on' || state === 'paused' || (kind === 'audio' && !!heard && heard === props.stream)
    )
  })
  watch(
    [output, () => props.stream, enabled],
    ([el, stream, on], _, cleanup) => {
      if (!el) return
      let timer = 0,
        frame = 0
      blocked.value = false
      if (kind === 'video') {
        playing.value = false
        el.muted = true
        el.defaultMuted = true
        el.autoplay = true
        ;(el as HTMLVideoElement).playsInline = true
      }
      if (!stream || !on) return
      function attach() {
        if (!el || !stream) return
        const tracks = kind === 'audio' ? stream.getAudioTracks() : stream.getVideoTracks()
        if (!tracks.length) return
        if (el.srcObject instanceof MediaStream && el.srcObject.getTracks()[0] === tracks[0]) return
        // KEEP: iOS can deliver a muted track before playback. Attach it
        // immediately and accept a decoded frame without waiting on playing.
        if (kind === 'audio') heard = stream
        el.srcObject = kind === 'video' && props.local ? stream : new MediaStream(tracks)
        if (kind === 'video') {
          const video = el as HTMLVideoElement
          if (frame) video.cancelVideoFrameCallback(frame)
          if (video.requestVideoFrameCallback) frame = video.requestVideoFrameCallback(ready)
          clearTimeout(timer)
          timer = window.setTimeout(() => {
            if (!playing.value) {
              ready()
              if (!playing.value) blocked.value = true
            }
          }, 3500)
        }
        void play()
      }
      function resumeInterrupted() {
        if (
          !document.hidden &&
          el?.paused &&
          el.srcObject &&
          !blocked.value &&
          props.user[kind] === 'on'
        )
          void play()
      }
      const stopWatching = watch(
        () => props.user[kind],
        (state, old) => {
          if (state === 'on' && old !== 'on') resumeInterrupted()
        },
      )
      attach()
      el.addEventListener('pause', resumeInterrupted)
      document.addEventListener('visibilitychange', resumeInterrupted)
      stream.addEventListener('addtrack', attach)
      cleanup(() => {
        clearTimeout(timer)
        if (frame) (el as HTMLVideoElement).cancelVideoFrameCallback(frame)
        stream.removeEventListener('addtrack', attach)
        stopWatching()
        el.removeEventListener('pause', resumeInterrupted)
        document.removeEventListener('visibilitychange', resumeInterrupted)
        heard = undefined
        el.pause()
        el.srcObject = null
      })
    },
    { flush: 'post', immediate: true },
  )
  return play
}
const playVideo = bind('video')
const playAudio = bind('audio')
function resume() {
  if (blockedAudio.value) void playAudio()
  if (blockedVideo.value) {
    if (props.local) emit('retry')
    else void playVideo()
  }
}
</script>
<template>
  <div
    class="tile"
    @selectstart.prevent
    @dragstart.prevent
    :class="{
      local,
      live: videoOn,
      featured,
      speaking,
      pinned,
      swapping,
      inspecting: !!viewer,
      floating: !!inset,
      expanded: inset?.large,
      anchored: cell?.position === 'sticky',
    }"
    :style="{ ...cell, ...inset?.style, '--hue': hue(shade) }"
    :data-shade="shade"
    :data-member="member"
  >
    <Aura :slot-index="shade" :paused="videoOn || black" />
    <div class="grain" aria-hidden="true"></div>
    <video
      ref="player"
      :data-mirror-out="(local ? mirrorOut : mirror) || undefined"
      :class="{ mirror, fill }"
      @loadeddata="ready"
      @canplay="ready"
      autoplay
      muted
      playsinline
      @playing="ready"
      :aria-label="label"
    ></video>
    <canvas
      v-if="projectPreview"
      ref="surface"
      class="ios-preview"
      :class="{ mirror, fill }"
      aria-hidden="true"
    ></canvas>
    <canvas
      v-if="local"
      ref="still"
      class="held"
      :class="{ show: held, mirror: heldMirror, fill }"
      aria-hidden="true"
    ></canvas>
    <audio v-if="!local && !testCall" ref="sound"></audio>
    <div class="avatar" aria-hidden="true">
      <Transition name="pop" mode="out-in">
        <img v-if="photo" :key="photo" :src="photo" alt="" decoding="async" />
        <strong v-else-if="initials" :key="initials">{{ initials }}</strong>
        <svg v-else viewBox="0 0 100 100" fill="currentColor">
          <circle cx="50" cy="36" r="17" />
          <path d="M17 86C17 51 83 51 83 86A49 49 0 0 1 17 86Z" />
        </svg>
      </Transition>
    </div>
    <SelfViewHandle v-if="inset && !tap" :view="inset" @dock="(r, b, l) => emit('dock', r, b, l)" />
    <Transition name="pop">
      <button
        v-if="canPopOut"
        type="button"
        class="window-button round"
        :aria-pressed="poppedOut"
        :disabled="changingWindow"
        :aria-label="(poppedOut ? 'Close Picture in Picture for ' : 'Picture in Picture for ') + label"
        :title="poppedOut ? 'Close Picture in Picture' : 'Picture in Picture'"
        @click="toggleWindow"
      >
        <Icon :icon="poppedOut ? Shrink : PictureInPicture2" />
      </button>
    </Transition>
    <Transition name="pop">
      <button
        v-if="pinnable && !inset"
        type="button"
        class="pin round"
        :aria-label="(pinned ? 'Unpin ' : 'Pin ') + label"
        :title="pinned ? 'Unpin' : 'Pin'"
        @click="$emit('pin')"
      >
        <Icon :icon="pinned ? PinOff : Pin" />
      </button>
    </Transition>
    <button
      v-if="local"
      class="tag self-label"
      type="button"
      aria-label="Edit display name"
      @click="emit('rename')"
    >
      <span>{{ lens || displayName || 'You' }}</span><small v-if="role">{{ role }}</small
      ><Icon :icon="Pencil" />
    </button>
    <div v-else-if="testCall" class="tag">
      <span>Test call</span
      ><i v-if="speaking" class="voice" aria-label="Speaking"><b></b><b></b><b></b></i>
    </div>
    <button
      v-else
      type="button"
      class="tag"
      :aria-pressed="silenced"
      :aria-label="(silenced ? 'Unmute ' : 'Mute ') + label + ' for me'"
      @click="$emit('mute')"
    >
      <Transition name="pop"
        ><Icon v-if="silenced" :icon="VolumeX" /><Icon v-else-if="user.audio !== 'on'" :icon="MicOff"
      /></Transition>
      <span>{{ label }}</span>
      <small v-if="user.role">{{ user.role }}</small>
      <Transition name="pop"
        ><i v-if="speaking && !silenced" class="voice" aria-label="Speaking"><b></b><b></b><b></b></i
      ></Transition>
    </button>
    <Transition name="pop" mode="out-in">
      <div v-if="statusText" :key="statusText" class="status" role="status">
        {{ statusText }}
        <button
          v-if="status === 'Connection lost'"
          class="round"
          :aria-label="'Remove disconnected participant ' + label"
          @click="$emit('remove')"
        >
          <Icon :icon="X" />
        </button>
      </div>
    </Transition>
    <Transition name="pop"
      ><button v-if="tap" class="tap pill" @click="resume">
        <Icon :icon="Volume2" /><span>{{ local && blockedVideo ? 'Retry camera' : 'Play media' }}</span>
      </button></Transition
    >
  </div>
</template>
