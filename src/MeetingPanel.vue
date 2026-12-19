<script setup lang="ts" vapor>
import { ref, computed, watch } from 'vue'
import {
  X,
  Search,
  Timer,
  Pin,
  PinOff,
  UserRoundPlus,
  CircleDot,
  Monitor,
  Keyboard,
  Settings,
  FileText,
  Check,
  Hand,
  AudioLines,
  ChevronLeft,
  ChevronRight,
} from 'lucide'
import type { Person } from './call'
import type { InviteState } from './dial'
import type { LayoutMode } from './layout'
import type { Options } from './library'
import type { Quality, CameraMode } from './quality'
import type { useDevices } from './devices'
import type { useCaptions } from './captions'
import type { useTimer } from './session'
import { settingsTabs } from './settingsTabs'
import { noteCopied } from './clipboardTarget'
import Icon from './Icon.vue'
import CallLayoutPanel from './CallLayoutPanel.vue'
import QualityPanel from './QualityPanel.vue'
import CallSettings from './CallSettings.vue'
import PanelDial from './PanelDial.vue'

export type Panel = 'People' | 'Meeting tools' | 'Timer' | 'Meeting details' | 'Keyboard shortcuts' | ''
type SubPage =
  '' | 'Live captions' | 'Timer' | 'Adjust view' | 'Quality' | 'Keyboard shortcuts' | 'Call settings'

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
  layoutMode: LayoutMode
  fill: boolean
  count: number
  preferences: Quality
  cameraMode: CameraMode
  cameraRate: number
  active: boolean
  connections: () => { pc: RTCPeerConnection; person: Person }[]
  options: Options
  devices: ReturnType<typeof useDevices>
  captions: ReturnType<typeof useCaptions>
  canNotify: boolean
  needsHomeScreen?: boolean
  canInstall?: boolean
  alertsHelp?: string
  dialState?: InviteState
  dialPeer?: string
  dialStartedAt?: number
  dialMessage?: string
  ownCode?: string
  currentRoom?: string
}>()
defineEmits<{
  close: []
  pin: [id: string]
  invite: []
  dial: [target: string]
  cancelDial: []
  clearDial: []
  switch: [panel: Panel]
  record: []
  lower: []
  chooseLayout: [view: LayoutMode]
  'update:fill': [value: boolean]
  quality: [value: Partial<Quality>]
  toggleCaptions: []
  speaker: [value: string]
  test: []
  background: []
  notify: []
  install: []
  changeOptions: [fields: Partial<Options>]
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
    noteCopied(props.link)
    copied.value = true
  } catch {
    document.querySelector<HTMLInputElement>('.joining-info')?.select()
  }
}

const sub = ref<SubPage>('')
const settingsTab = ref('')
const returning = ref(false)
const animateSlide = ref(false)

watch(
  () => props.panel,
  () => {
    animateSlide.value = false
    returning.value = false
    sub.value = ''
    settingsTab.value = ''
  },
)

const activeView = computed(() => {
  if (props.panel === 'Meeting tools') {
    if (sub.value === 'Call settings' && settingsTab.value) return 'settings:' + settingsTab.value
    return sub.value || 'Meeting tools'
  }
  return props.panel
})

const heading = computed(() => {
  if (props.panel === 'Meeting tools') {
    if (sub.value === 'Call settings' && settingsTab.value) return settingsTab.value
    if (sub.value === 'Quality') return 'Quality & live stats'
    return sub.value || 'Meeting tools'
  }
  return props.panel
})

const canGoBack = computed(() => props.panel === 'Meeting tools' && (!!sub.value || !!settingsTab.value))
const backLabel = computed(() => {
  if (props.panel === 'Meeting tools') {
    if (sub.value === 'Call settings' && settingsTab.value) return 'Settings'
    if (sub.value) return 'Tools'
  }
  return 'Back'
})

function push(next: SubPage) {
  animateSlide.value = true
  returning.value = false
  sub.value = next
  settingsTab.value = ''
}
function pushSettings(tab: string) {
  animateSlide.value = true
  returning.value = false
  settingsTab.value = tab
}
function goBack() {
  if (!canGoBack.value) return
  animateSlide.value = true
  returning.value = true
  if (settingsTab.value) settingsTab.value = ''
  else sub.value = ''
}

// Swipe right on the panel body to pop back, matching mobile Settings navigation.
// Also guard the left edge on touch devices so iOS Safari does not trigger browser back.
let swipeStartX = 0,
  swipeStartY = 0,
  swipePointer = -1
