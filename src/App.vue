<script setup lang="ts" vapor>
import { computed, ref, reactive, watch, onMounted, onUnmounted, nextTick } from 'vue'
import {
  Settings,
  CircleHelp,
  Shapes,
  Hand,
  Info,
  Maximize,
  Maximize2,
  EllipsisVertical,
  MessageCircle,
  Ellipsis,
  CircleDot,
  Square,
  Download,
  Volume2,
  Headphones,
  Smartphone,
  VolumeX,
  LayoutGrid,
  PictureInPicture2,
  UsersRound,
  GalleryVerticalEnd,
  Video,
  Mic,
  Sparkles,
  UserRound,
  Link2,
  Trash2,
  Activity,
  AudioLines,
  Grid3x3,
  Lock,
  HardDrive,
  Server,
  LockKeyhole,
  PhoneOff,
  UserRoundPlus,
  X,
  Copy,
  Clipboard,
  Check,
  ImagePlus,
  Camera,
  ChevronUp,
  ChevronRight,
  ChevronLeft,
  RefreshCw,
  Share,
  Grip,
  Phone,
  ArrowUpRight,
  Share2,
  Bell,
} from 'lucide'
import Icon from './Icon.vue'
import AvatarBadge from './AvatarBadge.vue'
import SettingsSearch from './SettingsSearch.vue'
import Appearance from './Appearance.vue'
import { sampleFailed } from './PortraitSample.vue'
import BackgroundPicker from './BackgroundPicker.vue'
import BackgroundSample from './BackgroundSample.vue'
import ReactionBar from './ReactionBar.vue'
import CallLayoutPanel from './CallLayoutPanel.vue'
import symbols from './faces.svg?raw'
import PanelNav from './PanelNav.vue'
import DeviceBar from './DeviceBar.vue'
import CallSettings from './CallSettings.vue'
import InviteCard from './InviteCard.vue'
import CallActivity from './CallActivity.vue'
import CallDock from './CallDock.vue'
import PreviewDock from './PreviewDock.vue'
import MeetingPanel, { type Panel } from './MeetingPanel.vue'
import Popover from './Popover.vue'
import { usePresentation, useTimer, useShortcuts } from './session'
import { useCaptions } from './captions'
import Home from './Home.vue'
import { useNotifications } from './notifications'
import { useLibrary, type Entry } from './library'
import SwitchRow from './SwitchRow.vue'
import MicIcon from './MicIcon.vue'
import CamIcon from './CamIcon.vue'
import Tile from './Tile.vue'
import Help from './Help.vue'
import ChatPanel from './ChatPanel.vue'
import QualityPanel from './QualityPanel.vue'
import CodeBoxes from './CodeBoxes.vue'
import {
  settingsGroups,
  settingsEntries,
  profileMeta,
  matchSetting,
  type SettingsEntry,
  type SettingsPageName,
} from './settingsTabs'
import TakePhoto from './TakePhoto.vue'
import PhotoEditor, { type Crop } from './PhotoEditor.vue'
import { defaultQuality, type Quality } from './quality'
import { reducedMotion, useMotion, usePageTheme } from './motion'
import { resolvedTheme, themeMode } from './theme'
import { applyLocale } from './i18n'
import { useLayout, type LayoutMode } from './layout'
import { useDevices } from './devices'
import { supported, appleMobile, type Effect } from './effects'
import { ANIMATED_BACKGROUNDS, SCENES, type AnimatedId, type SceneId } from './backgrounds'
import { useCall, type BreakoutRoom, type MediaKind } from './call'
import { computeSafetyNumber, applyEncodedE2EE, type SafetyNumber } from './e2ee'
import { useRecording } from './recording'
import { useDial, clampCode, normalizeNumber, hasStoredPushLine, service as signalService } from './dial'
import { noteCopied, watchClipboard } from './clipboardTarget'
import { readTab, tabPath, appRoot, tabInPath } from './route'
import PhoneScreen from './Phone.vue'
import SoundPanel from './SoundPanel.vue'
import { useSounds } from './useSounds'
import { useModal } from './modal'
import { useSheetSwipe } from './sheetSwipe'
import { useCallPip, openDualMonitorWindow, pipSupported } from './pip'
import { useCollab, type ActivityKind } from './collab'
import ScreenStage, { type ScreenFeed } from './ScreenStage.vue'
import Whiteboard from './Whiteboard.vue'
import SharedNotes from './SharedNotes.vue'
import WatchTogether from './WatchTogether.vue'
import TogetherStage from './TogetherStage.vue'
import { useSpatialAudio } from './spatialAudio'
import { takeCall, rememberCall, type ReturnCall } from './rejoin'
import { compact, token, decode, iceConfig, defaultStunUrls, type Invitation } from './invites'
import { watchBuildUpdates } from './version'

const mirrorForOthers = ref(false)
const name = ref(''),
  nameDraft = ref(''),
  surname = ref(''),
  surnameDraft = ref(''),
  role = ref(''),
  roleDraft = ref(''),
  hidden = ref(document.hidden)
const preferences = reactive(defaultQuality())
const devices = useDevices(
  (k) => call.replace(k),
  (message) => {
    warning.value = message
  },
  preferences,
)
const {
  state,
  preview,
  canFlip,
  processing,
  secure,
  effect,
  effectsEnabled,
  facing,
  switching,
  cameraLabel,
  canFlipLabel: flipLabel,
  routes,
  micId,
  speakerId,
} = devices
const { inputs: audioInputs, outputs: audioOutputs, error: routeError } = routes
const supportsOutput = typeof HTMLMediaElement.prototype.setSinkId === 'function'
const audioDevices = navigator.mediaDevices as
  (MediaDevices & { selectAudioOutput?: () => Promise<MediaDeviceInfo> }) | undefined
// KEEP: a delayed system picker must not overwrite a newer route or a
// selection on the next call (audio-routes.spec.ts).
let pickerRevision = 0
function chooseSpeaker(id: string) {
  pickerRevision++
  routes.speaker(id)
}
async function selectOutput() {
  const request = ++pickerRevision
  try {
    const result = await audioDevices?.selectAudioOutput?.()
    if (result && request === pickerRevision) {
      routes.speaker(result.deviceId, result)
      void devices.listAudio()
    }
  } catch (e) {
    if (request === pickerRevision && (e as Error).name !== 'NotAllowedError')
      error.value = 'Could not select that audio output.'
  }
}
function wrongOutput() {
  routes.rejectSpeaker()
  warning.value = routeError.value
}
const presentation = usePresentation(
  (message) => (warning.value = message),
  () => devices.track('video'),
)
const { stream: display } = presentation
const annotating = ref(false)
const hand = ref(false)
const nearbyAlias = ref('')
const fullName = computed(() => [name.value.trim(), surname.value.trim()].filter(Boolean).join(' '))
const profileName = computed(() => nearbyAlias.value || fullName.value)
const cameraLocked = computed(() => presentation.pending.value)
const me = computed(() => ({
  name: profileName.value,
  role: nearbyAlias.value ? '' : role.value.trim(),
  audio: state.audio,
  callback: settings.signal && address.value ? address.value : undefined,
  video: state.video,
  hand: hand.value,
  presenting: !!display.value,
  screenAudio: presentation.hasAudio.value,
  hidden: hidden.value,
  mirror: mirrorForOthers.value,
}))
const call = useCall(
  () => me.value,
  (k) => devices.track(k),
  preferences,
  () => !nearbyAlias.value,
  (slot) =>
    slot === 'screen'
      ? (display.value?.getVideoTracks()[0] ?? null)
      : (display.value?.getAudioTracks()[0] ?? null),
)
const collab = useCollab(
  () => call.selfId(),
  () => profileName.value || 'You',
)
call.onChannel('ripple-collab', collab.attach)

const activeScreens = computed<ScreenFeed[]>(() => {
  const feeds: ScreenFeed[] = []
  if (display.value && display.value.getVideoTracks().length) {
    feeds.push({
      id: 'self-screen',
      name: profileName.value || 'You',
      stream: display.value,
      local: true,
      hasAudio: display.value.getAudioTracks().length > 0,
    })
  }
  for (const p of call.people.value) {
    if (p.presenting && p.screenStream.getVideoTracks().length) {
      feeds.push({
        id: p.id,
        name: p.name || 'Guest',
        stream: p.screenStream,
        local: false,
        hasAudio: !!p.screenAudio || p.screenStream.getAudioTracks().length > 0,
      })
    }
  }
  return feeds
})

const hasSecondCamera = computed(() => devices.cameraChoices.value.length > 1)
function toggleShare() {
  if (!display.value && active.value && !isRoomMod.value && call.roomPolicy.value.disableScreenShare) {
    warning.value = 'The host has locked screen sharing for this meeting.'
    return
  }
  void presentation.toggle()
}
function startSecondCamera() {
  if (active.value && !isRoomMod.value && call.roomPolicy.value.disableScreenShare) {
    warning.value = 'The host has locked screen sharing for this meeting.'
    return
  }
  const alt = devices.cameraChoices.value.find((c) => !c.selected)
  void presentation.startSecondCamera(alt?.id)
}
function openDualMonitor() {
  const ok = openDualMonitorWindow(
    () => [
      ...activeScreens.value.map((s) => ({
        id: 'scr-' + s.id,
        name: s.name,
        stream: s.stream,
        video: true,
        screen: true,
      })),
      ...call.people.value.map((p) => ({
        id: p.id,
        name: p.name,
        stream: p.stream,
        video: p.video === 'on',
      })),
    ],
    call.active,
  )
  if (!ok) warning.value = 'Allow pop-ups to open Ripple on another display.'
}
function setActivity(kind: ActivityKind) {
  collab.setActivity(kind)
  if (pane.value === 'Call options') hide()
}

watch(display, (stream) => {
  if (stream) {
    // KEEP: a real two-person audio call has no local loopback. Enter
    // video mode here so screen controls are visible (workspace.spec.ts).
    phoneName.value = ''
  } else {
    annotating.value = false
  }
  call.replaceAux('screen')
  call.replaceAux('screen-audio')
})
watch(preview, () => {
  presentation.syncCamera(devices.track('video'))
})
function setQuality(next: Partial<Quality>) {
  Object.assign(preferences, next)
  if (library.ready.value) Object.assign(prefs, next)
  devices.resizeCall(call.people.value.length)
  if (
    next.autoGainControl !== undefined ||
    next.echoCancellation !== undefined ||
    next.noiseSuppression !== undefined ||
    next.studioNoise !== undefined ||
    next.musicMode !== undefined
  ) {
    call.musicMode.value = !!preferences.musicMode
    devices.retuneAudio()
  }
  if (next.autoFrame !== undefined) devices.setAutoFrame(!!preferences.autoFrame)
  call.retune()
}
const { people, active, assisted, busy, notice, problem, output, answering, testing } = call
const { shade } = call
watch(
  active,
  (live) => {
    if (!live) {
      presentation.stop()
      annotating.value = false
      collab.reset()
    } else {
      collab.recordJoin('self', profileName.value || 'You')
    }
  },
  { flush: 'sync' },
)
const safetyNumber = ref<SafetyNumber | null>(null)
const e2eeActive = ref(false)
const broadcastBanner = ref('')
let broadcastTimer = 0
const passcodeInput = ref('')
const breakoutParentRoom = ref('')
const inBreakoutName = ref('')

const isRoomMod = computed(() => {
  const sid = call.selfId()
  const pol = call.roomPolicy.value
  return !!sid && (!pol.host || pol.host === sid || !!pol.cohosts?.includes(sid))
})

async function refreshSafety() {
  safetyNumber.value = await computeSafetyNumber(call.connections(), call.rejoinRoom())
}

async function applyE2ee(passphrase: string) {
  const ok = await applyEncodedE2EE(call.connections(), passphrase, call.rejoinRoom())
  e2eeActive.value = ok
  warning.value = ok
    ? 'End-to-end frame encryption enabled for this call.'
    : 'Connect with a participant first to enable frame encryption.'
}

function joinBreakoutRoom(br: BreakoutRoom) {
  if (!breakoutParentRoom.value) breakoutParentRoom.value = call.rejoinRoom()
  inBreakoutName.value = br.name
  call.leave()
  void call.join({ type: 'room', room: br.room }, config())
}

function leaveBreakoutRoom() {
  const mainRoom = breakoutParentRoom.value
  inBreakoutName.value = ''
  breakoutParentRoom.value = ''
  if (mainRoom) {
    call.leave()
    void call.join({ type: 'room', room: mainRoom }, config())
  }
}

function submitPasscodePrompt() {
  const code = passcodeInput.value.trim()
  if (!code) return
  passcodeInput.value = ''
  call.retryWithPasscode(code)
}

call.onModEvent((ev) => {
  if (ev.action === 'mute-all' && enabled('audio')) {
    devices.release('audio')
    call.replace('audio')
    warning.value = 'Muted by host.'
  } else if (ev.action === 'lower-all-hands' && hand.value) {
    hand.value = false
    call.update()
  } else if (ev.action === 'kicked') {
    warning.value = 'You were removed from the meeting by the host.'
    endMeeting()
  } else if (ev.action === 'ended-all') {
    warning.value = 'The host ended the meeting for everyone.'
    endMeeting()
  } else if (ev.action === 'broadcast' && ev.reason) {
    broadcastBanner.value = ev.reason
    clearTimeout(broadcastTimer)
    broadcastTimer = window.setTimeout(() => (broadcastBanner.value = ''), 9000)
  } else if (ev.action === 'breakouts-close' && breakoutParentRoom.value) {
    leaveBreakoutRoom()
  }
})

watch(
  () => call.roomPolicy.value,
  (pol) => {
    if (!isRoomMod.value) {
      if (pol.disallowUnmute && enabled('audio')) {
        devices.release('audio')
        call.replace('audio')
      }
      if (pol.disableVideo && enabled('video')) {
        devices.release('video')
        call.replace('video')
      }
      if (pol.disableScreenShare && display.value) {
        presentation.stop()
      }
      if (pol.lockCollab && annotating.value) {
        annotating.value = false
      }
    }
    if (pol.spotlight) {
      const target = pol.spotlight === call.selfId() ? 'self' : pol.spotlight
      if (!pins.value.includes(target)) pin(target)
    }
  },
  { deep: true },
)

const spatialEnabled = computed(() => active.value && !!preferences.spatialAudio && !phoneMode.value)
const togetherMode = ref(false)

async function copyHandoffLink() {
  const link = meetingLink.value
  if (!link) {
    warning.value = 'Handoff links require an active shared room.'
    return
  }
  try {
    await navigator.clipboard.writeText(link)
    warning.value = 'Handoff link copied — open it on your other device to continue this call.'
  } catch {
    warning.value = 'Copy the joining link from Meeting details to move this call.'
  }
}

const { unread } = call.messages
watch(() => people.value.length, devices.resizeCall)
watch(shade, (value) => devices.setShade(value))
const board = ref<HTMLElement>()
const railOpen = ref(false)
const { mode, pins, featured, talking, inset, dock, grid, count, pin, select, freezeExit } = useLayout(
  people,
  active,
  hidden,
  board,
  railOpen,
)
const darkTile = ref(false)
const mirrorPreference = ref<boolean>()
const mirrored = computed(
  () =>
    mirrorPreference.value ??
    (facing.value === 'user' &&
      (!effectsEnabled.value || effect.value === 'Original' || effect.value === 'Blur')),
)
const croppedPhoto = ref<File>()
const profileDraft = ref('')
const backdrop = ref('')
const backgroundFile = ref<File>()
const savedCrop = ref<Crop>()
const backgroundResult = ref<File>()
const editingPortrait = ref(false)
const viewer = ref<HTMLCanvasElement>()
function setViewer(el: unknown) {
  viewer.value = el instanceof HTMLCanvasElement ? el : undefined
}
const previewBlocked = ref(false)
const hostedSignal = Boolean(signalService)
const signalingHost = signalService ? new URL(signalService).host : location.host
const storedPushResume =
  window.isSecureContext &&
  typeof Notification !== 'undefined' &&
  Notification.permission === 'granted' &&
  hasStoredPushLine()
const storedSignalOptIn = (() => {
  if (hostedSignal || window.self !== window.top) return false
  try {
    return localStorage.getItem('ripple-signal-opt-in') === '1'
  } catch {
    return false
  }
})()
const settings = reactive({
  signal: Boolean(
    hostedSignal || import.meta.env.RIPPLE_LOCAL_SIGNAL || storedPushResume || storedSignalOptIn,
  ),
  ice: hostedSignal,
  urls: hostedSignal ? defaultStunUrls : '',
  user: '',
  secret: '',
})
function setSignaling(enabled: boolean) {
  settings.signal = enabled
  if (!hostedSignal && window.self === window.top) {
    try {
      if (settings.signal) localStorage.setItem('ripple-signal-opt-in', '1')
      else localStorage.removeItem('ripple-signal-opt-in')
    } catch {
      /* Private browsing or storage unavailable. */
    }
  }
}
function toggleSignaling() {
  setSignaling(!settings.signal)
}
const warning = ref(''),
  error = ref(''),
  input = ref(''),
  response = ref('')
const manualReply = ref(false)
const destination = ref(''),
  phoneName = ref(''),
  numberCopied = ref(false),
  peopleDialError = ref('')
// KEEP: freeze the sheet's purpose until it finishes closing. Switching Enter
// to Done mid-dismissal grew the sheet by 115px (dial.spec.ts).
const sharingCurrentCall = ref(false)
const shareRoom = ref(''),
  rejoin = ref<ReturnCall>()
const shareLink = computed(() =>
  shareRoom.value ? location.origin + appRoot + '#' + compact(shareRoom.value) : '',
)
const originalCaller = ref('')
let phoneSession = false
const heldCall = ref<{ room: string; peer: string; label: string } | null>(null)
let callStartedAt = 0
let callDirection: 'out' | 'in' | 'room' = 'room'
let callPeerCode = ''
let callPeerLabel = ''
let lastLineState = ''
let lastIncomingPeer = ''
let lastIncomingName = ''
let lastDialPeer = ''

function finishCallHistory() {
  if (!callStartedAt || testing.value) {
    callStartedAt = 0
    return
  }
  const duration = Math.max(1, Math.round((Date.now() - callStartedAt) / 1000))
  const firstPeer = people.value[0]
  const peerLabel = callPeerLabel || firstPeer?.name || callPeerCode || 'Room call'
  const code = callPeerCode || (assisted.value && call.rejoinRoom() ? compact(call.rejoinRoom()) : '')
  void library.logCall({
    id: token(),
    peer: peerLabel,
    code,
    direction: callDirection,
    status: 'answered',
    at: new Date(callStartedAt).toISOString(),
    duration,
  })
  callStartedAt = 0
  callPeerCode = ''
  callPeerLabel = ''
}

function holdAndAnswerWaiting() {
  if (active.value && assisted.value && call.rejoinRoom()) {
    heldCall.value = {
      room: call.rejoinRoom(),
      peer: destination.value || people.value[0]?.name || '',
      label: people.value[0]?.name || destination.value || 'Previous call',
    }
  }
  dial.answerWaiting()
}

function mergeWaitingCall() {
  const room = call.rejoinRoom()
  if (active.value && assisted.value && room) dial.answerWaiting(room)
  else holdAndAnswerWaiting()
}

async function resumeHeldCall() {
  const held = heldCall.value
  if (!held) return
  const prevRoom = active.value && assisted.value ? call.rejoinRoom() : ''
  const prevLabel = people.value[0]?.name || destination.value || 'Previous call'
  const prevPeer = destination.value
  heldCall.value =
    prevRoom && prevRoom !== held.room ? { room: prevRoom, peer: prevPeer, label: prevLabel } : null
  if (held.peer) destination.value = held.peer
  await switchToInvite({ type: 'room', room: held.room })
}

// Viewport-free draggable + edge-tucking Preview PiP state (mobile-first)
const pipViewport = ref({
  w: typeof window === 'undefined' ? 1280 : window.innerWidth,
  h: typeof window === 'undefined' ? 800 : window.innerHeight,
})
const pipPos = ref({ x: null as number | null, y: null as number | null, right: true, tucked: false })
let pipDrag:
  | {
      id: number
      el: HTMLElement
      x: number
      y: number
      dx: number
      dy: number
      lastX: number
      lastT: number
      vx: number
      moved: boolean
    }
  | undefined
let pipSuppressClick = false

const pipStyle = computed(() => {
  if (!previewPip.value) return undefined
  const vw = pipViewport.value.w
  const vh = pipViewport.value.h
  const w = vw < 801 ? 136 : 272
  const h = vw < 801 ? 188 : 170
  const m = vw < 801 ? 12 : 24
  const maxX = Math.max(m, vw - w - m)
  const maxY = Math.max(m, vh - h - (vw < 801 ? 86 : m))
  const untuckedX =
    pipPos.value.x !== null ? Math.max(m, Math.min(maxX, pipPos.value.x)) : pipPos.value.right ? maxX : m
  const top = pipPos.value.y !== null ? Math.max(m, Math.min(maxY, pipPos.value.y)) : maxY
  const left = pipPos.value.tucked ? (pipPos.value.right ? vw - 30 : -(w - 30)) : untuckedX
  return {
    left: left + 'px',
    top: top + 'px',
    right: 'auto',
    bottom: 'auto',
    width: w + 'px',
    height: h + 'px',
  }
})

