<script setup lang="ts" vapor>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Radar, Phone, X, MapPin } from 'lucide'
import Icon from './Icon.vue'
import { range, type Nearby, type Neighbour } from './nearby'
const props = defineProps<{ nearby: Nearby; name: string; ready: boolean }>()
const emit = defineEmits<{ dial: [person: Neighbour]; close: [] }>()
const { stage, error, people, deadline, supported, start, stop } = props.nearby
const alias = ref(props.name)
const seconds = ref(0)
watch(
  deadline,
  (value, _, clean) => {
    if (!value) return
    const update = () => {
      seconds.value = Math.max(0, Math.ceil((value - Date.now()) / 1000))
    }
    update()
    const timer = window.setInterval(update, 1000)
    clean(() => clearInterval(timer))
  },
  { immediate: true },
)
function hide() {
  if (document.hidden) stop()
}
function escape(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
}
onMounted(() => {
  document.addEventListener('visibilitychange', hide)
  document.addEventListener('keydown', escape)
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', hide)
  document.removeEventListener('keydown', escape)
  stop()
})
</script>
<template>
  <section class="near-panel" aria-label="People nearby">
    <div class="near-title">
      <Icon :icon="Radar" />
      <h1>Nearby</h1>
      <button type="button" class="dock-tray-close" aria-label="Close Nearby" @click="emit('close')">
        <Icon :icon="X" />
      </button>
    </div>
    <p v-if="!supported">
      This browser needs location support and a secure connection. You can still dial a code.
    </p>
    <template v-else>
      <form v-if="stage === 'off'" @submit.prevent="start(alias)">
        <p>
          For two minutes, people who also turn this on within about {{ range }} m can see this name.
          Ripple checks your location once and shares a rounded area with the call service.
        </p>
        <label
          >Name to show<input
            v-model="alias"
            maxlength="32"
            autocomplete="off"
            placeholder="Your name"
            required
        /></label>
        <p>
          Location and names can be inaccurate. Only dial someone you recognize. They’ll see your code
          when you call.
        </p>
        <button type="submit" class="new-action" :disabled="!alias.trim() || !ready">
          <Icon :icon="MapPin" />{{ ready ? 'Find people nearby' : 'Connecting' }}
        </button>
      </form>
      <template v-else>
        <div class="near-progress">
          <span role="status">{{
            stage === 'locating'
              ? 'Checking location'
              : stage === 'connecting'
                ? 'Connecting'
                : 'Visible as ' + alias.trim()
          }}</span><span v-if="stage === 'visible'"
            >{{ Math.floor(seconds / 60) }}:{{ String(seconds % 60).padStart(2, '0') }}</span
          >
          <button type="button" @click="stop()">Stop</button>
        </div>
        <p v-if="stage === 'visible' && !people.length">
          No one nearby is visible yet. Keep this page open while the other person turns on Nearby.
        </p>
        <TransitionGroup name="pop">
          <button
            type="button"
            v-for="person in people"
            :key="person.id"
            class="neighbour"
            :aria-label="'Dial ' + person.name"
            @click="emit('dial', person)"
          >
            <span>{{ person.name.substring(0, 1).toUpperCase() }}</span><bdi>{{ person.name }}</bdi
            ><Icon :icon="Phone" />Dial
          </button>
        </TransitionGroup>
      </template>
      <p v-if="error" role="status">{{ error }}</p>
    </template>
  </section>
</template>
