<script setup lang="ts" vapor>
import { computed, ref, reactive, watch, onMounted, onUnmounted, nextTick } from 'vue'
import {
  Settings,
  CircleHelp,
  Shapes,
  Hand,
  Info,
  Maximize,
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
  VideoOff,
  Mic,
  Sparkles,
  UserRound,
  Link2,
  LockKeyhole,
  PhoneOff,
  UserRoundPlus,
  X,
  Copy,
  Clipboard,
  Check,
  SwitchCamera,
  ImagePlus,
  ChevronRight,
  ChevronLeft,
  RefreshCw,
  Share,
  Grip,
  Phone,
  ArrowUpRight,
  Share2,
} from 'lucide'
import Icon from './Icon.vue'
import Appearance from './Appearance.vue'
import PortraitSample, { sampleFailed } from './PortraitSample.vue'
import ReactionBar from './ReactionBar.vue'
import PanelNav from './PanelNav.vue'
import DeviceBar from './DeviceBar.vue'
import CallSettings from './CallSettings.vue'
import InviteCard from './InviteCard.vue'
import CallActivity from './CallActivity.vue'
import CallDock from './CallDock.vue'
import MeetingPanel, { type Panel } from './MeetingPanel.vue'
import Popover from './Popover.vue'
import { usePresentation, useTimer, useShortcuts } from './session'
import { useCaptions } from './captions'
import Home from './Home.vue'
import { useNotifications } from './notifications'
import { useLibrary } from './library'
import SwitchRow from './SwitchRow.vue'
import MicIcon from './MicIcon.vue'
import Tile from './Tile.vue'
import Help from './Help.vue'
import ChatPanel from './ChatPanel.vue'
import QualityPanel from './QualityPanel.vue'
import PhotoEditor, { type Crop } from './PhotoEditor.vue'
import { defaultQuality, type Quality } from './quality'
import { useMotion } from './motion'
import { useLayout, type LayoutMode } from './layout'
import { useDevices } from './devices'
import { supported, appleMobile } from './effects'
import { useCall, type MediaKind } from './call'
import { useRecording } from './recording'
import { useDial, cleanNumber, normalizeNumber } from './dial'
import PhoneScreen from './Phone.vue'
import SoundPanel from './SoundPanel.vue'
import { useSounds } from './useSounds'
import { useModal } from './modal'
import { takeCall, rememberCall, type ReturnCall } from './rejoin'
import { compact, token, decode, iceConfig, type Invitation } from './invites'

const mirrorForOthers = ref(false)
const name = ref(''),
  nameDraft = ref(''),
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
  touch,
  blur,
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
const presentation = usePresentation((message) => (warning.value = message))
const { stream: display } = presentation
const hand = ref(false)
const cameraLocked = computed(() => !!display.value || presentation.pending.value)
const me = computed(() => ({
  name: name.value.trim(),
  audio: state.audio,
  video: display.value ? ('on' as const) : state.video,
  hand: hand.value,
  presenting: !!display.value,
  hidden: hidden.value,
  mirror: !display.value && mirrorForOthers.value,
}))
const call = useCall(
  () => me.value,
  (k) => (k === 'video' && display.value ? display.value.getVideoTracks()[0] : devices.track(k)),
  preferences,
)
watch(display, (stream) => {
  if (stream) {
    // KEEP: a real two-person audio call has no local loopback. Enter
    // video mode here so Stop presenting is visible (workspace.spec.ts).
    phoneName.value = ''
    devices.release('video')
  }
  call.replace('video')
})
function setQuality(next: Partial<Quality>) {
  Object.assign(preferences, next)
  devices.resizeCall(call.people.value.length)
  if (
    next.autoGainControl !== undefined ||
    next.echoCancellation !== undefined ||
    next.noiseSuppression !== undefined
  )
    devices.retuneAudio()
  call.retune()
}
const { people, active, assisted, busy, notice, problem, output, answering, testing } = call
const { shade } = call
watch(
  active,
  (live) => {
    if (!live) presentation.stop()
  },
  { flush: 'sync' },
)
const { unread } = call.messages
watch(() => people.value.length, devices.resizeCall)
watch(shade, (value) => devices.setShade(value))
const board = ref<HTMLElement>()
const { mode, pins, featured, talking, inset, dock, grid, count, pin, select, freezeExit } = useLayout(
  people,
  active,
  hidden,
  board,
)
const darkTile = ref(false)
const mirrorPreference = ref<boolean>()
const mirrored = computed(
  () =>
    mirrorPreference.value ??
    (facing.value === 'user' && (effect.value === 'Original' || effect.value === 'Blur')),
)
const croppedPhoto = ref<File>()
const profileDraft = ref('')
const backdrop = ref('')
const backgroundFile = ref<File>()
const savedCrop = ref<Crop>()
const backgroundResult = ref<File>()
const editingPortrait = ref(false)
const viewer = ref<HTMLCanvasElement>()
const previewBlocked = ref(false)
const signalingHost = import.meta.env.RIPPLE_SIGNAL_ORIGIN
  ? new URL(import.meta.env.RIPPLE_SIGNAL_ORIGIN).host
  : location.host