function pipPointerDown(e: PointerEvent) {
  if (!previewPip.value || e.button !== 0 || !e.isPrimary || pipDrag) return
  if ((e.target as Element)?.closest('.pip-actions, .pip-expand, .pip-tuck-btn')) return
  const el = stageMain.value
  if (!el) return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  pipSuppressClick = false
  el.classList.add('dragging-pip')
  pipDrag = {
    id: e.pointerId,
    el,
    x: e.clientX,
    y: e.clientY,
    dx: 0,
    dy: 0,
    lastX: e.clientX,
    lastT: e.timeStamp,
    vx: 0,
    moved: false,
  }
}

function pipPointerMove(e: PointerEvent) {
  if (!pipDrag || pipDrag.id !== e.pointerId) return
  const dx = e.clientX - pipDrag.x
  const dy = e.clientY - pipDrag.y
  if (!pipDrag.moved && Math.hypot(dx, dy) < 5) return
  pipDrag.moved = true
  const dt = Math.max(1, e.timeStamp - pipDrag.lastT)
  pipDrag.vx = (e.clientX - pipDrag.lastX) / dt
  pipDrag.lastX = e.clientX
  pipDrag.lastT = e.timeStamp
  pipDrag.dx = dx
  pipDrag.dy = dy
  pipDrag.el.style.translate = dx + 'px ' + dy + 'px'
}

function pipPointerUp(e: PointerEvent) {
  if (!pipDrag || pipDrag.id !== e.pointerId) return
  if (e.type === 'pointerup') pipPointerMove(e)
  const { el, dx, dy, vx, moved } = pipDrag
  pipDrag = undefined
  el.classList.remove('dragging-pip')
  el.style.removeProperty('translate')
  if (!moved) return
  pipSuppressClick = true
  const rect = el.getBoundingClientRect()
  const w = rect.width || 136
  const h = rect.height || 188
  const m = window.innerWidth < 801 ? 12 : 24
  const maxX = Math.max(m, window.innerWidth - w - m)
  const maxY = Math.max(m, window.innerHeight - h - (window.innerWidth < 801 ? 86 : m))
  const nextX = rect.left + dx
  const nextY = Math.max(m, Math.min(maxY, rect.top + dy))
  if (pipPos.value.tucked) {
    const pulledIn = pipPos.value.right ? dx < -28 || vx < -0.35 : dx > 28 || vx > 0.35
    pipPos.value = {
      ...pipPos.value,
      y: Math.round(nextY),
      tucked: !pulledIn,
      x: pulledIn ? (pipPos.value.right ? maxX : m) : pipPos.value.x,
    }
    return
  }
  const tuckLeft = nextX < m - w * 0.28 || (nextX <= m + 12 && vx < -0.55)
  const tuckRight = nextX > maxX + w * 0.28 || (nextX >= maxX - 12 && vx > 0.55)
  if (tuckLeft || tuckRight) {
    pipPos.value = { x: null, y: Math.round(nextY), right: tuckRight, tucked: true }
    return
  }
  const isRight = nextX > (m + maxX) / 2
  pipPos.value = {
    x: Math.round(Math.max(m, Math.min(maxX, nextX))),
    y: Math.round(nextY),
    right: isRight,
    tucked: false,
  }
}

function pipChromeClick() {
  if (pipSuppressClick) {
    pipSuppressClick = false
    return
  }
  if (pipPos.value.tucked) {
    pipPos.value = { ...pipPos.value, tucked: false }
    return
  }
  changePage('calls')
}

const dial = useDial(
  (room, peer, label, alias, hostToken) => {
    nearbyAlias.value = alias
    destination.value = peer
    originalCaller.value = label
    phoneSession = true
    phoneName.value = peer
    callDirection = lastLineState === 'ringing' ? 'out' : 'in'
    callPeerCode = peer
    callPeerLabel = label || peer
    call.setHostToken(hostToken)
    void join({ type: 'room', room })
  },
  (event) => {
    sound.cue(event)
    if (event === 'noAnswer' && lastDialPeer) {
      void library.logCall({
        id: token(),
        peer: lastDialPeer,
        code: lastDialPeer,
        direction: 'out',
        status: 'no-answer',
        at: new Date().toISOString(),
        duration: 0,
      })
      lastDialPeer = ''
    }
  },
  (room, peer) => {
    if (!active.value) return
    if (assisted.value && call.rejoinRoom() === room) return
    if (peer) destination.value = peer
    dial.clearInvite()
    void switchToInvite({ type: 'room', room })
  },
  () => answerPhone(),
  (room, peer, label, hostToken) => {
    destination.value = peer
    originalCaller.value = label
    callDirection = 'in'
    callPeerCode = peer
    callPeerLabel = label || peer
    call.setHostToken(hostToken)
    void switchToInvite({ type: 'room', room })
  },
)
const { state: line, number: address, vapid, peer, message: dialMessage, callerName, waitingCall } = dial
// KEEP: copy the validated number on arrival. The line clears peer before
// join, decline or expiry, losing the callback number (dial.spec.ts).
watch(
  line,
  (next, prev) => {
    lastLineState = prev || ''
    if (next === 'incoming' && peer.value !== address.value) {
      destination.value = peer.value
      lastIncomingPeer = peer.value
      lastIncomingName = callerName.value
    } else if (next === 'ringing') {
      lastDialPeer = peer.value
    } else if (prev === 'incoming' && next === 'ready' && lastIncomingPeer) {
      void library.logCall({
        id: token(),
        peer: lastIncomingName || lastIncomingPeer,
        code: lastIncomingPeer,
        direction: 'in',
        status: dialMessage.value === 'Missed call.' ? 'missed' : 'declined',
        at: new Date().toISOString(),
        duration: 0,
      })
      lastIncomingPeer = ''
      lastIncomingName = ''
    }
  },
  { flush: 'sync' },
)
// A dialed address comes from signaling. A single shared-link peer
// can offer a return code, but cannot replace a number already dialed.
let groupCall = false
watch(
  active,
  (live) => {
    if (live) {
      callStartedAt = Date.now()
    } else {
      finishCallHistory()
      groupCall = false
      heldCall.value = null
    }
  },
  { flush: 'sync' },
)
watch(address, (code) => {
  if (code && active.value && assisted.value) call.update()
})
watch(
  () => (people.value.length === 1 ? people.value[0].callback : undefined),
  (code) => {
    if (
      !active.value ||
      !assisted.value ||
      testing.value ||
      groupCall ||
      !code ||
      code === address.value
    )
      return
    if (phoneSession && phoneName.value !== 'Rejoining') return
    destination.value = code
    if (phoneName.value === 'Rejoining') phoneName.value = code
  },
)
const sound = useSounds(line, speakerId, () => ['starting', 'on', 'paused'].includes(state.audio))
watch(mirrorForOthers, () => call.update())
watch([active, count], ([live, n], [was, before]) => {
  if (!live && was) sound.cue('end')
  else if (live && n > before) {
    sound.cue(before === 1 ? 'connect' : 'join')
    if (dial.inviteState.value === 'connecting') dial.clearInvite()
  } else if (live && n < before) sound.cue('leave')
})
watch(call.messages.log, (items) => {
  const last = items.at(-1)
  if (last && active.value) sound.cue(last.mine ? 'sent' : 'receive')
})
const identity = computed(() => {
  if (ringing.value) return callerName.value
  const person = people.value[0]
  if (person?.identified) return person.name || 'Guest'
  return originalCaller.value
})
const selfCall = computed(() => testing.value || (!!address.value && peer.value === address.value))
const ringing = computed(() => ['incoming', 'ringing', 'answering'].includes(line.value))
const phoneMode = computed(() => ringing.value || !!(active.value && phoneName.value))
const phoneWarning = computed(() => {
  const status = people.value[0]?.status
  if (status === 'Connection lost' || status === 'Connection interrupted') return status
  if (status === 'Reconnecting') return 'Reconnecting the call.'
  return notice.value
})
const phoneState = computed(() =>
  line.value === 'incoming'
    ? 'incoming'
    : line.value === 'ringing'
      ? 'ringing'
      : line.value === 'answering'
        ? 'answering'
        : count.value > 1
          ? 'connected'
          : 'connecting',
)
let running = false
function refreshLine() {
  if (!running) return
  if (settings.signal && !rejoin.value && supportedCall) dial.listen(active.value || !!incoming.value)
  else dial.stop(!settings.signal)
}
function enterDigits(e: Event) {
  const input = e.target as HTMLInputElement
  const digits = clampCode(input.value)
  if (digits !== input.value) input.value = digits
  destination.value = digits
}
function ring() {
  if (
    line.value === 'ready' &&
    (normalizeNumber(destination.value) === address.value || validConnection())
  ) {
    call.clearNotice()
    dial.start(destination.value, profileName.value)
  }
}
function dismissInfo() {
  warning.value = ''
  call.clearNotice()
}
function stopRing() {
  if (active.value) {
    end()
    return
  }
  dial.cancel()
  if (pane.value) hide()
}
function validConnection() {
  try {
    config()
    return true
  } catch {
    openSettings('General')
    error.value = 'Check your connection settings.'
    return false
  }
}
function answerPhone() {
  if (line.value === 'incoming' && address.value && peer.value === address.value) {
    dial.listen(true)
    try {
      void call.testCall(config())
    } catch {
      void call.testCall()
    }
  } else if (validConnection()) dial.accept()
}
const audioAnchor = ref<HTMLElement>()
function deviceIcon(label: string, mic: boolean) {
  if (/airpods|headphone|buds|headset|bluetooth/i.test(label)) return Headphones
  if (/iphone|ipad|phone speaker/i.test(label)) return Smartphone
  return mic ? Mic : Volume2
}
function audioMenu(button: HTMLElement) {
  audioAnchor.value = button.querySelector('i') ?? button
  void devices.listAudio()
  show('Audio devices')
}
function cameraMenu(button: HTMLElement) {
  audioAnchor.value = button.querySelector('i') ?? button
  void devices.listAudio()
  show('Camera devices')
}
function positionAudio() {
  const target = audioAnchor.value,
    el = dialog.value
  if (!target || !el?.open || !target.isConnected) return
  const r = target.getBoundingClientRect()
  const x = r.left + r.width / 2,
    y = r.top + r.height / 2
  const w = el.offsetWidth,
    h = el.offsetHeight
  const left = Math.max(12, Math.min(innerWidth - w - 12, x - w / 2))
  const top = Math.max(12, Math.min(innerHeight - h - 12, y - h + Math.min(50, r.height / 2)))
  el.style.setProperty('--menu-x', left + 'px')
  el.style.setProperty('--menu-y', top + 'px')
  el.style.setProperty('--button-x', x - left - w / 2 + 'px')
  el.style.setProperty('--button-y', y - top - h / 2 + 'px')
  el.style.setProperty('--button-width', String(r.width / w))
  el.style.setProperty('--button-height', String(r.height / h))
}
watch(
  audioAnchor,
  (anchor, _, cleanup) => {
    if (!anchor || !dialog.value) return
    const observer = new ResizeObserver(positionAudio)
    positionAudio()
    observer.observe(dialog.value)
    window.addEventListener('resize', positionAudio)
    cleanup(() => {
      observer.disconnect()
      window.removeEventListener('resize', positionAudio)
    })
  },
  { flush: 'post' },
)
function optionsMenu() {
  show(phase.value === 'idle' ? 'Call options' : 'Recording')
}
// KEEP: reopening the sheet used to strand people at a different URL.
// Keep the pending room through dismissal, then rotate it on hangup (dial.spec.ts).
let pendingRoom = ''
function prepareDockShare() {
  sharingCurrentCall.value = false
  pendingRoom ||= token()
  shareRoom.value = pendingRoom
  error.value = ''
}
function prepareLink() {
  prepareDockShare()
  show('Share link')
}
function enterLink() {
  const room = shareRoom.value
  if (!room) return
  preflight(() => void join({ type: 'room', room }))
}
async function copyNumber() {
  const value = address.value
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    noteCopied(value)
    if (address.value === value) {
      sound.cue('copy')
      numberCopied.value = true
      clearTimeout(numberTimer)
      numberTimer = window.setTimeout(() => (numberCopied.value = false), 1600)
    }
  } catch {
    if (active.value) {
      const code =
        document.querySelector('.sheet .call-code strong') ??
        document.querySelector('.call-access .call-code strong')
      if (code) window.getSelection()?.selectAllChildren(code)
    } else dialMessage.value = 'Select and copy your code above.'
  }
}
function resumeCall() {
  const hint = rejoin.value
  if (!hint) return
  preflight(() => {
    // KEEP: permission checks may have opened a preview. Rejoin always
    // starts with devices off, including late grants (rejoin.spec.ts).
    devices.close()
    rejoin.value = undefined
    phoneSession = hint.phone
    if (hint.anonymous) nearbyAlias.value = 'Guest'
    if (hint.phone) phoneName.value = 'Rejoining'
    void join({ type: 'room', room: hint.room })
  })
}
const muted = reactive(new Set<string>())
useSpatialAudio(spatialEnabled, people, muted)
const fill = ref(true)
function toggleMute(id: string) {
  if (muted.has(id)) muted.delete(id)
  else muted.add(id)
}
const dialog = ref<HTMLDialogElement>(),
  closing = ref(false),
  opening = ref(false),
  copied = ref(false)
const scroller = ref<HTMLElement>()
const modal = useModal(dialog, scroller)
useSheetSwipe(dialog, () => hide(), {
  canGoBack: () => showBackButton.value,
  goBack: () => goBack(),
})
const pane = ref<
  | 'Your name'
  | 'Edit photo'
  | 'Call options'
  | 'Meeting tools'
  | 'People'
  | 'Timer'
  | 'Meeting details'
  | 'Keyboard shortcuts'
  | 'Recording'
  | 'Chat'
  | 'Audio devices'
  | 'Camera devices'
  | 'Sounds'
  | 'Share link'
  | 'Copy meeting link'
  | 'Delete meeting?'
  | 'Delete contact?'
  | 'Connection required'
  | 'Rejoin call?'
  | 'Call interrupted'
  | 'Call layout'
  | 'Capacity'
  | 'Privacy'
  | 'Use dial'
  | 'Take photo'
  | 'Call quality'
  | 'Video quality'
  | 'Audio quality'
  | 'Live stats'
  | 'Settings'
  | 'Before you connect'
  | 'Device access'
  | 'Background'
  | 'Invite someone'
  | 'Join a call'
  | 'Send your reply'
  | ''
>('')
const recording = useRecording(
  call,
  board,
  () => (state.audio === 'on' ? devices.track('audio') : null),
  muted,
  () => show('Recording'),
)
const { phase, info: recordInfo, owner, remaining, file: recordName, url: recordURL } = recording
const recordingLive = computed(() => phase.value === 'recording' || phase.value === 'remote')
const incoming = ref<Invitation>()
const library = useLibrary()
const prefs = library.options
watch(
  () => prefs.callWaiting,
  (enabled) => dial.setCallWaiting(enabled),
  { immediate: true },
)
watch(
  () => prefs.locale,
  (lang) => {
    if (lang) applyLocale(lang)
  },
  { immediate: true },
)
const leavingMeeting = ref(false)
const { tab: initialTab, legacy: initialView } = readTab()
// Standalone direct exchange and embedded widgets can still open on the
// media setup. Normal navigation always keeps the preview inside Calls.
const compactView = window.self !== window.top || (!settings.signal && initialView === 'preview')
const atHome = ref(!compactView && (!location.hash || settings.signal))
const callsPage = ref(initialTab === 'calls')
const contactsPage = ref(initialTab === 'contacts')
// KEEP: the Calls tab always shows the camera preview (owner, 18 Dec 2026); there is no Hide button.
const expanded = ref(initialTab === 'calls' && !compactView)
const launchParams = new URLSearchParams(location.search)
const launchRing = launchParams.get('ring')
const launchPrompt = launchParams.get('prompt') ?? ''
const launchDial = normalizeNumber(launchParams.get('dial') ?? '')
if (launchParams.has('ring') || launchParams.has('prompt') || launchParams.has('dial')) {
  launchParams.delete('ring')
  launchParams.delete('prompt')
  launchParams.delete('dial')
  const nextQuery = launchParams.toString()
  history.replaceState(
    history.state,
    '',
    location.pathname + (nextQuery ? '?' + nextQuery : '') + location.hash,
  )
}
if (launchDial) destination.value = launchDial
if (launchRing === 'answer' || launchRing === 'decline') {
  dial.queueRingAction(launchRing, launchPrompt)
}
// The address always names the tab: / and old ?view= addresses become /calls, /meetings or /contacts.
if (!compactView && !location.hash && (initialView || !tabInPath))
  history.replaceState(history.state, '', tabPath(initialTab))
