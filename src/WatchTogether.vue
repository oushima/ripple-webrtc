<script setup lang="ts" vapor>
import { computed, ref, watch } from 'vue'
import { Film, Pause, Play, RotateCcw, Upload, X } from 'lucide'
import Icon from './Icon.vue'
import { extractYouTubeId, type WatchState } from './collab'

const props = defineProps<{
  state: WatchState
}>()

const emit = defineEmits<{
  update: [partial: Partial<WatchState>]
  close: []
}>()

const inputUrl = ref(props.state.url || '')
const localBlobUrl = ref('')
const videoEl = ref<HTMLVideoElement>()
let ignoreEvents = false

const youtubeId = computed(() => extractYouTubeId(props.state.url))
const directVideoUrl = computed(() => {
  if (localBlobUrl.value) return localBlobUrl.value
  const u = props.state.url.trim()
  if (/^https?:\/\/.+\.(mp4|webm|ogg|m3u8)(\?.*)?$/i.test(u)) return u
  return ''
})

watch(
  () => props.state,
  (next) => {
    if (next.url && next.url !== inputUrl.value) inputUrl.value = next.url
    const v = videoEl.value
    if (!v || !directVideoUrl.value) return
    ignoreEvents = true
    const drift = Math.abs(v.currentTime - next.time)
    if (drift > 0.75) v.currentTime = next.time
    if (v.playbackRate !== next.rate) v.playbackRate = next.rate
    if (next.playing && v.paused) void v.play().catch(() => {})
    else if (!next.playing && !v.paused) v.pause()
    window.setTimeout(() => (ignoreEvents = false), 200)
  },
  { deep: true },
)

function loadUrl() {
  const clean = inputUrl.value.trim()
  if (!clean) return
  localBlobUrl.value = ''
  emit('update', { url: clean, playing: true, time: 0, rate: 1 })
}

function chooseLocalFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  if (localBlobUrl.value) URL.revokeObjectURL(localBlobUrl.value)
  localBlobUrl.value = URL.createObjectURL(file)
  emit('update', { url: 'local:' + file.name, playing: false, time: 0, rate: 1 })
}

function onPlay() {
  if (ignoreEvents || !videoEl.value) return
  emit('update', { playing: true, time: videoEl.value.currentTime })
}
function onPause() {
  if (ignoreEvents || !videoEl.value) return
  emit('update', { playing: false, time: videoEl.value.currentTime })
}
function onSeeked() {
  if (ignoreEvents || !videoEl.value) return
  emit('update', { time: videoEl.value.currentTime })
}
function togglePlayback() {
  const v = videoEl.value
  const time = v ? v.currentTime : props.state.time
  emit('update', { playing: !props.state.playing, time })
}
function restart() {
  emit('update', { time: 0, playing: true })
}
</script>

<template>
  <section class="activity-stage watch-stage" aria-label="Watch together">
    <div class="activity-header">
      <div class="activity-title">
        <Icon :icon="Film" /><strong>Watch together</strong>
        <span v-if="state.updatedBy" class="activity-meta">Synced by {{ state.updatedBy }}</span>
      </div>
      <div class="activity-tools">
        <button type="button" class="stage-chip" @click="togglePlayback">
          <Icon :icon="state.playing ? Pause : Play" /><span>{{
            state.playing ? 'Pause' : 'Play'
          }}</span>
        </button>
        <button type="button" class="stage-chip" title="Restart" @click="restart">
          <Icon :icon="RotateCcw" />
        </button>
        <button type="button" class="stage-chip danger" title="Close" @click="emit('close')">
          <Icon :icon="X" />
        </button>
      </div>
    </div>

    <form class="watch-url-bar" @submit.prevent="loadUrl">
      <input
        v-model="inputUrl"
        type="url"
        placeholder="Paste YouTube link or MP4/WebM URL..."
        aria-label="Video URL"
      />
      <div class="watch-url-actions">
        <button type="submit" class="pill primary watch-load-btn">Load</button>
        <label class="pill secondary watch-file-btn">
          <Icon :icon="Upload" /><span>Local file</span>
          <input type="file" hidden accept="video/*" @change="chooseLocalFile" />
        </label>
      </div>
    </form>

    <div class="watch-viewport">
      <iframe
        v-if="youtubeId"
        :key="youtubeId + ':' + (state.playing ? 1 : 0) + ':' + Math.floor(state.time)"
        class="watch-embed"
        :src="`https://www.youtube-nocookie.com/embed/${youtubeId}?start=${Math.floor(state.time)}&autoplay=${state.playing ? 1 : 0}&rel=0`"
        allow="autoplay; encrypted-media; picture-in-picture"
        allowfullscreen
        title="Synchronized YouTube player"
      ></iframe>
      <video
        v-else-if="directVideoUrl"
        ref="videoEl"
        class="watch-video"
        :src="directVideoUrl"
        controls
        playsinline
        @play="onPlay"
        @pause="onPause"
        @seeked="onSeeked"
      ></video>
      <div v-else class="watch-empty">
        <Icon :icon="Film" class="watch-empty-icon" />
        <p>Paste a YouTube link, direct MP4 URL, or pick a local video file to watch in sync.</p>
      </div>
    </div>
  </section>
</template>
