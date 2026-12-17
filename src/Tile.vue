<script setup lang="ts" vapor>
import { computed, ref, watchEffect } from 'vue'
import { MicOff, Volume2, X, Pin, PinOff } from 'lucide'
import Aura from './Aura.vue'
import { hue } from './aura'
import Icon from './Icon.vue'
import type { Presence } from './call'
const props = defineProps<{
  shade: number
  black: boolean
  user: Presence
  stream?: MediaStream
  local?: boolean
  mirror?: boolean
  status?: string
  weak?: boolean
  cell?: { gridColumn: string; gridRow: string }
  featured?: boolean
  pinned?: boolean
  pinnable?: boolean
  speaking?: boolean
}>()
defineEmits<{ remove: []; pin: [] }>()
const player = ref<HTMLVideoElement>()
const sound = ref<HTMLAudioElement>()
const blockedAudio = ref(false)
const blockedVideo = ref(false)
const tap = computed(() => blockedVideo.value || blockedAudio.value)
const playing = ref(false)
const videoOn = computed(() => props.user.video === 'on' && playing.value)
const label = computed(() => (props.local ? 'You' : props.user.name || 'Guest'))
const initials = computed(() =>
  props.user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => Array.from(s)[0] ?? '')
    .join('')
    .toUpperCase(),
)
const statusText = computed(() => {
  if (props.status) return props.status
  if (props.weak) return 'Poor connection'
  if (props.user.hidden && !props.local) return 'In another app'
  const labels: string[] = []
  for (const kind of ['video', 'audio'] as const) {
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
      if (el.srcObject === stream) blocked.value = false
    } catch (e) {
      if (el.srcObject === stream && (e as Error).name === 'NotAllowedError') blocked.value = true
    }
  }
  watchEffect(
    (cleanup) => {
      const el = output.value
      if (!el) return
      const stream = props.stream
      const on = props.user[kind] === 'on'
      blocked.value = false
      if (kind === 'video') {
        playing.value = false
        el.muted = true
      }
      if (!stream || !on) return
      function attach() {
        if (!el || !stream) return
        const tracks = kind === 'audio' ? stream.getAudioTracks() : stream.getVideoTracks()
        if (!tracks.length) return
        el.srcObject = new MediaStream(tracks)
        void play()
      }
      attach()
      stream.addEventListener('addtrack', attach)
      cleanup(() => {
        stream.removeEventListener('addtrack', attach)
        el.pause()
        el.srcObject = null
      })
    },
    { flush: 'post' },
  )
  return play
}
const playVideo = bind('video')
const playAudio = bind('audio')
function resume() {
  if (blockedAudio.value) void playAudio()
  if (blockedVideo.value) void playVideo()
}
</script>
<template>
  <div
    class="tile"
    :class="{ local, live: videoOn, featured, speaking, pinned }"
    :style="{ ...cell, '--hue': hue(shade) }"
    :data-shade="shade"
  >
    <Aura :slot-index="shade" :paused="videoOn || black" />
    <div class="grain" aria-hidden="true"></div>
    <video
      ref="player"
      :class="{ mirror }"
      muted
      playsinline
      @playing="playing = true"
      :aria-label="label"
    ></video>
    <audio v-if="!local" ref="sound"></audio>
    <div class="avatar" aria-hidden="true">
      <Transition name="pop" mode="out-in">
        <strong v-if="initials" :key="initials">{{ initials }}</strong>
        <svg v-else viewBox="0 0 100 100" fill="currentColor">
          <circle cx="50" cy="36" r="17" />
          <path d="M17 86C17 51 83 51 83 86A49 49 0 0 1 17 86Z" />
        </svg>
      </Transition>
    </div>
    <Transition name="pop">
      <button
        v-if="pinnable"
        type="button"
        class="pin round"
        :aria-label="(pinned ? 'Unpin ' : 'Pin ') + label"
        :title="pinned ? 'Unpin' : 'Pin'"
        @click="$emit('pin')"
      >
        <Icon :icon="pinned ? PinOff : Pin" />
      </button>
    </Transition>
    <div
      class="tag"
      :aria-label="!local && user.audio !== 'on' ? label + ', microphone off' : undefined"
      role="group"
    >
      <Transition name="pop"><Icon v-if="!local && user.audio !== 'on'" :icon="MicOff" /></Transition>
      <span>{{ label }}</span>
    </div>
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
        <Icon :icon="Volume2" /><span>Play media</span>
      </button></Transition
    >
  </div>
</template>