const settings = reactive({
  signal: Boolean(import.meta.env.RIPPLE_SIGNAL_ORIGIN),
  ice: false,
  urls: '',
  user: '',
  secret: '',
})
const warning = ref(''),
  error = ref(''),
  input = ref(''),
  response = ref('')
const destination = ref(''),
  phoneName = ref(''),
  numberCopied = ref(false)
// KEEP: freeze the sheet's purpose until it finishes closing. Switching Enter
// to Done mid-dismissal grew the sheet by 115px (dial.spec.ts).
const sharingCurrentCall = ref(false)
const shareRoom = ref(''),
  rejoin = ref<ReturnCall>()
const shareLink = computed(() =>
  shareRoom.value ? location.origin + location.pathname + '#' + compact(shareRoom.value) : '',
)
const originalCaller = ref('')
let phoneSession = false
const dial = useDial(
  (room, peer, label) => {
    originalCaller.value = label
    phoneSession = true
    phoneName.value = peer
    void join({ type: 'room', room })
  },
  (event) => sound.cue(event),
)
const { state: line, number: address, peer, message: dialMessage, callerName } = dial
// KEEP: copy the validated number on arrival. The line clears peer before
// join, decline or expiry, losing the callback number (dial.spec.ts).
watch(
  line,
  (next) => {
    if (next === 'incoming' && peer.value !== address.value) destination.value = peer.value
  },
  { flush: 'sync' },
)
const sound = useSounds(
  line,
  speakerId,
  () => active.value || ['starting', 'on', 'paused'].includes(state.audio),
)
watch(mirrorForOthers, () => call.update())
watch([active, count], ([live, n], [was, before]) => {
  if (!live && was) sound.cue('end')
  else if (live && n > before) sound.cue(before === 1 ? 'connect' : 'join')
  else if (live && n < before) sound.cue('leave')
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
  if (settings.signal && !rejoin.value && supportedCall)
    dial.listen(active.value || !!incoming.value || leavingMeeting.value)
  else dial.stop()
}
function enterDigits(e: Event) {
  const input = e.target as HTMLInputElement
  const digits = cleanNumber(input.value)
  if (digits !== input.value) input.value = digits
  destination.value = digits
}
function ring() {
  if (
    line.value === 'ready' &&
    (normalizeNumber(destination.value) === address.value || validConnection())
  )
    dial.start(destination.value, name.value)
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
    show('Settings')
    error.value = 'Check your connection settings.'
    return false
  }
}
function answerPhone() {
  if (line.value === 'incoming' && address.value && peer.value === address.value) {
    dial.listen(true)
    void call.testCall()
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
function prepareLink() {
  sharingCurrentCall.value = false
  pendingRoom ||= token()
  shareRoom.value = pendingRoom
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
    if (hint.phone) phoneName.value = 'Rejoining'
    void join({ type: 'room', room: hint.room })
  })
}
const muted = reactive(new Set<string>())
const fill = ref(true)
function toggleMute(id: string) {
  if (muted.has(id)) muted.delete(id)
  else muted.add(id)
}
const dialog = ref<HTMLDialogElement>(),
  closing = ref(false),
  copied = ref(false)
