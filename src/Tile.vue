<script lang="ts">
let sharedVoiceCtx: AudioContext | undefined
let voiceUsers = 0
function acquireVoiceContext() {
  if (typeof AudioContext === 'undefined') return undefined
  sharedVoiceCtx ??= new AudioContext()
  voiceUsers++
  if (sharedVoiceCtx.state === 'suspended') void sharedVoiceCtx.resume().catch(() => {})
  return sharedVoiceCtx
}
function releaseVoiceContext() {
  if (--voiceUsers <= 0) {
    voiceUsers = 0
    void sharedVoiceCtx?.close().catch(() => {})
    sharedVoiceCtx = undefined
  }
}
</script>
<script setup lang="ts" vapor>
import { computed, reactive, ref, watchEffect, watch, onBeforeUnmount } from 'vue'
import {
  PictureInPicture2,
  Shrink,
  Pencil,
  MicOff,
  Volume2,
  VolumeX,
  X,
  Pin,
  PinOff,
  Camera,
  ImagePlus,
  Trash2,
  Hand,
  SwitchCamera,
  Sparkles,
  Maximize2,
  Minimize2,
} from 'lucide'
import Aura from './Aura.vue'
import { hue, type AuraBands } from './aura'
import Icon from './Icon.vue'
import Popover from './Popover.vue'
import SelfViewHandle from './SelfView.vue'
import type { SelfView } from './layout'
import { appleMobile } from './effects'
const nativePhotoPicker = appleMobile || /Android/i.test(navigator.userAgent)
import { usePicture } from './picture'
import { reducedMotion } from './motion'
import type { Presence, Reaction } from './call'
const props = defineProps<{
  shade: number
  black: boolean
  user: Presence
  stream?: MediaStream
  audioTrack?: MediaStreamTrack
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
  editablePhoto?: boolean
  hideStatus?: boolean
  flipLabel?: string
  showEffects?: boolean
  effectsActive?: boolean
  reactions?: Reaction[]
  reactionMotion?: boolean
  autoPip?: boolean
}>()
const emit = defineEmits<{
  rename: []
  lower: []
  takePhoto: []
  choosePhoto: []
  removePhoto: []
  remove: []
  pin: []
  mute: []
  retry: []
  swapped: []
  flip: []
  effects: []
  routeError: []
  needVideo: []
  playbackBlocked: [blocked: boolean]
  statusChange: [value: { audio: string; video: string; text: string }]
  dock: [
    right: boolean,
    bottom: boolean,
    large: boolean,
    tucked?: boolean,
    freeX?: number | null,
    freeY?: number | null,
  ]
}>()
const tileEl = ref<HTMLElement>()
const tileFullscreen = ref(false)
const canTileFullscreen =
  typeof document !== 'undefined' && typeof document.documentElement.requestFullscreen === 'function'
