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
  ShieldCheck,
  Lock,
  LockOpen,
  DoorOpen,
  LayoutGrid,
  MessageSquare,
  ThumbsUp,
  Download,
  UserX,
  Star,
  MicOff,
  PhoneOff,
  Megaphone,
  Crown,
} from 'lucide'
import type { BreakoutRoom, Person, RoomPolicy } from './call'
import type { QaItem } from './collab'
import type { SafetyNumber } from './e2ee'
import { encodedTransformSupported } from './e2ee'
import { stickers } from './messages'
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
import Stepper from './Stepper.vue'

export type Panel = 'People' | 'Meeting tools' | 'Timer' | 'Meeting details' | 'Keyboard shortcuts' | ''
type SubPage =
  | ''
  | 'Live captions'
  | 'Timer'
  | 'Adjust view'
  | 'Quality'
  | 'Keyboard shortcuts'
  | 'Call settings'
  | 'Q&A'
  | 'Breakout rooms'
  | 'Security'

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
  isInstalled?: boolean
  alertsHelp?: string
  dialState?: InviteState
  dialPeer?: string
  dialStartedAt?: number
  dialMessage?: string
  ownCode?: string
  currentRoom?: string
  selfId?: string
  policy?: RoomPolicy
  qaItems?: QaItem[]
  safetyNumber?: SafetyNumber | null
  e2eeActive?: boolean
  inBreakout?: string
  togetherMode?: boolean
}>()
const emit = defineEmits<{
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
  'update:togetherMode': [value: boolean]
  handoff: []
  quality: [value: Partial<Quality>]
  toggleCaptions: []
  speaker: [value: string]
  test: []
  background: []
  notify: []
  install: []
  changeOptions: [fields: Partial<Options>]
  mod: [cmd: Record<string, unknown>]
  joinBreakout: [room: BreakoutRoom]
  leaveBreakout: []
  qaAdd: [text: string]
  qaVote: [id: string]
  qaAnswer: [id: string, answered: boolean]
  qaRemove: [id: string]
  exportAttendance: [format: 'csv' | 'json']
  refreshSafety: []
  applyE2ee: [passphrase: string]
}>()

