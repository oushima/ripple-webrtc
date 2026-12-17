<script setup lang="ts" vapor>
import { computed, watch } from 'vue'
import { Hand, Timer } from 'lucide'
import Icon from './Icon.vue'
import type { Options } from './library'
import type { Person, useCall } from './call'
import type { useCaptions } from './captions'
const props = defineProps<{
  prefs: Options
  seconds: number
  people: Person[]
  hand: boolean
  captions: ReturnType<typeof useCaptions>
  reactions: ReturnType<typeof useCall>['reactions']['value']
}>()
const emit = defineEmits<{ timer: []; sound: [] }>()
const visible = computed(() => props.reactions.filter((item) => item.mine || props.prefs.reactions))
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
  <div
    class="event-stack"
    :aria-live="prefs.announce === 'Off' || prefs.announce === 'Sound' ? 'off' : 'polite'"
  >
    <div v-if="hand || people.some((p) => p.hand)" class="hand-note">
      <Icon :icon="Hand" />{{
        [...(hand ? ['You'] : []), ...people.filter((p) => p.hand).map((p) => p.name)].join(', ')
      }}
    </div>
    <button v-if="seconds" class="hand-note" type="button" @click="$emit('timer')">
      <Icon :icon="Timer" />{{ Math.floor(seconds / 60) }}:{{ String(seconds % 60).padStart(2, '0') }}
    </button>
    <TransitionGroup name="pop"
      ><span
        class="reaction"
        v-for="r in visible"
        :key="r.id"
        :class="{ drift: prefs.motion }"
        :aria-label="prefs.announce === 'With names' ? r.name + ' ' + r.value : r.value"
        >{{ r.value }} <small>{{ r.name }}</small></span
      ></TransitionGroup
    >
  </div>
  <div class="spoken" v-if="captions.text.value || captions.status.value">
    <span :style="captions.style.value">{{ captions.text.value || captions.status.value }}</span>
  </div>
</template>