function onPointerDown(e: PointerEvent) {
  if (!canGoBack.value || e.button !== 0) return
  const target = e.target as Element | null
  if (target?.closest('input, textarea, select, [role="slider"]')) return
  swipePointer = e.pointerId
  swipeStartX = e.clientX
  swipeStartY = e.clientY
}
function onPointerUp(e: PointerEvent) {
  if (e.pointerId !== swipePointer) return
  swipePointer = -1
  const dx = e.clientX - swipeStartX
  const dy = Math.abs(e.clientY - swipeStartY)
  if (dx > 56 && dx > dy * 1.4) goBack()
}
function onPointerCancel(e: PointerEvent) {
  if (e.pointerId === swipePointer) swipePointer = -1
}
function onTouchStart(e: TouchEvent) {
  if (!canGoBack.value || e.touches.length !== 1) return
  const target = e.target as Element | null
  if (
    e.touches[0].clientX <= 30 &&
    !target?.closest('button, a, input, textarea, select, label, [role="slider"]')
  ) {
    e.preventDefault()
  }
}
</script>
<template>
  <aside
    class="meeting-panel"
    :class="{ returning, 'has-back': canGoBack, 'no-slide': !animateSlide }"
    :aria-label="heading"
  >
    <div class="rail-head" :class="{ nested: canGoBack }">
      <button
        v-if="canGoBack"
        type="button"
        class="rail-back"
        aria-label="Back"
        :title="'Back to ' + backLabel"
        @click="goBack"
      >
        <Icon :icon="ChevronLeft" /><span class="back-label">{{ backLabel }}</span>
      </button>
      <h2>{{ heading }}</h2>
      <button type="button" aria-label="Close panel" @click="$emit('close')"><Icon :icon="X" /></button>
    </div>
    <div
      class="rail-viewport"
      @touchstart="onTouchStart"
      @pointerdown="onPointerDown"
      @pointerup="onPointerUp"
      @pointercancel="onPointerCancel"
    >
      <Transition name="rail-slide">
        <div class="rail-body" :key="activeView">
          <template v-if="activeView === 'People'">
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
            <h3>Call or join</h3>
            <PanelDial
              :state="dialState"
              :peer="dialPeer"
              :started-at="dialStartedAt"
              :message="dialMessage"
              :reset-key="panel"
              :own-code="ownCode"
              :current-room="currentRoom"
              @dial="$emit('dial', $event)"
              @cancel="$emit('cancelDial')"
              @clear="$emit('clearDial')"
            />
            <button
              v-if="!testCall"
              type="button"
              class="panel-primary panel-foot"
              @click="$emit('invite')"
            >
              <Icon :icon="UserRoundPlus" />Add people
            </button>
          </template>

          <template v-else-if="activeView === 'Meeting tools'">
            <div class="rail-group">
              <button v-if="recordable" type="button" class="rail-row" @click="$emit('record')">
                <Icon :icon="CircleDot" /><span>Record call</span><Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="rail-row" @click="push('Live captions')">
                <Icon :icon="FileText" /><span>Live captions</span><Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="rail-row" @click="push('Timer')">
                <Icon :icon="Timer" /><span>Timer</span><Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="rail-row" @click="push('Adjust view')">
                <Icon :icon="Monitor" /><span>Adjust view</span><Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="rail-row" @click="push('Quality')">
                <Icon :icon="AudioLines" /><span>Quality and live stats</span
                ><Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="rail-row" @click="push('Keyboard shortcuts')">
                <Icon :icon="Keyboard" /><span>Keyboard shortcuts</span><Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="rail-row" @click="push('Call settings')">
                <Icon :icon="Settings" /><span>Call settings</span><Icon :icon="ChevronRight" />
              </button>
            </div>
          </template>

          <template v-else-if="activeView === 'Live captions'">
            <CallSettings
              class="rail-settings"
              :options="options"
              :devices="devices"
              :quality="preferences"
              start="Captions"
              :captions="captions"
              :active="active"
              :can-notify="canNotify"
              :needs-home-screen="needsHomeScreen"
              :can-install="canInstall"
              :alerts-help="alertsHelp"
              @speaker="$emit('speaker', $event)"
              @test="$emit('test')"
              @background="$emit('background')"
              @notify="$emit('notify')"
              @install="$emit('install')"
              @change="$emit('changeOptions', $event)"
              @quality="$emit('quality', $event)"
              @done="goBack"
            />
          </template>

          <template v-else-if="activeView === 'Timer'">
            <p class="rail-note">This timer runs on your device.</p>
            <h2 v-if="timer.running.value" class="timer-readout">
              {{ Math.floor(timer.seconds.value / 60) }}:{{
                String(timer.seconds.value % 60).padStart(2, '0')
              }}
            </h2>
            <form v-else class="timer-form" @submit.prevent="timer.start(min * 60 + sec)">
              <label
                >Minutes<input v-model.number="min" type="number" min="0" max="5998" required
              /></label>
              <label
                >Seconds<input v-model.number="sec" type="number" min="0" max="59" required
              /></label>
              <button type="submit" class="panel-primary" :disabled="!(min || sec)">Start</button>
            </form>
            <button v-if="timer.running.value" type="button" @click="timer.clear">Cancel timer</button>
          </template>

          <template v-else-if="activeView === 'Adjust view'">
            <CallLayoutPanel
              :mode="layoutMode"
              :pins="pins"
              :fill="fill"
              :audio-only="preferences.receive === -1"
              :count="count"
              @choose="$emit('chooseLayout', $event)"
              @update:fill="$emit('update:fill', $event)"
              @update:audio-only="$emit('quality', { receive: $event ? -1 : 0 })"
            />
          </template>

          <template v-else-if="activeView === 'Quality'">
            <div class="rail-quality">
              <QualityPanel
                :preferences="preferences"
                :mode="cameraMode"
                :camera-rate="cameraRate"
                :count="count"
                :active="active"
                :connections="connections"
                @change="$emit('quality', $event)"
                @done="goBack"
              />
            </div>
          </template>

          <template v-else-if="activeView === 'Keyboard shortcuts'">
            <p class="rail-note">Use Control or Command with these keys.</p>
            <div class="rows rail-card shortcut-list">
              <div class="shortcut-row"><span>Toggle microphone</span><kbd>D</kbd></div>
              <div class="shortcut-row"><span>Toggle camera</span><kbd>E</kbd></div>
              <div class="shortcut-row"><span>Raise or lower hand</span><kbd>Shift + H</kbd></div>
            </div>
          </template>

          <template v-else-if="activeView === 'Call settings'">
            <div class="rail-group">
              <button
                type="button"
                class="rail-row"
                v-for="[label, icon] in settingsTabs"
                :key="label"
                @click="pushSettings(label)"
              >
                <Icon :icon="icon" /><span>{{ label }}</span
                ><Icon :icon="ChevronRight" />
              </button>
            </div>
          </template>

          <template v-else-if="activeView.startsWith('settings:')">
            <CallSettings
              class="rail-settings"
              :options="options"
              :devices="devices"
              :quality="preferences"
              :start="settingsTab"
              :captions="captions"
              :active="active"
              :can-notify="canNotify"
              :needs-home-screen="needsHomeScreen"
              :can-install="canInstall"
              :alerts-help="alertsHelp"
              @speaker="$emit('speaker', $event)"
              @test="$emit('test')"
              @background="$emit('background')"
              @notify="$emit('notify')"
              @install="$emit('install')"
              @change="$emit('changeOptions', $event)"
              @quality="$emit('quality', $event)"
              @done="goBack"
            />
          </template>

          <template v-else-if="activeView === 'Meeting details'">
            <h3>Joining info</h3>
            <template v-if="link">
              <input
                readonly
                class="joining-info"
                :value="link"
                aria-label="Meeting link"
                @focus="($event.target as HTMLInputElement).select()"
              />
              <button type="button" @click="copy">
                <Icon :icon="copied ? Check : FileText" />{{ copied ? 'Copied' : 'Copy joining info' }}
              </button>
            </template>
            <p v-else>
              {{
                testCall
                  ? 'Only you can see this call.'
                  : 'Invite another person with an offer and reply.'
              }}
            </p>
            <h3>Call or join</h3>
            <PanelDial
              :state="dialState"
              :peer="dialPeer"
              :started-at="dialStartedAt"
              :message="dialMessage"
              :reset-key="panel"
              :own-code="ownCode"
              :current-room="currentRoom"
              @dial="$emit('dial', $event)"
              @cancel="$emit('cancelDial')"
              @clear="$emit('clearDial')"
            />
            <button v-if="!testCall" type="button" @click="$emit('invite')">
              <Icon :icon="UserRoundPlus" />Add people
            </button>
          </template>
        </div>
      </Transition>
    </div>
  </aside>
</template>