const isHost = computed(
  () => !!props.selfId && (!props.policy?.host || props.policy.host === props.selfId),
)
const isMod = computed(
  () => isHost.value || (!!props.selfId && !!props.policy?.cohosts?.includes(props.selfId)),
)
const passcodeDraft = ref('')
const qaDraft = ref('')
const breakoutCount = ref(2)
const broadcastDraft = ref('')
const e2eePassphrase = ref('')
const sortedQa = computed(() =>
  [...(props.qaItems ?? [])].sort((a, b) => {
    if (a.answered !== b.answered) return a.answered ? 1 : -1
    return b.votes.length - a.votes.length || a.at - b.at
  }),
)
function submitQa() {
  const clean = qaDraft.value.trim()
  if (!clean) return
  emit('qaAdd', clean)
  qaDraft.value = ''
}
function submitBroadcast() {
  const clean = broadcastDraft.value.trim()
  if (!clean) return
  emit('mod', { action: 'breakout-broadcast', text: clean })
  broadcastDraft.value = ''
}
function savePasscode() {
  emit('mod', { action: 'passcode', passcode: passcodeDraft.value.trim() })
}
function submitE2ee() {
  if (!e2eePassphrase.value.trim()) return
  emit('applyE2ee', e2eePassphrase.value.trim())
}
function openSecurity() {
  push('Security')
  emit('refreshSafety')
}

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
            <div v-if="isMod && policy?.waiting?.length" class="mod-card waiting-card">
              <h3>Waiting room ({{ policy.waiting.length }})</h3>
              <div v-for="guest in policy.waiting" :key="guest.id" class="waiting-guest-row">
                <span>{{ guest.name || 'Guest' }}</span>
                <div class="waiting-guest-btns">
                  <button
                    type="button"
                    class="pill primary"
                    @click="$emit('mod', { action: 'admit', target: guest.id })"
                  >
                    Admit
                  </button>
                  <button
                    type="button"
                    class="pill secondary"
                    @click="$emit('mod', { action: 'deny', target: guest.id })"
                  >
                    Deny
                  </button>
                </div>
              </div>
            </div>
            <h3>Contributors ({{ people.length + 1 }})</h3>
            <div v-for="p in matches" :key="p.id" class="person-entry">
              <button
                type="button"
                class="person-main-btn"
                :disabled="!people.length"
                :aria-pressed="pins.includes(p.id)"
                @click="$emit('pin', p.id)"
              >
                <b>{{ p.name.slice(0, 1).toUpperCase() }}</b><span
                  >{{ p.name }}{{ p.id === 'self' && name ? ' (You)' : '' }}
                  <em v-if="policy?.host === (p.id === 'self' ? selfId : p.id)" class="role-badge"
                    >Host</em
                  >
                  <em
                    v-else-if="policy?.cohosts?.includes(p.id === 'self' ? selfId || '' : p.id)"
                    class="role-badge"
                    >Co-host</em
                  >
                  <em
                    v-if="policy?.spotlight === (p.id === 'self' ? selfId : p.id)"
                    class="role-badge spotlight"
                    >Spotlight</em
                  ></span
                ><Icon v-if="p.hand" :icon="Hand" /><Icon :icon="pins.includes(p.id) ? PinOff : Pin" />
              </button>
              <div v-if="isMod && p.id !== 'self' && !testCall" class="person-mod-actions">
                <button
                  type="button"
                  class="icon-ghost"
                  :title="policy?.spotlight === p.id ? 'Clear spotlight' : 'Spotlight for everyone'"
                  @click="
                    $emit('mod', {
                      action: 'spotlight',
                      target: policy?.spotlight === p.id ? '' : p.id,
                    })
                  "
                >
                  <Icon :icon="Star" />
                </button>
                <button
                  v-if="isHost"
                  type="button"
                  class="icon-ghost"
                  :title="policy?.cohosts?.includes(p.id) ? 'Remove co-host' : 'Make co-host'"
                  @click="
                    $emit('mod', {
                      action: policy?.cohosts?.includes(p.id) ? 'demote' : 'promote',
                      target: p.id,
                    })
                  "
                >
                  <Icon :icon="Crown" />
                </button>
                <button
                  type="button"
                  class="icon-ghost danger"
                  title="Remove from meeting"
                  @click="$emit('mod', { action: 'kick', target: p.id })"
                >
                  <Icon :icon="UserX" />
                </button>
              </div>
            </div>
            <button v-if="hand" type="button" @click="$emit('lower')">Lower my hand</button>
            <div v-if="isMod && !testCall" class="mod-card">
              <h3>Host controls</h3>
              <div class="mod-grid">
                <button
                  type="button"
                  class="stage-chip"
                  :aria-pressed="policy?.locked"
                  @click="$emit('mod', { action: 'lock', enabled: !policy?.locked })"
                >
                  <Icon :icon="policy?.locked ? Lock : LockOpen" />{{
                    policy?.locked ? 'Locked' : 'Lock room'
                  }}
                </button>
                <button
                  type="button"
                  class="stage-chip"
                  :aria-pressed="policy?.lobby"
                  @click="$emit('mod', { action: 'lobby', enabled: !policy?.lobby })"
                >
                  <Icon :icon="DoorOpen" />Waiting room
                </button>
                <button type="button" class="stage-chip" @click="$emit('mod', { action: 'mute-all' })">
                  <Icon :icon="MicOff" />Mute all
                </button>
                <button
                  type="button"
                  class="stage-chip"
                  @click="$emit('mod', { action: 'lower-all-hands' })"
                >
                  <Icon :icon="Hand" />Lower hands
                </button>
                <button
                  type="button"
                  class="stage-chip"
                  :aria-pressed="policy?.disallowUnmute"
                  @click="$emit('mod', { action: 'policy', disallowUnmute: !policy?.disallowUnmute })"
                >
                  Lock mics
                </button>
                <button
                  type="button"
                  class="stage-chip"
                  :aria-pressed="policy?.disableChat"
                  @click="$emit('mod', { action: 'policy', disableChat: !policy?.disableChat })"
                >
                  Disable chat
                </button>
                <button
                  type="button"
                  class="stage-chip"
                  :aria-pressed="policy?.disableVideo"
                  @click="$emit('mod', { action: 'policy', disableVideo: !policy?.disableVideo })"
                >
                  Disable video
                </button>
                <button
                  type="button"
                  class="stage-chip"
                  :aria-pressed="policy?.disableScreenShare"
                  @click="
                    $emit('mod', {
                      action: 'policy',
                      disableScreenShare: !policy?.disableScreenShare,
                    })
                  "
                >
                  Lock screen share
                </button>
                <button
                  type="button"
                  class="stage-chip"
                  :aria-pressed="policy?.lockCollab"
                  @click="$emit('mod', { action: 'policy', lockCollab: !policy?.lockCollab })"
                >
                  Lock board &amp; notes
                </button>
                <button
                  v-if="isHost"
                  type="button"
                  class="stage-chip danger"
                  @click="$emit('mod', { action: 'end-all' })"
                >
                  <Icon :icon="PhoneOff" />End for all
                </button>
              </div>
              <form class="mod-passcode-form" @submit.prevent="savePasscode">
                <input
                  v-model="passcodeDraft"
                  type="text"
                  maxlength="32"
                  :placeholder="
                    policy?.hasPasscode ? 'Passcode set (clear to remove)' : 'Set room passcode'
                  "
                  aria-label="Room passcode"
                />
                <button type="submit" class="pill secondary">Set</button>
              </form>
            </div>
            <div class="attendance-export-row">
              <span>Attendance log</span>
              <div class="attendance-export-btns">
                <button type="button" class="stage-chip" @click="$emit('exportAttendance', 'csv')">
                  <Icon :icon="Download" />CSV
                </button>
                <button type="button" class="stage-chip" @click="$emit('exportAttendance', 'json')">
                  <Icon :icon="Download" />JSON
                </button>
              </div>
            </div>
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
              <button type="button" class="rail-row" @click="push('Q&A')">
                <Icon :icon="MessageSquare" /><span>Q&amp;A ({{ qaItems?.length || 0 }})</span
                ><Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="rail-row" @click="push('Breakout rooms')">
                <Icon :icon="LayoutGrid" /><span>Breakout rooms</span><Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="rail-row" @click="openSecurity">
                <Icon :icon="ShieldCheck" /><span>Security &amp; E2EE</span><Icon :icon="ChevronRight" />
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

          <template v-else-if="activeView === 'Q&A'">
            <form class="qa-form" @submit.prevent="submitQa">
              <input
                v-model="qaDraft"
                type="text"
                maxlength="400"
                placeholder="Ask a question..."
                aria-label="Ask a question"
              />
              <button type="submit" class="pill primary" :disabled="!qaDraft.trim()">Ask</button>
            </form>
            <p v-if="!sortedQa.length" class="rail-note">
              Questions are synced peer-to-peer and sorted by upvotes.
            </p>
            <div v-for="q in sortedQa" :key="q.id" class="qa-card" :class="{ answered: q.answered }">
              <div class="qa-body">
                <strong>{{ q.author }}</strong>
                <p>{{ q.text }}</p>
              </div>
              <div class="qa-actions">
                <button
                  type="button"
                  class="stage-chip"
                  :aria-pressed="q.votes.includes(selfId || 'self')"
                  @click="$emit('qaVote', q.id)"
                >
                  <Icon :icon="ThumbsUp" />{{ q.votes.length }}
                </button>
                <button
                  v-if="isMod"
                  type="button"
                  class="stage-chip"
                  :aria-pressed="q.answered"
                  @click="$emit('qaAnswer', q.id, !q.answered)"
                >
                  <Icon :icon="Check" />{{ q.answered ? 'Answered' : 'Mark' }}
                </button>
                <button
                  v-if="isMod"
                  type="button"
                  class="icon-ghost"
                  aria-label="Remove question"
                  @click="$emit('qaRemove', q.id)"
                >
                  <Icon :icon="X" />
                </button>
              </div>
            </div>
          </template>

          <template v-else-if="activeView === 'Breakout rooms'">
            <p class="rail-note">
              Split into smaller peer-to-peer rooms and return to the main call anytime.
            </p>
            <div v-if="inBreakout" class="mod-card">
              <p>
                You are currently in breakout room <strong>{{ inBreakout }}</strong>.
              </p>
              <button type="button" class="pill primary" @click="$emit('leaveBreakout')">
                Return to main room
              </button>
            </div>
            <template v-if="policy?.breakouts?.length">
              <div v-for="br in policy.breakouts" :key="br.id" class="breakout-row">
                <span>{{ br.name }}</span>
                <button type="button" class="pill secondary" @click="$emit('joinBreakout', br)">
                  Join
                </button>
              </div>
              <form v-if="isMod" class="mod-passcode-form" @submit.prevent="submitBroadcast">
                <input
                  v-model="broadcastDraft"
                  type="text"
                  maxlength="280"
                  placeholder="Broadcast message to all rooms..."
                  aria-label="Broadcast to breakouts"
                />
                <button type="submit" class="pill secondary" :disabled="!broadcastDraft.trim()">
                  <Icon :icon="Megaphone" />
                </button>
              </form>
              <button
                v-if="isMod"
                type="button"
                class="pill danger"
                @click="$emit('mod', { action: 'breakouts-close' })"
              >
                Close all breakouts
              </button>
            </template>
            <div v-else-if="isMod" class="mod-card">
              <div class="breakout-count-row">
                <span>Number of rooms</span>
                <Stepper v-model="breakoutCount" :min="2" :max="6" label="Number of rooms" />
              </div>
              <button
                type="button"
                class="pill primary"
                @click="$emit('mod', { action: 'breakouts-open', count: breakoutCount })"
              >
                Open {{ breakoutCount }} breakout rooms
              </button>
            </div>
            <p v-else class="rail-note">No breakout rooms are open yet.</p>
          </template>

          <template v-else-if="activeView === 'Security'">
            <div class="mod-card">
              <h3>Safety number (SAS)</h3>
              <p class="rail-note">
                Compare these 6 stickers aloud with other participants to verify end-to-end DTLS
                certificates with zero interception.
              </p>
              <div v-if="safetyNumber" class="safety-box">
                <div class="safety-stickers">
                  <svg
                    v-for="(face, idx) in safetyNumber.faces"
                    :key="idx"
                    viewBox="0 0 100 100"
                    class="sticker safety-sticker"
                    :class="'pose-' + (face % 4)"
                    role="img"
                    :aria-label="stickers[face]"
                  >
                    <title>{{ stickers[face] }}</title>
                    <use :href="'#face-' + face" />
                  </svg>
                </div>
                <code class="safety-hex">{{ safetyNumber.hex }}</code>
              </div>
              <p v-else class="rail-note">Connect with a participant to generate a safety number.</p>
              <button type="button" class="pill secondary" @click="$emit('refreshSafety')">
                Refresh fingerprint
              </button>
            </div>
            <div class="mod-card">
              <h3>Encoded Transform E2EE</h3>
              <p class="rail-note">
                {{
                  encodedTransformSupported
                    ? 'Add an extra AES-256-GCM media-frame encryption layer using a shared room passphrase.'
                    : 'WebRTC Encoded Transform is not supported by this browser. Standard DTLS-SRTP encryption remains active.'
                }}
              </p>
              <form
                v-if="encodedTransformSupported"
                class="mod-passcode-form"
                @submit.prevent="submitE2ee"
              >
                <input
                  v-model="e2eePassphrase"
                  type="password"
                  placeholder="Shared room passphrase"
                  aria-label="E2EE passphrase"
                />
                <button type="submit" class="pill primary" :disabled="!e2eePassphrase.trim()">
                  {{ e2eeActive ? 'Active' : 'Enable' }}
                </button>
              </form>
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
              :is-installed="isInstalled"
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
              <label for="timer-min"
                >Minutes<Stepper
                  v-model="min"
                  editable
                  full
                  input-id="timer-min"
                  :min="0"
                  :max="5998"
                  label="Minutes"
              /></label>
              <label for="timer-sec"
                >Seconds<Stepper
                  v-model="sec"
                  editable
                  full
                  input-id="timer-sec"
                  :min="0"
                  :max="59"
                  label="Seconds"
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
              :together-mode="togetherMode"
              :audio-only="preferences.receive === -1"
              :count="count"
              @choose="$emit('chooseLayout', $event)"
              @update:fill="$emit('update:fill', $event)"
              @update:together-mode="$emit('update:togetherMode', $event)"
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
              :is-installed="isInstalled"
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
              <button type="button" @click="$emit('handoff')">
                <Icon :icon="Monitor" />Move call to another device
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
