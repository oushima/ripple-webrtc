<script setup lang="ts" vapor>
import { computed, watch } from 'vue'
import { Hand, Timer } from 'lucide'
import Icon from './Icon.vue'
import type { Options } from './library'
import type { Person, Reaction } from './call'
import type { useCaptions } from './captions'
const props = defineProps<{
  prefs: Options
  seconds: number
  people: Person[]
  hand: boolean
  captions: ReturnType<typeof useCaptions>
  reactions: Reaction[]
  phone?: boolean
}>()
const emit = defineEmits<{ timer: []; sound: [] }>()
const visible = computed(() => props.reactions.filter((item) => item.mine || props.prefs.reactions))
const latest = computed(() => visible.value.at(-1))
watch(
  () => props.reactions,
  (next, previous) => {
    const last = next.at(-1)
    if (
      last &&
      last.id !== previous.at(-1)?.id &&
      (props.prefs.sounds || props.prefs.announce === 'Sound') &&
      (last.mine || props.prefs.reactions)
    )
      emit('sound')
  },
)
</script>
<template>
  <span
    class="sr-only"
    :aria-live="prefs.announce === 'Off' || prefs.announce === 'Sound' ? 'off' : 'polite'"
  >
    {{
      latest
        ? prefs.announce === 'With names'
          ? latest.name + ' reacted ' + latest.label
          : latest.label
        : ''
    }}
  </span>
  <div
    v-if="seconds || (phone && (hand || people.some((p) => p.hand) || visible.length))"
    class="event-stack"
  >
    <div v-if="phone && (hand || people.some((p) => p.hand))" class="hand-note">
      <Icon :icon="Hand" />{{
        [...(hand ? ['You'] : []), ...people.filter((p) => p.hand).map((p) => p.name)].join(', ')
      }}
    </div>
    <button v-if="seconds" class="hand-note timer-pill" type="button" @click="$emit('timer')">
      <Icon :icon="Timer" />{{ Math.floor(seconds / 60) }}:{{ String(seconds % 60).padStart(2, '0') }}
    </button>
    <div v-if="phone && visible.length" class="phone-reactions" aria-hidden="true">
      <span
        v-for="r in visible"
        :key="r.id"
        class="reaction"
        :class="{ drift: prefs.motion }"
        :style="{ '--rx': r.driftX + 'px', '--rt': r.tilt + 'deg' }"
      >
        <svg viewBox="0 0 100 100" class="sticker" :class="'pose-' + (r.face % 4)">
          <use :href="'#face-' + r.face" />
        </svg>
        <small>{{ r.name }}</small>
      </span>
    </div>
  </div>
  <div class="spoken" v-if="captions.text.value || captions.status.value">
    <span :style="captions.style.value">{{ captions.text.value || captions.status.value }}</span>
  </div>
</template>