function syncTileFullscreen() {
  tileFullscreen.value = !!tileEl.value && document.fullscreenElement === tileEl.value
}
async function toggleTileFullscreen() {
  if (!tileEl.value) return
  try {
    if (document.fullscreenElement === tileEl.value) await document.exitFullscreen()
    else await tileEl.value.requestFullscreen()
  } catch {
    /* Fullscreen rejected by browser policy */
  }
}
if (typeof document !== 'undefined') {
  document.addEventListener('fullscreenchange', syncTileFullscreen)
  onBeforeUnmount(() => document.removeEventListener('fullscreenchange', syncTileFullscreen))
}
const player = ref<HTMLVideoElement>()
const sound = ref<HTMLAudioElement>()
const surface = ref<HTMLCanvasElement>()
const voiceBands = reactive<AuraBands>({ bass: 0, mid: 0, high: 0, beat: 0 })
const voiceActive = ref(false)
// KEEP: iOS Safari can show a blank black native video layer inside isolated
// rounded tiles despite advancing decoded frames (local, test, and remote).
const projectPreview = appleMobile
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
      lastW = 0,
      lastH = 0,
      visible = true,
      cancelled = false
    const maxEdge = props.local ? 768 : 1280
    const paint = (fromFrame = false) => {
      if (
        cancelled ||
        !visible ||
        document.hidden ||
        video.readyState < 2 ||
        !video.videoWidth ||
        !video.videoHeight
      )
        return
      const factor = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight))
      const w = Math.round(video.videoWidth * factor),
        h = Math.round(video.videoHeight * factor)
      const resized = canvas.width !== w || canvas.height !== h
      if (!fromFrame && !resized && video.currentTime === last && lastW === w && lastH === h) return
      if (resized) {
        canvas.width = w
        canvas.height = h
      }
      ctx.drawImage(video, 0, 0, w, h)
      canvas.classList.add('ready')
      last = video.currentTime
      lastW = w
      lastH = h
    }
    const next = () => {
      frame = 0
      if (cancelled) return
      paint(true)
      if (!document.hidden && video.requestVideoFrameCallback)
        frame = video.requestVideoFrameCallback(next)
    }
    const kick = () => {
      if (cancelled || document.hidden) return
      last = -1
      if (frame && video.cancelVideoFrameCallback) {
        video.cancelVideoFrameCallback(frame)
        frame = 0
      }
      next()
    }
    const onTimeUpdate = () => {
      paint(false)
      if (!frame && !document.hidden && video.requestVideoFrameCallback)
        frame = video.requestVideoFrameCallback(next)
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) kick()
    })
    observer.observe(canvas)
    video.addEventListener('timeupdate', onTimeUpdate)
    video.addEventListener('playing', kick)
    video.addEventListener('loadeddata', kick)
    video.addEventListener('resize', kick)
    document.addEventListener('visibilitychange', kick)
    window.addEventListener('pageshow', kick)
    next()
    cleanup(() => {
      cancelled = true
      observer.disconnect()
      if (frame && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(frame)
      video.removeEventListener('timeupdate', onTimeUpdate)
      video.removeEventListener('playing', kick)
      video.removeEventListener('loadeddata', kick)
      video.removeEventListener('resize', kick)
      document.removeEventListener('visibilitychange', kick)
      window.removeEventListener('pageshow', kick)
      canvas.classList.remove('ready')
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
const fading = ref(false)
const heldMirror = ref(false)
let resetStill = 0,
  fadeStill = 0,
  waiting = 0,
  prior: MediaStream | undefined
function clearStillCanvas() {
  const c = still.value
  if (!c) return
  c.width = 1
  c.height = 1
}
function captureStill(video: HTMLVideoElement, c: HTMLCanvasElement) {
  const ratio = Math.min(1, 768 / Math.max(video.videoWidth, video.videoHeight))
  c.width = Math.round(video.videoWidth * ratio)
  c.height = Math.round(video.videoHeight * ratio)
  heldMirror.value = !!props.mirror
  c.getContext('2d')?.drawImage(video, 0, 0, c.width, c.height)
}
function releaseStill() {
  held.value = false
  prior = undefined
  clearTimeout(waiting)
  clearTimeout(resetStill)
  if (!still.value) return
  if (!props.stream || reducedMotion.matches) clearStillCanvas()
  else resetStill = window.setTimeout(clearStillCanvas, 230)
}
watch(
  () => props.swapping,
  (swap) => {
    if (!swap) {
      releaseStill()
      return
    }
    clearTimeout(resetStill)
    clearTimeout(fadeStill)
    fading.value = false
    const video = player.value,
      c = still.value
    prior = props.stream
    if (video && c && video.readyState >= 2 && video.videoWidth) {
      captureStill(video, c)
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
// Freeze the last live camera frame briefly when disabling video so it dissolves smoothly into the aura.
watch(
  () => props.user.video,
  (next, prev) => {
    if (!props.local) return
    clearTimeout(fadeStill)
    if (next === 'on') {
      fading.value = false
      return
    }
    if ((prev === 'on' || prev === 'paused') && !props.swapping && !reducedMotion.matches) {
      const video = player.value,
        c = still.value
      if (video && c && video.readyState >= 2 && video.videoWidth) {
        clearTimeout(resetStill)
        captureStill(video, c)
        fading.value = true
        fadeStill = window.setTimeout(() => {
          fading.value = false
          if (!held.value) clearStillCanvas()
        }, 380)
      }
    }
  },
  { flush: 'sync' },
)
onBeforeUnmount(() => {
  clearTimeout(waiting)
  clearTimeout(resetStill)
  clearTimeout(fadeStill)
})
function ready() {
  if (playing.value && !blockedVideo.value && !props.swapping) return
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
const loadingVideo = computed(
  () =>
    !videoOn.value &&
    (props.user.video === 'starting' ||
      (props.user.video === 'on' && !blockedVideo.value && !props.swapping)),
)
const enableAutoPip = computed(() =>
  Boolean(!props.local && !props.testCall && videoOn.value && props.autoPip),
)
watchEffect(() => {
  const el = player.value as (HTMLVideoElement & { autoPictureInPicture?: boolean }) | undefined
  if (!el) return
  el.autoPictureInPicture = enableAutoPip.value
})
watchEffect((cleanup) => {
  const track = props.local
    ? props.user.audio === 'on'
      ? props.audioTrack
      : undefined
    : props.user.audio === 'on' && !props.silenced
      ? props.stream?.getAudioTracks()[0]
      : undefined
  const speakingFallback = !track && !props.local && !!props.speaking && !props.silenced
  const shouldReact =
    !videoOn.value && !props.black && !reducedMotion.matches && (Boolean(track) || speakingFallback)
  if (!shouldReact) {
    voiceActive.value = false
    voiceBands.bass = voiceBands.mid = voiceBands.high = voiceBands.beat = 0
    return
  }
  voiceActive.value = true
  let frame = 0
  let cancelled = false
  let baseline = 0
  let source: MediaStreamAudioSourceNode | undefined
  let analyser: AnalyserNode | undefined
  let data: Uint8Array<ArrayBuffer> | undefined
  let usedCtx = false
  if (track && track.readyState === 'live') {
    try {
      const ctx = acquireVoiceContext()
      if (ctx) {
        usedCtx = true
        analyser = ctx.createAnalyser()
        analyser.fftSize = 256
        analyser.smoothingTimeConstant = 0.42
        source = ctx.createMediaStreamSource(new MediaStream([track]))
        source.connect(analyser)
        data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))
      }
    } catch {
      if (usedCtx) {
        usedCtx = false
        releaseVoiceContext()
      }
    }
  }
  const bandAvg = (from: number, to: number) => {
    if (!data) return 0
    const end = Math.min(to, data.length)
    if (end <= from) return 0
    let sum = 0
    for (let i = from; i < end; i++) sum += data[i]
    return Math.min(1, Math.pow(sum / ((end - from) * 135), 1.05))
  }
  const sample = (now: number) => {
    if (cancelled) return
    let bass = 0
    let mid = 0
    let high = 0
    if (analyser && data) {
      analyser.getByteFrequencyData(data)
      bass = bandAvg(1, 6)
      mid = bandAvg(6, 22)
      high = bandAvg(22, 52)
    }
    if (props.speaking && !props.silenced && bass + mid + high < 0.08) {
      const s = now / 1000
      bass = 0.34 + 0.24 * Math.sin(s * 7.2) * Math.sin(s * 7.2)
      mid = 0.4 + 0.26 * Math.sin(s * 9.6 + 1.1) * Math.sin(s * 9.6 + 1.1)
      high = 0.28 + 0.2 * Math.sin(s * 13.4 + 2.3) * Math.sin(s * 13.4 + 2.3)
    }
    const energy = bass * 0.4 + mid * 0.45 + high * 0.15
    const jump = Math.max(0, energy - baseline)
    baseline = baseline * 0.86 + energy * 0.14
    const punch = Math.min(1, jump * 4.5 + Math.max(0, energy - 0.25) * 0.72)
    voiceBands.bass =
      bass > voiceBands.bass ? voiceBands.bass * 0.28 + bass * 0.72 : voiceBands.bass * 0.84
    voiceBands.mid = mid > voiceBands.mid ? voiceBands.mid * 0.28 + mid * 0.72 : voiceBands.mid * 0.84
    voiceBands.high =
      high > voiceBands.high ? voiceBands.high * 0.28 + high * 0.72 : voiceBands.high * 0.82
    voiceBands.beat = Math.max(punch, voiceBands.beat * 0.82)
    frame = requestAnimationFrame(sample)
  }
  frame = requestAnimationFrame(sample)
  cleanup(() => {
    cancelled = true
    cancelAnimationFrame(frame)
    try {
      source?.disconnect()
      analyser?.disconnect()
    } catch {
      /* Already disconnected. */
    }
    if (usedCtx) releaseVoiceContext()
    voiceActive.value = false
    voiceBands.bass = voiceBands.mid = voiceBands.high = voiceBands.beat = 0
  })
})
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
const deviceStatuses = computed(() => {
  const out = { audio: '', video: '' }
  if (props.user.video === 'on' && !playing.value && !blockedVideo.value && !props.swapping) {
    out.video = 'Starting camera'
  } else if (!props.swapping) {
    switch (props.user.video) {
      case 'paused':
        out.video = 'Camera paused'
        break
      case 'blocked':
        out.video = 'Camera blocked'
        break
      case 'unavailable':
        out.video = 'Camera unavailable'
        break
      case 'starting':
        out.video = 'Starting camera'
        break
    }
  }
  switch (props.user.audio) {
    case 'paused':
      out.audio = 'Mic paused'
      break
    case 'blocked':
      out.audio = 'Mic blocked'
      break
    case 'unavailable':
      out.audio = 'Mic unavailable'
      break
    case 'starting':
      out.audio = 'Starting mic'
      break
  }
  return out
})
const statusText = computed(() => {
  if (windowError.value) return windowError.value
  if (props.status) return props.status
  if (props.user.video === 'on' && !playing.value && !blockedVideo.value && !props.swapping)
    return 'Starting camera'
  if (props.weak) return props.testCall ? 'Reduced quality' : 'Poor connection'
  if (props.user.hidden && !props.local) return 'In another app'
  return [deviceStatuses.value.video, deviceStatuses.value.audio].filter(Boolean).join(', ')
})
watch(
  () => ({
    audio: deviceStatuses.value.audio,
    video: deviceStatuses.value.video,
    text: statusText.value,
  }),
  (next) => {
    if (props.local) emit('statusChange', next)
  },
  { immediate: true },
)
// KEEP: a silent negotiated video slot can hold the play promise open in
// audio-only calls. Independent outputs let a tap resume audio immediately.
// Guarded by the blocked-playback test, including late video.
function bind(kind: 'audio' | 'video') {
  const output = kind === 'video' ? player : sound
  const blocked = kind === 'video' ? blockedVideo : blockedAudio
  let deferredCheck = false
  async function play() {
    const el = output.value
    const stream = el?.srcObject
    if (!el || !(stream instanceof MediaStream) || !stream.active) return
    try {
      await el.play()
      if (el.srcObject === stream) {
        deferredCheck = false
        blocked.value = false
        if (kind === 'video') ready()
      }
    } catch (e) {
      if (el.srcObject === stream) {
        if (document.hidden) deferredCheck = true
        else if ((e as Error).name !== 'AbortError' || el.paused) blocked.value = true
      }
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
        nudge1 = 0,
        nudge2 = 0,
        frame = 0,
        attachedTrack: MediaStreamTrack | undefined
      deferredCheck = false
      blocked.value = false
      el.autoplay = true
      if (kind === 'video') {
        playing.value = false
        el.muted = true
        el.defaultMuted = true
        ;(el as HTMLVideoElement).playsInline = true
      }
      if (!stream || !on) return
      function scheduleCheck(delay = 3500) {
        if (kind !== 'video') return
        clearTimeout(timer)
        timer = window.setTimeout(() => {
          if (playing.value) return
          if (document.hidden) {
            deferredCheck = true
            return
          }
          ready()
          if (!playing.value) blocked.value = true
        }, delay)
      }
      function onTrackUnmute() {
        if (kind === 'video') ready()
        if (!document.hidden && el?.paused && el.srcObject && enabled.value) void play()
      }
      function detachTrack() {
        if (attachedTrack) {
          attachedTrack.removeEventListener('unmute', onTrackUnmute)
          attachedTrack = undefined
        }
      }
      function attach() {
        if (!el || !stream) return
        const tracks = kind === 'audio' ? stream.getAudioTracks() : stream.getVideoTracks()
        if (!tracks.length) return
        if (el.srcObject instanceof MediaStream && el.srcObject.getTracks()[0] === tracks[0]) return
        // KEEP: iOS can deliver a muted track before playback. Attach it
        // immediately and accept a decoded frame without waiting on playing.
        if (kind === 'audio') heard = stream
        detachTrack()
        if (!props.local) {
          attachedTrack = tracks[0]
          attachedTrack.addEventListener('unmute', onTrackUnmute)
        }
        el.srcObject = kind === 'video' && props.local ? stream : new MediaStream(tracks)
        if (kind === 'video') {
          const video = el as HTMLVideoElement
          if (frame) video.cancelVideoFrameCallback(frame)
          const waitFrame = () => {
            frame = 0
            ready()
            if (!playing.value && video.srcObject && video.requestVideoFrameCallback)
              frame = video.requestVideoFrameCallback(waitFrame)
          }
          if (video.requestVideoFrameCallback) frame = video.requestVideoFrameCallback(waitFrame)
          clearTimeout(nudge1)
          clearTimeout(nudge2)
          if (!props.local && !props.testCall) {
            const nudge = () => {
              if (playing.value || document.hidden || props.user.video !== 'on') return
              ready()
              if (!playing.value) emit('needVideo')
            }
            nudge1 = window.setTimeout(nudge, 2500)
            nudge2 = window.setTimeout(nudge, 5000)
          }
          scheduleCheck(props.local ? 3500 : 7500)
        }
        void play()
      }
      function resumeInterrupted() {
        const allowBackground = kind === 'audio' || (kind === 'video' && poppedOut.value)
        if (
          (!document.hidden || (allowBackground && !deferredCheck)) &&
          el?.paused &&
          el.srcObject &&
          !blocked.value &&
          props.user[kind] === 'on'
        )
          void play()
      }
      function onForeground() {
        if (document.hidden || !el?.srcObject) return
        if (kind === 'video') ready()
        const shouldPlay =
          props.user[kind] === 'on' ||
          props.user[kind] === 'paused' ||
          (kind === 'audio' && !!heard && heard === props.stream)
        if (el.paused && shouldPlay && (!blocked.value || deferredCheck)) void play()
        if (kind === 'video' && deferredCheck && !playing.value) {
          deferredCheck = false
          scheduleCheck(2500)
        }
      }
      const stopWatching = watch(
        () => props.user[kind],
        (state, old) => {
          if (state === 'on' && old !== 'on') {
            resumeInterrupted()
            if (kind === 'video' && !props.local && !props.testCall && !playing.value) {
              clearTimeout(nudge1)
              nudge1 = window.setTimeout(() => {
                if (!playing.value && !document.hidden && props.user.video === 'on') {
                  ready()
                  if (!playing.value) emit('needVideo')
                }
              }, 2500)
            }
          }
        },
      )
      attach()
      el.addEventListener('pause', resumeInterrupted)
      document.addEventListener('visibilitychange', onForeground)
      window.addEventListener('pageshow', onForeground)
      window.addEventListener('focus', onForeground)
      stream.addEventListener('addtrack', attach)
      cleanup(() => {
        clearTimeout(timer)
        clearTimeout(nudge1)
        clearTimeout(nudge2)
        if (frame) (el as HTMLVideoElement).cancelVideoFrameCallback(frame)
        detachTrack()
        stream.removeEventListener('addtrack', attach)
        stopWatching()
        el.removeEventListener('pause', resumeInterrupted)
        document.removeEventListener('visibilitychange', onForeground)
        window.removeEventListener('pageshow', onForeground)
        window.removeEventListener('focus', onForeground)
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
    ref="tileEl"
    class="tile"
    @selectstart.prevent
    @dragstart.prevent
    :class="{
      local,
      live: videoOn,
      'loading-video': loadingVideo,
      featured,
      speaking,
      pinned,
      swapping,
      inspecting: !!viewer,
      floating: !!inset,
      tucked: !!inset?.tucked,
      'edge-right': !!inset?.right,
      'edge-left': !!inset && !inset.right,
      expanded: inset?.large,
      anchored: cell?.position === 'sticky',
    }"
    :style="{ ...cell, ...inset?.style, '--hue': hue(shade) }"
    :data-shade="shade"
    :data-member="member"
  >
    <Aura :slot-index="shade" :paused="videoOn || black" :bands="voiceActive ? voiceBands : undefined" />
    <video
      ref="player"
      :data-mirror-out="(local ? mirrorOut : mirror) || undefined"
      :autopictureinpicture="enableAutoPip || undefined"
      :class="{ mirror, fill }"
      @loadedmetadata="ready"
      @loadeddata="ready"
      @canplay="ready"
      @resize="ready"
      @timeupdate="ready"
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
      :class="{ show: held, fading, mirror: heldMirror, fill }"
      aria-hidden="true"
    ></canvas>
    <audio v-if="!local && !testCall" ref="sound" autoplay></audio>
    <Popover v-if="editablePhoto" label="Profile photo" align="center" class="avatar-popover">
      <template #trigger="{ toggle, expanded }"
        ><button
          type="button"
          class="avatar avatar-editable"
          :class="{ filled: !!photo }"
          aria-label="Profile photo"
          :aria-haspopup="nativePhotoPicker && !photo ? undefined : 'menu'"
          :aria-expanded="nativePhotoPicker && !photo ? undefined : expanded"
          @click="nativePhotoPicker && !photo ? emit('choosePhoto') : toggle()"
        >
          <Transition name="pop" mode="out-in">
            <img v-if="photo" :key="photo" :src="photo" alt="" decoding="async" />
            <strong v-else-if="initials" :key="initials">{{ initials }}</strong>
            <svg v-else viewBox="0 0 100 100" fill="currentColor">
              <circle cx="50" cy="36" r="17" />
              <path d="M17 86C17 51 83 51 83 86A49 49 0 0 1 17 86Z" />
            </svg>
          </Transition>
          <span class="avatar-overlay" aria-hidden="true"><Icon :icon="Camera" /></span></button
      ></template>
      <button v-if="!nativePhotoPicker" type="button" role="menuitem" @click="emit('takePhoto')">
        <Icon :icon="Camera" />Take photo
      </button>
      <button type="button" role="menuitem" @click="emit('choosePhoto')">
        <Icon :icon="ImagePlus" />{{ photo ? 'Replace photo' : 'Choose photo' }}
      </button>
      <button
        v-if="photo"
        type="button"
        role="menuitem"
        class="destructive"
        @click="emit('removePhoto')"
      >
        <Icon :icon="Trash2" />Remove photo
      </button>
    </Popover>
    <div v-else class="avatar" aria-hidden="true">
      <Transition name="pop" mode="out-in">
        <img v-if="photo" :key="photo" :src="photo" alt="" decoding="async" />
        <strong v-else-if="initials" :key="initials">{{ initials }}</strong>
        <svg v-else viewBox="0 0 100 100" fill="currentColor">
          <circle cx="50" cy="36" r="17" />
          <path d="M17 86C17 51 83 51 83 86A49 49 0 0 1 17 86Z" />
        </svg>
      </Transition>
    </div>
    <SelfViewHandle
      v-if="inset && !tap"
      :view="inset"
      @dock="(r, b, l, t, fx, fy) => emit('dock', r, b, l, t, fx, fy)"
    />
    <template v-if="local && inset && !inset.tucked && !tap">
      <button
        v-if="showEffects"
        type="button"
        class="tile-pill tile-effects"
        :class="{ active: effectsActive }"
        aria-label="Background"
        title="Background"
        @pointerdown.stop
        @click.stop="emit('effects')"
      >
        <Icon :icon="Sparkles" />
      </button>
      <button
        v-if="flipLabel"
        type="button"
        class="tile-pill tile-flip"
        :aria-label="'Switch camera to ' + flipLabel"
        :title="'Switch camera to ' + flipLabel"
        :disabled="swapping"
        @pointerdown.stop
        @click.stop="emit('flip')"
      >
        <Icon :icon="SwitchCamera" />
      </button>
    </template>
    <div v-else-if="local && !inset && (showEffects || flipLabel)" class="tile-local-tools">
      <button
        v-if="showEffects"
        type="button"
        class="tile-pill tile-effects"
        :class="{ active: effectsActive }"
        aria-label="Background"
        title="Background"
        @pointerdown.stop
        @click.stop="emit('effects')"
      >
        <Icon :icon="Sparkles" />
      </button>
      <button
        v-if="flipLabel"
        type="button"
        class="tile-pill tile-flip"
        :aria-label="'Switch camera to ' + flipLabel"
        :title="'Switch camera to ' + flipLabel"
        :disabled="swapping"
        @pointerdown.stop
        @click.stop="emit('flip')"
      >
        <Icon :icon="SwitchCamera" />
      </button>
    </div>
    <Transition name="pop">
      <button
        v-if="local && user.hand && !inset"
        type="button"
        class="tile-hand hand-note"
        aria-label="Lower hand"
        title="Lower hand"
        @click.stop="emit('lower')"
      >
        <Icon :icon="Hand" /><span>Hand raised</span>
      </button>
      <div v-else-if="user.hand && !inset" class="tile-hand hand-note" role="status">
        <Icon :icon="Hand" /><span>Hand raised</span>
      </div>
      <div v-else-if="user.hand && inset" class="tile-hand hand-note compact" aria-label="Hand raised">
        <Icon :icon="Hand" />
      </div>
    </Transition>
    <div v-if="reactions?.length" class="tile-reactions" aria-hidden="true">
      <span
        v-for="r in reactions"
        :key="r.id"
        class="tile-reaction"
        :class="{ drift: reactionMotion }"
        :style="{ '--rx': r.driftX + 'px', '--rt': r.tilt + 'deg' }"
        :data-reaction="r.label"
      >
        <svg viewBox="0 0 100 100" class="sticker" :class="'pose-' + (r.face % 4)">
          <use :href="'#face-' + r.face" />
        </svg>
      </span>
    </div>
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
        v-if="canTileFullscreen && !inset && playing && !hideStatus"
        type="button"
        class="tile-fullscreen round"
        :aria-label="(tileFullscreen ? 'Exit full screen for ' : 'Full screen ') + label"
        :title="tileFullscreen ? 'Exit full screen' : 'Full screen'"
        @click.stop="toggleTileFullscreen"
      >
        <Icon :icon="tileFullscreen ? Minimize2 : Maximize2" />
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
      :class="{ 'has-role': !!role }"
      type="button"
      aria-label="Edit display name"
      @click="emit('rename')"
    >
      <span class="tag-text"
        ><span class="tag-name">{{ displayName || lens || 'You' }}</span
        ><small v-if="role">{{ role }}</small></span
      ><Icon :icon="Pencil" />
    </button>
    <div v-else-if="testCall" class="tag" :class="{ 'has-role': !!user.role }">
      <span class="tag-text"
        ><span class="tag-name">{{ label }}</span
        ><small v-if="user.role">{{ user.role }}</small></span
      ><i v-if="speaking" class="voice" aria-label="Speaking"><b></b><b></b><b></b></i>
    </div>
    <button
      v-else
      type="button"
      class="tag"
      :class="{ 'has-role': !!user.role }"
      :aria-pressed="silenced"
      :aria-label="(silenced ? 'Unmute ' : 'Mute ') + label + ' for me'"
      @click="$emit('mute')"
    >
      <Transition name="pop"
        ><Icon v-if="silenced" :icon="VolumeX" /><Icon v-else-if="user.audio !== 'on'" :icon="MicOff"
      /></Transition>
      <span class="tag-text"
        ><span class="tag-name">{{ label }}</span
        ><small v-if="user.role">{{ user.role }}</small></span
      >
      <Transition name="pop"
        ><i v-if="speaking && !silenced" class="voice" aria-label="Speaking"><b></b><b></b><b></b></i
      ></Transition>
    </button>
    <Transition name="pop" mode="out-in">
      <div v-if="statusText && !hideStatus" :key="statusText" class="status" role="status">
        <i
          v-if="loadingVideo || status === 'Connecting' || status === 'Reconnecting'"
          class="status-spinner"
          aria-hidden="true"
        ></i>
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
