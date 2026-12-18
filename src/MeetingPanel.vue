<script setup lang="ts" vapor>
import { ref, computed } from 'vue'
import {
  X,
  Search,
  Timer,
  Pin,
  PinOff,
  UserRoundPlus,
  CircleDot,
  Monitor,
  Clock,
  Keyboard,
  Settings,
  FileText,
  Check,
  Hand,
  AudioLines,
} from 'lucide'
import type { Person } from './call'
import Icon from './Icon.vue'
import type { useTimer } from './session'
export type Panel = 'People' | 'Meeting tools' | 'Timer' | 'Meeting details' | 'Keyboard shortcuts' | ''
const props = defineProps<{
  panel: Panel
  people: Person[]
  name: string
  pins: string[]
  recordable: boolean
  timer: ReturnType<typeof useTimer>
  link: string
  testCall: boolean
  hand: boolean
}>()
defineEmits<{
  close: []
  pin: [id: string]
  invite: []
  switch: [panel: Panel]
  record: []
  quality: []
  settings: []
  layout: []
  lower: []
  captions: []
}>()
const filter = ref('')
const matches = computed(() =>
  [{ id: 'self', name: props.name || 'You', hand: props.hand }, ...props.people].filter((p) =>
    p.name.toLowerCase().includes(filter.value.toLowerCase()),
  ),
)
const min = ref(5),
  sec = ref(0)
const copied = ref(false)
async function copy() {
  try {
    await navigator.clipboard.writeText(props.link)
    copied.value = true
  } catch {
    document.querySelector<HTMLInputElement>('.joining-info')?.select()
  }
}
</script>
<template>
  <aside class="meeting-panel" :aria-label="panel">
    <div class="rail-head">
      <h2>{{ panel }}</h2>
      <button type="button" aria-label="Close panel" @click="$emit('close')"><Icon :icon="X" /></button>
    </div>
    <div class="rail-body" :key="panel">
      <template v-if="panel === 'People'">
        <label class="panel-search">
          <Icon :icon="Search" />
          <input
            type="search"
            placeholder="Search for people"
            aria-label="Search for people"
            v-model="filter"
          />
        </label>
        <h3>Contributors ({{ people.length + 1 }})</h3>
        <button
          v-for="p in matches"
          :key="p.id"
          type="button"
          :disabled="!people.length"
          :aria-pressed="pins.includes(p.id)"
          @click="$emit('pin', p.id)"
        >
          <b>{{ p.name.slice(0, 1).toUpperCase() }}</b><span
            >{{ p.name }}{{ p.id === 'self' && name ? ' (You)' : '' }}</span
          ><Icon v-if="p.hand" :icon="Hand" /><Icon :icon="pins.includes(p.id) ? PinOff : Pin" />
        </button>
        <button v-if="hand" type="button" @click="$emit('lower')">Lower my hand</button>
        <button v-if="!testCall" type="button" class="panel-primary panel-foot" @click="$emit('invite')">
          <Icon :icon="UserRoundPlus" />Add people
        </button>
      </template>
      <template v-else-if="panel === 'Meeting tools'">
        <button type="button" v-if="recordable" @click="$emit('record')">
          <Icon :icon="CircleDot" />Record call
        </button>
        <button type="button" @click="$emit('captions')"><Icon :icon="FileText" />Live captions</button>
        <button type="button" @click="$emit('switch', 'Timer')"><Icon :icon="Timer" />Timer</button>
        <button type="button" @click="$emit('layout')"><Icon :icon="Monitor" />Adjust view</button>
        <button type="button" @click="$emit('quality')">
          <Icon :icon="AudioLines" />Quality and live stats
        </button>
        <button type="button" @click="$emit('switch', 'Keyboard shortcuts')">
          <Icon :icon="Keyboard" />Keyboard shortcuts
        </button>
        <button type="button" @click="$emit('settings')"><Icon :icon="Settings" />Call settings</button>
      </template>
      <template v-else-if="panel === 'Timer'">
        <p>This timer runs on your device.</p>
        <h2 v-if="timer.running.value">
          {{ Math.floor(timer.seconds.value / 60) }}:{{
            String(timer.seconds.value % 60).padStart(2, '0')
          }}
        </h2>
        <form v-else class="timer-form" @submit.prevent="timer.start(min * 60 + sec)">
          <label>Minutes<input v-model.number="min" type="number" min="0" max="5998" required /></label>
          <label>Seconds<input v-model.number="sec" type="number" min="0" max="59" required /></label>
          <button type="submit" class="panel-primary" :disabled="!(min || sec)">Start</button>
        </form>
        <button v-if="timer.running.value" type="button" @click="timer.clear">Cancel timer</button>
        <button type="button" @click="$emit('switch', 'Meeting tools')">Back to tools</button>
      </template>
      <template v-else-if="panel === 'Meeting details'">
        <h3>Joining info</h3>
        <template v-if="link"
          ><input
            readonly
            class="joining-info"
            :value="link"
            aria-label="Meeting link"
            @focus="($event.target as HTMLInputElement).select()"
          />
          <button type="button" @click="copy">
            <Icon :icon="copied ? Check : FileText" />{{ copied ? 'Copied' : 'Copy joining info' }}
          </button></template
        >
        <p v-else>
          {{
            testCall
              ? 'Only you can see this test call.'
              : 'Invite another person with an offer and reply.'
          }}
        </p>
        <button v-if="!testCall" type="button" @click="$emit('invite')">
          <Icon :icon="UserRoundPlus" />Add people
        </button>
      </template>
      <template v-else>
        <p>Use Control or Command with these keys.</p>
        <p>D — Toggle microphone</p>
        <p>E — Toggle camera</p>
        <p>Shift + H — Raise or lower hand</p>
        <button type="button" @click="$emit('switch', 'Meeting tools')">
          <Icon :icon="Clock" />Back to tools
        </button>
      </template>
    </div>
  </aside>
</template>