const scroller = ref<HTMLElement>()
const modal = useModal(dialog, scroller)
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
  | 'Sounds'
  | 'Share link'
  | 'Rejoin call?'
  | 'Call interrupted'
  | 'Call layout'
  | 'Call size'
  | 'Call quality'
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
const callsPage = ref(false)
const atHome = ref(
  window.self === window.top &&
    new URLSearchParams(location.search).get('view') !== 'preview' &&
    !location.hash,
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
const homeMessage = ref('')
const { canNotify, promptAlerts, notifyChoice } = useNotifications(line, hidden, prefs, homeMessage)
const rememberName = ref(false)
function openHome() {
  devices.close()
  cancelInvite()
  warning.value = ''
  homeMessage.value = ''
  atHome.value = true
}
function previewCall() {
  homeMessage.value = ''
  atHome.value = false
  void devices.listAudio()
}
async function fromHome(text: string) {
  homeMessage.value = ''
  const digits = normalizeNumber(text)
  if (digits) {
    if (!settings.signal) {
      homeMessage.value = 'Enable self-hosted signaling in Settings to use a code.'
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
      homeMessage.value = 'Enable self-hosted signaling in Settings to use a shared link.'
      return
    }
    incoming.value = data
  } catch {
    homeMessage.value = 'Enter a six-digit Ripple code or a Ripple invitation link.'
  }
}
function instant() {
  if (!settings.signal) {
    previewCall()
    void preflight(start)
    return
  }
  void preflight(() => {
    void join({ type: 'room', room: token() })
  })
}
watch(library.ready, () => {
  if (prefs.keepName && !name.value && !active.value) {
    name.value = prefs.displayName.slice(0, 32)
    if (
      /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(prefs.portrait) &&
      prefs.portrait.length <= 60000
    )
      call.setPhoto(prefs.portrait)
  }
})

const desktopQuery = matchMedia('(min-width:768px) and (min-height:500px)')
const desktop = ref(desktopQuery.matches)
const conference = computed(() => active.value && desktop.value && !phoneMode.value)
const panelProps = computed(() => ({
  people: people.value,
  testCall: testing.value,
  name: name.value,
  hand: hand.value,
  timer: meetingTimer,
  link: meetingLink.value,
  pins: pins.value,
  recordable: recording.supported && !testing.value,
  onLower: raise,
  onPin: pin,
  onInvite: openInvite,
  onClose: () => (conference.value ? (panel.value = '') : hide()),
  onSwitch: side,
  onRecord: () => show('Recording'),
  onQuality: () => show('Call quality'),
  onLayout: () => show('Call layout'),
  onSettings: () => openSettings(),
  onCaptions: () => openSettings('Captions'),
}))
const panel = ref<Panel>('')
const settingsTab = ref('General')
const rail = computed(() => conference.value && (pane.value === 'Chat' || pane.value === 'Background'))
const expandedRail = computed(() => rail.value || !!panel.value)
const captions = useCaptions(people, active, prefs)
const meetingTimer = useTimer(active, () => {
  sound.cue('receive')
  warning.value = 'Time is up.'
})
const { seconds } = meetingTimer
const { reactions } = call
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
    ? location.origin + location.pathname + '#' + compact(call.rejoinRoom())
    : '',
)
const readyCard = ref(false)
const lastRoom = ref('')
const leavingMeeting = ref(false)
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
onMounted(() => {
  desktopQuery.addEventListener('change', size)
  document.addEventListener('keydown', escapePanel)
})
onUnmounted(() => {
  desktopQuery.removeEventListener('change', size)
  document.removeEventListener('keydown', escapePanel)
})
function side(value: Panel) {
  if (!conference.value && value) {
    show(value)
    return
  }
  if (dialog.value?.open) hide(true)
  panel.value = panel.value === value ? '' : value
}
function openSettings(tab = 'General') {
  settingsTab.value = tab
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
function lockLeaving(el: Element) {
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
const returning = ref(false)
function openChild(event: MouseEvent, value: Pane) {
  const panel = dialog.value!
  const rows = Array.from(panel.querySelectorAll('.sheet:not([inert]) .row'))
  trail.value.push({
    pane: pane.value,
    top: scroller.value?.scrollTop ?? 0,
    index: rows.indexOf(event.currentTarget as Element),
  })
  if (value === 'Your name') {
    rememberName.value = prefs.keepName
    nameDraft.value = name.value
    profileDraft.value = call.photo.value
  }
  if (value === 'Audio devices') void devices.listAudio()
  show(value, 'forward')
}
function goBack() {
  const entry = trail.value.pop()
  croppedPhoto.value = undefined
  if (!entry) return hide()
  show(entry.pane, 'back')
  void nextTick(() => {
    if (!dialog.value || pane.value !== entry.pane) return
    if (scroller.value) scroller.value.scrollTop = entry.top
    const rows = dialog.value.querySelectorAll<HTMLElement>('.sheet:not([inert]) .row')
    rows[entry.index]?.focus({ preventScroll: true })
  })
}
function show(value: Pane, direction?: 'forward' | 'back') {
  pickerRevision++
  if (value !== 'Audio devices' || direction) audioAnchor.value = undefined
  if (pane.value === 'Sounds') sound.stopPreview()
  if (!direction) trail.value = []
  returning.value = direction === 'back'
  shareRequest++
  error.value = ''
  problem.value = ''
  copied.value = false
  closing.value = false
  pane.value = value
  previous ??= document.activeElement as HTMLElement
  panel.value = ''
  modal.open(rail.value)
}
function hide(immediate = false) {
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
    pane.value = ''
    trail.value = []
    croppedPhoto.value = undefined
    profileDraft.value = ''
    closing.value = false
    const target =
      previous?.isConnected && previous !== document.body && !previous.closest('[inert]')
        ? previous
        : document.querySelector<HTMLElement>(active.value ? '.invite-control' : '.field input')
    target?.focus({ preventScroll: true })
    previous = null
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
function editName() {
  rememberName.value = prefs.keepName
  nameDraft.value = name.value
  profileDraft.value = call.photo.value
  show('Your name')
}
function saveName() {
  name.value = nameDraft.value.trim()
  call.setPhoto(profileDraft.value)
  prefs.keepName = rememberName.value
  prefs.displayName = rememberName.value ? name.value : ''
  prefs.portrait = rememberName.value ? profileDraft.value : ''
  if (active.value) call.update()
  hide()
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
  warning.value = ''
  void devices.toggle(k)
}
function retry(k: MediaKind) {
  if (homeVisible.value) previewCall()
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
    show('Settings')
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
    if (data.type === 'offer') show('Send your reply')
    else hide()
    const joined = await task
    if (op !== operation) return
    if (!joined) throw Error()
    incoming.value = undefined
    input.value = ''
    if (!answering.value) hide()
  } catch {
    if (op !== operation) return
    phoneName.value = ''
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
    await navigator.clipboard.writeText(shareLink.value || output.value)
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
    await navigator.share(shareLink.value ? { url: shareLink.value } : { text: output.value })
  } catch (e) {
    if (op === operation && request === shareRequest && (e as Error).name !== 'AbortError')
      error.value = 'Use Copy instead.'
  }
}
function removePhoto() {
  // KEEP: removing a live replacement must not expose the room. The
  // photo replacement test verifies the switch to Aura before disposal.
  if (effect.value === 'Photo') devices.applyEffect(enabled('video') ? 'Aura' : 'Original')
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
function choose(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const image = input.files?.[0]
  input.value = ''
  if (!image) return
  if (!/^(image\/(jpeg|webp|png|heic|heif|avif))?$/.test(image.type) || image.size > 12000000) {
    error.value = 'Choose a supported photo under 12 MB. Try JPEG or PNG.'
    return
  }
  editPhoto(image)
}
async function applyPhoto(image: File, crop: Crop) {
  const source = croppedPhoto.value
  if (!source || closing.value) return
  if (trail.value.at(-1)?.pane === 'Your name') {
    const bytes = new Uint8Array(await image.arrayBuffer())
    if (source !== croppedPhoto.value || closing.value || pane.value !== 'Edit photo') return
    profileDraft.value = 'data:image/jpeg;base64,' + btoa(String.fromCharCode(...bytes))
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
  if (reload && active.value && hadPeers && !testing.value)
    rememberCall({ room: call.rejoinRoom(), phone: phoneSession, ice: settings.ice })
  else rememberCall(null)
  phoneSession = false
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
  if (settings.ice) settings.ice = false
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
    if (number > 2) phoneSession = false
  },
  { flush: 'sync' },
)
watch([active, incoming, rejoin, leavingMeeting, () => settings.signal], refreshLine)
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
  [() => people.value.length, () => people.value.some((p) => p.video === 'on'), () => state.video],
  () => {
    if (
      active.value &&
      phoneName.value &&
      (people.value.length > 1 || people.value.some((p) => p.video === 'on') || state.video === 'on')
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
  hide()
}
function leavePage(event: PageTransitionEvent) {
  running = false
  end(event)
}
function returned(event: PageTransitionEvent) {
  if (event.persisted) {
    running = true
    refreshLine()
  }
}
onMounted(() => {
  running = true
  rejoin.value = takeCall()
  if (rejoin.value) show(rejoin.value.room ? 'Rejoin call?' : 'Call interrupted')
  else if (location.hash) void loadInvite().finally(refreshLine)
  else refreshLine()
  window.addEventListener('hashchange', loadInvite)
  window.addEventListener('pagehide', leavePage)
  window.addEventListener('pageshow', returned)
  window.addEventListener('online', dial.wake)
  document.addEventListener('visibilitychange', visibility)
})
onUnmounted(() => {
  if (backdrop.value) URL.revokeObjectURL(backdrop.value)
  window.removeEventListener('hashchange', loadInvite)
  window.removeEventListener('pagehide', leavePage)
  window.removeEventListener('pageshow', returned)
  window.removeEventListener('online', dial.wake)
  document.removeEventListener('visibilitychange', visibility)
  running = false
  end()
  clearTimeout(copyTimer)
  clearTimeout(numberTimer)
})
function changePage(calls: boolean) {
  callsPage.value = calls
  homeMessage.value = ''
}
function mobileReaction(value: string) {
  call.react(value)
  hide()
}
function mobileShare() {
  void presentation.toggle()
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
      conference,
      'compact-call': active && !conference && !phoneMode,
      'has-rail': expandedRail,
      prejoin: !homeVisible && !active && !phoneMode,
    }"
  >
    <Home
      v-if="homeVisible"
      :library="library"
      :address="address"
      :photo="call.photo.value"
      :name="name"
      :signal="settings.signal"
      :feedback="numberCopied ? 'Code copied' : homeMessage || warning || dialMessage"
      :alerts="promptAlerts"
      :initial-calls="callsPage"
      :callback="destination"
      @settings="openSettings()"
      @help="show('Device access')"
      @access="show('Call size')"
      @profile="editName"
      @share="prepareLink"
      @preview="previewCall"
      @join="fromHome"
      @instant="instant"
      @copy="copyNumber"
      @alerts="notifyChoice"
      @calls="changePage"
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
        <img src="/ripple.svg" width="40" height="40" alt="" />Ripple
      </button>
      <div class="tools">
        <Transition name="pop" @before-leave="freezeControl">
          <button
            v-if="active"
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
            v-if="active && !testing"
            type="button"
            class="round chat-open"
            aria-label="Chat"
            @click="show('Chat')"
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
    <main v-if="!homeVisible && !leavingMeeting" :inert="phoneMode">
      <h1 v-if="active" class="sr">Ripple video call</h1>
      <div class="stage" :class="{ black: darkTile, 'with-access': active && assisted && !phoneMode }">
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
        <div
          ref="board"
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
            @retry="devices.retryCamera"
            :display-name="name"
            :photo="call.photo.value"
            @rename="editName"
            :swapping="switching"
            @swapped="devices.finishSwitch"
            :lens="enabled('video') ? cameraLabel : undefined"
            :fill="fill && !display"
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
            :stream="display || preview"
            :mirror="!display && mirrored"
            :viewer="viewer"
            :mirror-out="!display && mirrorForOthers"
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
              :silenced="muted.has(person.id)"
              @mute="toggleMute(person.id)"
              :pinnable="person.connected || pins.includes(person.id)"
              @pin="pin(person.id)"
              :stream="person.stream"
              :mirror="person.mirror"
              :status="person.status"
              :weak="person.weak"
              @remove="call.drop(person.id)"
            />
          </TransitionGroup>
        </div>
        <div v-if="!conference" class="controls" :aria-hidden="phoneMode">
          <button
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
            <Icon v-else :icon="enabled(k) ? Video : VideoOff" />
            <span class="desktop-label" :key="state[k]">{{ action(k) }}</span>
          </button>
          <Transition name="pop" @before-leave="freezeControl"
            ><button
              type="button"
              v-if="canFlip && enabled('video')"
              class="round flip-button"
              :aria-label="'Switch camera to ' + flipLabel"
              :title="'Switch camera to ' + flipLabel"
              :disabled="switching"
              @click="devices.flip"
            >
              <Icon :icon="SwitchCamera" /><span class="flip-label" :key="flipLabel">{{
                flipLabel
              }}</span>
            </button></Transition
          >
          <button
            type="button"
            class="round"
            :class="{
              selected: effect !== 'Original' || touch.Lighting || touch.Polish || touch.Warmth,
            }"
            aria-label="Background"
            title="Background"
            @click="show('Background')"
          >
            <Icon :icon="Sparkles" /><span class="desktop-label">Background</span>
          </button>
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
        <template v-if="!active && !phoneMode">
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
            <button type="button" role="menuitem" @click="show('Background')">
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
            @background="show('Background')"
          />
        </template>
      </div>
      <Transition name="pop" @before-leave="freezeControl">
        <section
          v-if="!active"
          class="setup"
          :class="{ invited: settings.signal && incoming?.type === 'room' }"
        >
          <template v-if="settings.signal && !incoming">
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
          <template v-else>
            <h1>{{ incoming ? 'Ready to join?' : 'Direct call' }}</h1>
            <p>
              {{
                incoming
                  ? incoming.type === 'room'
                    ? 'Enter with your current camera and mic settings.'
                    : 'Join and send a reply to the person who invited you.'
                  : 'Exchange connection details without a server.'
              }}
            </p>
            <form @submit.prevent="preflight(start)">
              <label class="field" v-if="!settings.signal"
                ><Icon :icon="UserRound" /><input
                  v-model="name"
                  aria-label="Your name"
                  placeholder="Your name"
                  autocomplete="off"
                  maxlength="32"
              /></label>
              <button type="submit" class="pill primary" :disabled="!supportedCall">
                <Icon :icon="Video" /><span class="changed" :key="incoming ? 'join' : 'start'">{{
                  incoming ? 'Enter' : 'Create invite'
                }}</span>
              </button>
            </form>
            <button type="button" v-if="!incoming" class="pill secondary" @click="show('Join a call')">
              <Icon :icon="Link2" /><span>Use invite</span>
            </button>
            <button type="button" v-else class="pill secondary" @click="cancelInvite">Cancel</button>
          </template>
          <button
            type="button"
            class="preflight"
            @click="show('Device access')"
            aria-label="Check camera and microphone"
          >
            <Icon :icon="Video" /><span :key="access('video')">Camera · {{ access('video') }}</span>
            <Icon :icon="Mic" /><span :key="access('audio')">Mic · {{ access('audio') }}</span>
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
                <span v-else><Icon :icon="LockKeyhole" />Encrypted media</span>
              </Transition>
            </div>
            <button type="button" class="capacity" @click="show('Call size')">
              <Icon :icon="UsersRound" />Call size
            </button>
          </div>
        </section>
      </Transition>
      <Transition name="pop">
        <div v-if="info" class="banner" role="status">
          <Transition name="pop" mode="out-in"
            ><span :key="info">{{ info }}</span></Transition
          >
          <button type="button" v-if="!notice" @click="show('Device access')">Help</button>
          <button type="button" v-if="warning" class="round" aria-label="Dismiss" @click="warning = ''">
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
          @click="side('Meeting details')"
        >
          <Icon :icon="Info" />
        </button>
      </div>
      <div class="room-actions">
        <button
          type="button"
          aria-label="People"
          title="People"
          :aria-pressed="panel === 'People'"
          @click="side('People')"
        >
          <Icon :icon="UsersRound" />{{ count }}
        </button>
        <button
          type="button"
          v-if="presentation.supported"
          title="Background"
          aria-label="Background"
          @click="show('Background')"
        >
          <Icon :icon="Sparkles" />
        </button>
      </div>
      <button
        type="button"
        class="rail-tools"
        title="Meeting tools"
        aria-label="Meeting tools"
        @click="side('Meeting tools')"
      >
        <Icon :icon="Shapes" />
      </button>
      <Transition name="menu"
        ><MeetingPanel v-if="panel" :panel="panel" v-bind="panelProps"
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
      :emojis="call.emojis"
      :manual="!assisted && !testing"
      :reply="answering"
      :recording="phase !== 'idle'"
      :captions="captions.enabled.value"
      @audio="toggle('audio')"
      @video="toggle('video')"
      @share="presentation.toggle"
      @raise="raise"
      @react="call.react($event)"
      @invite="openInvite"
      @more="optionsMenu"
      @end="endMeeting"
      @speaker="chooseSpeaker"
      @test="sound.test"
      @background="show('Background')"
      @settings="openSettings($event)"
      @caption="caption"
      @language="openSettings('Captions')"
    />
    <Transition name="phone" @before-leave="lockLeaving">
      <PhoneScreen
        v-if="phoneMode"
        :stage="phoneState"
        :ring-action="sound.ringAction.value"
        @ring="sound.toggleRing"
        :peer="phoneName === 'Rejoining' ? '' : phoneName || peer"
        :label="identity"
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
        :flip="canFlip ? flipLabel : ''"
        :switching="switching"
        :warning="warning || phoneWarning"
        :recording="recordingLive"
        @answer="answerPhone"
        @end="stopRing"
        @audio="toggle('audio')"
        @video="toggle('video')"
        @options="optionsMenu"
        @route="audioMenu"
        @flip="devices.flip"
        @invite="openInvite"
        @chat="show('Chat')"
        ><CallActivity v-if="active && phoneMode" v-bind="activityProps"
      /></PhoneScreen>
    </Transition>
    <dialog
      :aria-modal="!rail"
      @keydown.esc="rail && hide()"
      ref="dialog"
      :class="{
        closing,
        returning,
        'audio-popover': !!audioAnchor,
        'preferences-page': pane === 'Settings',
        'meeting-panel': rail,
        'call-menu': conference && pane === 'Call options',
        'chat-rail': rail && pane === 'Chat',
      }"
      :aria-labelledby="pane ? 'sheet-title' : undefined"
      @cancel.prevent="goBack"
      @click="dismissOutside"
    >
      <div v-if="pane" class="sheet-head" :class="{ nested: trail.length }">
        <button
          v-if="trail.length"
          type="button"
          class="round back"
          aria-label="Back"
          :title="'Back to ' + trail[trail.length - 1]?.pane"
          @click="goBack"
        >
          <Icon :icon="ChevronLeft" />
        </button>
        <h2 id="sheet-title" :key="pane">{{ pane }}</h2>
        <button v-if="audioAnchor" type="button" class="text route-done" @click="hide()">Done</button>
        <button v-else type="button" class="round" aria-label="Close" @click="hide()">
          <Icon :icon="X" />
        </button>
      </div>
      <figure
        v-if="pane === 'Background' && supported && !enabled('video') && !display"
        class="sample-preview"
      >
        <img v-if="effect === 'Photo' && backdrop" :src="backdrop" alt="" />
        <PortraitSample large :effect="effect" :settings="touch" :blur="blur" :shade="shade" />
        <figcaption>Sample photo</figcaption>
      </figure>
      <div class="sheet-scroll" ref="scroller">
        <Transition name="swap" @before-leave="lockLeaving">
          <div v-if="pane" :key="pane" class="sheet">
            <template v-if="pane === 'Edit photo'">
              <PhotoEditor
                v-if="croppedPhoto"
                :file="croppedPhoto"
                :initial="croppedPhoto === backgroundFile ? savedCrop : undefined"
                :profile="trail.at(-1)?.pane === 'Your name'"
                :portrait="editingPortrait"
                @apply="applyPhoto"
                @cancel="goBack"
              />
            </template>
            <template v-else-if="pane === 'Your name'">
              <form class="stack" @submit.prevent="saveName">
                <div class="profile-picker">
                  <button type="button" class="text" @click="file?.click()">
                    <img v-if="profileDraft" :src="profileDraft" alt="Profile preview" /><Icon
                      v-else
                      :icon="ImagePlus"
                    />{{ profileDraft ? 'Change photo' : 'Add photo' }}
                  </button>
                  <button type="button" class="text" v-if="profileDraft" @click="profileDraft = ''">
                    Remove photo
                  </button>
                  <input
                    type="file"
                    ref="file"
                    hidden
                    accept="image/*"
                    aria-label="Profile photo"
                    @change="choose"
                  />
                </div>
                <input
                  class="display-name"
                  aria-label="Display name"
                  maxlength="32"
                  v-model="nameDraft"
                  placeholder="Optional display name"
                  autocomplete="off"
                  dir="auto"
                />
                <p>
                  Your name appears when you call. Leave it blank to join as a guest. Only connected
                  participants see your profile photo.
                </p>
                <SwitchRow
                  label="Remember me on this device"
                  :checked="rememberName"
                  @change="rememberName = $event"
                />
                <button type="submit" class="pill primary">Save</button>
              </form>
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
                <ReactionBar :emojis="call.emojis" @choose="mobileReaction" />
                <button type="button" class="row" v-if="presentation.supported" @click="mobileShare">
                  {{ cameraLocked ? 'Stop presenting' : 'Present now' }}<Icon :icon="Maximize" />
                </button>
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
              <button type="button" v-if="!display" class="row" @click="openChild($event, 'Background')">
                <Icon :icon="Sparkles" />Backgrounds and effects
              </button>
              <button type="button" v-if="!conference && active" class="row" @click="mobileRaise">
                <Icon :icon="Hand" />{{ hand ? 'Lower hand' : 'Raise hand' }}
              </button>
              <button type="button" class="row" @click="openChild($event, 'Your name')">
                Display name <Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="row" @click="openChild($event, 'Audio devices')">
                Audio devices <Icon :icon="Volume2" />
              </button>
              <button
                v-if="sound.supported"
                type="button"
                class="row sound-row"
                aria-label="Sounds"
                @click="openChild($event, 'Sounds')"
              >
                Sounds
                <span :key="sound.settings.tone + sound.settings.ring">{{
                  sound.settings.ring && sound.settings.volume ? sound.settings.tone : 'Silent'
                }}</span>
                <Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="row" @click="openChild($event, 'Call quality')">
                Call quality <Icon :icon="ChevronRight" />
              </button>
              <button
                v-if="recording.supported && !testing"
                type="button"
                class="row"
                @click="openChild($event, 'Recording')"
              >
                Record call <Icon :icon="CircleDot" />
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
              <button type="button" class="pill primary" @click="hide()">Done</button>
            </template>
            <template v-else-if="pane === 'Recording'">
              <Transition name="pop" mode="out-in">
                <div :key="phase" class="stack recording-pane">
                  <template v-if="phase === 'ready'">
                    <p>Your recording is ready. Save a copy before closing this page.</p>
                    <a :href="recordURL" :download="recordName" class="pill primary"
                      ><Icon :icon="Download" />Save recording</a
                    >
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
                    <p>
                      Up to ten minutes or approximately 64 MB. Save the file before closing this page.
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
            <ChatPanel v-else-if="pane === 'Chat'" :messages="call.messages" />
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
                <button v-else type="button" class="pill primary" @click="hide()">Done</button>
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
              <button type="button" class="row mic-action" @click="toggle('audio')">
                <MicIcon :muted="!enabled('audio')" /><span
                  class="changed"
                  :key="String(enabled('audio'))"
                  >{{ enabled('audio') ? 'Mute microphone' : 'Unmute microphone' }}</span
                >
              </button>
              <button v-if="!audioAnchor" type="button" class="pill primary" @click="hide()">
                Done
              </button>
            </template>
            <template v-else-if="pane === 'Call layout' || pane === 'Call size'">
              <template v-if="pane === 'Call layout'">
                <div class="layout-choices views">
                  <button
                    type="button"
                    v-for="view in ['Auto', 'Grid', 'Speaker'] as const"
                    :key="view"
                    :aria-pressed="!pins.length && mode === view"
                    @click="chooseLayout(view)"
                  >
                    <Icon
                      :icon="
                        view === 'Auto'
                          ? PictureInPicture2
                          : view === 'Grid'
                            ? LayoutGrid
                            : GalleryVerticalEnd
                      "
                    />{{ view }}
                  </button>
                </div>
                <p>
                  Auto puts your preview in a corner for small video calls. Drag it to move or tap to
                  resize. In larger calls swipe across the bottom row to see more people. Grid keeps
                  tiles equal. Speaker follows the person talking.
                </p>
                <div class="rows">
                  <button type="button" role="switch" :aria-checked="fill" @click="fill = !fill">
                    Fill video tiles<i></i>
                  </button>
                </div>
                <p>
                  Turn off Fill to see the entire frame as cameras rotate. Tap a name to mute or unmute
                  someone on this device.
                </p>
                <p>
                  Tap a participant to pin or unpin them. Keep up to two pinned. Choosing a layout clears
                  pins.
                </p>
                <p>Use the Picture in Picture button on a supported video to watch it outside Ripple.</p>
                <h3>{{ count === 1 ? '1 person' : count + ' people' }} connected</h3>
                <p v-if="count > 1">
                  A full call with {{ count }} people uses {{ (count * (count - 1)) / 2 }}
                  {{ count === 2 ? 'connection' : 'connections' }}. Your device connects to
                  {{ count - 1 }} {{ count === 2 ? 'person' : 'people' }}.
                </p>
              </template>
              <p>
                Ripple has no fixed participant limit. Each device sends a separate stream to every other
                person. Upload speed, device performance and browser resources determine how many can
                join smoothly.
              </p>
              <p v-if="count <= 1">
                For example, eight people need seven connections each and 28 across the call.
              </p>
              <p>For larger groups, turn off video or effects to reduce the load.</p>
              <button type="button" class="pill primary" @click="hide()">Done</button>
            </template>
            <template v-else-if="pane === 'Before you connect'">
              <p>
                Check device access before connecting. You can still join with unavailable devices off.
              </p>
              <button type="button" class="pill primary" @click="continueCall">Continue anyway</button>
              <Help :grants="devices.grants" :secure="secure" @retry="retry" />
            </template>
            <template v-else-if="pane === 'Device access'">
              <Help :grants="devices.grants" :secure="secure" @retry="retry" />
            </template>
            <template v-else-if="pane === 'Sounds'">
              <SoundPanel :sound="sound" />
              <button type="button" class="pill primary" @click="hide()">Done</button>
            </template>
            <template v-else-if="pane === 'Call quality'">
              <QualityPanel
                :preferences="preferences"
                :mode="devices.mode.value"
                :camera-rate="devices.cameraRate.value"
                :count="people.length"
                :active="active"
                :connections="call.connections"
                @change="setQuality"
                @done="hide()"
              />
            </template>
            <CallSettings
              v-else-if="pane === 'Settings'"
              :start="settingsTab"
              :options="prefs"
              @change="Object.assign(prefs, $event)"
              :devices="devices"
              :quality="preferences"
              :captions="captions"
              :active="active"
              :can-notify="canNotify"
              @notify="notifyChoice"
              @quality="setQuality"
              @speaker="chooseSpeaker"
              @test="sound.test"
              @background="show('Background')"
              @done="save"
            >
              <button type="button" class="row" @click="openChild($event, 'Your name')">
                Display name <Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="row" @click="openChild($event, 'Audio devices')">
                Audio devices <Icon :icon="Volume2" />
              </button>
              <button
                v-if="sound.supported"
                type="button"
                class="row sound-row"
                aria-label="Sounds"
                @click="openChild($event, 'Sounds')"
              >
                Sounds
                <span :key="sound.settings.tone + sound.settings.ring">{{
                  sound.settings.ring && sound.settings.volume ? sound.settings.tone : 'Silent'
                }}</span>
                <Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="row" @click="openChild($event, 'Call quality')">
                Call quality <Icon :icon="ChevronRight" />
              </button>
              <button type="button" class="row" @click="openChild($event, 'Device access')">
                Camera and microphone <Icon :icon="ChevronRight" />
              </button>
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
                  @click="settings.signal = !settings.signal"
                >
                  Self-hosted signaling <i></i>
                </button>
                <button
                  type="button"
                  role="switch"
                  :disabled="active"
                  :aria-checked="settings.ice"
                  @click="settings.ice = !settings.ice"
                >
                  STUN or TURN <i></i>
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
              <div class="rows">
                <button
                  type="button"
                  role="switch"
                  :aria-checked="mirrored"
                  @click="mirrorPreference = !mirrored"
                >
                  Mirror my preview <i></i>
                </button>
                <button
                  type="button"
                  role="switch"
                  :aria-checked="mirrorForOthers"
                  @click="mirrorForOthers = !mirrorForOthers"
                >
                  Mirror for others <i></i>
                </button>
              </div>
              <Transition name="pop" mode="out-in">
                <figure v-if="preview" class="outgoing-preview">
                  <canvas
                    ref="viewer"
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
                <p v-else-if="!supported">Turn on the camera to check what others see.</p>
              </Transition>
              <PanelNav v-if="supported" />
              <h3 id="backdrops">Camera off</h3>
              <div class="layout-choices">
                <button type="button" :aria-pressed="!darkTile" @click="darkTile = false">
                  <i class="swatch aura-swatch"></i>Animated
                </button>
                <button type="button" :aria-pressed="darkTile" @click="darkTile = true">
                  <i class="swatch"></i>Black
                </button>
              </div>
              <template v-if="supported"
                ><h3>Camera on</h3>
                <p v-if="display">Camera effects leave your shared screen unchanged.</p>
                <p v-else-if="processing">Preparing your background</p>
                <p v-else-if="enabled('video')">Effects are applied on this device.</p>
                <p v-else-if="!sampleFailed">Try effects on the sample before turning on your camera.</p>
                <button v-if="sampleFailed" type="button" class="text" @click="sampleFailed = false">
                  Retry sample
                </button>
                <div class="choices">
                  <button
                    type="button"
                    v-for="option in ['Original', 'Blur', 'Aura'] as const"
                    :key="option"
                    :aria-pressed="effect === option"
                    @click="devices.applyEffect(option)"
                  >
                    <span class="sample-thumb"><PortraitSample :effect="option" :shade="shade" /></span>
                    {{ option }}
                  </button>
                  <button
                    type="button"
                    :aria-pressed="effect === 'Photo'"
                    @click="
                      backgroundResult ? devices.applyEffect('Photo', backgroundResult) : file?.click()
                    "
                  >
                    <span
                      ><img v-if="backdrop" :src="backdrop" alt="" class="photo-thumb" /><Icon
                        v-else
                        :icon="ImagePlus" /></span
                    >Photo
                  </button>
                </div>
                <input
                  ref="file"
                  hidden
                  type="file"
                  accept="image/*"
                  aria-label="Choose a photo"
                  @change="choose"
                />
                <div class="dial-actions" v-if="backgroundFile">
                  <button type="button" class="pill secondary" @click="editPhoto(backgroundFile)">
                    Edit photo
                  </button>
                  <button type="button" class="pill secondary" @click="file?.click()">
                    Change photo
                  </button>
                </div>
                <button type="button" class="text" v-if="backgroundFile" @click="removePhoto">
                  Remove photo
                </button>
                <Transition name="pop"
                  ><label v-if="effect === 'Blur'"
                    >Blur strength<input v-model.number="blur" type="range" min="4" max="28" /></label
                ></Transition>
                <Appearance :devices="devices" />
              </template>
              <button type="button" class="pill primary" @click="hide()">Done</button>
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
                Send this reply back to your caller to finish connecting. Keep this page open.
              </p>
              <p v-else>
                Send this one-time link privately. Paste their reply below. Direct calls work best on the
                same network.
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
    </dialog>
  </div>
</template>
