<script setup lang="ts" vapor>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Users, X } from 'lucide'
import Icon from './Icon.vue'
import type { Person } from './call'

const props = defineProps<{
  localName: string
  localStream?: MediaStream
  localVideo: boolean
  people: Person[]
}>()

const emit = defineEmits<{ close: [] }>()

const scene = ref<'studio' | 'lounge' | 'auditorium'>('studio')
const seats = computed(() => {
  const list: Array<{ id: string; name: string; stream?: MediaStream; video: boolean }> = [
    { id: 'self', name: props.localName || 'You', stream: props.localStream, video: props.localVideo },
  ]
  for (const p of props.people) {
    list.push({ id: p.id, name: p.name || 'Guest', stream: p.stream, video: p.video === 'on' })
  }
  return list
})

const videoRefs = new Map<string, HTMLVideoElement>()
function bindVideo(id: string, el: unknown) {
  if (el instanceof HTMLVideoElement) {
    videoRefs.set(id, el)
    const seat = seats.value.find((s) => s.id === id)
    if (seat?.stream && el.srcObject !== seat.stream) {
      el.srcObject = seat.stream
      void el.play().catch(() => {})
    }
  } else {
    videoRefs.delete(id)
  }
}

watch(
  seats,
  (list) => {
    for (const s of list) {
      const el = videoRefs.get(s.id)
      if (!el) continue
      if (s.video && s.stream) {
        if (el.srcObject !== s.stream) {
          el.srcObject = s.stream
          void el.play().catch(() => {})
        }
      } else {
        el.srcObject = null
      }
    }
  },
  { deep: true, flush: 'post' },
)

onMounted(() => {
  for (const s of seats.value) {
    const el = videoRefs.get(s.id)
    if (el && s.video && s.stream) {
      el.srcObject = s.stream
      void el.play().catch(() => {})
    }
  }
})
onBeforeUnmount(() => videoRefs.clear())
</script>

<template>
  <section class="together-stage" :class="'scene-' + scene" aria-label="Together mode">
    <div class="together-bar">
      <div class="activity-title"><Icon :icon="Users" /><strong>Together Mode</strong></div>
      <div class="activity-tools">
        <button
          v-for="s in ['studio', 'lounge', 'auditorium'] as const"
          :key="s"
          type="button"
          class="stage-chip"
          :aria-pressed="scene === s"
          @click="scene = s"
        >
          {{ s[0].toUpperCase() + s.slice(1) }}
        </button>
        <button
          type="button"
          class="stage-chip danger"
          title="Exit Together mode"
          @click="emit('close')"
        >
          <Icon :icon="X" />
        </button>
      </div>
    </div>

    <div class="together-room">
      <div class="together-seats">
        <div v-for="seat in seats" :key="seat.id" class="together-seat">
          <div class="together-frame">
            <video
              v-if="seat.video && seat.stream"
              :ref="(el) => bindVideo(seat.id, el)"
              autoplay
              muted
              playsinline
              :class="{ mirror: seat.id === 'self' }"
            ></video>
            <div v-else class="together-avatar">
              {{ seat.name.slice(0, 1).toUpperCase() }}
            </div>
          </div>
          <span class="together-name">{{ seat.name }}</span>
        </div>
      </div>
      <div class="together-table" aria-hidden="true"></div>
    </div>
  </section>
</template>
