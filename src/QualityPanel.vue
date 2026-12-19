<script setup lang="ts" vapor>
import { computed, ref, watchEffect, shallowRef } from 'vue'
import { cameraBudget, defaultQuality, type Quality, type CameraMode } from './quality'
import { sampleConnection, type Reading } from './statistics'
import type { Person } from './call'
const props = defineProps<{
  preferences: Quality
  mode: CameraMode
  cameraRate: number
  count: number
  active: boolean
  connections: () => { pc: RTCPeerConnection; person: Person }[]
  /** One section as a page of its own (no tab control). */
  section?: 'Video' | 'Audio' | 'Live stats'
}>()
const emit = defineEmits<{ change: [settings: Partial<Quality>]; done: [] }>()
const tab = ref<string>(props.section ?? 'Video')
// The call sheet animates its own height (motion.ts). Switching tabs used to resize it twice:
// once when the old tab left and again when the new one arrived. Hold the old height while
// the old tab fades out, then hand over the new height in a single step.
const fit = ref<HTMLElement>()
function holdHeight() {
  const box = fit.value
  if (!box) return
  box.style.height = box.offsetHeight + 'px'
  box.style.overflow = 'hidden'
}
function growTo(el: Element) {
  const box = fit.value
  if (!box) return
  box.style.height = (el as HTMLElement).offsetHeight + 'px'
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      box.style.height = ''
      box.style.overflow = ''
    }),
  )
}
const tabs = computed(() => (props.active ? ['Video', 'Audio', 'Live stats'] : ['Video', 'Audio']))
const fields = [
  { name: 'Send resolution', key: 'send', choices: [0, 360, 720, 1080], unit: 'p' },
  { name: 'Receive resolution', key: 'receive', choices: [0, 360, 720, 1080], unit: 'p' },
  { name: 'Send FPS', key: 'fps', choices: [0, 15, 30, 60], unit: ' fps' },
  { name: 'Receive FPS', key: 'receiveFps', choices: [0, 15, 30, 60], unit: ' fps' },
  {
    name: 'Total video upload',
    key: 'upload',
    choices: [0, 500000, 2000000, 4000000],
    unit: ' Mbps',
  },
] as const
const rates = [
  { label: 'Auto', value: 0 },
  { label: 'Data saver', value: 24000 },
  { label: 'Voice', value: 48000 },
  { label: 'High', value: 96000 },
]
const switches = [
  { name: 'Echo cancellation', key: 'echoCancellation' },
  { name: 'Noise suppression', key: 'noiseSuppression' },
  { name: 'Automatic gain', key: 'autoGainControl' },
] as const
const supported = navigator.mediaDevices?.getSupportedConstraints?.()
const available = switches.filter((item) => supported?.[item.key])
const target = computed(() => cameraBudget(props.count, props.preferences, props.mode))
const limit = computed(() => {
  const group = cameraBudget(props.count, props.preferences)
  if (group.fps > target.value.fps) return 'Effects limit video to ' + target.value.fps + ' fps.'
  if (props.preferences.fps > group.fps)
    return 'Sending to ' + props.count + ' people limits video to ' + group.fps + ' fps.'
  if (props.cameraRate && props.cameraRate + 0.5 < target.value.fps)
    return 'Camera reports ' + Math.round(props.cameraRate) + ' fps at this resolution.'
  if (props.preferences.fps === 60 || props.preferences.receiveFps === 60)
    return props.active
      ? '60 fps is a one-to-one target. Check Live stats for the actual rate.'
      : '60 fps is a one-to-one target.'
  return ''
})
const reports = shallowRef<Reading[]>([])
watchEffect((cleanup) => {
  if (tab.value !== 'Live stats') return
  if (!props.active) {
    tab.value = 'Video'
    return
  }
  const read = sampleConnection()
  let timer = 0,
    closed = false
  async function sample() {
    if (!document.hidden) {
      const links = props.connections().filter((l) => l.person.connected)
      const result = await Promise.all(links.map(read))
      if (closed) return
      reports.value = result
    }
    timer = window.setTimeout(sample, 2000)
  }
  void sample()
  cleanup(() => {
    closed = true
    clearTimeout(timer)
    reports.value = []
  })
})
</script>
<template>
  <div v-if="!section" role="group" aria-label="Quality controls" class="quality-tabs">
    <button
      type="button"
      v-for="name in tabs"
      :key="name"
      :aria-pressed="tab === name"
      @click="tab = name"
    >
      {{ name }}
    </button>
  </div>
  <div ref="fit" class="quality-fit">
    <Transition name="pop" mode="out-in" @before-leave="holdHeight" @enter="growTo">
      <div class="stack quality" :key="tab">
        <template v-if="tab === 'Video'">
          <div class="quality-target" aria-live="polite">
            <p :key="target.width + '-' + target.fps">
              Camera target ·
              <span>{{ target.width }} × {{ target.height }} at {{ target.fps }} fps</span>
            </p>
            <Transition name="pop"
              ><p v-if="limit" :key="limit">{{ limit }}</p></Transition
            >
          </div>
          <div v-for="field in fields" :key="field.key" role="group" :aria-label="field.name">
            <div class="quality-head">
              <h3>{{ field.name }}</h3>
              <button
                type="button"
                v-if="'extra' in field"
                :aria-pressed="preferences[field.key] === field.extra"
                @click="
                  emit('change', {
                    [field.key]: field.extra === -1 && preferences.receive === -1 ? 0 : field.extra,
                  })
                "
              >
                {{ field.extra === -1 ? 'Audio only' : 'Auto' }}
              </button>
            </div>
            <div class="quality-choices" :class="{ pairs: field.key === 'upload' }">
              <button
                v-for="value in field.choices"
                type="button"
                :key="value"
                :aria-pressed="preferences[field.key] === value"
                @click="emit('change', { [field.key]: value })"
              >
                {{
                  value === 0
                    ? 'Auto'
                    : (value as number) === -1
                      ? 'Audio only'
                      : (field.key === 'upload' ? value / 1000000 : value) + field.unit
                }}
              </button>
            </div>
          </div>
          <p>
            Send sets your limits. Receive asks each person to limit what they send you. Camera support,
            effects, group size and bandwidth can lower the actual rate.
          </p>
        </template>
        <template v-else-if="tab === 'Audio'">
          <div role="group" aria-label="Microphone bitrate">
            <div class="quality-head">
              <h3>Microphone bitrate</h3>
            </div>
            <div class="quality-choices">
              <button
                type="button"
                v-for="rate in rates"
                :key="rate.value"
                :aria-pressed="preferences.audio === rate.value"
                @click="emit('change', { audio: rate.value })"
              >
                {{ rate.label }}
              </button>
            </div>
          </div>
          <p v-if="!preferences.audio">
            Auto adjusts to the call: up to 64 kbps one to one, 48 kbps in small groups and 32 kbps in
            larger ones, and less on a weak connection.
          </p>
          <p v-else>
            Up to {{ preferences.audio / 1000 }} kbps per person. Voice is tuned for speech. High allows
            more detail on a stable connection.
          </p>
          <div v-if="available.length" class="rows">
            <button
              v-for="item in available"
              type="button"
              role="switch"
              :key="item.key"
              :aria-checked="preferences[item.key]"
              @click="emit('change', { [item.key]: !preferences[item.key] })"
            >
              {{ item.name }} <i></i>
            </button>
          </div>
          <p v-if="available.length">
            Use headphones before turning off echo cancellation. The browser may adjust microphone
            processing.
          </p>
          <p v-else>This browser manages microphone processing.</p>
        </template>
        <template v-else>
          <p v-if="!reports.length">Join a call with another person to see live measurements.</p>
          <template v-else>
            <p>
              Updated every two seconds. Ping is the round-trip time. Loss and jitter describe incoming
              media.
            </p>
            <section class="quality-stats" v-for="report in reports" :key="report.id">
              <h3>{{ report.name }}</h3>
              <p v-if="report.network">{{ report.network }}</p>
              <strong v-if="report.outgoing.length">Sending</strong>
              <p v-for="item in report.outgoing" :key="item.split(' ')[0]">{{ item }}</p>
              <strong v-if="report.incoming.length">Receiving</strong>
              <p v-for="item in report.incoming" :key="item.split(' ')[0]">{{ item }}</p>
              <p v-if="!report.incoming.length && !report.outgoing.length">No media flowing yet.</p>
            </section>
          </template>
        </template>
      </div>
    </Transition>
  </div>
  <button
    v-if="tab !== 'Live stats'"
    class="reset-quality"
    type="button"
    @click="emit('change', defaultQuality())"
  >
    Restore automatic settings
  </button>
  <button type="button" class="pill primary" @click="emit('done')">Done</button>
</template>