const homePage = computed(() =>
  callsPage.value ? 'calls' : contactsPage.value ? 'contacts' : 'meetings',
)
const homeVisible = computed(
  () =>
    atHome.value &&
    !leavingMeeting.value &&
    !active.value &&
    !incoming.value &&
    !ringing.value &&
    !rejoin.value,
)
const inlinePreview = computed(() => homeVisible.value && callsPage.value && expanded.value)
const mediaActive = computed(
  () => enabled('video') || enabled('audio') || state.video === 'starting' || state.audio === 'starting',
)
const previewPip = computed(
  () => homeVisible.value && !callsPage.value && !compactView && mediaActive.value,
)
const stageMain = ref<HTMLElement>()
let pipAnim: Animation | undefined
function capturePreviewRect(currentlyPip: boolean) {
  const el = currentlyPip ? stageMain.value : board.value
  if (!el) return undefined
  const rect = el.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0 ? rect : undefined
}
function animatePipMorph(fromRect: DOMRect | undefined, toPip: boolean) {
  if (!fromRect || reducedMotion.matches) return
  void nextTick(() => {
    const target = toPip ? stageMain.value : board.value
    if (!target) return
    pipAnim?.cancel()
    const toRect = target.getBoundingClientRect()
    if (!toRect.width || !toRect.height) return
    const dx = fromRect.left - toRect.left
    const dy = fromRect.top - toRect.top
    const sx = fromRect.width / toRect.width
    const sy = fromRect.height / toRect.height
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2 && Math.abs(sx - 1) < 0.02 && Math.abs(sy - 1) < 0.02)
      return
    pipAnim = target.animate(
      [
        {
          transformOrigin: 'top left',
          transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`,
          borderRadius: toPip ? '28px' : '20px',
        },
        {
          transformOrigin: 'top left',
          transform: 'translate(0px, 0px) scale(1, 1)',
          borderRadius: toPip ? '20px' : '28px',
        },
      ],
      {
        duration: 420,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    )
    pipAnim.onfinish = () => {
      pipAnim = undefined
    }
  })
}
const localDeviceStatus = ref({ audio: '', video: '', text: '' })
usePageTheme(
  computed(() =>
    phoneMode.value
      ? 'phone'
      : active.value || (homeVisible.value && resolvedTheme.value === 'dark')
        ? 'call'
        : 'home',
  ),
)
// End capture even if Back was pressed during an incoming or outgoing ring.
watch(homeVisible, (visible) => {
  if (visible) devices.close()
})
const hasLiveStats = computed(() => active.value && people.value.some((person) => person.connected))
const homeMessage = ref('')
let homeMessageTimer = 0
watch(homeMessage, (msg) => {
  clearTimeout(homeMessageTimer)
  if (msg) homeMessageTimer = window.setTimeout(() => (homeMessage.value = ''), 5000)
})
const homeFeedback = computed(() =>
  !inlinePreview.value && numberCopied.value
    ? 'Code copied'
    : homeMessage.value || warning.value || dialMessage.value,
)
const connectionReason = ref('')
const removal = ref<Entry>()
const removing = ref(false)
function requestRemoval(item: Entry) {
  removal.value = item
  show(item.date ? 'Delete meeting?' : 'Delete contact?')
}
async function confirmRemoval() {
  const item = removal.value
  if (!item || removing.value || closing.value) return
  removing.value = true
  try {
    await library.change(item, true)
    if (removal.value === item && (pane.value === 'Delete meeting?' || pane.value === 'Delete contact?'))
      hide()
  } finally {
    removing.value = false
  }
}
function manualCopy(room: string) {
  if (!homeVisible.value || document.querySelector('dialog[open]')) return
  shareRoom.value = room
  show('Copy meeting link')
}
function explainConnection(reason: string) {
  connectionReason.value = reason
  show('Connection required')
}
const {
  canNotify,
  needsHomeScreen,
  canInstall,
  permissionState,
  promptAlerts,
  pendingAlerts,
  alertHelp,
  notifyChoice,
  installApp,
} = useNotifications({
  line,
  callerName,
  peer,
  unread,
  hidden,
  prefs,
  ready: library.ready,
  homeMessage,
  signal: () => settings.signal,
  vapid,
  ringEnabled: () => sound.settings.ring && sound.settings.volume > 0,
  onPushSub: (sub) => dial.setPush(sub),
  onPersistLine: (on) => dial.persistLine(on),
  onCallAction: (act, promptId, dialTo) => {
    if (dialTo) {
      const digits = normalizeNumber(dialTo)
      if (digits) {
        destination.value = digits
        if (homeVisible.value && !callsPage.value) changePage('calls')
      }
      return
    }
    if (act === 'answer' || act === 'decline') {
      dial.queueRingAction(act, promptId)
    }
  },
})
const permissionsAttention = computed(
  () =>
    devices.grants.video !== 'Allowed' ||
    devices.grants.audio !== 'Allowed' ||
    (canNotify && permissionState.value !== 'granted'),
)
function persistProfile() {
  prefs.displayName = name.value.trim()
  prefs.surname = surname.value.trim()
  prefs.portrait = call.photo.value
  prefs.role = role.value.trim()
}
function restoreScreen() {
  if (location.hash) return
  const { tab } = readTab()
  const wasPip = previewPip.value
  const wasInline = inlinePreview.value
  const willPip = homeVisible.value && tab !== 'calls' && !compactView && mediaActive.value
  const willInline = homeVisible.value && tab === 'calls' && !compactView
  const fromRect =
    (wasInline && willPip) || (wasPip && willInline) ? capturePreviewRect(wasPip) : undefined
  if (!active.value && !ringing.value) {
    if (dialog.value?.open) hide(true)
    pendingCheck++
    if (tab !== 'calls' && incoming.value) cancelInvite()
    warning.value = homeMessage.value = ''
  }
  atHome.value = true
  callsPage.value = tab === 'calls'
  contactsPage.value = tab === 'contacts'
  expanded.value = callsPage.value && !compactView
  if (expanded.value) void devices.listAudio()
  if (fromRect) animatePipMorph(fromRect, willPip)
}
function openHome() {
  if (history.state?.ripplePreview === true) {
    history.back()
    return
  }
  history.replaceState(null, '', tabPath('calls'))
  restoreScreen()
}
function previewCall() {
  if (!atHome.value || incoming.value) return
  if (expanded.value) {
    devices.close()
    expanded.value = false
    history.replaceState(null, '', tabPath('calls'))
    return
  }
  if (!callsPage.value) history.pushState(null, '', tabPath('calls'))
  homeMessage.value = ''
  callsPage.value = true
  contactsPage.value = false
  expanded.value = true
  void devices.listAudio()
}
async function fromHome(text: string) {
  homeMessage.value = ''
  const digits = normalizeNumber(text)
  if (digits) {
    if (!settings.signal) {
      explainConnection('Turn on Self-hosted signaling in Settings to dial a code.')
      return
    }
    if (line.value !== 'ready') {
      homeMessage.value = 'Waiting for the calling service. Try again shortly.'
      return
    }
    destination.value = digits
    void preflight(ring)
    return
  }
  const id = ++operation
  try {
    const data = await decode(text)
    if (data.type === 'answer') throw Error()
    if (id !== operation || !homeVisible.value) return
    if (data.type === 'room' && !settings.signal) {
      explainConnection('Turn on Self-hosted signaling in Settings to use a shared link.')
      return
    }
    incoming.value = data
  } catch {
    homeMessage.value = 'Enter a six-digit Ripple code or a Ripple invitation link.'
  }
}
function instant() {
  if (!settings.signal) {
    if (!expanded.value) previewCall()
    void preflight(start)
    return
  }
  void preflight(() => {
    void join({ type: 'room', room: token() })
  })
}
let restoringPrefs = false
watch(library.ready, () => {
  restoringPrefs = true
  try {
    if (!active.value) {
      if (!name.value && prefs.displayName) name.value = prefs.displayName.slice(0, 32)
      if (!surname.value && prefs.surname) surname.value = prefs.surname.slice(0, 32)
      if (!role.value && prefs.role) role.value = prefs.role.slice(0, 40)
      if (
        !call.photo.value &&
        /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(prefs.portrait) &&
        prefs.portrait.length <= 60000
      )
        call.setPhoto(prefs.portrait)
    }
    const baseQuality = defaultQuality()
    for (const key of Object.keys(baseQuality) as (keyof Quality)[]) {
      if (preferences[key] === baseQuality[key]) {
        Object.assign(preferences, { [key]: prefs[key] })
      }
    }
    if (
      mode.value === 'Auto' &&
      (prefs.layoutMode === 'Auto' || prefs.layoutMode === 'Grid' || prefs.layoutMode === 'Speaker')
    )
      mode.value = prefs.layoutMode
    if (fill.value === true && prefs.fill === false) fill.value = false
    if (!darkTile.value && prefs.darkTile) darkTile.value = true
    if (!mirrorForOthers.value && prefs.mirrorForOthers) mirrorForOthers.value = true
    if (mirrorPreference.value === undefined) {
      if (prefs.mirrorPreference === 'on') mirrorPreference.value = true
      else if (prefs.mirrorPreference === 'off') mirrorPreference.value = false
    }
    if (devices.effectsEnabled.value && !prefs.effectsEnabled) devices.effectsEnabled.value = false
    if (devices.blur.value === 12 && prefs.blur !== 12) devices.blur.value = prefs.blur
    if (devices.sceneId.value === SCENES[0].id && SCENES.some((s) => s.id === prefs.sceneId))
      devices.sceneId.value = prefs.sceneId as SceneId
    if (prefs.studioColor) devices.studioColor.value = prefs.studioColor
    if (
      devices.animatedId.value === 'silk-wave' &&
      ANIMATED_BACKGROUNDS.some((a) => a.id === prefs.animatedId)
    )
      devices.animatedId.value = prefs.animatedId as AnimatedId
    if (!devices.touch.Polish && prefs.touchPolish) devices.touch.Polish = prefs.touchPolish
    if (!devices.touch.Lighting && prefs.touchLighting) devices.touch.Lighting = prefs.touchLighting
    if (!devices.touch.Warmth && prefs.touchWarmth) devices.touch.Warmth = prefs.touchWarmth
    if (
      devices.effect.value === 'Original' &&
      (['Original', 'Blur', 'Scene', 'Studio', 'Animated'] as const).includes(
        prefs.effect as 'Original' | 'Blur' | 'Scene' | 'Studio' | 'Animated',
      )
    )
      devices.effect.value = prefs.effect as Effect
  } finally {
    restoringPrefs = false
  }
})
watch(
  [
    mode,
    fill,
    darkTile,
    mirrorForOthers,
    mirrorPreference,
    () => devices.effectsEnabled.value,
    () => devices.effect.value,
    () => devices.blur.value,
    () => devices.sceneId.value,
    () => devices.studioColor.value,
    () => devices.animatedId.value,
    () => devices.touch.Polish,
    () => devices.touch.Lighting,
    () => devices.touch.Warmth,
  ],
  () => {
    if (!library.ready.value || restoringPrefs) return
    prefs.layoutMode = mode.value
    prefs.fill = fill.value
    prefs.darkTile = darkTile.value
    prefs.mirrorForOthers = mirrorForOthers.value
    prefs.mirrorPreference =
      mirrorPreference.value === undefined ? '' : mirrorPreference.value ? 'on' : 'off'
    prefs.effectsEnabled = devices.effectsEnabled.value
    if (devices.effect.value !== 'Photo') prefs.effect = devices.effect.value
    prefs.blur = devices.blur.value
    prefs.sceneId = devices.sceneId.value
    prefs.studioColor = devices.studioColor.value
    prefs.animatedId = devices.animatedId.value
    prefs.touchPolish = devices.touch.Polish
    prefs.touchLighting = devices.touch.Lighting
    prefs.touchWarmth = devices.touch.Warmth
  },
)

const desktopQuery = matchMedia('(min-width:768px) and (min-height:500px)')
const desktop = ref(desktopQuery.matches)
const settingsWideQuery = matchMedia('(min-width:761px)')
const settingsWide = ref(settingsWideQuery.matches)
// On iOS/iPadOS/Android, <input type="file" accept="image/*"> already opens the
// native OS photo sheet (Camera + Photo Library + Files), so avoid a redundant menu.
const nativePhotoPicker = appleMobile || /Android/i.test(navigator.userAgent)
const conference = computed(() => active.value && desktop.value && !phoneMode.value)
const panelProps = computed(() => ({
  people: people.value,
  testCall: testing.value,
  name: profileName.value,
  hand: hand.value,
  timer: meetingTimer,
  link: meetingLink.value,
  pins: pins.value,
  recordable: recording.supported && !testing.value,
  layoutMode: mode.value,
  fill: fill.value,
  count: count.value,
  preferences,
  cameraMode: devices.mode.value,
  cameraRate: devices.cameraRate.value,
  active: hasLiveStats.value,
  connections: call.connections,
  options: prefs,
  devices,
  captions,
  canNotify,
  needsHomeScreen,
  canInstall: canInstall.value,
  alertsHelp: alertHelp.value,
  dialState: dial.inviteState.value,
  dialPeer: dial.invitePeer.value,
  dialStartedAt: dial.inviteStartedAt.value,
  dialMessage: peopleDialError.value || dial.inviteMessage.value,
  ownCode: address.value,
  currentRoom: call.rejoinRoom(),
  selfId: call.selfId(),
  policy: call.roomPolicy.value,
  qaItems: collab.qaItems.value,
  safetyNumber: safetyNumber.value,
  e2eeActive: e2eeActive.value,
  inBreakout: inBreakoutName.value,
  togetherMode: togetherMode.value,
  'onUpdate:togetherMode': (value: boolean) => {
    togetherMode.value = value
  },
  onHandoff: () => void copyHandoffLink(),
  onMod: (cmd: Record<string, unknown>) => {
    call.sendMod(cmd)
  },
  onJoinBreakout: joinBreakoutRoom,
  onLeaveBreakout: leaveBreakoutRoom,
  onQaAdd: (text: string) => collab.addQuestion(text),
  onQaVote: (id: string) => collab.toggleVote(id),
  onQaAnswer: (id: string, answered: boolean) => collab.markAnswered(id, answered),
  onQaRemove: (id: string) => collab.removeQuestion(id),
  onExportAttendance: (fmt: 'csv' | 'json') => collab.exportAttendance(fmt),
  onRefreshSafety: () => void refreshSafety(),
  onApplyE2ee: (pass: string) => void applyE2ee(pass),
  onLower: raise,
  onPin: pin,
  onInvite: openInvite,
  onDial: dialFromPeople,
  onCancelDial: dial.cancelInvite,
  onClearDial: clearPeopleDial,
  onClose: () => (conference.value ? (panel.value = '') : hide()),
  onSwitch: side,
  onRecord: () => show('Recording'),
  onChooseLayout: chooseLayout,
  'onUpdate:fill': (value: boolean) => {
    fill.value = value
  },
  onQuality: setQuality,
  onToggleCaptions: caption,
  onSpeaker: chooseSpeaker,
  onTest: sound.test,
  onBackground: () => openBackgroundModal(),
  onNotify: notifyChoice,
  onInstall: () => void installApp(),
  onChangeOptions: (fields: Partial<typeof prefs>) => Object.assign(prefs, fields),
}))
const panel = ref<Panel>('')
const settingsTab = ref('General')
const mobileSettingsDetail = ref(false)
const settingsQuery = ref('')
const railPages: readonly SettingsPageName[] = [
  'Your name',
  'Background',
  'Sounds',
  'Call quality',
  'Audio devices',
]
// KEEP: Settings and the pages opened from it share one fixed-size sheet with a side rail on
// desktop and a unified profile + settings overview sheet on mobile.
const inSettings = computed(
  () =>
    pane.value === 'Settings' ||
    trail.value.some((entry) => entry.pane === 'Settings') ||
    (fromSettingsRail.value &&
      [pane.value, ...trail.value.map((entry) => entry.pane)].some((name) =>
        railPages.includes(name as SettingsPageName),
      )),
)
const mobileOverview = computed(
  () => !settingsWide.value && pane.value === 'Settings' && !mobileSettingsDetail.value,
)
const fromSettingsRail = ref(false)
const availableSettings = computed(() =>
  settingsEntries.filter((entry) => !entry.requiresSound || sound.supported),
)
function groupSettings(mobile: boolean) {
  const q = settingsQuery.value
  return settingsGroups
    .map((group) => ({
      group,
      items: availableSettings.value
        .filter((entry) => entry.group === group && (mobile || !entry.mobileOnly))
        .map((entry) => ({
          entry,
          match: matchSetting(q, entry.label, entry.description, entry.keywords),
        }))
        .filter((item) => item.match.matched),
    }))
    .filter((section) => section.items.length > 0)
}
const desktopSettingsGroups = computed(() => groupSettings(false))
const mobileSettingsGroups = computed(() => groupSettings(true))
const profileSearchMatch = computed(() =>
  matchSetting(settingsQuery.value, profileMeta.label, profileMeta.description, profileMeta.keywords),
)
const hasDesktopSettingsResults = computed(
  () => desktopSettingsGroups.value.length > 0 || profileSearchMatch.value.matched,
)
const hasMobileSettingsResults = computed(
  () => mobileSettingsGroups.value.length > 0 || profileSearchMatch.value.matched,
)
function settingsRowValue(entry: SettingsEntry) {
  if (entry.id === 'general')
    return themeMode.value === 'dark' ? 'Dark' : themeMode.value === 'light' ? 'Light' : 'Auto'
  if (entry.id === 'sounds')
    return sound.settings.ring && sound.settings.volume ? sound.settings.tone : 'Silent'
  if (entry.id === 'effects')
    return effectsEnabled.value ? (effect.value === 'Original' ? 'On' : effect.value) : 'Off'
  return ''
}
const sheetTitle = computed(() => {
  if (mobileOverview.value) return 'Ripple'
  if (pane.value === 'Settings') return settingsTab.value
  if (inSettings.value && pane.value === 'Your name') return 'Profile'
  if (inSettings.value && pane.value === 'Background') return 'Effects'
  return pane.value
})
const sheetSubtitle = computed(() => {
  if (!settingsWide.value || !inSettings.value || trail.value.length) return ''
  if (pane.value === 'Settings')
    return settingsEntries.find((entry) => entry.tab === settingsTab.value)?.description ?? ''
  if (pane.value === 'Your name') return profileMeta.description
  return settingsEntries.find((entry) => entry.page === pane.value)?.description ?? ''
})
const showBackButton = computed(
  () =>
    trail.value.length > 0 ||
    (!settingsWide.value && pane.value === 'Settings' && mobileSettingsDetail.value),
)
const backLabel = computed(() => {
  const prev = trail.value[trail.value.length - 1]?.pane
  if (!prev || prev === 'Settings') return 'Ripple'
  if (inSettings.value && prev === 'Your name') return 'Profile'
  return prev
})
function openSettingsPage(page: SettingsPageName) {
  if (pane.value === page && inSettings.value && dialog.value?.open && !closing.value) return
  settingsQuery.value = ''
  if (page === 'Your name') loadProfileDraft()
  if (page === 'Audio devices') void devices.listAudio()
  trail.value = []
  fromSettingsRail.value = true
  backgroundAsModal.value = false
  show(page, 'root')
}
const backgroundAsModal = ref(false)
function openBackgroundModal() {
  backgroundAsModal.value = true
  fromSettingsRail.value = false
  show('Background')
}
// Effects opened from Settings slides in beside the rail as a page of Settings (with Back), instead
// of replacing Settings with a separate sheet (owner, 18 Dec 2026).
function openFromSettings(page: 'Background') {
  trail.value.push({ pane: pane.value, top: scroller.value?.scrollTop ?? 0, index: -1 })
  show(page, 'forward')
}
function openSettingsTab(tab: string) {
  settingsTab.value = tab
  if (pane.value === 'Settings') return
  trail.value = []
  show('Settings', 'root')
}
function openMobileTab(tab: string) {
  swapScroll = scroller.value?.scrollTop ?? 0
  settingsTab.value = tab
  returning.value = false
  rootChange.value = false
  mobileSettingsDetail.value = true
  void nextTick(() => {
    if (scroller.value) scroller.value.scrollTop = 0
    pinLeaving()
  })
}
function openMobilePage(event: MouseEvent, page: SettingsPageName) {
  fromSettingsRail.value = true
  openChild(event, page)
}
function openFirstSearchMatch(mobile: boolean) {
  const groups = mobile ? mobileSettingsGroups.value : desktopSettingsGroups.value
  const first = groups[0]?.items[0]?.entry
  if (first) {
    if (mobile) {
      if (first.tab) openMobileTab(first.tab)
      else if (first.page) {
        fromSettingsRail.value = true
        trail.value.push({ pane: 'Settings', top: scroller.value?.scrollTop ?? 0, index: -1 })
        if (first.page === 'Audio devices') void devices.listAudio()
        show(first.page, 'forward')
      }
    } else {
      if (first.tab) openSettingsTab(first.tab)
      else if (first.page) openSettingsPage(first.page)
    }
  } else if (profileSearchMatch.value.matched) {
    if (mobile) {
      fromSettingsRail.value = true
      trail.value.push({ pane: 'Settings', top: scroller.value?.scrollTop ?? 0, index: -1 })
      loadProfileDraft()
      show('Your name', 'forward')
    } else openSettingsPage('Your name')
  }
}
const rail = computed(
  () =>
    conference.value &&
    (pane.value === 'Chat' ||
      (pane.value === 'Background' && !inSettings.value && !backgroundAsModal.value)),
)
const leftRail = computed(() => conference.value && panel.value === 'Meeting details')
const rightRail = computed(
  () => rail.value || (conference.value && !!panel.value && panel.value !== 'Meeting details'),
)
const expandedRail = computed(() => rail.value || !!panel.value)
watch(expandedRail, (open) => (railOpen.value = open), { immediate: true, flush: 'sync' })
// The side panel and the space reserved for it must agree: if the dialog is gone while the pane
// is still selected, open it again instead of leaving an empty gap.
watch(
  [rail, () => dialog.value?.open],
  () => {
    void nextTick(() => {
      if (rail.value && dialog.value && !dialog.value.open && !closing.value) modal.open(true)
    })
  },
  { flush: 'post' },
)
const pip = useCallPip({
  active,
  ringing,
  people,
  talking,
  featured,
  self: () => ({
    stream: display.value || preview.value,
    name: profileName.value,
    video: !!display.value || enabled('video'),
  }),
  mic: () => enabled('audio'),
  camera: () => enabled('video'),
  toggle,
  end: endMeeting,
  audioInputs: () => audioInputs.value,
  audioOutputs: () => audioOutputs.value,
  cameras: () => devices.cameraChoices.value,
  listAudio: () => void devices.listAudio(),
  selectMic: (id: string) => void devices.selectMic(id),
  selectSpeaker: (id: string) => chooseSpeaker(id),
  selectCamera: (id: string) => void devices.selectCamera(id),
})
function popOut() {
  void pip.open()
  hide()
}
const captions = useCaptions(people, active, prefs)
const meetingTimer = useTimer(active, () => {
  sound.cue('receive')
  warning.value = 'Time is up.'
})
const { seconds } = meetingTimer
const { reactions } = call
function tileReactions(sender: string) {
  if (!active.value || phoneMode.value) return []
  return reactions.value.filter((r) => r.sender === sender && (r.mine || prefs.reactions))
}
const activityProps = computed(() => ({
  prefs,
  seconds: seconds.value,
  people: people.value,
  hand: hand.value,
  captions,
  reactions: reactions.value,
  onTimer: () => side('Timer'),
  onSound: () => sound.cue('receive'),
}))
const clock = ref('')
const meetingLink = computed(() =>
  active.value && assisted.value && call.rejoinRoom()
    ? location.origin + appRoot + '#' + compact(call.rejoinRoom())
    : '',
)
const readyCard = ref(false)
const lastRoom = ref('')
function size() {
  desktop.value = desktopQuery.matches
  if (!desktop.value) panel.value = ''
  // KEEP: reopening during exit cancelled the modal's completion listener
  // on rotation. Finish the dismissal first (workspace.spec.ts).
  if (closing.value) {
    hide(true)
    return
  }
  if (dialog.value?.open && (pane.value === 'Chat' || pane.value === 'Background'))
    modal.open(rail.value)
}
function escapePanel(e: KeyboardEvent) {
  if (e.key === 'Escape' && !dialog.value?.open) panel.value = ''
}
function syncSettingsWidth() {
  settingsWide.value = settingsWideQuery.matches
  if (
    settingsWide.value &&
    inSettings.value &&
    trail.value.length === 1 &&
    trail.value[0].pane === 'Settings' &&
    railPages.includes(pane.value as SettingsPageName)
  ) {
    trail.value = []
  }
}
function syncPipViewport() {
  pipViewport.value = { w: window.innerWidth, h: window.innerHeight }
}
onMounted(() => {
  desktopQuery.addEventListener('change', size)
  settingsWideQuery.addEventListener('change', syncSettingsWidth)
  window.addEventListener('resize', syncPipViewport)
  document.addEventListener('keydown', escapePanel)
  const tauri = (
    window as Window & {
      __TAURI__?: {
        event?: { listen: (name: string, cb: (e: { payload: unknown }) => void) => Promise<() => void> }
      }
    }
  ).__TAURI__
  if (tauri?.event?.listen) {
    void tauri.event.listen('ripple-toggle-mic', () => toggle('audio'))
    void tauri.event.listen('ripple-ptt', ({ payload }) => {
      if (payload === true && !enabled('audio')) toggle('audio')
      else if (payload === false && enabled('audio')) devices.release('audio')
    })
  }
})
onUnmounted(() => {
  desktopQuery.removeEventListener('change', size)
  settingsWideQuery.removeEventListener('change', syncSettingsWidth)
  window.removeEventListener('resize', syncPipViewport)
  document.removeEventListener('keydown', escapePanel)
})
function toggleChat() {
  if (pane.value === 'Chat' && dialog.value?.open && !closing.value) hide()
  else show('Chat')
}
function side(value: Panel) {
  if (!conference.value && value) {
    show(value)
    return
  }
  if (dialog.value?.open) hide(true)
  panel.value = panel.value === value ? '' : value
}
function openSettings(tab?: string) {
  settingsTab.value = tab ?? 'General'
  mobileSettingsDetail.value = Boolean(tab)
  settingsQuery.value = ''
  void devices.listAudio()
  show('Settings')
}
function raise() {
  hand.value = !hand.value
  call.update()
}
useShortcuts(active, devices, prefs, raise, cameraLocked)
function caption() {
  if (!captions.available) {
    openSettings('Captions')
    return
  }
  void captions.toggle()
}
watch([active, () => prefs.leaveEmpty, assisted, count], ([live, auto, shared, total], _, cleanup) => {
  if (live && auto && shared && total === 1) {
    const timeout = window.setTimeout(() => end(), 300000)
    cleanup(() => clearTimeout(timeout))
  }
})
watch(active, (live, _, cleanup) => {
  hand.value = false
  panel.value = ''
  readyCard.value = !!(live && atHome.value && !phoneSession && assisted.value)
  if (!live) return
  const update = () =>
    (clock.value = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))
  update()
  const timer = window.setInterval(update, 15000)
  cleanup(() => clearInterval(timer))
})
async function copyMeeting() {
  const request = ++shareRequest,
    room = meetingLink.value
  if (!room) return
  try {
    await navigator.clipboard.writeText(room)
    noteCopied(room)
    if (shareRequest !== request || room !== meetingLink.value) return
    copied.value = true
    clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => (copied.value = false), 1800)
  } catch {
    if (shareRequest === request && room === meetingLink.value) openInvite()
  }
}
function reenter() {
  const room = lastRoom.value
  leavingMeeting.value = false
  if (room) incoming.value = { type: 'room', room }
}
function endMeeting() {
  if (atHome.value && assisted.value && !phoneSession) {
    lastRoom.value = call.rejoinRoom()
    leavingMeeting.value = !!lastRoom.value
  }
  end()
}
async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
    hide()
  } catch {
    error.value = 'Full screen is unavailable.'
  }
}
const canExpand = document.fullscreenEnabled

const freezeControl = useMotion(dialog, [
  active,
  canFlip,
  incoming,
  phase,
  () => settings.signal,
  () => state.video,
  () => state.audio,
])
const file = ref<HTMLInputElement>()
const enabled = (kind: MediaKind) => ['on', 'paused', 'starting'].includes(state[kind])
function action(k: MediaKind) {
  if (k === 'audio') return enabled(k) ? 'Mute' : 'Unmute'
  return enabled(k) ? 'Stop video' : 'Start video'
}
let operation = 0
let shareRequest = 0
const supportedCall = typeof RTCPeerConnection !== 'undefined'
const info = computed(
  () =>
    warning.value ||
    notice.value ||
    (!supportedCall
      ? 'Update your browser to use video calls.'
      : !secure
        ? 'Camera and mic need HTTPS or localhost.'
        : ''),
)
const inUseSignal = computed(() => (active.value ? assisted.value : settings.signal))
const localMode = computed(() => !settings.signal && !settings.ice)
const canShare = !!navigator.share
let numberTimer = 0,
  copyTimer = 0,
  previous: HTMLElement | null = null

// KEEP: WebKit does not always focus tapped buttons. Save the actual opener
// so Escape restores keyboard access. Covered by the embedded layout test.
function remember(event: MouseEvent) {
  if (!dialog.value?.open && event.target instanceof Element) previous = event.target.closest('button')
}
// KEEP: the leaving pane stays where it was on screen while the new one
// slides in. It is absolutely placed in the scroller, so the scroll reset of
// a push or pop moved it 300px in one frame at full opacity (audit motion-04).
let swapScroll = 0
function pinLeaving() {
  const box = scroller.value
  const old = box?.querySelector<HTMLElement>('.swap-leave-active')
  if (box && old) old.style.top = box.scrollTop - Number(old.dataset.scroll ?? 0) + 'px'
}
function lockLeaving(el: Element) {
  if (el instanceof HTMLElement && el.classList.contains('sheet')) el.dataset.scroll = String(swapScroll)
  if (el instanceof HTMLElement) {
    // KEEP: during the handset-to-grid transition two End buttons used to
    // be exposed at once. The display-name call test verifies a single action.
    if (document.activeElement instanceof HTMLElement && el.contains(document.activeElement))
      document.activeElement.blur()
    el.inert = true
    el.setAttribute('aria-hidden', 'true')
  }
  if (el.classList.contains('invite-ready'))
    el.querySelector('textarea[readonly]')?.removeAttribute('aria-label')
}
type Pane = typeof pane.value
const trail = ref<{ pane: Pane; top: number; index: number }[]>([])
const rootChange = ref(false)
const canShowSample = computed(() => supported && !preview.value && !display.value)
const returning = ref(false)
watch(hasLiveStats, (available) => {
  if (!available && pane.value === 'Live stats' && !closing.value) goBack()
})
function openChild(event: MouseEvent, value: Pane) {
  const panel = dialog.value!
  const rows = Array.from(
    panel.querySelectorAll('.sheet:not([inert]) :is(.row, .mobile-settings-row, .mobile-profile-card)'),
  )
  trail.value.push({
    pane: pane.value,
    top: scroller.value?.scrollTop ?? 0,
    index: rows.indexOf(event.currentTarget as Element),
  })
  if (value === 'Your name') loadProfileDraft()
  if (value === 'Audio devices') void devices.listAudio()
  show(value, 'forward')
}
function goBack() {
  if (!settingsWide.value && pane.value === 'Settings' && mobileSettingsDetail.value) {
    returning.value = true
    rootChange.value = false
    mobileSettingsDetail.value = false
    void nextTick(() => {
      if (scroller.value) scroller.value.scrollTop = 0
      pinLeaving()
    })
    return
  }
  const entry = trail.value.pop()
  croppedPhoto.value = undefined
  if (!entry) return hide()
  show(entry.pane, 'back')
  void nextTick(() => {
    if (!dialog.value || pane.value !== entry.pane) return
    if (scroller.value) scroller.value.scrollTop = entry.top
    pinLeaving()
    const rows = dialog.value.querySelectorAll<HTMLElement>(
      '.sheet:not([inert]) :is(.row, .mobile-settings-row, .mobile-profile-card)',
    )
    rows[entry.index]?.focus({ preventScroll: true })
  })
}
let openingTimer = 0
const dialCode = ref(''),
  dialError = ref('')
function openDial() {
  dialCode.value = destination.value.replace(/\D/g, '').slice(0, 6)
  dialError.value = ''
  show('Use dial')
}
function dialFromSheet() {
  const digits = normalizeNumber(dialCode.value)
  if (!digits) return
  if (!settings.signal) {
    dialError.value = 'Turn on Self-hosted signaling in Settings to dial a code.'
    return
  }
  if (line.value !== 'ready') {
    dialError.value = 'Waiting for the calling service. Try again shortly.'
    return
  }
  hide(true)
  void fromHome(digits)
}
function show(value: Pane, direction?: 'forward' | 'back' | 'root') {
  if (profileTimer && pane.value === 'Your name') applyProfile()
  if (value !== 'Edit photo' && value !== 'Take photo') editingProfilePhoto.value = false
  rootChange.value = direction === 'root'
  swapScroll = scroller.value?.scrollTop ?? 0
  pickerRevision++
  if (!direction) fromSettingsRail.value = false
  if ((value !== 'Audio devices' && value !== 'Camera devices') || direction)
    audioAnchor.value = undefined
  if (pane.value === 'Sounds') sound.stopPreview()
  if (!direction) trail.value = []
  returning.value = direction === 'back'
  const alreadyOpenInSettings =
    !!dialog.value?.open && !closing.value && !!direction && inSettings.value && !rail.value
  // KEEP: when the sheet itself opens, only the sheet animates; its content arrives with it.
  // The pane swap animation is for moving between panes inside an open sheet.
  if (!dialog.value?.open || closing.value) {
    opening.value = true
    clearTimeout(openingTimer)
    openingTimer = window.setTimeout(() => (opening.value = false), 500)
  }
  shareRequest++
  error.value = ''
  problem.value = ''
  copied.value = false
  closing.value = false
  if (value !== 'Background') backgroundAsModal.value = false
  pane.value = value
  previous ??= document.activeElement as HTMLElement
  panel.value = ''
  if (alreadyOpenInSettings) {
    if (scroller.value) scroller.value.scrollTop = 0
  } else modal.open(rail.value)
}
let backgroundShownAt = 0
function toggleBackground() {
  // A second trigger right after opening (a double click or a repeated event) must not close it.
  const settled = performance.now() - backgroundShownAt > 180
  if (pane.value === 'Background' && !backgroundAsModal.value && dialog.value?.open && !closing.value) {
    if (settled) hide()
    return
  }
  backgroundAsModal.value = false
  backgroundShownAt = performance.now()
  show('Background')
}
function hide(immediate = false, after?: () => void) {
  if (profileTimer) applyProfile()
  editingProfilePhoto.value = false
  pickerRevision++
  if (pane.value === 'Sounds') sound.stopPreview()
  pendingCheck++
  if (pane.value === 'Recording' && phase.value === 'incoming') recording.stop()
  if (pane.value === 'Before you connect') pendingAction = undefined
  if (!dialog.value?.open || (closing.value && !immediate)) return
  shareRequest++
  clearTimeout(copyTimer)
  closing.value = true
  modal.close(immediate, () => {
    audioAnchor.value = undefined
    rejoin.value = undefined
    shareRoom.value = ''
    removal.value = undefined
    pane.value = ''
    trail.value = []
    mobileSettingsDetail.value = false
    settingsQuery.value = ''
    croppedPhoto.value = undefined
    profileDraft.value = ''
    closing.value = false
    const target =
      previous?.isConnected && previous !== document.body && !previous.closest('[inert]')
        ? previous
        : document.querySelector<HTMLElement>(active.value ? '.invite-control' : '.field input')
    target?.focus({ preventScroll: true })
    previous = null
    after?.()
  })
}
function config() {
  const servers = iceConfig(settings.ice, settings.urls, settings.user, settings.secret)
  if (servers.length) {
    const probe = new RTCPeerConnection({ iceServers: servers })
    probe.close()
  }
  return servers
}
function loadProfileDraft() {
  nameDraft.value = nearbyAlias.value || name.value.trim()
  surnameDraft.value = nearbyAlias.value ? '' : surname.value
  roleDraft.value = nearbyAlias.value ? '' : role.value
  profileDraft.value = nearbyAlias.value ? '' : call.photo.value
}
function editName() {
  loadProfileDraft()
  show('Your name')
}
// Auto-save remains active in Settings. Done also flushes the last edit
// before closing the form or continuing a call (owner, 18 Dec 2026).
function applyProfile() {
  clearTimeout(profileTimer)
  profileTimer = 0
  nearbyAlias.value = ''
  name.value = nameDraft.value.trim()
  surname.value = surnameDraft.value.trim()
  role.value = roleDraft.value.trim()
  call.setPhoto(profileDraft.value)
  persistProfile()
  if (active.value) call.update()
}
let profileTimer = 0
// Only user edits save. Filling the draft on open can otherwise persist
// a temporary Nearby alias over the saved profile.
function queueProfile() {
  clearTimeout(profileTimer)
  profileTimer = window.setTimeout(applyProfile, 250)
}
function updateProfilePhoto(photo: string) {
  profileDraft.value = photo
  queueProfile()
}
const stageAvatarFile = ref<HTMLInputElement>()
const editingProfilePhoto = ref(false)
function setStageProfilePhoto(photo: string) {
  clearTimeout(profileTimer)
  profileTimer = 0
  profileDraft.value = photo
  call.setPhoto(photo)
  persistProfile()
  if (active.value) call.update()
}
function takeStageProfilePhoto() {
  profileDraft.value = nearbyAlias.value ? '' : call.photo.value
  editingProfilePhoto.value = true
  show('Take photo')
}
function chooseStageProfilePhoto() {
  stageAvatarFile.value?.click()
}
function onStageAvatarChosen(event: Event) {
  const inputEl = event.currentTarget as HTMLInputElement
  const image = inputEl.files?.[0]
  inputEl.value = ''
  if (!image) return
  if (!/^(image\/(jpeg|webp|png|heic|heif|avif))?$/.test(image.type) || image.size > 12000000) {
    error.value = 'Choose a supported photo under 12 MB. Try JPEG or PNG.'
    return
  }
  editingProfilePhoto.value = true
  editingPortrait.value = false
  croppedPhoto.value = image
  show('Edit photo')
}
function saveName() {
  if (!nearbyAlias.value || profileTimer) applyProfile()
  hide(false)
}
function save() {
  try {
    config()
    if (rejoin.value) show(rejoin.value.room ? 'Rejoin call?' : 'Call interrupted')
    else hide()
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Check the server addresses.'
  }
}
function toggle(k: MediaKind) {
  if (k === 'video' && cameraLocked.value) return
  if (active.value && !isRoomMod.value) {
    if (k === 'audio' && !enabled('audio') && call.roomPolicy.value.disallowUnmute) {
      warning.value = 'The host has locked microphones for this meeting.'
      return
    }
    if (k === 'video' && !enabled('video') && call.roomPolicy.value.disableVideo) {
      warning.value = 'The host has disabled participant video for this meeting.'
      return
    }
  }
  warning.value = ''
  void devices.toggle(k)
}
function retry(k: MediaKind) {
  if (homeVisible.value && !expanded.value) previewCall()
  restorePreflight()
  if (!enabled(k)) toggle(k)
}
function cancelInvite() {
  if (atHome.value && !active.value) devices.close()
  operation++
  incoming.value = undefined
  input.value = ''
}
function replaceInvite() {
  operation++
  response.value = ''
  void call.invite()
}
function openInvite() {
  if (assisted.value) {
    sharingCurrentCall.value = true
    shareRoom.value = call.rejoinRoom()
    show('Share link')
    return
  }
  response.value = ''
  manualReply.value = false
  show(answering.value ? 'Send your reply' : 'Invite someone')
  if (!output.value && !busy.value) void call.invite()
}
let pendingAction: (() => void) | undefined
let returnPane: typeof pane.value = ''
function restorePreflight() {
  pendingAction = undefined
  if (pane.value === 'Before you connect' && returnPane) {
    show(returnPane)
    returnPane = ''
  } else hide()
}
// Status chips under the setup buttons: green dot when allowed, red when blocked, grey otherwise.
const accessTone = (text: string) =>
  text === 'Allowed' ? 'good' : text === 'Blocked' || text === 'Unavailable' ? 'bad' : 'neutral'
const access = (k: MediaKind) =>
  state[k] === 'paused'
    ? 'Paused'
    : state[k] === 'starting'
      ? 'Starting'
      : state[k] === 'unavailable'
        ? 'Unavailable'
        : state[k] === 'on'
          ? 'On'
          : !secure
            ? 'Unavailable'
            : devices.grants[k] === 'Unknown'
              ? 'Check'
              : devices.grants[k]
let pendingCheck = 0
async function preflight(proceed: () => void) {
  const request = ++pendingCheck
  const screen = pane.value
  await devices.permissionsReady()
  if (request !== pendingCheck || active.value || pane.value !== screen || closing.value) return
  if (permissionIssue.value) {
    pendingAction = proceed
    returnPane = screen
    show('Before you connect')
  } else proceed()
}
// A failed capture and a denied permission are different states. A busy mic
// should not make a user change browser settings when access is already allowed.
const permissionIssue = computed(
  () =>
    !secure || (['video', 'audio'] as const).some((k) => !enabled(k) && devices.grants[k] === 'Blocked'),
)
watch(permissionIssue, (blocked) => {
  if (!blocked && pane.value === 'Before you connect' && !closing.value) restorePreflight()
})
function continueCall() {
  const run = pendingAction
  pendingAction = undefined
  hide(true)
  run?.()
}
function start() {
  if (active.value) return
  operation++
  if (incoming.value) {
    void join(incoming.value)
    return
  }
  try {
    call.begin(config(), settings.signal)
    openInvite()
  } catch {
    openSettings('General')
    error.value = 'Check your connection settings.'
  }
}
async function loadInvite() {
  if (!location.hash.startsWith('#ripple=') && !/^#[\w-]{22}$/.test(location.hash)) return
  if (rejoin.value) hide(true)
  if (ringing.value) dial.cancel()
  pendingCheck++
  const hash = location.hash
  const op = ++operation
  incoming.value = undefined
  history.replaceState(null, '', location.pathname + location.search)
  try {
    const data = await decode(hash)
    if (op !== operation) return
    warning.value = ''
    if (data.type === 'answer' || active.value) throw Error()
    incoming.value = data
  } catch {
    warning.value = 'Invalid invite. Ask for a new link.'
  }
}
function validatePaste(event: Event) {
  const value = (event.target as HTMLTextAreaElement).value.trim()
  error.value = /\s/.test(value) ? 'The invitation contains spaces. Paste the complete Ripple link.' : ''
}
async function submitJoin() {
  try {
    const data = await decode(input.value)
    if (data.type === 'answer') throw Error()
    if (data.type === 'room' && !settings.signal) {
      incoming.value = data
      hide()
      return
    }
    preflight(() => void join(data))
  } catch {
    error.value = 'Paste a complete invitation link from Ripple.'
  }
}
async function join(data: Invitation) {
  if (active.value) return
  const op = ++operation
  try {
    const task = call.join(data, config())
    hide()
    const joined = await task
    if (op !== operation) return
    if (!joined) throw Error()
    incoming.value = undefined
    input.value = ''
    // A direct invitation can use a tab in the same browser. Only offer
    // manual transfer if the other tab never acknowledged the answer.
    if (data.type === 'offer' && answering.value) {
      window.setTimeout(() => {
        if (op === operation && active.value && answering.value && !dialog.value?.open)
          show('Send your reply')
      }, 1200)
    }
  } catch {
    if (op !== operation) return
    phoneName.value = ''
    nearbyAlias.value = ''
    phoneSession = false
    refreshLine()
    show('Join a call')
    error.value = 'Could not join. Check your network or request a fresh invitation.'
  }
}
async function submitReply() {
  const op = ++operation
  try {
    if (!(await call.accept(await decode(response.value)))) throw Error()
    if (op !== operation) return
    response.value = ''
    hide()
  } catch {
    if (op !== operation) return
    error.value = 'This reply does not match your current invitation.'
  }
}
async function copy() {
  const op = operation
  const request = ++shareRequest
  error.value = ''
  try {
    const link = shareLink.value || output.value
    await navigator.clipboard.writeText(link)
    noteCopied(link)
    if (op !== operation || request !== shareRequest) return
    sound.cue('copy')
    copied.value = true
    clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => (copied.value = false), 2400)
  } catch {
    if (op !== operation || request !== shareRequest) return
    const area = dialog.value?.querySelector('textarea')
    area?.focus()
    area?.select()
    error.value = 'Copy the selected text and send it privately.'
  }
}
async function share() {
  if (typeof navigator.share !== 'function') {
    await copy()
    return
  }
  const op = operation
  const request = ++shareRequest
  error.value = ''
  try {
    if (answering.value) await navigator.share({ text: output.value })
    else await navigator.share({ url: shareLink.value || output.value })
  } catch (e) {
    if (op === operation && request === shareRequest && (e as Error).name !== 'AbortError')
      error.value = 'Use Copy instead.'
  }
}
function removePhoto() {
  // Removing a live replacement switches to Blur so the room stays private.
  if (effect.value === 'Photo') devices.applyEffect(enabled('video') ? 'Blur' : 'Original')
  devices.discardPhoto()
  backgroundFile.value = undefined
  backgroundResult.value = undefined
  savedCrop.value = undefined
  URL.revokeObjectURL(backdrop.value)
  backdrop.value = ''
}
function editPhoto(image: File) {
  const video = document.querySelector<HTMLVideoElement>('.tile.local video')
  editingPortrait.value = video?.videoWidth
    ? video.videoHeight > video.videoWidth
    : matchMedia('(orientation:portrait)').matches
  croppedPhoto.value = image
  trail.value.push({ pane: pane.value, top: scroller.value?.scrollTop ?? 0, index: -1 })
  show('Edit photo', 'forward')
}
// A photo from the camera replaces the Take photo page with the photo editor, so Back and Use
// photo return to Your name.
function takenPhoto(image: File) {
  editingPortrait.value = false
  croppedPhoto.value = image
  show('Edit photo', 'forward')
}
function clearPeopleDial() {
  peopleDialError.value = ''
  if (dial.inviteState.value === 'idle') dial.clearInvite()
}
async function switchToInvite(data: Invitation) {
  if (data.type === 'answer') return false
  const op = ++operation
  let servers: ReturnType<typeof config>
  try {
    servers = config()
  } catch {
    peopleDialError.value = 'Check your connection settings.'
    return false
  }
  dial.cancelInvite()
  recording.stop()
  muted.clear()
  phoneSession = false
  nearbyAlias.value = ''
  originalCaller.value = phoneName.value = ''
  hadPeers = false
  panel.value = ''
  if (dialog.value?.open) hide(true)
  const joined = await call.join(data, servers)
  if (op !== operation) return false
  if (!joined) {
    peopleDialError.value = 'Could not join. Check your network or request a fresh invitation.'
    return false
  }
  if (data.type === 'offer' && answering.value) {
    window.setTimeout(() => {
      if (op === operation && active.value && answering.value && !dialog.value?.open)
        show('Send your reply')
    }, 1200)
  }
  return true
}
async function dialFromPeople(raw: string) {
  const q = raw.trim()
  peopleDialError.value = ''
  if (!q) return
  const digits = !/[#:/?a-z]/i.test(q) ? normalizeNumber(q) : ''
  if (digits) {
    if (!settings.signal) {
      peopleDialError.value = 'Turn on self-hosted signaling in Settings to dial a six-digit code.'
      return
    }
    if (digits === address.value) {
      peopleDialError.value = 'That’s your own code.'
      return
    }
    if (!validConnection()) return
    const currentRoom = call.rejoinRoom()
    if (assisted.value && currentRoom) {
      dial.invite(digits, profileName.value, currentRoom)
      return
    }
    if (testing.value) {
      dial.invite(digits, profileName.value, token())
      return
    }
    peopleDialError.value = 'Use Add people for a direct invite, or paste a Ripple link.'
    return
  }
  if (/\s/.test(q)) {
    peopleDialError.value = 'The invitation contains spaces. Paste the complete Ripple link.'
    return
  }
  try {
    const data = await decode(q)
    if (data.type === 'answer') {
      if (!(await call.accept(data))) {
        peopleDialError.value = 'This reply does not match your current invitation.'
      }
      return
    }
    if (data.type === 'room') {
      if (!settings.signal) {
        peopleDialError.value = 'Turn on self-hosted signaling in Settings to join a room link.'
        return
      }
      if (data.room === call.rejoinRoom()) {
        peopleDialError.value = 'You’re already in this call.'
        return
      }
    }
    await switchToInvite(data)
  } catch {
    peopleDialError.value = 'Enter a six-digit code or a Ripple invite link.'
  }
}
async function submitInviteFromDock(raw: string) {
  input.value = raw
  const trimmed = raw.trim()
  if (/\s/.test(trimmed)) {
    error.value = 'The invitation contains spaces. Paste the complete Ripple link.'
    return
  }
  error.value = ''
  await submitJoin()
}
function choosePhotoFile(image: File) {
  if (!/^(image\/(jpeg|webp|png|heic|heif|avif))?$/.test(image.type) || image.size > 12000000) {
    error.value = 'Choose a supported photo under 12 MB. Try JPEG or PNG.'
    return
  }
  editPhoto(image)
}
function choose(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const image = input.files?.[0]
  input.value = ''
  if (!image) return
  choosePhotoFile(image)
}
async function applyPhoto(image: File, crop: Crop) {
  const source = croppedPhoto.value
  if (!source || closing.value) return
  if (trail.value.at(-1)?.pane === 'Your name' || editingProfilePhoto.value) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(image)
    })
    if (source !== croppedPhoto.value || closing.value || pane.value !== 'Edit photo') return
    if (trail.value.at(-1)?.pane === 'Your name') updateProfilePhoto(dataUrl)
    else setStageProfilePhoto(dataUrl)
  } else {
    if (backdrop.value) URL.revokeObjectURL(backdrop.value)
    backdrop.value = URL.createObjectURL(image)
    savedCrop.value = crop
    backgroundResult.value = image
    backgroundFile.value = source
    devices.applyEffect('Photo', image)
  }
  goBack()
}
function end(leaveEvent?: PageTransitionEvent | MouseEvent) {
  pendingCheck++
  operation++
  previewBeforeRing = undefined
  hide(true)
  const reload = leaveEvent?.type === 'pagehide' && !('persisted' in leaveEvent && leaveEvent.persisted)
  const hadTurn = Boolean(settings.user || settings.secret || /(?:^|\s)turns?:/i.test(settings.urls))
  const customIce =
    settings.ice && (!hostedSignal || settings.urls.trim() !== defaultStunUrls || hadTurn)
  if (reload && active.value && hadPeers && !testing.value)
    rememberCall({
      room: call.rejoinRoom(),
      phone: phoneSession,
      ice: customIce,
      anonymous: !!nearbyAlias.value,
    })
  else rememberCall(null)
  phoneSession = false
  nearbyAlias.value = ''
  peopleDialError.value = ''
  dial.cancelInvite()
  pendingRoom = ''
  hadPeers = false
  if (!running) dial.stop()
  recording.stop()
  if (leaveEvent?.type === 'pagehide') recording.discard()
  muted.clear()
  call.leave(!!reload)
  originalCaller.value = phoneName.value = ''
  if (leaveEvent?.type === 'pagehide') destination.value = ''
  devices.close()
  warning.value = ''
  response.value = ''
  input.value = ''
  incoming.value = undefined
  settings.user = ''
  settings.secret = ''
  if (leaveEvent?.type !== 'pagehide' && !settings.signal)
    void nextTick(() => {
      document.querySelector<HTMLInputElement>('.field input')?.focus({ preventScroll: true })
    })
  if (settings.ice && (hadTurn || !hostedSignal)) settings.ice = false
}
function visibility() {
  hidden.value = document.hidden
  if (!document.hidden) dial.wake()
  call.update()
}
function dismissOutside(e: MouseEvent) {
  if (e.target !== dialog.value) return
  const b = dialog.value.getBoundingClientRect()
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) hide()
}
let hadPeers = false
watch(
  count,
  (number) => {
    if (number > 1) hadPeers = true
    if (number > 2) {
      phoneSession = false
      groupCall = true
    }
  },
  { flush: 'sync' },
)
watch([active, incoming, rejoin, () => settings.signal], refreshLine)
let previewBeforeRing: { audio: boolean; video: boolean } | undefined
// A camera change can leave the phone view while the dialed call is still connecting.
watch([count, active, ringing], ([total], _, cleanup) => {
  if (!phoneSession || !active.value || total > 1 || ringing.value) return
  const timer = window.setTimeout(() => {
    if (active.value && phoneSession && count.value === 1) {
      end()
      warning.value = 'The other person could not connect. Try dialing again.'
    }
  }, 45000)
  cleanup(() => clearTimeout(timer))
})
watch(ringing, (value) => {
  if (value) {
    leavingMeeting.value = false
    previewBeforeRing = { audio: enabled('audio'), video: enabled('video') }
    if (dialog.value?.open) hide()
  } else if (!active.value && previewBeforeRing) {
    if (pane.value === 'Audio devices') hide()
    for (const kind of ['audio', 'video'] as const) {
      if ((!previewBeforeRing[kind] || !enabled(kind)) && (enabled(kind) || devices.track(kind)))
        devices.release(kind)
    }
    previewBeforeRing = undefined
  }
})
watch(
  [
    () => people.value.length,
    () => people.value.some((p) => p.video === 'on' || p.video === 'starting'),
    () => state.video,
  ],
  () => {
    if (
      active.value &&
      phoneName.value &&
      (people.value.length > 1 ||
        people.value.some((p) => p.video === 'on' || p.video === 'starting') ||
        state.video === 'on')
    )
      phoneName.value = ''
  },
)
call.onHangup(() => {
  if (testing.value || (phoneSession && people.value.length === 0)) end()
})
watch(output, (code) => {
  copied.value = false
  if (!code && !busy.value && ['Send your reply', 'Invite someone'].includes(pane.value)) hide()
})
watch(answering, (v) => {
  if (!v && pane.value === 'Send your reply') hide()
})
function focusParticipant(event: MouseEvent) {
  const target = event.target
  if (!(target instanceof Element) || target.closest('button,a,input') || people.value.length < 2) return
  const tile = target.closest<HTMLElement>('.tile[data-member]:not(.pop-leave-active)')
  const id = tile?.dataset.member
  if (id && people.value.some((p) => p.id === id && p.connected)) pin(id)
}
function chooseLayout(view: LayoutMode) {
  select(view)
}
function leavePage(event: PageTransitionEvent) {
  running = false
  end(event)
}
function returned(event: PageTransitionEvent) {
  if (event.persisted) {
    running = true
    refreshLine()
  } else dial.wake()
}
let buildUpdater: ReturnType<typeof watchBuildUpdates> | undefined
watch([active, ringing, answering], ([inCall, isRinging, isAnswering]) => {
  if (!inCall && !isRinging && !isAnswering) buildUpdater?.notifyIdle()
})
onMounted(() => {
  running = true
  buildUpdater = watchBuildUpdates(() => active.value || ringing.value || answering.value)
  watchClipboard()
  rejoin.value = takeCall()
  if (rejoin.value) show(rejoin.value.room ? 'Rejoin call?' : 'Call interrupted')
  else if (location.hash) void loadInvite().finally(refreshLine)
  else refreshLine()
  window.addEventListener('popstate', restoreScreen)
  window.addEventListener('hashchange', loadInvite)
  window.addEventListener('pagehide', leavePage)
  window.addEventListener('pageshow', returned)
  window.addEventListener('online', dial.wake)
  ;(navigator as Navigator & { connection?: EventTarget }).connection?.addEventListener?.(
    'change',
    dial.wake,
  )
  document.addEventListener('visibilitychange', visibility)
})
onUnmounted(() => {
  buildUpdater?.stop()
  if (backdrop.value) URL.revokeObjectURL(backdrop.value)
  window.removeEventListener('popstate', restoreScreen)
  window.removeEventListener('hashchange', loadInvite)
  window.removeEventListener('pagehide', leavePage)
  window.removeEventListener('pageshow', returned)
  window.removeEventListener('online', dial.wake)
  ;(navigator as Navigator & { connection?: EventTarget }).connection?.removeEventListener?.(
    'change',
    dial.wake,
  )
  document.removeEventListener('visibilitychange', visibility)
  running = false
  end()
  clearTimeout(copyTimer)
  clearTimeout(numberTimer)
  clearTimeout(homeMessageTimer)
  pipAnim?.cancel()
})
function changePage(next: 'meetings' | 'calls' | 'contacts') {
  const calls = next === 'calls'
  const wasPip = previewPip.value
  const wasInline = inlinePreview.value
  const willPip = homeVisible.value && !calls && !compactView && mediaActive.value
  const willInline = homeVisible.value && calls && !compactView
  const fromRect =
    (wasInline && willPip) || (wasPip && willInline) ? capturePreviewRect(wasPip) : undefined
  if (!calls) expanded.value = false
  if (next !== homePage.value) history.pushState(null, '', tabPath(next))
  callsPage.value = calls
  contactsPage.value = next === 'contacts'
  if (calls && !expanded.value && !compactView) {
    expanded.value = true
    void devices.listAudio()
  }
  homeMessage.value = ''
  if (fromRect) animatePipMorph(fromRect, willPip)
}
function mobileReaction(face: number) {
  call.react(face)
  hide()
}
function mobileShare() {
  toggleShare()
  hide()
}
function mobileRaise() {
  raise()
  hide()
}
</script>
<template>
  <div
    class="shell"
    @click.capture="remember"
    :class="{
      calling: active,
      telephone: phoneMode,
      workspace: homeVisible,
      'with-preview': inlinePreview,
      'with-pip': previewPip,
      conference,
      'compact-call': active && !conference && !phoneMode,
      'has-rail': rightRail && !closing,
      'has-left-rail': leftRail,
      prejoin: inlinePreview || (!homeVisible && !active && !phoneMode),
    }"
  >
    <!-- Only the hash-pinned local sprite is inserted. Peer text is interpolated. -->
    <div v-if="active" class="symbols" aria-hidden="true" v-html="symbols"></div>
    <Home
      v-if="homeVisible"
      :library="library"
      :nearby="dial.nearby"
      :line-ready="line === 'ready'"
      @near="
        (person) =>
          preflight(() => {
            if (validConnection()) dial.dialNearby(person)
          })
      "
      :address="address"
      :photo="call.photo.value"
      :name="fullName"
      :signal="settings.signal"
      :feedback="homeFeedback"
      :alerts="promptAlerts"
      :alerts-pending="pendingAlerts"
      :alerts-help="alertHelp"
      :permissions-attention="permissionsAttention"
      :initial-page="homePage"
      :expanded="inlinePreview"
      @digits="destination = $event"
      :callback="destination"
      @settings="openSettings()"
      @help="show('Device access')"
      @access="show('Privacy')"
      @capacity="show('Capacity')"
      @share="prepareLink"
      @manual-copy="manualCopy"
      @remove="requestRemoval"
      @preview="previewCall"
      @join="fromHome"
      @use-invite="show('Join a call')"
      @instant="instant"
      @copy="copyNumber"
      @alerts="notifyChoice"
      @page="changePage"
    />
    <section class="left-call" v-else-if="leavingMeeting">
      <h1>You left the meeting</h1>
      <div>
        <button type="button" @click="reenter">Rejoin</button
        ><button type="button" @click="leavingMeeting = false">Return to home screen</button>
      </div>
    </section>
    <header v-else :inert="phoneMode">
      <button
        type="button"
        class="wordmark"
        v-if="!active"
        aria-label="Return to home screen"
        @click="openHome"
      >
        <Icon :icon="ChevronLeft" />Back
      </button>
      <div class="tools">
        <Transition name="pop" @before-leave="freezeControl">
          <button
            v-if="active && !conference"
            type="button"
            class="layout-button"
            title="Call layout"
            :aria-label="'Call layout ' + count"
            @click="show('Call layout')"
          >
            <Icon :icon="mode === 'Grid' && !pins.length ? LayoutGrid : GalleryVerticalEnd" /><span
              class="layout-label"
              >Call layout</span
            ><span>{{ count }}</span>
          </button>
        </Transition>
        <Transition name="pop" @before-leave="freezeControl"
          ><button
            v-if="active && conference"
            type="button"
            class="round chat-open"
            aria-label="Chat"
            :aria-pressed="conference ? pane === 'Chat' && !closing : undefined"
            @click="toggleChat"
          >
            <Icon :icon="MessageCircle" /><span class="desktop-label">Chat</span
            ><Transition name="pop"
              ><span class="unread" v-if="unread">{{ Math.min(99, unread) }}</span></Transition
            >
          </button></Transition
        >
        <button
          v-if="active && !conference"
          type="button"
          class="round options"
          :class="{ recording: recordingLive }"
          :aria-label="phase === 'idle' ? 'Call options' : 'Recording'"
          @click="show(phase === 'idle' ? 'Call options' : 'Recording')"
        >
          <Icon :icon="recordingLive ? CircleDot : Ellipsis" /><span class="desktop-label">{{
            recordingLive ? 'Recording' : 'More'
          }}</span>
        </button>
        <button
          v-else-if="!active"
          type="button"
          class="round"
          aria-label="Help and permissions"
          title="Help and permissions"
          @click="show('Device access')"
        >
          <Icon :icon="CircleHelp" /><span class="desktop-label">Help</span>
        </button>
        <button
          type="button"
          class="round"
          aria-label="Settings"
          title="Settings"
          @click="openSettings()"
        >
          <Icon :icon="Settings" /><span class="desktop-label">Settings</span>
        </button>
      </div>
    </header>
    <transition name="pop"
      ><button
        v-if="phase === 'ready' && !active"
        class="pill saved"
        type="button"
        @click="show('Recording')"
      >
        Save recording
      </button></transition
    >
    <main
      ref="stageMain"
      v-if="(!homeVisible || inlinePreview || previewPip) && !leavingMeeting"
      :class="{
        'pip-stage': previewPip,
        tucked: previewPip && pipPos.tucked,
        'edge-right': previewPip && pipPos.right,
        'edge-left': previewPip && !pipPos.right,
      }"
      :style="pipStyle"
      :inert="phoneMode"
    >
      <h1 v-if="active" class="sr">Ripple video call</h1>
      <input
        ref="stageAvatarFile"
        type="file"
        hidden
        accept="image/*"
        aria-label="Profile photo file"
        @change="onStageAvatarChosen"
      />
      <div
        class="stage"
        :class="{
          black: darkTile,
          'with-access': active && assisted && !phoneMode,
          'has-stage-pane':
            active && !phoneMode && (activeScreens.length > 0 || !!collab.activeActivity.value),
        }"
      >
        <Transition name="pop">
          <div v-if="active && broadcastBanner" class="broadcast-banner" role="status">
            <span>Host: {{ broadcastBanner }}</span>
            <button type="button" class="text" aria-label="Dismiss" @click="broadcastBanner = ''">
              <Icon :icon="X" />
            </button>
          </div>
        </Transition>
        <Transition name="pop">
          <div v-if="active && inBreakoutName" class="held-call-pill breakout-pill" role="status">
            <span>Breakout · {{ inBreakoutName }}</span>
            <button type="button" class="text" @click="leaveBreakoutRoom">Return to main</button>
          </div>
        </Transition>
        <Transition name="pop">
          <div
            v-if="active && (call.waitingInLobby.value || call.roomDenied.value)"
            class="lobby-overlay"
            role="dialog"
            aria-label="Waiting room"
          >
            <div class="lobby-card">
              <template v-if="call.waitingInLobby.value">
                <h2>Waiting for host</h2>
                <p>The host has enabled the waiting room. You will join as soon as they admit you.</p>
                <button type="button" class="pill secondary" @click="endMeeting">Leave</button>
              </template>
              <template v-else-if="call.roomDenied.value === 'passcode'">
                <h2>Passcode required</h2>
                <p>Enter the room passcode to join this call.</p>
                <form class="lobby-pass-form" @submit.prevent="submitPasscodePrompt">
                  <input
                    v-model="passcodeInput"
                    type="password"
                    placeholder="Room passcode"
                    aria-label="Room passcode"
                    autofocus
                  />
                  <button type="submit" class="pill primary" :disabled="!passcodeInput.trim()">
                    Join
                  </button>
                </form>
                <button type="button" class="pill secondary" @click="endMeeting">Cancel</button>
              </template>
              <template v-else>
                <h2>
                  {{
                    call.roomDenied.value === 'locked' ? 'Meeting is locked' : 'Unable to join meeting'
                  }}
                </h2>
                <p>
                  {{
                    call.roomDenied.value === 'locked'
                      ? 'The host has locked this room to new participants.'
                      : 'The host declined the join request.'
                  }}
                </p>
                <button type="button" class="pill primary" @click="endMeeting">Back</button>
              </template>
            </div>
          </div>
        </Transition>
        <Transition name="pop">
          <div v-if="active && waitingCall" class="waiting-call-banner" role="alert">
            <div class="waiting-call-info">
              <strong>{{ waitingCall.name || waitingCall.number }}</strong>
              <span>Incoming call · {{ waitingCall.number }}</span>
            </div>
            <div class="waiting-call-actions">
              <button type="button" class="pill primary" @click="mergeWaitingCall">Merge</button>
              <button type="button" class="pill secondary" @click="holdAndAnswerWaiting">
                Hold &amp; Answer
              </button>
              <button type="button" class="pill danger" @click="dial.declineWaiting()">Decline</button>
            </div>
          </div>
        </Transition>
        <Transition name="pop">
          <div v-if="active && heldCall && !waitingCall" class="held-call-pill" role="status">
            <span>On hold · {{ heldCall.label }}</span>
            <button type="button" class="text" @click="resumeHeldCall">Resume</button>
            <button type="button" class="text" aria-label="Dismiss held call" @click="heldCall = null">
              <Icon :icon="X" />
            </button>
          </div>
        </Transition>
        <div v-if="active && assisted && !phoneMode" class="call-access">
          <button
            v-if="settings.signal"
            type="button"
            class="call-code"
            aria-label="Copy your code"
            :disabled="!address"
            @click="copyNumber"
          >
            <span>Your code</span>
            <strong :key="address">{{ address || 'Connecting' }}</strong>
            <Icon v-if="address" :icon="numberCopied ? Check : Copy" />
          </button>
          <button type="button" class="call-share invite-control" @click="openInvite">
            <Icon :icon="Link2" />Share link
          </button>
        </div>
        <Transition name="pop">
          <div
            v-if="active && !phoneMode && (activeScreens.length > 0 || !!collab.activeActivity.value)"
            class="stage-primary-pane"
          >
            <Whiteboard
              v-if="collab.activeActivity.value === 'whiteboard'"
              :strokes="collab.boardStrokes.value"
              :stickies="collab.stickyNotes.value"
              :cursors="collab.cursors"
              :readonly="!isRoomMod && !!call.roomPolicy.value.lockCollab"
              @close="setActivity('')"
              @stroke="collab.pushStroke($event)"
              @undo="collab.undoStroke('board')"
              @clear="collab.clearStrokes('board')"
              @upsert-sticky="collab.upsertSticky($event)"
              @delete-sticky="collab.deleteSticky($event)"
              @cursor="(x, y) => collab.sendCursor(x, y)"
            />
            <SharedNotes
              v-else-if="collab.activeActivity.value === 'notes'"
              :text="collab.notesText.value"
              :updated-by="collab.notesUpdatedBy.value"
              :editors="collab.notesEditors.value"
              :readonly="!isRoomMod && !!call.roomPolicy.value.lockCollab"
              @update="collab.updateNotes($event)"
              @editing="collab.notifyNotesEditing($event)"
              @close="setActivity('')"
            />
            <WatchTogether
              v-else-if="collab.activeActivity.value === 'watch'"
              :state="collab.watchState.value"
              @update="collab.updateWatch($event)"
              @close="setActivity('')"
            />
            <ScreenStage
              v-else-if="activeScreens.length > 0"
              :screens="activeScreens"
              :annotating="annotating"
              :strokes="collab.screenStrokes.value"
              :readonly="!isRoomMod && !!call.roomPolicy.value.lockCollab"
              @toggle-annotate="annotating = !annotating"
              @stop-local="presentation.stop()"
              @stroke="collab.pushStroke($event)"
              @undo="collab.undoStroke('screen')"
              @clear="collab.clearStrokes('screen')"
            />
          </div>
        </Transition>
        <Transition name="pop">
          <TogetherStage
            v-if="active && !phoneMode && togetherMode"
            :local-name="profileName"
            :local-stream="preview"
            :local-video="enabled('video')"
            :people="people"
            @close="togetherMode = false"
          />
        </Transition>
        <div
          ref="board"
          v-show="!togetherMode || !active || phoneMode"
          class="board"
          @click="focusParticipant"
          :class="{
            solo: !people.length,
            strip: grid.strip,
            'has-inset': !!inset,
            'single-inset': inset && people.length === 1,
            'dock-right': inset?.right,
          }"
          :style="grid.style"
        >
          <Tile
            local
            :editable-photo="!inset && !nearbyAlias && !previewPip"
            @retry="devices.retryCamera"
            :display-name="profileName"
            :role="role.trim()"
            :photo="nearbyAlias ? '' : call.photo.value"
            @rename="editName"
            @take-photo="takeStageProfilePhoto"
            @choose-photo="chooseStageProfilePhoto"
            @remove-photo="setStageProfilePhoto('')"
            :swapping="switching"
            @swapped="devices.finishSwitch"
            :flip-label="!inlinePreview && !previewPip && canFlip && enabled('video') ? flipLabel : ''"
            :show-effects="active && !conference && !phoneMode"
            :effects-active="devices.mode.value !== 'raw'"
            @flip="devices.flip"
            @effects="toggleBackground()"
            :lens="!inlinePreview && !previewPip && enabled('video') ? cameraLabel : undefined"
            :hide-status="inlinePreview || previewPip"
            @status-change="localDeviceStatus = $event"
            :fill="fill"
            :inset="inset"
            @dock="dock"
            :cell="grid.slots.get('self')"
            :featured="featured.includes('self')"
            :pinned="pins.includes('self')"
            :pinnable="people.length > 0"
            @pin="pin('self')"
            :user="me"
            :shade="shade"
            :black="darkTile"
            :stream="preview"
            :audio-track="enabled('audio') ? (devices.track('audio') ?? undefined) : undefined"
            :mirror="mirrored"
            :viewer="viewer"
            :mirror-out="mirrorForOthers"
            :reactions="tileReactions('self')"
            :reaction-motion="prefs.motion"
            @lower="raise"
            @playback-blocked="previewBlocked = $event"
          />
          <TransitionGroup name="pop" @before-leave="freezeExit">
            <Tile
              v-for="person in people"
              :key="person.id"
              :user="person"
              :member="person.id"
              :test-call="testing"
              :photo="person.photo"
              :sink="speakerId"
              @route-error="wrongOutput"
              :shade="person.shade"
              :black="darkTile"
              :cell="grid.slots.get(person.id)"
              :featured="featured.includes(person.id)"
              :pinned="pins.includes(person.id)"
              :speaking="talking.includes(person.id)"
              :fill="fill && !person.presenting"
              :silenced="muted.has(person.id) || spatialEnabled"
              @mute="toggleMute(person.id)"
              :pinnable="person.connected || pins.includes(person.id)"
              @pin="pin(person.id)"
              :stream="person.stream"
              :mirror="person.mirror"
              :status="person.status"
              :weak="person.weak"
              :reactions="tileReactions(person.id)"
              :reaction-motion="prefs.motion"
              :auto-pip="person.id === pip.targetId.value"
              @need-video="call.requestVideo(person.id)"
              @remove="call.drop(person.id)"
            />
          </TransitionGroup>
        </div>
        <div
          v-if="previewPip"
          class="pip-chrome"
          :class="{ tucked: pipPos.tucked }"
          @pointerdown="pipPointerDown"
          @pointermove="pipPointerMove"
          @pointerup="pipPointerUp"
          @pointercancel="pipPointerUp"
          @lostpointercapture="pipPointerUp"
          @click="pipChromeClick"
        >
          <span v-if="pipPos.tucked" class="pip-edge-tab" aria-hidden="true">
            <Icon :icon="pipPos.right ? ChevronLeft : ChevronRight" />
          </span>
          <template v-else>
            <div class="pip-top-row">
              <button
                type="button"
                class="pip-expand pip-tuck-btn"
                aria-label="Hide preview to edge"
                title="Hide to edge"
                @click.stop="pipPos = { ...pipPos, tucked: true }"
              >
                <Icon :icon="pipPos.right ? ChevronRight : ChevronLeft" />
              </button>
              <button
                type="button"
                class="pip-expand"
                aria-label="Return to Calls"
                title="Return to Calls"
                @click.stop="changePage('calls')"
              >
                <Icon :icon="Maximize2" />
              </button>
            </div>
            <div class="pip-actions" @click.stop>
              <button
                type="button"
                :class="{ stopped: !enabled('audio') }"
                :aria-label="enabled('audio') ? 'Mute' : 'Unmute'"
                :title="enabled('audio') ? 'Mute' : 'Unmute'"
                @click="toggle('audio')"
              >
                <MicIcon :muted="!enabled('audio')" />
              </button>
              <button
                type="button"
                :disabled="cameraLocked"
                :class="{ stopped: !enabled('video') }"
                :aria-label="enabled('video') ? 'Stop video' : 'Start video'"
                :title="enabled('video') ? 'Stop video' : 'Start video'"
                @click="toggle('video')"
              >
                <CamIcon :off="!enabled('video')" />
              </button>
              <button
                type="button"
                class="pip-close"
                aria-label="Turn off camera and microphone"
                title="Stop preview"
                @click="devices.close()"
              >
                <Icon :icon="X" />
              </button>
            </div>
          </template>
        </div>
        <div
          v-if="!conference && !inlinePreview && !previewPip"
          class="controls"
          :aria-hidden="phoneMode"
        >
          <template v-if="active">
            <div
              v-for="k in ['audio', 'video'] as const"
              :key="k"
              class="split-control mobile-split"
              :class="{ stopped: !enabled(k) }"
            >
              <button
                type="button"
                class="split-chevron"
                :aria-expanded="
                  (k === 'audio' ? pane === 'Audio devices' : pane === 'Camera devices') && !closing
                "
                :aria-label="k === 'audio' ? 'Audio options' : 'Video options'"
                :title="k === 'audio' ? 'Audio options' : 'Video options'"
                @click="
                  k === 'audio'
                    ? audioMenu($event.currentTarget as HTMLElement)
                    : cameraMenu($event.currentTarget as HTMLElement)
                "
              >
                <Icon :icon="ChevronUp" />
              </button>
              <button
                type="button"
                class="round split-main"
                :class="{ off: !enabled(k) }"
                :aria-pressed="enabled(k)"
                :aria-label="action(k)"
                :disabled="k === 'video' && cameraLocked"
                :title="action(k)"
                @click="toggle(k)"
              >
                <MicIcon v-if="k === 'audio'" :muted="!enabled(k)" />
                <CamIcon v-else :off="!enabled(k)" />
                <span class="desktop-label" :key="state[k]">{{ action(k) }}</span>
              </button>
            </div>
          </template>
          <button
            v-else
            type="button"
            v-for="k in ['audio', 'video'] as const"
            :key="k"
            class="round"
            :class="{ off: !enabled(k) }"
            :aria-pressed="enabled(k)"
            :aria-label="action(k)"
            :disabled="k === 'video' && cameraLocked"
            :title="action(k)"
            @click="toggle(k)"
          >
            <MicIcon v-if="k === 'audio'" :muted="!enabled(k)" />
            <CamIcon v-else :off="!enabled(k)" />
            <span class="desktop-label" :key="state[k]">{{ action(k) }}</span>
          </button>
          <button
            v-if="!active"
            type="button"
            class="round"
            :class="{
              selected: devices.mode.value !== 'raw',
            }"
            aria-label="Background"
            title="Background"
            @click="toggleBackground()"
          >
            <Icon :icon="Sparkles" /><span class="desktop-label">Background</span>
          </button>
          <Transition name="pop" @before-leave="freezeControl"
            ><button
              type="button"
              v-if="active"
              class="round chat-open"
              :class="{ selected: pane === 'Chat' && !closing }"
              aria-label="Chat"
              title="Chat"
              @click="toggleChat"
            >
              <Icon :icon="MessageCircle" /><span class="desktop-label">Chat</span
              ><Transition name="pop"
                ><span class="unread" v-if="unread">{{ Math.min(99, unread) }}</span></Transition
              >
            </button></Transition
          >
          <Transition name="pop" @before-leave="freezeControl"
            ><button
              type="button"
              v-if="active && !testing && !assisted"
              class="round invite-control"
              :aria-label="answering ? 'Show reply' : 'Invite someone'"
              :title="answering ? 'Show reply' : 'Invite someone'"
              @click="openInvite"
            >
              <Icon :icon="UserRoundPlus" /><span class="desktop-label">{{
                answering ? 'Reply' : 'Invite'
              }}</span>
            </button></Transition
          >
          <Transition name="pop" @before-leave="freezeControl"
            ><button
              type="button"
              v-if="active"
              class="round end"
              aria-label="End call"
              title="End call"
              @click="endMeeting"
            >
              <Icon :icon="PhoneOff" /><span class="desktop-label">End call</span>
            </button></Transition
          >
        </div>
        <template v-if="!active && !phoneMode && !inlinePreview && !previewPip">
          <Popover class="preview-options" align="end" label="Preview options"
            ><template #trigger="{ toggle: expand, expanded }"
              ><button
                type="button"
                aria-label="Preview options"
                :aria-expanded="expanded"
                @click="expand"
              >
                <Icon :icon="EllipsisVertical" /></button
            ></template>
            <button type="button" role="menuitem" @click="toggleBackground()">
              <Icon :icon="Sparkles" />Backgrounds and effects
            </button>
            <button type="button" role="menuitem" @click="show('Device access')">
              <Icon :icon="CircleHelp" />Troubleshooting and help
            </button>
            <button type="button" role="menuitem" @click="openSettings()">
              <Icon :icon="Settings" />Settings
            </button></Popover
          >
          <DeviceBar
            view="preview"
            :devices="devices"
            @test="sound.test"
            @speaker="chooseSpeaker"
            @background="openBackgroundModal()"
          />
        </template>
        <Transition name="pop">
          <div
            v-if="inlinePreview && (homeFeedback || library.temporary.value)"
            role="status"
            class="preview-toast"
          >
            {{
              homeFeedback ||
              (library.temporary.value
                ? 'Browser storage unavailable. Changes last for this tab only.'
                : '')
            }}
          </div>
        </Transition>
        <PreviewDock
          v-if="inlinePreview"
          :page="homePage"
          :sheet-open="!!pane && !closing"
          :devices="devices"
          :nearby="dial.nearby"
          :shade="shade"
          :audio="enabled('audio')"
          :video="enabled('video')"
          :mirror-for-others="mirrorForOthers"
          :backdrop="backdrop"
          :has-photo="!!backgroundFile"
          :background-result="backgroundResult"
          :camera-locked="cameraLocked"
          :can-flip="canFlip"
          :flip-label="flipLabel"
          :switching="switching"
          :effects-active="devices.mode.value !== 'raw'"
          :signal="settings.signal"
          :line-ready="line === 'ready'"
          :address="address"
          :copied="numberCopied"
          :share-link="shareLink"
          :link-copied="copied"
          :can-share="canShare"
          :invite-error="error"
          :invite-busy="busy"
          :code="destination"
          :name="fullName"
          :camera-access="access('video')"
          :mic-access="access('audio')"
          :camera-tone="accessTone(access('video'))"
          :mic-tone="accessTone(access('audio'))"
          :needs-ring-tap="sound.needsTap.value"
          :device-status="localDeviceStatus"
          @audio="toggle('audio')"
          @video="toggle('video')"
          @flip="devices.flip"
          @update:mirror-for-others="mirrorForOthers = $event"
          @choose-photo="choosePhotoFile"
          @edit-photo="backgroundFile && editPhoto(backgroundFile)"
          @remove-photo="removePhoto"
          @speaker="chooseSpeaker"
          @test="sound.test"
          @settings="openSettings"
          @digits="destination = $event"
          @dial="fromHome"
          @copy="copyNumber"
          @prepare-share="prepareDockShare"
          @copy-link="copy"
          @native-share="share"
          @enter-link="enterLink"
          @submit-invite="submitInviteFromDock"
          @clear-invite-error="error = ''"
          @use-dial="openDial"
          @create-invite="preflight(start)"
          @enable-signal="setSignaling(true)"
          @near="
            (person) =>
              preflight(() => {
                if (validConnection()) dial.dialNearby(person)
              })
          "
          @access="show('Device access')"
          @check-ring="sound.checkRing"
          @page="changePage"
        />
      </div>
      <Transition v-if="!inlinePreview && !previewPip" name="pop" @before-leave="freezeControl">
        <section
          v-if="!active"
          class="setup"
          :class="{ invited: settings.signal && incoming?.type === 'room' }"
        >
          <template v-if="settings.signal && !incoming && !inlinePreview && !previewPip">
            <div class="my-code">
              <h1 class="number-title">Your Ripple Code</h1>
              <button
                type="button"
                class="your-number"
                :disabled="!address"
                :aria-label="address ? 'Copy your code' : 'Connecting'"
                @click="copyNumber"
              >
                <i :class="{ ready: !!address }"></i>
                <span :key="address">{{ address || 'Connecting' }}</span>
                <Icon :icon="numberCopied ? Check : Copy" />
              </button>
            </div>
            <form class="dial-form" @submit.prevent="preflight(ring)">
              <label class="number-title" for="their-code">Their Ripple Code</label>
              <div class="field">
                <Icon :icon="Grip" /><input
                  id="their-code"
                  type="text"
                  aria-label="Their six-digit code"
                  placeholder="Enter six digits"
                  :value="destination"
                  @input="enterDigits"
                  autocomplete="off"
                  autocapitalize="none"
                  inputmode="numeric"
                  enterkeyhint="go"
                  maxlength="12"
                  spellcheck="false"
                />
              </div>
              <div class="dial-actions">
                <button
                  type="submit"
                  class="pill primary"
                  :disabled="!supportedCall || line !== 'ready' || !normalizeNumber(destination)"
                >
                  <Icon :icon="Phone" /><span>Dial</span>
                </button>
                <button type="button" class="pill secondary" @click="prepareLink">
                  <Icon :icon="Share2" /><span>Share link</span>
                </button>
              </div>
            </form>
            <Transition name="pop"
              ><p
                class="dial-feedback"
                role="status"
                v-if="dialMessage || (sound.checkFailed.value && sound.needsTap.value)"
              >
                {{
                  dialMessage || 'Sound unavailable. Check your speaker and tap Enable ringtone again.'
                }}
              </p></Transition
            >
          </template>
          <template v-else-if="!settings.signal || incoming">
            <h1>{{ incoming ? 'Ready to join?' : 'Direct call' }}</h1>
            <p>
              {{
                incoming
                  ? incoming.type === 'room'
                    ? 'Enter with your current camera and mic settings.'
                    : 'Ripple will try to connect automatically in this browser.'
                  : 'Exchange connection details without a server.'
              }}
            </p>
            <form @submit.prevent="preflight(start)">
              <label class="field" v-if="!settings.signal || incoming"
                ><Icon :icon="UserRound" /><input
                  v-model="name"
                  @input="persistProfile"
                  aria-label="Your name"
                  placeholder="Your name (optional)"
                  autocomplete="off"
                  maxlength="32"
              /></label>
              <button
                type="submit"
                class="pill primary"
                :class="{ 'enter-call': !!incoming }"
                :disabled="!supportedCall"
              >
                <Icon :icon="Video" /><span class="changed" :key="incoming ? 'join' : 'start'">{{
                  incoming ? 'Enter' : 'Create invite'
                }}</span>
              </button>
              <button type="button" v-if="!incoming" class="pill secondary" @click="openDial">
                <Icon :icon="Grid3x3" /><span>Use dial</span>
              </button>
              <button
                type="button"
                v-if="!incoming"
                class="pill secondary"
                :disabled="!profileName"
                @click="show('Join a call')"
              >
                <Icon :icon="Link2" /><span>Use invite</span>
              </button>
              <button type="button" v-else class="pill secondary" @click="cancelInvite">Cancel</button>
            </form>
          </template>
          <button
            type="button"
            class="preflight"
            @click="show('Device access')"
            aria-label="Check camera and microphone"
          >
            <span
              v-for="k in ['video', 'audio'] as const"
              :key="k + access(k)"
              class="status-chip"
              :class="accessTone(access(k))"
              :title="(k === 'video' ? 'Camera' : 'Microphone') + ': ' + access(k)"
              ><i></i>{{ k === 'video' ? 'Camera' : 'Microphone' }}</span
            >
          </button>
          <div class="security">
            <div class="ringer-slot">
              <Transition name="pop">
                <button
                  v-if="settings.signal && !incoming && sound.needsTap.value"
                  type="button"
                  data-check-ring
                  class="capacity"
                  :disabled="line !== 'ready'"
                  @click="sound.checkRing"
                >
                  <Icon :icon="Volume2" />Enable ringtone
                </button>
                <span v-else class="status-chip"><Icon :icon="LockKeyhole" />Encrypted</span>
              </Transition>
            </div>
          </div>
        </section>
      </Transition>
      <Transition name="pop">
        <div v-if="info" class="banner" role="status">
          <Transition name="pop" mode="out-in"
            ><span :key="info">{{ info }}</span></Transition
          >
          <button type="button" v-if="!notice" @click="show('Device access')">Help</button>
          <button
            type="button"
            v-if="warning || notice"
            class="round"
            aria-label="Dismiss"
            @click="dismissInfo"
          >
            <Icon :icon="X" />
          </button>
        </div>
      </Transition>
    </main>
    <template v-if="conference">
      <div class="meeting-clock">
        {{ clock }}<span></span
        ><button
          type="button"
          aria-label="Meeting details"
          title="Meeting details"
          :aria-pressed="panel === 'Meeting details'"
          @click="side('Meeting details')"
        >
          <Icon :icon="Info" />
        </button>
      </div>
      <div class="room-actions">
        <button
          type="button"
          class="layout-button"
          title="Call layout"
          :aria-label="'Call layout ' + count"
          @click="show('Call layout')"
        >
          <Icon :icon="mode === 'Grid' && !pins.length ? LayoutGrid : GalleryVerticalEnd" /><span
            class="layout-label"
            >Call layout</span
          ><span>{{ count }}</span>
        </button>
        <button
          type="button"
          class="people-button"
          aria-label="People"
          title="People"
          :aria-pressed="panel === 'People'"
          @click="side('People')"
        >
          <Icon :icon="UsersRound" />{{ count }}
        </button>
        <button
          type="button"
          class="effects-button"
          v-if="presentation.supported"
          title="Background"
          aria-label="Background"
          :aria-pressed="pane === 'Background' && rail && !closing"
          @click="toggleBackground()"
        >
          <Icon :icon="Sparkles" />
        </button>
      </div>
      <button
        type="button"
        class="rail-tools"
        title="Meeting tools"
        aria-label="Meeting tools"
        :aria-pressed="panel === 'Meeting tools'"
        @click="side('Meeting tools')"
      >
        <Icon :icon="Shapes" />
      </button>
      <Transition name="menu"
        ><MeetingPanel
          v-if="panel === 'Meeting details'"
          class="rail-left"
          panel="Meeting details"
          v-bind="panelProps"
      /></Transition>
      <Transition name="menu"
        ><MeetingPanel v-if="panel && panel !== 'Meeting details'" :panel="panel" v-bind="panelProps"
      /></Transition>
      <Transition name="menu">
        <InviteCard
          v-if="readyCard && meetingLink"
          :meeting-link="meetingLink"
          :copied="copied"
          @dismiss="readyCard = false"
          @copy="copyMeeting"
          @invite="openInvite"
        />
      </Transition>
    </template>
    <template v-if="active && !phoneMode">
      <CallActivity v-bind="activityProps" />
      <button
        v-if="display && !conference"
        class="pill primary stop-display"
        type="button"
        @click="presentation.stop"
      >
        Stop presenting
      </button>
    </template>
    <CallDock
      v-if="conference"
      :devices="devices"
      :audio="enabled('audio')"
      :video="enabled('video')"
      :hand="hand"
      :presenting="!!display || presentation.pending.value"
      :sharing="presentation.supported"
      :share-audio="presentation.shareAudio.value"
      :overlay-mode="presentation.overlayMode.value"
      :has-second-camera="hasSecondCamera"
      :any-screen-active="activeScreens.length > 0"
      :active-activity="collab.activeActivity.value"
      :annotating="annotating"
      :manual="!assisted && !testing"
      :reply="answering"
      :recording="phase !== 'idle'"
      :recordable="recording.supported && !testing"
      :can-expand="canExpand"
      :pip-supported="pipSupported"
      :sound-supported="sound.supported"
      :people="people"
      :muted="muted"
      :testing="testing"
      :captions="captions.enabled.value"
      @audio="toggle('audio')"
      @video="toggle('video')"
      @share="toggleShare"
      @toggle-share-audio="presentation.shareAudio.value = !presentation.shareAudio.value"
      @set-overlay-mode="presentation.overlayMode.value = $event"
      @second-camera="startSecondCamera"
      @dual-monitor="openDualMonitor"
      @annotate="annotating = !annotating"
      @activity="setActivity($event)"
      @raise="raise"
      @react="call.react($event)"
      @invite="openInvite"
      @end="endMeeting"
      @speaker="chooseSpeaker"
      @test="sound.test"
      @background="openBackgroundModal()"
      @settings="openSettings($event)"
      @caption="caption"
      @language="openSettings('Captions')"
      @layout="show('Call layout')"
      @fullscreen="fullscreen"
      @pop-out="popOut"
      @display-name="show('Your name')"
      @audio-devices="show('Audio devices')"
      @sounds="show('Sounds')"
      @record="show('Recording')"
      @mute-person="toggleMute($event)"
    />
    <Transition name="phone" @before-leave="lockLeaving">
      <PhoneScreen
        v-if="phoneMode"
        :stage="phoneState"
        :test="selfCall"
        :ring-action="sound.ringAction.value"
        :ringing-audio="sound.ringingAudio.value"
        :bands="sound.previewBands"
        @ring="sound.toggleRing"
        :peer="phoneName === 'Rejoining' ? '' : phoneName || peer"
        :label="identity"
        :photo="selfCall ? (nearbyAlias ? '' : call.photo.value) : people[0]?.photo || ''"
        :audio="enabled('audio')"
        :video="enabled('video')"
        :lens="
          state.video === 'paused'
            ? 'Camera paused'
            : state.video === 'starting'
              ? 'Starting camera'
              : cameraLabel
        "
        :blocked="previewBlocked"
        @retry="devices.retryCamera"
        :facing="facing"
        :flip="canFlip ? flipLabel : ''"
        :switching="switching"
        :warning="warning || phoneWarning"
        :recording="recordingLive"
        :unread="unread"
        @answer="answerPhone"
        @end="stopRing"
        @audio="toggle('audio')"
        @video="toggle('video')"
        @options="optionsMenu"
        @route="audioMenu"
        @camera-route="cameraMenu"
        @flip="devices.flip"
        @choose-lens="devices.setFacing"
        @invite="openInvite"
        @chat="show('Chat')"
        ><CallActivity v-if="active && phoneMode" v-bind="activityProps" phone
      /></PhoneScreen>
    </Transition>
    <dialog
      :aria-modal="!rail"
      @keydown.esc="rail && hide()"
      ref="dialog"
      :class="{
        closing,
        opening,
        returning,
        'info-dialog': pane === 'Capacity' || pane === 'Privacy',
        'wide-sheet': pane === 'Background' && !inSettings && !rail,
        'form-sheet': pane === 'Your name' && !inSettings,
        'sharing-dialog': pane === 'Share link',
        'audio-popover': !!audioAnchor,
        'preferences-page': pane === 'Settings' && !inSettings,
        'settings-frame': inSettings,
        'settings-overview': mobileOverview,
        'root-change': rootChange,
        'meeting-panel': rail,
        'chat-rail': rail && pane === 'Chat',
        'chat-sheet': !rail && pane === 'Chat',
      }"
      :aria-labelledby="pane ? 'sheet-title' : undefined"
      @cancel.self.prevent="goBack"
      @click="dismissOutside"
    >
      <div
        v-if="pane"
        class="sheet-head"
        :class="{ nested: showBackButton, 'has-subtitle': !!sheetSubtitle }"
      >
        <button
          v-if="showBackButton"
          type="button"
          class="round back"
          aria-label="Back"
          :title="'Back to ' + backLabel"
          @click="goBack"
        >
          <Icon :icon="ChevronLeft" /><span class="back-label">{{ backLabel }}</span>
        </button>
        <div class="sheet-title-group">
          <h2 id="sheet-title">
            <img
              v-if="mobileOverview"
              src="/ripple.svg"
              width="24"
              height="24"
              alt=""
              class="sheet-brand-icon"
            />{{ sheetTitle }}
          </h2>
          <p v-if="sheetSubtitle" class="sheet-subtitle">{{ sheetSubtitle }}</p>
        </div>
        <button v-if="audioAnchor" type="button" class="text route-done" @click="hide()">Done</button>
        <button v-else type="button" class="round" aria-label="Close" @click="hide()">
          <Icon :icon="X" />
        </button>
        <PanelNav v-if="pane === 'Background' && inSettings && supported && effectsEnabled" />
      </div>
      <BackgroundSample
        v-if="pane === 'Background' && !inSettings && canShowSample"
        :devices="devices"
        :shade="shade"
        :backdrop="backdrop"
        :mirrored="mirrorForOthers"
      />
      <figure v-else-if="pane === 'Background' && !inSettings && preview" class="outgoing-preview">
        <canvas
          :ref="setViewer"
          role="img"
          aria-label="What others see"
          :class="{ mirror: mirrorForOthers }"
        ></canvas>
        <figcaption :key="String(mirrorForOthers)" class="changed">
          What others see · {{ mirrorForOthers ? 'Mirrored' : 'Unmirrored' }}
        </figcaption>
        <Transition name="pop"
          ><button
            v-if="previewBlocked"
            type="button"
            class="pill secondary"
            @click="devices.retryCamera"
          >
            Retry preview
          </button></Transition
        >
      </figure>
      <aside v-if="inSettings" class="settings-rail" aria-label="Settings navigation">
        <SettingsSearch
          v-model="settingsQuery"
          placeholder="Search settings"
          @submit="openFirstSearchMatch(false)"
        />
        <nav class="settings-rail-list" aria-label="Settings sections">
          <template v-for="section in desktopSettingsGroups" :key="section.group">
            <div class="settings-rail-group">{{ section.group }}</div>
            <button
              type="button"
              v-for="item in section.items"
              :key="item.entry.id"
              :aria-current="
                (
                  item.entry.tab
                    ? pane === 'Settings' && settingsTab === item.entry.tab
                    : pane === item.entry.page
                )
                  ? 'page'
                  : undefined
              "
              @click="
                item.entry.tab ? openSettingsTab(item.entry.tab) : openSettingsPage(item.entry.page!)
              "
            >
              <Icon :icon="item.entry.icon" />
              <span class="rail-item-text"
                ><span>{{ item.entry.label }}</span
                ><small v-if="item.match.hint">{{ item.match.hint }}</small></span
              >
            </button>
          </template>
          <p v-if="!hasDesktopSettingsResults" class="settings-search-empty">No matching settings</p>
        </nav>
        <div class="settings-profile-dock">
          <button
            type="button"
            class="settings-profile-footer"
            aria-label="Profile"
            :aria-current="
              pane === 'Your name' || pane === 'Edit photo' || pane === 'Take photo' ? 'page' : undefined
            "
            @click="openSettingsPage('Your name')"
          >
            <span class="settings-avatar">
              <AvatarBadge :photo="call.photo.value" :name="profileName" />
            </span>
            <span class="settings-profile-meta">
              <strong>{{ profileName || 'Set your name' }}</strong>
              <span>{{ role.trim() || (profileName ? 'Edit profile' : 'Name & photo') }}</span>
            </span>
          </button>
        </div>
      </aside>
      <div class="sheet-scroll" ref="scroller">
        <Transition name="swap" @before-leave="lockLeaving" @enter="pinLeaving">
          <div
            v-if="pane"
            :key="
              pane === 'Settings' && !settingsWide
                ? mobileSettingsDetail
                  ? 'Settings:' + settingsTab
                  : 'Settings:overview'
                : pane
            "
            class="sheet"
          >
            <template v-if="pane === 'Edit photo'">
              <PhotoEditor
                v-if="croppedPhoto"
                :file="croppedPhoto"
                :initial="croppedPhoto === backgroundFile ? savedCrop : undefined"
                :profile="trail.at(-1)?.pane === 'Your name' || editingProfilePhoto"
                :portrait="editingPortrait"
                @apply="applyPhoto"
                @cancel="goBack"
              />
            </template>
            <template v-else-if="pane === 'Your name'">
              <form
                class="stack"
                :class="{ 'profile-settings-form': inSettings }"
                @submit.prevent="saveName"
              >
                <h3 v-if="inSettings">Identity</h3>
                <div class="profile-head" :class="{ 'profile-card': inSettings }">
                  <div class="profile-picker">
                    <Popover label="Profile photo" align="start">
                      <template #trigger="{ toggle, expanded }"
                        ><button
                          type="button"
                          class="photo-slot"
                          :class="{ filled: !!profileDraft }"
                          aria-label="Profile photo"
                          :aria-haspopup="nativePhotoPicker && !profileDraft ? undefined : 'menu'"
                          :aria-expanded="nativePhotoPicker && !profileDraft ? undefined : expanded"
                          @click="nativePhotoPicker && !profileDraft ? file?.click() : toggle()"
                        >
                          <img v-if="profileDraft" :src="profileDraft" alt="" /><Icon
                            :icon="Camera"
                          /></button
                      ></template>
                      <button
                        v-if="!nativePhotoPicker"
                        type="button"
                        role="menuitem"
                        @click="openChild($event, 'Take photo')"
                      >
                        <Icon :icon="Camera" />Take photo
                      </button>
                      <button type="button" role="menuitem" @click="file?.click()">
                        <Icon :icon="ImagePlus" />{{ profileDraft ? 'Replace photo' : 'Choose photo' }}
                      </button>
                      <button
                        v-if="profileDraft"
                        type="button"
                        role="menuitem"
                        class="destructive"
                        @click="updateProfilePhoto('')"
                      >
                        <Icon :icon="Trash2" />Remove photo
                      </button>
                    </Popover>
                    <input
                      type="file"
                      ref="file"
                      hidden
                      accept="image/*"
                      aria-label="Profile photo file"
                      @change="choose"
                    />
                  </div>
                  <div class="name-fields">
                    <input
                      class="display-name"
                      aria-label="Display name"
                      maxlength="32"
                      v-model="nameDraft"
                      @input="queueProfile"
                      placeholder="Name (optional)"
                      autocomplete="off"
                      dir="auto"
                    />
                    <input
                      class="display-name"
                      aria-label="Surname"
                      maxlength="32"
                      v-model="surnameDraft"
                      @input="queueProfile"
                      placeholder="Surname (optional)"
                      autocomplete="off"
                      dir="auto"
                    />
                    <input
                      class="display-name"
                      aria-label="Role"
                      maxlength="40"
                      v-model="roleDraft"
                      @input="queueProfile"
                      placeholder="Role (optional)"
                      autocomplete="off"
                      dir="auto"
                    />
                  </div>
                </div>
                <p>
                  Your name appears when you call. Only connected participants see your profile photo.
                </p>
                <div v-if="!inSettings" class="profile-actions">
                  <button type="submit" class="pill primary finish-name">Done</button>
                </div>
              </form>
            </template>
            <template v-else-if="pane === 'Take photo'">
              <TakePhoto @photo="takenPhoto" />
            </template>
            <MeetingPanel
              v-else-if="
                pane === 'Meeting tools' ||
                pane === 'Timer' ||
                pane === 'Keyboard shortcuts' ||
                pane === 'People' ||
                pane === 'Meeting details'
              "
              :panel="pane"
              v-bind="panelProps"
            />
            <template v-else-if="pane === 'Call options'">
              <template v-if="!conference && active">
                <ReactionBar @choose="mobileReaction" />
                <button type="button" class="row" v-if="presentation.supported" @click="mobileShare">
                  {{ display ? 'Stop presenting' : 'Present now' }}<Icon :icon="Maximize" />
                </button>
                <div class="mobile-activity-strip" role="group" aria-label="Live activities">
                  <button
                    type="button"
                    class="pill secondary"
                    :aria-pressed="collab.activeActivity.value === 'whiteboard'"
                    @click="
                      setActivity(collab.activeActivity.value === 'whiteboard' ? '' : 'whiteboard')
                    "
                  >
                    Whiteboard
                  </button>
                  <button
                    type="button"
                    class="pill secondary"
                    :aria-pressed="collab.activeActivity.value === 'notes'"
                    @click="setActivity(collab.activeActivity.value === 'notes' ? '' : 'notes')"
                  >
                    Notes
                  </button>
                  <button
                    type="button"
                    class="pill secondary"
                    :aria-pressed="collab.activeActivity.value === 'watch'"
                    @click="setActivity(collab.activeActivity.value === 'watch' ? '' : 'watch')"
                  >
                    Watch
                  </button>
                </div>
                <button type="button" class="row" @click="openChild($event, 'People')">
                  People<Icon :icon="UsersRound" />
                </button>
                <button type="button" class="row" @click="openChild($event, 'Meeting tools')">
                  Meeting tools<Icon :icon="Shapes" />
                </button>
                <button type="button" class="row" @click="openChild($event, 'Meeting details')">
                  Meeting details<Icon :icon="Info" />
                </button>
              </template>
              <button type="button" class="row" @click="openChild($event, 'Call layout')">
                <Icon :icon="LayoutGrid" />Adjust view
              </button>
              <button type="button" v-if="canExpand" class="row" @click="fullscreen">
                <Icon :icon="Maximize" />Full screen
              </button>
              <button type="button" v-if="pipSupported && active" class="row" @click="popOut">
                <Icon :icon="PictureInPicture2" />Pop out call
              </button>
              <button type="button" class="row" @click="openChild($event, 'Background')">
                <Icon :icon="Sparkles" />Backgrounds and effects
              </button>
              <button type="button" v-if="!conference && active" class="row" @click="mobileRaise">
                <Icon :icon="Hand" />{{ hand ? 'Lower hand' : 'Raise hand' }}
              </button>
              <button type="button" class="row" @click="openChild($event, 'Your name')">
                <Icon :icon="UserRound" />Display name <Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="row" @click="openChild($event, 'Audio devices')">
                <Icon :icon="Volume2" />Audio devices <Icon :icon="ChevronRight" />
              </button>
              <button
                v-if="sound.supported"
                type="button"
                class="row sound-row"
                aria-label="Sounds"
                @click="openChild($event, 'Sounds')"
              >
                <Icon :icon="Bell" />Sounds
                <span :key="sound.settings.tone + sound.settings.ring">{{
                  sound.settings.ring && sound.settings.volume ? sound.settings.tone : 'Silent'
                }}</span>
                <Icon :icon="ChevronRight" />
              </button>
              <button
                v-if="recording.supported && !testing"
                type="button"
                class="row"
                @click="openChild($event, 'Recording')"
              >
                <Icon :icon="CircleDot" />Record call <Icon :icon="ChevronRight" />
              </button>
              <template v-if="people.length && !testing"
                ><h3>Sound on this device</h3>
                <div class="rows">
                  <button
                    type="button"
                    v-for="person in people"
                    :key="person.id"
                    :aria-pressed="muted.has(person.id)"
                    @click="toggleMute(person.id)"
                  >
                    <span>{{ person.name }}</span><Icon
                      :icon="muted.has(person.id) ? VolumeX : Volume2"
                    />
                  </button>
                </div>
                <p>
                  Mute someone here or tap their name in the call. Only they can turn on their
                  microphone.
                </p>
              </template>
              <button type="button" class="pill primary" @click="goBack()">Done</button>
            </template>
            <template v-else-if="pane === 'Recording'">
              <Transition name="pop" mode="out-in">
                <div :key="phase" class="stack recording-pane">
                  <template v-if="phase === 'ready'">
                    <p>
                      {{
                        recording.savedToDisk.value
                          ? 'Your recording streamed directly to disk.'
                          : 'Your recording is ready. Save a copy before closing this page.'
                      }}
                    </p>
                    <a v-if="recordURL" :href="recordURL" :download="recordName" class="pill primary"
                      ><Icon :icon="Download" />Save recording</a
                    >
                    <div v-if="recording.trackDownloads.value.length" class="mod-card">
                      <h3>Isolated participant tracks</h3>
                      <a
                        v-for="tr in recording.trackDownloads.value"
                        :key="tr.file"
                        :href="tr.url"
                        :download="tr.file"
                        class="pill secondary"
                      >
                        <Icon :icon="Download" />{{ tr.name }} ({{ tr.file }})
                      </a>
                    </div>
                    <button type="button" class="text" @click="recording.discard()">
                      Discard recording
                    </button>
                  </template>
                  <template v-else-if="phase === 'incoming'">
                    <h3>{{ owner }} wants to record this call</h3>
                    <p>
                      This includes video and audio. They can save the file on their device. Anyone can
                      stop recording.
                    </p>
                    <button type="button" class="pill primary" @click="recording.allow">
                      Allow recording
                    </button>
                    <button type="button" class="pill decline" @click="recording.stop()">Decline</button>
                  </template>
                  <template v-else-if="phase === 'idle'">
                    <p>
                      Everyone must agree before recording begins. Audio and video stay on your device.
                      Chat is excluded. Recording stops when anyone leaves, joins or withdraws consent.
                    </p>
                    <div class="rows">
                      <SwitchRow
                        v-if="recording.diskSupported"
                        label="Stream directly to disk (unlimited length)"
                        description="Writes chunks straight to a local file instead of RAM."
                        :checked="recording.diskStreaming.value"
                        @change="recording.diskStreaming.value = $event"
                      />
                      <SwitchRow
                        label="Multitrack per participant"
                        description="Also capture an isolated file for each connected participant."
                        :checked="recording.multitrack.value"
                        @change="recording.multitrack.value = $event"
                      />
                    </div>
                    <p v-if="!recording.diskStreaming.value">
                      In-memory mode supports up to 10 minutes or 128 MB. Enable disk streaming for
                      unlimited length.
                    </p>
                    <button
                      v-if="active"
                      type="button"
                      class="pill primary"
                      :disabled="!people.length || people.some((p) => !p.connected)"
                      @click="recording.request"
                    >
                      Ask everyone to record
                    </button>
                  </template>
                  <template v-else-if="phase === 'finishing'"><p>Preparing your recording</p></template>
                  <template v-else>
                    <p v-if="recordingLive">
                      {{ phase === 'recording' ? 'You are' : owner + ' is' }} recording. Anyone can stop
                      the recording.
                    </p>
                    <p v-else>
                      {{
                        phase === 'asking'
                          ? 'Waiting for approval from ' + remaining
                          : 'Waiting for everyone to agree'
                      }}
                    </p>
                    <button type="button" class="pill decline" @click="recording.stop()">
                      <Icon :icon="Square" />{{ recordingLive ? 'Stop recording' : 'Cancel recording' }}
                    </button>
                  </template>
                </div>
              </Transition>
              <Transition name="pop"
                ><p v-if="recordInfo" :key="recordInfo" role="status">{{ recordInfo }}</p></Transition
              >
            </template>
            <ChatPanel
              v-else-if="pane === 'Chat'"
              :messages="call.messages"
              :disabled="!isRoomMod && !!call.roomPolicy.value.disableChat"
            />
            <template v-else-if="pane === 'Connection required'">
              <p>{{ connectionReason }}</p>
              <div class="prompt-actions">
                <button type="button" class="pill secondary" @click="hide()">Cancel</button>
                <button type="button" class="pill primary" @click="openSettings('General')">
                  Open Settings
                </button>
              </div>
            </template>
            <template v-else-if="pane === 'Copy meeting link'">
              <p>Select the link and copy it to your clipboard.</p>
              <textarea
                readonly
                aria-label="Meeting link"
                :value="shareLink"
                @focus="($event.target as HTMLTextAreaElement).select()"
              ></textarea>
              <button type="button" class="pill primary" @click="hide()">Done</button>
            </template>
            <template v-else-if="pane === 'Delete meeting?' || pane === 'Delete contact?'">
              <p class="remove-summary">
                Remove <strong>{{ removal?.title }}</strong> from this browser?
              </p>
              <div class="prompt-actions">
                <button type="button" class="pill secondary" :disabled="removing" @click="hide()">
                  Cancel
                </button>
                <button
                  type="button"
                  class="pill confirm-remove"
                  :disabled="removing"
                  @click="confirmRemoval"
                >
                  Confirm
                </button>
              </div>
            </template>
            <template v-else-if="pane === 'Share link'">
              <div class="link-note" :class="{ copied }">
                <p :aria-hidden="copied">
                  {{
                    sharingCurrentCall
                      ? 'Anyone with this link can join the current call.'
                      : 'Anyone with this link can join. Enter when you’re ready.'
                  }}
                </p>
                <p role="status" :aria-hidden="!copied">Link copied. Paste it in a message.</p>
              </div>
              <div class="link-field">
                <textarea
                  aria-label="Share code"
                  readonly
                  rows="3"
                  v-text="shareLink"
                  @focus="($event.target as HTMLTextAreaElement).select()"
                ></textarea>
                <button
                  type="button"
                  class="round"
                  aria-label="Copy link"
                  title="Copy link"
                  @click="copy"
                >
                  <Icon :icon="copied ? Check : Clipboard" />
                </button>
              </div>
              <div class="dial-actions share-actions">
                <button type="button" class="pill secondary" @click="share">
                  <Icon :icon="Share" /><span>Share</span>
                </button>
                <button v-if="!sharingCurrentCall" type="button" class="pill primary" @click="enterLink">
                  <Icon :icon="Video" /><span>Enter</span>
                </button>
                <button v-else type="button" class="pill primary" @click="goBack()">Done</button>
              </div>
              <button
                v-if="sharingCurrentCall && address"
                type="button"
                class="call-code"
                aria-label="Copy your code"
                @click="copyNumber"
              >
                <span>Your code</span><strong>{{ address }}</strong
                ><Icon :icon="numberCopied ? Check : Copy" />
              </button>
              <p v-if="sharingCurrentCall && address">
                People can dial this code again after you leave the call.
              </p>
            </template>
            <template v-else-if="pane === 'Rejoin call?' || pane === 'Call interrupted'">
              <p v-if="rejoin?.room">
                You refreshed during a call. Rejoin the same room with your camera and microphone off.
              </p>
              <p v-else>
                A direct connection ends on refresh. Ask someone in the call for a fresh invitation.
              </p>
              <p v-if="rejoin?.ice">
                Your network credentials were cleared. If needed, set them again before rejoining.
              </p>
              <button
                v-if="rejoin?.ice"
                type="button"
                class="row"
                @click="openChild($event, 'Settings')"
              >
                Connection settings <Icon :icon="ChevronRight" />
              </button>
              <div class="dial-actions">
                <button type="button" class="pill secondary" @click="hide()">Cancel</button>
                <button v-if="rejoin?.room" type="button" class="pill primary" @click="resumeCall">
                  Rejoin
                </button>
                <button v-else type="button" class="pill primary" @click="show('Join a call')">
                  Use new invite
                </button>
              </div>
            </template>
            <template v-else-if="pane === 'Audio devices'">
              <section class="route-group" role="group" aria-labelledby="speakers">
                <div class="route-heading">
                  <h3 id="speakers">Speaker</h3>
                  <button
                    v-if="speakerId && !audioOutputs.some((o) => !o.id)"
                    type="button"
                    class="text"
                    @click="chooseSpeaker('')"
                  >
                    System default
                  </button>
                </div>
                <div class="rows route-list">
                  <button
                    v-for="device in audioOutputs"
                    :key="device.id"
                    type="button"
                    :aria-pressed="device.selected"
                    @click="chooseSpeaker(device.id)"
                  >
                    <Icon :icon="deviceIcon(device.label, false)" /><span>{{ device.label }}</span>
                    <Transition name="pop"
                      ><Icon v-if="device.selected" class="route-check" :icon="Check"
                    /></Transition>
                  </button>
                  <button
                    type="button"
                    v-if="supportsOutput && audioDevices?.selectAudioOutput"
                    @click="selectOutput"
                  >
                    Choose audio output<Icon :icon="ChevronRight" />
                  </button>
                </div>
                <p v-if="!audioOutputs.some((o) => o.id) && !audioDevices?.selectAudioOutput">
                  {{
                    appleMobile
                      ? 'Switch headphones or speaker in Control Center.'
                      : 'Use your device’s audio controls to switch speakers.'
                  }}
                </p>
              </section>
              <section class="route-group" role="group" aria-labelledby="microphones">
                <div class="route-heading">
                  <h3 id="microphones">Microphone</h3>
                  <button
                    v-if="micId && !audioInputs.some((o) => !o.id)"
                    type="button"
                    class="text"
                    @click="devices.selectMic('')"
                  >
                    System default
                  </button>
                </div>
                <div class="rows route-list">
                  <button
                    v-for="device in audioInputs"
                    :key="device.id"
                    type="button"
                    :aria-pressed="device.selected"
                    @click="devices.selectMic(device.id)"
                  >
                    <Icon :icon="deviceIcon(device.label, true)" /><span>{{ device.label }}</span>
                    <Transition name="pop"
                      ><Icon v-if="device.selected" class="route-check" :icon="Check"
                    /></Transition>
                  </button>
                </div>
                <p v-if="!enabled('audio') && !audioInputs.some((o) => o.id)">
                  Unmute to allow access and see available microphones.
                </p>
              </section>
              <Transition name="pop"
                ><p v-if="routeError" class="error" role="status">{{ routeError }}</p></Transition
              >
              <button v-if="!audioAnchor" type="button" class="pill primary" @click="goBack()">
                Done
              </button>
            </template>
            <template v-else-if="pane === 'Camera devices'">
              <section class="route-group" role="group" aria-labelledby="cameras-heading">
                <div class="route-heading">
                  <h3 id="cameras-heading">Camera</h3>
                </div>
                <div class="rows route-list">
                  <template v-if="devices.cameraChoices.value.length">
                    <button
                      v-for="cam in devices.cameraChoices.value"
                      :key="cam.id"
                      type="button"
                      :aria-pressed="cam.selected"
                      @click="devices.selectCamera(cam.id)"
                    >
                      <Icon :icon="Video" /><span>{{ cam.label }}</span>
                      <Transition name="pop"
                        ><Icon v-if="cam.selected" class="route-check" :icon="Check"
                      /></Transition>
                    </button>
                  </template>
                  <template v-else-if="canFlip">
                    <button
                      type="button"
                      :aria-pressed="facing !== 'environment'"
                      @click="devices.setFacing('user')"
                    >
                      <Icon :icon="Video" /><span>Front camera</span>
                      <Transition name="pop"
                        ><Icon v-if="facing !== 'environment'" class="route-check" :icon="Check"
                      /></Transition>
                    </button>
                    <button
                      type="button"
                      :aria-pressed="facing === 'environment'"
                      @click="devices.setFacing('environment')"
                    >
                      <Icon :icon="Video" /><span>Back camera</span>
                      <Transition name="pop"
                        ><Icon v-if="facing === 'environment'" class="route-check" :icon="Check"
                      /></Transition>
                    </button>
                  </template>
                  <button v-else type="button" aria-pressed="true" @click="hide()">
                    <Icon :icon="Video" /><span>Default camera</span>
                    <Icon class="route-check" :icon="Check" />
                  </button>
                </div>
                <p v-if="!enabled('video') && !devices.cameraChoices.value.length && !canFlip">
                  Start your camera to allow access and see available cameras.
                </p>
              </section>
              <button v-if="!audioAnchor" type="button" class="pill primary" @click="goBack()">
                Done
              </button>
            </template>
            <template v-else-if="pane === 'Call layout' || pane === 'Capacity'">
              <CallLayoutPanel
                v-if="pane === 'Call layout'"
                :mode="mode"
                :pins="pins"
                :fill="fill"
                :audio-only="preferences.receive === -1"
                :count="count"
                @choose="chooseLayout"
                @update:fill="fill = $event"
                @update:audio-only="setQuality({ receive: $event ? -1 : 0 })"
              />
              <template v-else>
                <p>
                  Ripple has no fixed participant limit. Each device sends a separate stream to every
                  other person. Upload speed, device performance and browser resources determine how many
                  can join smoothly.
                </p>
                <p v-if="count <= 1">
                  For example, eight people need seven connections each and 28 across the call.
                </p>
                <p>For larger groups, turn off video or effects to reduce the load.</p>
              </template>
              <button type="button" class="pill primary" @click="goBack()">Done</button>
            </template>
            <template v-else-if="pane === 'Use dial'">
              <form class="stack dial-sheet" @submit.prevent="dialFromSheet">
                <p>Enter the six-digit Ripple code of the person you want to call.</p>
                <CodeBoxes v-model="dialCode" label="Ripple code" />
                <Transition name="pop"
                  ><p v-if="dialError" class="error" role="status">{{ dialError }}</p></Transition
                >
                <button type="submit" class="pill primary" :disabled="!normalizeNumber(dialCode)">
                  <Icon :icon="Phone" /><span>Dial</span>
                </button>
              </form>
            </template>
            <template v-else-if="pane === 'Privacy'">
              <ul class="privacy-points">
                <li>
                  <Icon :icon="Link2" /><span
                    ><b>Links are keys</b>Anyone with a meeting link can join. Share it only with people
                    you trust.</span
                  >
                </li>
                <li>
                  <Icon :icon="Lock" /><span
                    ><b>Calls go person to person</b>Audio and video travel directly between participants
                    and are encrypted. A direct connection can show your network address to the other
                    person.</span
                  >
                </li>
                <li>
                  <Icon :icon="HardDrive" /><span
                    ><b>Stored in this browser</b>Your contacts, meetings, name and settings stay on this
                    device. Clearing the browser's data removes them.</span
                  >
                </li>
                <li>
                  <Icon :icon="Server" /><span
                    ><b>Your own server, if you add one</b>Self-hosted signaling only helps people find
                    each other and reconnect. Audio and video do not pass through it unless you set up a
                    TURN relay.</span
                  >
                </li>
              </ul>
              <button type="button" class="pill primary" @click="goBack()">Done</button>
            </template>
            <template v-else-if="pane === 'Before you connect'">
              <p>
                Check device access before connecting. You can still join with unavailable devices off.
              </p>
              <button type="button" class="pill primary" @click="continueCall">Continue anyway</button>
              <Help
                :grants="devices.grants"
                :secure="secure"
                :can-notify="canNotify"
                :needs-home-screen="needsHomeScreen"
                :notifications="permissionState"
                :notifications-pending="pendingAlerts"
                :alerts-help="alertHelp"
                @retry="retry"
                @notify="notifyChoice"
              />
            </template>
            <template v-else-if="pane === 'Device access'">
              <Help
                :grants="devices.grants"
                :secure="secure"
                :can-notify="canNotify"
                :needs-home-screen="needsHomeScreen"
                :notifications="permissionState"
                :notifications-pending="pendingAlerts"
                :alerts-help="alertHelp"
                @retry="retry"
                @notify="notifyChoice"
              />
            </template>
            <template v-else-if="pane === 'Sounds'">
              <SoundPanel :sound="sound" />
              <button type="button" class="pill primary" @click="goBack()">Done</button>
            </template>
            <template v-else-if="pane === 'Call quality'">
              <!-- KEEP: only a connected peer has live measurements (meeting-actions.spec.ts). -->
              <div class="rows">
                <button type="button" class="row" @click="openChild($event, 'Video quality')">
                  <Icon :icon="Video" />Video <Icon :icon="ChevronRight" />
                </button>
                <button type="button" class="row" @click="openChild($event, 'Audio quality')">
                  <Icon :icon="AudioLines" />Audio <Icon :icon="ChevronRight" />
                </button>
                <button
                  v-if="hasLiveStats"
                  type="button"
                  class="row"
                  @click="openChild($event, 'Live stats')"
                >
                  <Icon :icon="Activity" />Live stats <Icon :icon="ChevronRight" />
                </button>
              </div>
              <p>Set limits for video and audio.</p>
            </template>
            <template
              v-else-if="pane === 'Video quality' || pane === 'Audio quality' || pane === 'Live stats'"
            >
              <QualityPanel
                :section="
                  pane === 'Video quality' ? 'Video' : pane === 'Audio quality' ? 'Audio' : 'Live stats'
                "
                :preferences="preferences"
                :mode="devices.mode.value"
                :camera-rate="devices.cameraRate.value"
                :count="people.length"
                :active="hasLiveStats"
                :connections="call.connections"
                @change="setQuality"
                @done="goBack()"
              />
            </template>
            <div v-else-if="mobileOverview" class="mobile-settings-hub">
              <div v-if="profileSearchMatch.matched" class="mobile-profile-section">
                <button
                  type="button"
                  class="mobile-profile-card"
                  aria-label="Edit profile"
                  @click="openMobilePage($event, 'Your name')"
                >
                  <span class="mobile-profile-avatar">
                    <AvatarBadge :photo="call.photo.value" :name="profileName" />
                  </span>
                  <span class="mobile-profile-info">
                    <strong>{{ profileName || 'Set your name' }}</strong>
                    <span v-if="role.trim()">{{ role.trim() }}</span>
                  </span>
                  <span class="mobile-profile-edit">Edit</span>
                </button>
                <p class="mobile-profile-note">
                  Your name appears when you call. Only connected participants see your photo.
                </p>
              </div>
              <div
                v-for="section in mobileSettingsGroups"
                :key="section.group"
                class="mobile-settings-group"
              >
                <button
                  v-for="item in section.items"
                  :key="item.entry.id"
                  type="button"
                  class="mobile-settings-row"
                  :aria-label="item.entry.label"
                  @click="
                    item.entry.tab
                      ? openMobileTab(item.entry.tab)
                      : openMobilePage($event, item.entry.page!)
                  "
                >
                  <span class="mobile-row-badge" :style="{ background: item.entry.badge }">
                    <Icon :icon="item.entry.icon" />
                  </span>
                  <span class="mobile-row-label">
                    <span>{{ item.entry.label }}</span>
                    <small v-if="item.match.hint">{{ item.match.hint }}</small>
                  </span>
                  <span v-if="settingsRowValue(item.entry)" class="mobile-row-value">{{
                    settingsRowValue(item.entry)
                  }}</span>
                  <Icon :icon="ChevronRight" class="mobile-row-chevron" />
                </button>
              </div>
              <p v-if="!hasMobileSettingsResults" class="settings-search-empty">No matching settings</p>
            </div>
            <CallSettings
              v-else-if="pane === 'Settings'"
              :start="settingsTab"
              @tab="settingsTab = $event"
              :options="prefs"
              @change="Object.assign(prefs, $event)"
              :devices="devices"
              :quality="preferences"
              :captions="captions"
              :active="active"
              :can-notify="canNotify"
              :needs-home-screen="needsHomeScreen"
              :can-install="canInstall"
              :alerts-help="alertHelp"
              @notify="notifyChoice"
              @install="installApp"
              @quality="setQuality"
              @speaker="chooseSpeaker"
              @test="sound.test"
              @background="openFromSettings('Background')"
              @done="save"
            >
              <h3>Connection</h3>
              <p v-if="active">Leave the call to change connection settings.</p>
              <p v-else-if="localMode">
                Direct calls use an invite and a reply. They work best on the same network. Some networks
                need STUN or TURN.
              </p>
              <div class="rows">
                <button
                  type="button"
                  role="switch"
                  :disabled="active"
                  :aria-checked="inUseSignal"
                  aria-label="Self-hosted signaling"
                  @click="toggleSignaling"
                >
                  <span class="switch-text"
                    >Self-hosted signaling<small
                      >Use your own Ripple server to share call links, dial codes and reconnect
                      calls.</small
                    ></span
                  ><i></i>
                </button>
                <button
                  type="button"
                  role="switch"
                  :disabled="active"
                  :aria-checked="settings.ice"
                  aria-label="STUN or TURN"
                  @click="settings.ice = !settings.ice"
                >
                  <span class="switch-text"
                    >STUN or TURN<small
                      >Helps calls connect across different networks. TURN can relay audio and video when
                      a direct connection fails.</small
                    ></span
                  ><i></i>
                </button>
              </div>
              <Transition name="pop"
                ><p v-if="inUseSignal">
                  Connects to {{ signalingHost }} for shared links and reconnection. Audio and video stay
                  between participants unless a TURN relay is configured.
                </p></Transition
              >
              <Transition name="pop">
                <div v-if="settings.ice" class="stack">
                  <p>
                    Use a trusted provider. TURN can relay media and may incur charges. Settings stay in
                    memory.
                  </p>
                  <textarea
                    v-model="settings.urls"
                    aria-label="Server addresses"
                    placeholder="One server address per line"
                    :disabled="active"
                    spellcheck="false"
                  ></textarea>
                  <button
                    v-if="!active && settings.urls.trim() !== defaultStunUrls"
                    type="button"
                    class="text"
                    @click="settings.urls = defaultStunUrls"
                  >
                    Use public STUN
                  </button>
                  <input
                    v-model="settings.user"
                    aria-label="TURN username"
                    placeholder="TURN username"
                    :disabled="active"
                    autocomplete="off"
                  />
                  <input
                    v-model="settings.secret"
                    aria-label="TURN password"
                    placeholder="TURN password"
                    :disabled="active"
                    type="password"
                    autocomplete="off"
                  />
                </div>
              </Transition>
            </CallSettings>
            <template v-else-if="pane === 'Background'">
              <BackgroundSample
                v-if="inSettings && canShowSample"
                :devices="devices"
                :shade="shade"
                :backdrop="backdrop"
                :mirrored="mirrorForOthers"
              />
              <figure v-else-if="inSettings && preview" class="outgoing-preview">
                <canvas
                  :ref="setViewer"
                  role="img"
                  aria-label="What others see"
                  :class="{ mirror: mirrorForOthers }"
                ></canvas>
                <figcaption :key="String(mirrorForOthers)" class="changed">
                  What others see · {{ mirrorForOthers ? 'Mirrored' : 'Unmirrored' }}
                </figcaption>
                <Transition name="pop"
                  ><button
                    v-if="previewBlocked"
                    type="button"
                    class="pill secondary"
                    @click="devices.retryCamera"
                  >
                    Retry preview
                  </button></Transition
                >
              </figure>
              <div class="rows">
                <SwitchRow
                  v-if="supported"
                  class="effects-switch"
                  label="Effects"
                  description="Turn off to show your unfiltered camera and real background."
                  :checked="effectsEnabled"
                  @change="devices.setEffectsEnabled"
                />
                <!-- KEEP: one mirror switch (owner, 18 Dec 2026). Your own tile mirrors on its own, as
                     FaceTime does: the front camera with no effect or with Blur. -->
                <button
                  type="button"
                  role="switch"
                  :aria-checked="mirrorForOthers"
                  aria-label="Mirror for others"
                  @click="mirrorForOthers = !mirrorForOthers"
                >
                  <span class="switch-text"
                    >Mirror for others<small
                      >Flips the video other people see. Text behind you will read backwards to
                      them.</small
                    ></span
                  ><i></i>
                </button>
              </div>
              <p v-if="!supported && !preview">Turn on the camera to check what others see.</p>
              <PanelNav v-if="!inSettings && supported && effectsEnabled" />
              <!-- KEEP: no Camera off choice (owner, 18 Dec 2026). With the camera off the tile always
                   shows the animated aura. -->
              <template v-if="supported"
                ><h3 id="backdrops">Camera on</h3>
                <p v-if="!effectsEnabled" class="bg-status-hint">
                  Effects are off. Your choices are saved for when you turn them back on.
                </p>
                <p v-else-if="display" class="bg-status-hint">
                  Camera effects leave your shared screen unchanged.
                </p>
                <p v-else-if="processing" class="bg-status-hint">Preparing your background</p>
                <p v-else-if="preview" class="bg-status-hint">Effects are applied on this device.</p>
                <p v-else-if="!sampleFailed" class="bg-status-hint">
                  Try effects on the sample before turning on your camera.
                </p>
                <button v-if="sampleFailed" type="button" class="text" @click="sampleFailed = false">
                  Retry sample
                </button>
                <div
                  class="effect-options"
                  :class="{ bypassed: !effectsEnabled }"
                  :inert="!effectsEnabled"
                >
                  <BackgroundPicker
                    :devices="devices"
                    :shade="shade"
                    :video-live="enabled('video')"
                    :mirrored="mirrorForOthers"
                    :backdrop="backdrop"
                    :has-photo="!!backgroundFile"
                    :background-result="backgroundResult"
                    @choose-photo="choosePhotoFile"
                    @edit-photo="backgroundFile && editPhoto(backgroundFile)"
                    @remove-photo="removePhoto"
                  />
                  <Appearance :devices="devices" />
                </div>
              </template>
              <button type="button" class="pill primary" @click="goBack()">Done</button>
            </template>
            <template v-else-if="pane === 'Join a call'">
              <p>
                Paste a Ripple invitation. Only join people you trust. A direct connection can reveal
                your network address.
              </p>
              <textarea
                v-model="input"
                placeholder="Paste an invite link"
                aria-label="Invite link"
                :aria-invalid="!!error"
                @input="validatePaste"
                @keydown.enter.exact.prevent="input.trim() && !busy && submitJoin()"
                spellcheck="false"
              ></textarea>
              <button
                type="button"
                class="pill primary trailing-icon"
                :disabled="!input.trim() || busy"
                @click="submitJoin"
              >
                <span>Join call</span><Icon :icon="ArrowUpRight" />
              </button>
            </template>
            <template v-else-if="pane === 'Invite someone' || pane === 'Send your reply'">
              <p v-if="answering">
                Automatic connection is unavailable for this direct invite. Send your reply to the caller
                or ask them for a shared link.
              </p>
              <p v-else>
                Share this one-time link privately. Tabs in this browser connect automatically. For other
                devices, use Share link with signaling on.
              </p>
              <Transition name="pop" mode="out-in" @before-leave="lockLeaving"
                ><div v-if="busy" class="loading" role="status"><i></i>Preparing connection</div>
                <div v-else-if="output" class="stack invite-ready">
                  <textarea
                    readonly
                    aria-label="Share code"
                    v-model="output"
                    @focus="($event.target as HTMLTextAreaElement).select()"
                  ></textarea>
                  <div class="tools">
                    <button type="button" class="pill primary" @click="copy">
                      <Icon :icon="copied ? Check : Copy" /><span
                        class="changed"
                        :key="copied ? 'copied' : 'copy'"
                        >{{ copied ? 'Copied' : answering ? 'Copy reply' : 'Copy invite link' }}</span
                      >
                    </button>
                    <button
                      type="button"
                      v-if="canShare"
                      class="round"
                      aria-label="Share"
                      @click="share"
                    >
                      <Icon :icon="Share" />
                    </button>
                  </div>
                  <template v-if="!answering">
                    <button
                      type="button"
                      class="text"
                      :aria-expanded="manualReply"
                      @click="manualReply = !manualReply"
                    >
                      Use a manual reply
                    </button>
                    <Transition name="pop">
                      <div class="stack" v-if="manualReply">
                        <textarea
                          v-model="response"
                          placeholder="Paste their reply"
                          aria-label="Their reply"
                          spellcheck="false"
                        ></textarea>
                        <button
                          type="button"
                          class="pill secondary"
                          :disabled="!response.trim()"
                          @click="submitReply"
                        >
                          Connect
                        </button>
                      </div>
                    </Transition>
                    <button type="button" class="text" @click="replaceInvite">
                      <Icon :icon="RefreshCw" />Replace invite
                    </button>
                  </template>
                </div>
                <button type="button" v-else class="pill secondary" @click="openInvite">
                  Try again
                </button>
              </Transition>
              <Transition name="pop"
                ><p v-if="notice" :key="notice" role="status">{{ notice }}</p></Transition
              >
            </template>
            <Transition name="pop"
              ><p v-if="error || problem" class="error" role="alert">
                {{ error || problem }}
              </p></Transition
            >
          </div>
        </Transition>
      </div>
      <div v-if="mobileOverview" class="mobile-settings-search-bar">
        <SettingsSearch
          v-model="settingsQuery"
          placeholder="Search"
          variant="mobile"
          @submit="openFirstSearchMatch(true)"
        />
      </div>
    </dialog>
  </div>
</template>
