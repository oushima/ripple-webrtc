<script setup lang="ts" vapor>
import { computed, onMounted, onUnmounted, ref, watch, nextTick } from 'vue'
import {
  Smile,
  ArrowUp,
  Paperclip,
  X,
  Sparkles,
  BarChart3,
  Copy,
  Check,
  Download,
  ExternalLink,
  FileText,
  Film,
  Plus,
  Trash2,
  Link2,
  Reply,
  Pencil,
  Mic,
  Play,
  Pause,
  ChevronDown,
  Lock,
} from 'lucide'
import Icon from './Icon.vue'
import {
  prepareChatImage,
  quickStickers,
  stickers,
  type ChatPoll,
  type Message,
  type Messages,
  type ReplyRef,
} from './messages'
import {
  extractClipboardGifUrl,
  fetchGifFile,
  fetchRemoteGif,
  isGifUrl,
  peekGifCache,
  searchGifs,
  slashCommands,
  type GifResult,
  type SlashCommand,
} from './chatMedia'
import {
  buildLinkPreview,
  extractUrls,
  fileBadge,
  formatBytes,
  hydrateLinkPreview,
  parseRichText,
  type LinkPreview,
} from './chatRich'
import { noteCopied } from './clipboardTarget'

const props = defineProps<{ messages: Messages; disabled?: boolean }>()
const { log, draft, error, sending, unread, open, typingPeers } = props.messages
const dmTargetIds = ref<string[]>([])
const dmQuery = ref('')
const dmMenuOpen = ref(false)
const dmMenuIndex = ref(0)
const dmInputEl = ref<HTMLInputElement>()

const activeDmTargets = computed(() => {
  const connected = props.messages.connectedPeers()
  const byId = new Map(connected.map((p) => [p.id, p]))
  return dmTargetIds.value.map((id) => byId.get(id)).filter((p): p is NonNullable<typeof p> => !!p)
})

const dmSuggestions = computed(() => {
  const q = dmQuery.value.trim().toLowerCase()
  const chosen = new Set(dmTargetIds.value)
  const peers = props.messages
    .connectedPeers()
    .filter((p) => !chosen.has(p.id) && (!q || p.name.toLowerCase().includes(q)))
  const items: Array<{ id: string; label: string; isAll?: boolean }> = []
  if (!q || 'everyone'.includes(q)) {
    items.push({ id: '__all__', label: 'Everyone', isAll: true })
  }
  for (const p of peers) items.push({ id: p.id, label: p.name })
  return items
})

function currentDmTarget(): string[] | undefined {
  const ids = activeDmTargets.value.map((p) => p.id)
  return ids.length ? ids : undefined
}

function addDmRecipient(id: string) {
  if (id === '__all__') {
    dmTargetIds.value = []
    dmQuery.value = ''
    dmMenuOpen.value = false
    dmMenuIndex.value = 0
    return
  }
  if (!dmTargetIds.value.includes(id)) {
    dmTargetIds.value = [...dmTargetIds.value, id]
  }
  dmQuery.value = ''
  dmMenuIndex.value = 0
  const remainingPeers = props.messages.connectedPeers().filter((p) => !dmTargetIds.value.includes(p.id))
  if (!remainingPeers.length) {
    dmMenuOpen.value = false
    void nextTick(() => inputEl.value?.focus())
  } else {
    void nextTick(() => dmInputEl.value?.focus())
  }
}

function onDmInputBlur(e: FocusEvent) {
  const next = e.relatedTarget as Element | null
  if (next?.closest('.chat-dm-field, .chat-dm-menu')) return
  dmMenuOpen.value = false
}

function removeDmRecipient(id: string) {
  dmTargetIds.value = dmTargetIds.value.filter((x) => x !== id)
}

function toggleDmMenu() {
  dmMenuOpen.value = !dmMenuOpen.value
  dmMenuIndex.value = 0
  if (dmMenuOpen.value) void nextTick(() => dmInputEl.value?.focus())
}

function onDmInputFocus() {
  dmMenuOpen.value = true
  dmMenuIndex.value = 0
}

function onDmInputKeydown(e: KeyboardEvent) {
  const list = dmSuggestions.value
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    dmMenuOpen.value = true
    if (list.length) dmMenuIndex.value = (dmMenuIndex.value + 1) % list.length
    return
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    dmMenuOpen.value = true
    if (list.length) dmMenuIndex.value = (dmMenuIndex.value - 1 + list.length) % list.length
    return
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    dmMenuOpen.value = false
    dmQuery.value = ''
    dmInputEl.value?.blur()
    return
  }
  if (e.key === 'Backspace' && !dmQuery.value && dmTargetIds.value.length) {
    e.preventDefault()
    dmTargetIds.value = dmTargetIds.value.slice(0, -1)
    return
  }
  if (e.key === 'Tab' || e.key === 'Enter') {
    const hasQuery = dmQuery.value.trim().length > 0
    if (e.key === 'Tab' && !hasQuery && !dmMenuOpen.value) return
    if (e.key === 'Tab' && !hasQuery) {
      dmMenuOpen.value = false
      return
    }
    const candidate =
      list.find((item) => !item.isAll && item === list[dmMenuIndex.value]) ??
      list[dmMenuIndex.value] ??
      list.find((item) => !item.isAll) ??
      list[0]
    if (candidate) {
      e.preventDefault()
      addDmRecipient(candidate.id)
    }
  }
}
const replyingTo = ref<ReplyRef | null>(null)
const editingMsg = ref<{ id: string; text: string } | null>(null)
const quickFaces = quickStickers.slice(0, 5)
const activeToolMsgId = ref('')
const hoveredToolMsgId = ref('')
const reactPickerMsgId = ref('')
const toolsBelow = ref(false)
let hoverCloseTimer = 0
const MSG_HOVER_TARGET =
  '.bubble, .chat-reply-quote, .chat-link-card, .message > .sticker, .chat-poll-card, .chat-voice-card, .chat-video-card, .chat-file-card, .gif, .chat-msg-tools'
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const fullTimeFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
function formatMsgTime(at: number) {
  return timeFmt.format(at || Date.now())
}
function formatMsgFull(at: number) {
  return fullTimeFmt.format(at || Date.now())
}
function clearMessageTools() {
  clearTimeout(hoverCloseTimer)
  hoverCloseTimer = 0
  activeToolMsgId.value = ''
  hoveredToolMsgId.value = ''
  reactPickerMsgId.value = ''
  toolsBelow.value = false
}
function shouldPlaceToolsBelow(msgEl: HTMLElement | null) {
  const wrapRect = scroll.value?.getBoundingClientRect()
  const msgRect = msgEl?.getBoundingClientRect()
  return !!(wrapRect && msgRect && msgRect.top - wrapRect.top < 42)
}
function onMessagePointerOver(m: Message, e: PointerEvent) {
  if (m.deleted || e.pointerType === 'touch') return
  const target = e.target as Element | null
  if (!target?.closest(MSG_HOVER_TARGET)) return
  clearTimeout(hoverCloseTimer)
  hoverCloseTimer = 0
  if (hoveredToolMsgId.value !== m.id) {
    toolsBelow.value = shouldPlaceToolsBelow(e.currentTarget as HTMLElement | null)
    hoveredToolMsgId.value = m.id
  }
}
function onMessagePointerOut(m: Message, e: PointerEvent) {
  if (e.pointerType === 'touch' || hoveredToolMsgId.value !== m.id) return
  const next = e.relatedTarget as Element | null
  const msgEl = e.currentTarget as HTMLElement | null
  if (next && msgEl?.contains(next) && next.closest(MSG_HOVER_TARGET)) return
  clearTimeout(hoverCloseTimer)
  hoverCloseTimer = window.setTimeout(() => {
    hoverCloseTimer = 0
    if (hoveredToolMsgId.value === m.id) hoveredToolMsgId.value = ''
  }, 180)
}
function onMessageTap(m: Message, e: MouseEvent) {
  if (m.deleted) return
  if (e.target === e.currentTarget) {
    clearMessageTools()
    return
  }
  if ((e.target as Element)?.closest('a, button, audio, video, input, textarea, select')) return
  if (window.getSelection()?.toString()) return
  reactPickerMsgId.value = ''
  if (activeToolMsgId.value === m.id) {
    clearMessageTools()
    return
  }
  toolsBelow.value = shouldPlaceToolsBelow(e.currentTarget as HTMLElement | null)
  activeToolMsgId.value = m.id
}
function pickQuickFace(msgId: string, face: number) {
  props.messages.reactMessage(msgId, face)
  clearMessageTools()
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}
function toggleReactPicker(msgId: string) {
  if (reactPickerMsgId.value === msgId) {
    reactPickerMsgId.value = ''
    activeToolMsgId.value = ''
    return
  }
  reactPickerMsgId.value = msgId
  activeToolMsgId.value = msgId
}
function triggerReply(m: Message) {
  clearMessageTools()
  startReply(m)
}
function triggerEdit(m: Message) {
  clearMessageTools()
  startEdit(m)
}
function triggerDelete(msgId: string) {
  clearMessageTools()
  props.messages.deleteMessage(msgId)
}
const recordingVoice = ref(false)
const voiceSeconds = ref(0)
const voiceBars = ref<number[]>([0.24, 0.42, 0.3, 0.56, 0.34, 0.48, 0.28, 0.44, 0.36, 0.5, 0.32, 0.26])
let voiceRecorder: MediaRecorder | undefined
let voiceStream: MediaStream | undefined
let voiceChunks: Blob[] = []
let voiceCancelled = false
let voiceStartAt = 0
let voiceTimer = 0
let voiceAudioCtx: AudioContext | undefined
let voiceMeterRaf = 0

const playingVoiceId = ref('')
const voiceProgress = ref<Record<string, number>>({})
const voiceDurations = ref<Record<string, number>>({})
const voiceAudios = new Map<string, HTMLAudioElement>()
const voiceWavePattern = [
  0.34, 0.62, 0.48, 0.85, 0.56, 0.92, 0.44, 0.72, 0.6, 0.88, 0.42, 0.76, 0.52, 0.96, 0.66, 0.46, 0.8,
  0.58, 0.7, 0.4, 0.64, 0.48, 0.36, 0.52,
]

function formatDuration(sec?: number) {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return '0:00'
  const whole = Math.max(0, Math.round(sec))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function bindVoiceAudio(id: string, el: unknown) {
  if (el instanceof HTMLAudioElement) {
    voiceAudios.set(id, el)
  } else {
    voiceAudios.delete(id)
  }
}

function onVoiceMeta(m: Message, e: Event) {
  const audio = e.target as HTMLAudioElement | null
  if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return
  voiceDurations.value = { ...voiceDurations.value, [m.id]: audio.duration }
}

function onVoiceTime(m: Message, e: Event) {
  const audio = e.target as HTMLAudioElement | null
  if (!audio) return
  const dur =
    Number.isFinite(audio.duration) && audio.duration > 0
      ? audio.duration
      : voiceDurations.value[m.id] || m.duration || 0
  const ratio = dur > 0 ? Math.min(1, Math.max(0, audio.currentTime / dur)) : 0
  voiceProgress.value = { ...voiceProgress.value, [m.id]: ratio }
}

function onVoiceEnded(m: Message) {
  if (playingVoiceId.value === m.id) playingVoiceId.value = ''
  voiceProgress.value = { ...voiceProgress.value, [m.id]: 0 }
}

function toggleVoicePlay(m: Message) {
  const el = voiceAudios.get(m.id)
  if (!el) return
  if (playingVoiceId.value === m.id && !el.paused) {
    el.pause()
    playingVoiceId.value = ''
    return
  }
  for (const [otherId, otherEl] of voiceAudios) {
    if (otherId !== m.id && !otherEl.paused) otherEl.pause()
  }
  playingVoiceId.value = m.id
  void el.play().catch(() => {
    if (playingVoiceId.value === m.id) playingVoiceId.value = ''
  })
}

function seekVoice(m: Message, e: MouseEvent) {
  const el = voiceAudios.get(m.id)
  const target = e.currentTarget as HTMLElement | null
  if (!el || !target) return
  const rect = target.getBoundingClientRect()
  if (rect.width <= 0) return
  const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
  const dur =
    Number.isFinite(el.duration) && el.duration > 0
      ? el.duration
      : voiceDurations.value[m.id] || m.duration || 0
  if (dur > 0) el.currentTime = ratio * dur
  voiceProgress.value = { ...voiceProgress.value, [m.id]: ratio }
}

function voiceDisplayTime(m: Message) {
  const dur = voiceDurations.value[m.id] ?? m.duration
  const el = voiceAudios.get(m.id)
  if (playingVoiceId.value === m.id && el && Number.isFinite(el.currentTime)) {
    return formatDuration(el.currentTime)
  }
  return formatDuration(dur)
}

const typingLabel = computed(() => {
  const list = typingPeers.value
  if (!list.length) return ''
  if (list.length === 1) return `${list[0]} is typing`
  if (list.length === 2) return `${list[0]} and ${list[1]} are typing`
  return `${list.length} people are typing`
})

const mentionIndex = ref(0)
const mentionDismissed = ref(false)
const mentionMatch = computed(() => {
  if (mentionDismissed.value) return null
  const m = /(?:^|\s)@([a-zA-Z0-9_-]{0,24})$/.exec(draft.value)
  if (!m) return null
  const q = m[1].toLowerCase()
  const peers = props.messages.connectedPeers().filter((p) => p.name.toLowerCase().includes(q))
  return peers.length ? { query: m[1], peers } : null
})

function insertMention(name: string) {
  draft.value = draft.value.replace(/@([a-zA-Z0-9_-]{0,24})$/, `@${name} `)
  mentionIndex.value = 0
  mentionDismissed.value = false
  inputEl.value?.focus()
}

function startReply(m: Message) {
  editingMsg.value = null
  replyingTo.value = {
    id: m.id,
    name: m.name,
    excerpt: (m.text || m.filename || (m.poll ? m.poll.question : 'Message')).slice(0, 96),
  }
  inputEl.value?.focus()
}

function startEdit(m: Message) {
  if (!m.mine || !m.text) return
  replyingTo.value = null
  editingMsg.value = { id: m.id, text: m.text }
  draft.value = m.text
  void nextTick(() => {
    resizeInput()
    inputEl.value?.focus()
  })
}

function cancelContext() {
  replyingTo.value = null
  if (editingMsg.value) {
    editingMsg.value = null
    draft.value = ''
  }
}

function cleanupVoiceCapture() {
  clearInterval(voiceTimer)
  voiceTimer = 0
  cancelAnimationFrame(voiceMeterRaf)
  voiceMeterRaf = 0
  if (voiceAudioCtx) {
    void voiceAudioCtx.close().catch(() => {})
    voiceAudioCtx = undefined
  }
  voiceStream?.getTracks().forEach((t) => t.stop())
  voiceStream = undefined
}

function cancelVoiceNote() {
  if (!recordingVoice.value && !voiceRecorder && !voiceStream) return
  voiceCancelled = true
  recordingVoice.value = false
  voiceSeconds.value = 0
  const rec = voiceRecorder
  voiceRecorder = undefined
  if (rec) {
    rec.ondataavailable = null
    rec.onstop = null
    if (rec.state !== 'inactive') {
      try {
        rec.stop()
      } catch {
        /* ignore recorder already stopped */
      }
    }
  }
  voiceChunks = []
  cleanupVoiceCapture()
  void nextTick(() => inputEl.value?.focus())
}

function sendVoiceNote() {
  if (!recordingVoice.value || !voiceRecorder) return
  voiceCancelled = false
  recordingVoice.value = false
  if (voiceRecorder.state !== 'inactive') {
    voiceRecorder.stop()
  }
}

async function startVoiceNote() {
  if (recordingVoice.value) return
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    error.value = 'Voice notes are not supported on this browser.'
    return
  }
  try {
    voiceCancelled = false
    voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true })
    if (voiceCancelled) {
      cleanupVoiceCapture()
      return
    }
    voiceChunks = []
    voiceSeconds.value = 0
    voiceStartAt = Date.now()
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : ''
    const rec = mime
      ? new MediaRecorder(voiceStream, { mimeType: mime })
      : new MediaRecorder(voiceStream)
    voiceRecorder = rec
    rec.ondataavailable = (ev) => {
      if (!voiceCancelled && ev.data.size > 0) voiceChunks.push(ev.data)
    }
    rec.onstop = () => {
      const wasCancelled = voiceCancelled
      const durationSec = Math.max(1, Math.round((Date.now() - voiceStartAt) / 1000))
      const chunks = voiceChunks
      voiceChunks = []
      if (voiceRecorder === rec) voiceRecorder = undefined
      cleanupVoiceCapture()
      if (wasCancelled) return
      const type = rec.mimeType || 'audio/webm'
      const blob = new Blob(chunks, { type })
      if (blob.size > 128) {
        const ext = type.includes('mp4') ? 'm4a' : 'webm'
        const fileObj = new File([blob], `voice-note.${ext}`, { type })
        void props.messages.send({ duration: durationSec }, fileObj, currentDmTarget())
      }
    }
    rec.start()
    recordingVoice.value = true
    voiceTimer = window.setInterval(() => {
      voiceSeconds.value = Math.floor((Date.now() - voiceStartAt) / 1000)
    }, 250)
    try {
      const Ctx =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (Ctx && voiceStream) {
        voiceAudioCtx = new Ctx()
        const src = voiceAudioCtx.createMediaStreamSource(voiceStream)
        const analyser = voiceAudioCtx.createAnalyser()
        analyser.fftSize = 64
        src.connect(analyser)
        const bins = new Uint8Array(analyser.frequencyBinCount)
        let lastFrame = 0
        const sample = (ts: number) => {
          if (!recordingVoice.value) return
          if (ts - lastFrame > 85) {
            lastFrame = ts
            analyser.getByteFrequencyData(bins)
            let energy = 0
            for (let i = 0; i < bins.length; i++) energy += bins[i]
            const norm = Math.min(1, Math.max(0.16, (energy / (bins.length * 160)) * 1.4))
            voiceBars.value = [...voiceBars.value.slice(1), norm]
          }
          voiceMeterRaf = requestAnimationFrame(sample)
        }
        voiceMeterRaf = requestAnimationFrame(sample)
      }
    } catch {
      /* AudioContext visualization is optional */
    }
  } catch {
    error.value = 'Microphone access is required to record a voice note.'
    recordingVoice.value = false
    cleanupVoiceCapture()
  }
}

function onDraftInput() {
  resizeInput()
  props.messages.notifyTyping(draft.value.trim().length > 0, currentDmTarget())
}

watch(
  activeDmTargets,
  () => {
    props.messages.notifyTyping(draft.value.trim().length > 0, currentDmTarget())
  },
  { deep: false },
)

watch(draft, (val) => {
  if (!val.trim()) props.messages.notifyTyping(false)
})

onUnmounted(() => {
  props.messages.notifyTyping(false)
})

const tray = ref(false)
const pollOpen = ref(false)
const pollQuestion = ref('')
interface PollOptionDraft {
  id: number
  text: string
}
let nextPollOptionId = 0
const makePollOption = (text = ''): PollOptionDraft => ({ id: ++nextPollOptionId, text })
const pollOptions = ref<PollOptionDraft[]>([makePollOption(), makePollOption()])
const pollMultiple = ref(false)
const slashIndex = ref(0)
const slashDismissed = ref(false)
const draggingOver = ref(false)
const lightbox = ref('')
const copiedCode = ref('')
const brokenFavicons = ref<Record<string, boolean>>({})
const brokenThumbs = ref<Record<string, boolean>>({})
const previews = ref<Record<string, LinkPreview>>({})

interface PendingAttachment {
  file: File
  kind: 'image' | 'video' | 'file'
  previewUrl?: string
  label: string
  meta: string
}
const pending = ref<PendingAttachment | null>(null)

const scroll = ref<HTMLElement>()
const file = ref<HTMLInputElement>()
const inputEl = ref<HTMLTextAreaElement>()
const pollQuestionEl = ref<HTMLInputElement>()
const slashTrayEl = ref<HTMLElement>()
const stickerBtnEl = ref<HTMLButtonElement>()
const pollBtnEl = ref<HTMLButtonElement>()
const gifResults = ref<GifResult[]>([])
const gifLoading = ref(false)
const gifError = ref('')
const gifSendingId = ref('')
let gifTimer = 0
let gifAbort: AbortController | null = null
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const still = ref(reduced.matches)
const reveal = ref(new Set<number>())

function play(key: number) {
  if (reveal.value.has(key)) reveal.value.delete(key)
  else reveal.value.add(key)
}
function updateMotion() {
  still.value = reduced.matches
  reveal.value.clear()
}
function bottom(instant = false) {
  void nextTick(() => {
    const s = scroll.value
    if (s) s.scrollTo({ top: s.scrollHeight, behavior: instant || still.value ? 'instant' : 'smooth' })
  })
}
function resizeInput() {
  const el = inputEl.value
  if (!el) return
  if (!draft.value.includes('\n') && draft.value.length < 28) {
    if (el.style.height !== '44px') el.style.height = '44px'
    return
  }
  const prev = el.style.height
  el.style.height = '44px'
  const next = Math.max(44, Math.min(el.scrollHeight, 128)) + 'px'
  el.style.height = next === prev ? prev : next
}
const revokedUrls: string[] = []
let enteringPendingEl: HTMLElement | null = null

function flushRevokedUrls() {
  while (revokedUrls.length) URL.revokeObjectURL(revokedUrls.pop()!)
}

function clearPending(focusInput = false) {
  cancelPasteGif()
  const url = pending.value?.previewUrl
  if (url) revokedUrls.push(url)
  pending.value = null
  if (focusInput) inputEl.value?.focus({ preventScroll: true })
}

function onPendingBeforeEnter(el: Element) {
  const node = el as HTMLElement
  enteringPendingEl = node
  node.style.height = '0px'
  node.style.marginBottom = '-6px'
  node.style.opacity = '0'
}

function onPendingEnter(el: Element) {
  const node = el as HTMLElement
  void node.offsetHeight
  node.style.height = `${node.scrollHeight}px`
  node.style.marginBottom = '0px'
  node.style.opacity = '1'
}

function onPendingImageLoad() {
  const node = enteringPendingEl
  if (!node) return
  node.style.height = `${node.scrollHeight}px`
}

function onPendingAfterEnter(el: Element) {
  const node = el as HTMLElement
  if (enteringPendingEl === node) enteringPendingEl = null
  node.style.height = ''
  node.style.marginBottom = ''
  node.style.opacity = ''
}

function onPendingBeforeLeave(el: Element) {
  const node = el as HTMLElement
  if (enteringPendingEl === node) enteringPendingEl = null
  node.style.height = `${node.offsetHeight}px`
  node.style.marginBottom = '0px'
  node.style.opacity = '1'
}

function onPendingLeave(el: Element) {
  const node = el as HTMLElement
  void node.offsetHeight
  node.style.height = '0px'
  node.style.marginBottom = '-6px'
  node.style.opacity = '0'
}

function onPendingAfterLeave(el: Element) {
  const node = el as HTMLElement
  node.style.height = ''
  node.style.marginBottom = ''
  node.style.opacity = ''
  flushRevokedUrls()
}

function toggleTray() {
  tray.value = !tray.value
  if (tray.value) pollOpen.value = false
}
function togglePoll() {
  pollOpen.value = !pollOpen.value
  if (pollOpen.value) {
    tray.value = false
    slashDismissed.value = true
    void nextTick(() => pollQuestionEl.value?.focus())
  }
}
function setPollOption(index: number, value: string) {
  const next = pollOptions.value.slice()
  const current = next[index]
  if (!current) return
  next[index] = { ...current, text: value }
  pollOptions.value = next
}
function addPollOption() {
  if (pollOptions.value.length >= 6) return
  pollOptions.value = [...pollOptions.value, makePollOption()]
}
function removePollOption(index: number) {
  if (pollOptions.value.length <= 2) return
  pollOptions.value = pollOptions.value.filter((_, i) => i !== index)
}
const pollValid = computed(
  () =>
    pollQuestion.value.trim().length > 0 &&
    pollOptions.value.filter((o) => o.text.trim().length > 0).length >= 2,
)
async function submitPoll() {
  if (sending.value || !pollValid.value) return
  const ok = await props.messages.sendPoll(
    pollQuestion.value,
    pollOptions.value.map((o) => o.text),
    pollMultiple.value,
  )
  if (ok) {
    pollOpen.value = false
    pollQuestion.value = ''
    pollOptions.value = [makePollOption(), makePollOption()]
    pollMultiple.value = false
    void nextTick(() => inputEl.value?.focus())
  }
}

function pollTotalVotes(poll: ChatPoll): number {
  return Object.values(poll.votes).reduce((sum, list) => sum + list.length, 0)
}
function pollVotersCount(poll: ChatPoll): number {
  return Object.keys(poll.votes).length
}
function pollOptionVotes(poll: ChatPoll, idx: number): number {
  let count = 0
  for (const list of Object.values(poll.votes)) if (list.includes(idx)) count++
  return count
}
function pollOptionRatio(poll: ChatPoll, idx: number): number {
  const total = pollTotalVotes(poll)
  if (!total) return 0
  return pollOptionVotes(poll, idx) / total
}
function pollVoted(poll: ChatPoll, idx: number): boolean {
  return (poll.votes.me ?? []).includes(idx)
}

function getPreview(url: string): LinkPreview {
  return previews.value[url] ?? buildLinkPreview(url)
}

function hydrateMessageLinks() {
  for (const m of log.value) {
    if (!m.text) continue
    for (const url of extractUrls(m.text)) {
      if (!previews.value[url]) {
        const initial = buildLinkPreview(url)
        previews.value = { ...previews.value, [url]: initial }
        void hydrateLinkPreview(url).then((enriched) => {
          if (
            enriched.title !== initial.title ||
            enriched.description !== initial.description ||
            enriched.thumbnail !== initial.thumbnail
          ) {
            previews.value = { ...previews.value, [url]: enriched }
          }
        })
      }
    }
  }
}

async function copyCodeBlock(key: string, code: string) {
  try {
    await navigator.clipboard.writeText(code)
    noteCopied(code)
    copiedCode.value = key
    window.setTimeout(() => {
      if (copiedCode.value === key) copiedCode.value = ''
    }, 1500)
  } catch {
    // ignore clipboard denied in restricted contexts
  }
}

function onDocumentPointerDown(e: PointerEvent) {
  const target = e.target
  if (!(target instanceof Node)) return
  const el = target instanceof Element ? target : target.parentElement
  if (tray.value) {
    const insideSticker = el?.closest('.sticker-tray') || stickerBtnEl.value?.contains(target)
    if (!insideSticker) tray.value = false
  }
  if (pollOpen.value) {
    const insidePoll = el?.closest('.poll-composer') || pollBtnEl.value?.contains(target)
    if (!insidePoll) pollOpen.value = false
  }
  if (slash.value) {
    const insideSlash = el?.closest('.chat-float-tray, .compose-pill')
    if (!insideSlash) slashDismissed.value = true
  }
  if (mentionMatch.value) {
    const insideMention = el?.closest('.mention-menu, .compose-pill')
    if (!insideMention) mentionDismissed.value = true
  }
  if (dmMenuOpen.value) {
    const insideDm = el?.closest('.chat-dm-field, .chat-dm-menu')
    if (!insideDm) dmMenuOpen.value = false
  }
  if (activeToolMsgId.value || reactPickerMsgId.value) {
    const insideTools = el?.closest('.chat-msg-tools, .chat-react-picker, .message.tools-open')
    if (!insideTools) clearMessageTools()
  }
}

function onDocumentKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (recordingVoice.value) {
    e.preventDefault()
    e.stopPropagation()
    cancelVoiceNote()
  } else if (tray.value) {
    e.preventDefault()
    e.stopPropagation()
    tray.value = false
  } else if (pollOpen.value) {
    e.preventDefault()
    e.stopPropagation()
    pollOpen.value = false
  } else if (mentionMatch.value) {
    e.preventDefault()
    e.stopPropagation()
    mentionDismissed.value = true
  } else if (slash.value) {
    e.preventDefault()
    e.stopPropagation()
    slashDismissed.value = true
  } else if (reactPickerMsgId.value || activeToolMsgId.value) {
    e.preventDefault()
    e.stopPropagation()
    clearMessageTools()
  }
}

onMounted(() => {
  open.value = true
  unread.value = 0
  reduced.addEventListener('change', updateMotion)
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onDocumentKeyDown, true)
  hydrateMessageLinks()
  resizeInput()
  bottom(true)
})
onUnmounted(() => {
  clearTimeout(hoverCloseTimer)
  cancelVoiceNote()
  open.value = false
  clearTimeout(gifTimer)
  gifAbort?.abort()
  cancelPasteGif()
  reduced.removeEventListener('change', updateMotion)
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onDocumentKeyDown, true)
  clearPending()
  flushRevokedUrls()
})

watch(log, () => {
  hydrateMessageLinks()
  const s = scroll.value
  if (!s || s.scrollHeight - s.scrollTop - s.clientHeight < 90 || log.value.at(-1)?.mine) bottom()
})
watch(draft, () => {
  slashDismissed.value = false
  slashIndex.value = 0
  mentionDismissed.value = false
  mentionIndex.value = 0
  void nextTick(resizeInput)
})

function imageReady(e: Event) {
  const s = scroll.value
  if (
    s &&
    e.target instanceof HTMLImageElement &&
    s.scrollHeight - s.scrollTop - s.clientHeight < 70 + e.target.clientHeight
  )
    bottom()
}

const slash = computed(() => {
  if (slashDismissed.value || pollOpen.value) return null
  const value = draft.value
  if (!value.startsWith('/') || value.includes('\n')) return null
  const body = value.slice(1)
  const space = body.indexOf(' ')
  if (space === -1) {
    const cmd = body.toLowerCase()
    if (cmd === 'gif') return { mode: 'gif' as const, query: '' }
    if (cmd === 'sticker') return { mode: 'sticker' as const, query: '' }
    const items = slashCommands.filter((c) => c.name.startsWith(cmd))
    if (!items.length) return null
    return { mode: 'commands' as const, query: cmd, items }
  }
  const cmd = body.slice(0, space).toLowerCase()
  const query = body.slice(space + 1).trim()
  if (cmd === 'gif') return { mode: 'gif' as const, query }
  if (cmd === 'sticker') return { mode: 'sticker' as const, query }
  return null
})

const gifQuery = computed(() => (slash.value?.mode === 'gif' ? slash.value.query : null))

function loadGifs(query: string, immediate = false) {
  clearTimeout(gifTimer)
  gifAbort?.abort()
  gifAbort = null
  const cached = peekGifCache(query)
  if (cached) {
    gifResults.value = cached
    gifLoading.value = false
    gifError.value = ''
    slashIndex.value = 0
    return
  }
  gifLoading.value = true
  gifError.value = ''
  const run = async () => {
    const controller = new AbortController()
    gifAbort = controller
    try {
      const items = await searchGifs(query, controller.signal)
      if (gifAbort !== controller) return
      gifResults.value = items
      gifLoading.value = false
      slashIndex.value = 0
    } catch (err) {
      if (controller.signal.aborted || gifAbort !== controller) return
      gifResults.value = []
      gifLoading.value = false
      gifError.value =
        err instanceof Error && err.message
          ? 'Couldn’t load GIFs right now. Try again or upload a file.'
          : 'Couldn’t load GIFs.'
    }
  }
  if (immediate || !query) void run()
  else gifTimer = window.setTimeout(() => void run(), 220)
}

watch(
  gifQuery,
  (q) => {
    if (q === null) {
      clearTimeout(gifTimer)
      gifAbort?.abort()
      gifAbort = null
      return
    }
    loadGifs(q)
  },
  { immediate: true },
)

const slashStickers = computed(() => {
  if (slash.value?.mode !== 'sticker') return []
  const q = slash.value.query.toLowerCase()
  return stickers
    .map((label, index) => ({ label, index }))
    .filter((item) => !q || item.label.toLowerCase().includes(q))
    .slice(0, 15)
})

function revealActiveSlashItem() {
  void nextTick(() => {
    slashTrayEl.value
      ?.querySelector<HTMLElement>('.active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  })
}

async function sendGif(gif: GifResult) {
  if (sending.value || gifSendingId.value) return
  gifSendingId.value = gif.id
  error.value = ''
  try {
    const gifFile = await fetchGifFile(gif)
    draft.value = ''
    tray.value = false
    await props.messages.send({}, gifFile, currentDmTarget())
    inputEl.value?.focus()
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not send that GIF. Try another one.'
  } finally {
    gifSendingId.value = ''
  }
}

function runCommand(cmd: SlashCommand) {
  if (cmd.name === 'poll') {
    draft.value = ''
    tray.value = false
    pollOpen.value = true
    void nextTick(() => pollQuestionEl.value?.focus())
    return
  }
  if (cmd.immediate) {
    draft.value = ''
    void props.messages.send({ text: cmd.immediate })
    return
  }
  draft.value = cmd.insert
  tray.value = false
  void nextTick(() => inputEl.value?.focus())
}

function classifyFile(f: File): 'image' | 'video' | 'file' {
  if (f.type.startsWith('video/') || /\.(mp4|webm|mov|ogv|m4v)$/i.test(f.name)) return 'video'
  if (f.type.startsWith('image/') || /\.(gif|png|jpe?g|webp)$/i.test(f.name)) return 'image'
  return 'file'
}

function stageFile(f: File, source: 'Clipboard' | 'Dropped') {
  cancelPasteGif()
  const oldUrl = pending.value?.previewUrl
  const kind = classifyFile(f)
  const previewUrl = kind === 'image' ? URL.createObjectURL(f) : undefined
  const label =
    kind === 'image'
      ? `${source} ${f.type === 'image/gif' ? 'GIF' : 'image'}`
      : f.name || `${source} ${kind}`
  pending.value = {
    file: f,
    kind,
    previewUrl,
    label,
    meta: `${formatBytes(f.size)} · Press Enter or Send to share`,
  }
  if (oldUrl) URL.revokeObjectURL(oldUrl)
  error.value = ''
  void nextTick(() => inputEl.value?.focus())
}

let pasteGifAbort: AbortController | null = null
function cancelPasteGif() {
  pasteGifAbort?.abort()
  pasteGifAbort = null
}

function upgradePastedGif(url: string, targetFile: File | null, targetDraft: string | null) {
  cancelPasteGif()
  const ctrl = new AbortController()
  pasteGifAbort = ctrl
  void fetchRemoteGif(url, ctrl.signal).then((gifFile) => {
    if (ctrl.signal.aborted || !gifFile) return
    if (targetFile) {
      if (pending.value?.file !== targetFile) return
      stageFile(gifFile, 'Clipboard')
      return
    }
    if (targetDraft !== null) {
      if (draft.value.trim() !== targetDraft || pending.value) return
      draft.value = ''
      void nextTick(resizeInput)
      stageFile(gifFile, 'Clipboard')
    }
  })
}

function onPaste(e: ClipboardEvent) {
  const html = e.clipboardData?.getData('text/html') || ''
  const plain = e.clipboardData?.getData('text/plain')?.trim() || ''
  const gifUrl = extractClipboardGifUrl(html, plain)

  const items = e.clipboardData?.items
  if (items) {
    for (const item of Array.from(items)) {
      if (item.kind === 'file') {
        const pasted = item.getAsFile()
        if (pasted) {
          e.preventDefault()
          stageFile(pasted, 'Clipboard')
          if (pasted.type !== 'image/gif' && gifUrl) upgradePastedGif(gifUrl, pasted, null)
          return
        }
      }
    }
  }
  const files = e.clipboardData?.files
  if (files?.length) {
    e.preventDefault()
    const pasted = files[0]
    stageFile(pasted, 'Clipboard')
    if (pasted.type !== 'image/gif' && gifUrl) upgradePastedGif(gifUrl, pasted, null)
    return
  }
  const el = inputEl.value
  const replacingAll = !!el && el.selectionStart === 0 && el.selectionEnd === el.value.length
  if (
    plain &&
    isGifUrl(plain) &&
    !pending.value &&
    (!draft.value.trim() || draft.value.trim() === plain || replacingAll)
  ) {
    upgradePastedGif(plain, null, plain)
  }
}

function onDrop(e: DragEvent) {
  draggingOver.value = false
  const dropped = e.dataTransfer?.files?.[0]
  if (dropped) stageFile(dropped, 'Dropped')
}

function onInputKeydown(e: KeyboardEvent) {
  const mention = mentionMatch.value
  if (mention && mention.peers.length) {
    const n = mention.peers.length
    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey && !e.isComposing)) {
      e.preventDefault()
      const chosen = mention.peers[mentionIndex.value] ?? mention.peers[0]
      if (chosen) insertMention(chosen.name)
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      mentionIndex.value = (mentionIndex.value + 1) % n
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      mentionIndex.value = (mentionIndex.value - 1 + n) % n
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      mentionDismissed.value = true
      return
    }
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    void submit()
    return
  }
  const s = slash.value
  if (!s) return
  if (e.key === 'Escape') {
    e.preventDefault()
    slashDismissed.value = true
    return
  }
  if (s.mode === 'commands' && s.items.length) {
    const n = s.items.length
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      slashIndex.value = (slashIndex.value + 1) % n
      revealActiveSlashItem()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      slashIndex.value = (slashIndex.value - 1 + n) % n
      revealActiveSlashItem()
    } else if (e.key === 'Tab') {
      e.preventDefault()
      runCommand(s.items[slashIndex.value] ?? s.items[0])
    }
    return
  }
  if (s.mode === 'gif' && gifResults.value.length) {
    const n = gifResults.value.length
    const cols = 2
    if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault()
      slashIndex.value = (slashIndex.value + 1) % n
      revealActiveSlashItem()
    } else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault()
      slashIndex.value = (slashIndex.value - 1 + n) % n
      revealActiveSlashItem()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      slashIndex.value = slashIndex.value + cols < n ? slashIndex.value + cols : slashIndex.value % cols
      revealActiveSlashItem()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (slashIndex.value - cols >= 0) slashIndex.value -= cols
      else {
        const lastRow = Math.floor((n - 1) / cols) * cols + (slashIndex.value % cols)
        slashIndex.value = lastRow < n ? lastRow : n - 1
      }
      revealActiveSlashItem()
    }
    return
  }
  if (s.mode === 'sticker' && slashStickers.value.length) {
    const n = slashStickers.value.length
    const cols = 5
    if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault()
      slashIndex.value = (slashIndex.value + 1) % n
      revealActiveSlashItem()
    } else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault()
      slashIndex.value = (slashIndex.value - 1 + n) % n
      revealActiveSlashItem()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      slashIndex.value = (slashIndex.value + cols) % n
      revealActiveSlashItem()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      slashIndex.value = (slashIndex.value - cols + n) % n
      revealActiveSlashItem()
    }
  }
}

async function sendAttachment(f: File) {
  const kind = classifyFile(f)
  if (kind === 'image' && !(f.type === 'image/gif' || /\.gif$/i.test(f.name))) {
    try {
      const prepared = await prepareChatImage(f)
      await props.messages.send({}, prepared, currentDmTarget())
    } catch {
      error.value = 'Choose or paste a valid PNG, JPEG, WebP, or GIF image up to 2 MB.'
    }
    return
  }
  await props.messages.send({}, f, currentDmTarget())
}

async function submit() {
  if (sending.value || props.disabled) return
  const attachment = pending.value
  const raw = draft.value
  const text = raw.trim()

  if (editingMsg.value) {
    if (text) props.messages.editMessage(editingMsg.value.id, raw.replace(/^\n+|\n+$/g, ''))
    editingMsg.value = null
    draft.value = ''
    void nextTick(resizeInput)
    return
  }

  const target = currentDmTarget()
  const reply = replyingTo.value ?? undefined

  if (attachment) {
    const fileToSend = attachment.file
    clearPending()
    await sendAttachment(fileToSend)
    if (text && !error.value) {
      await props.messages.send(
        { text: raw.replace(/^\n+|\n+$/g, ''), replyTo: reply },
        undefined,
        target,
      )
      replyingTo.value = null
    }
    return
  }

  if (!text) return

  const s = slash.value
  if (s) {
    if (s.mode === 'commands') {
      const exact = s.items.find((c) => c.name === s.query) ?? s.items[slashIndex.value] ?? s.items[0]
      if (exact) {
        runCommand(exact)
        return
      }
    } else if (s.mode === 'gif') {
      if (!gifResults.value.length) return
      const chosen = gifResults.value[slashIndex.value] ?? gifResults.value[0]
      await sendGif(chosen)
      return
    } else if (s.mode === 'sticker' && slashStickers.value.length) {
      const chosen = slashStickers.value[slashIndex.value] ?? slashStickers.value[0]
      draft.value = ''
      await props.messages.send({ face: chosen.index }, undefined, target)
      return
    }
  }

  if (text === '/poll') {
    draft.value = ''
    pollOpen.value = true
    void nextTick(() => pollQuestionEl.value?.focus())
    return
  }
  if (text === '/shrug') {
    draft.value = ''
    await props.messages.send({ text: '¯\\_(ツ)_/¯', replyTo: reply }, undefined, target)
    replyingTo.value = null
    return
  }
  if (text === '/tableflip') {
    draft.value = ''
    await props.messages.send({ text: '(╯°□°)╯︵ ┻━┻', replyTo: reply }, undefined, target)
    replyingTo.value = null
    return
  }
  if (text === '/unflip') {
    draft.value = ''
    await props.messages.send({ text: '┬─┬ノ( º _ ºノ)', replyTo: reply }, undefined, target)
    replyingTo.value = null
    return
  }

  if (isGifUrl(text)) {
    const gifFile = await fetchRemoteGif(text)
    if (gifFile) {
      draft.value = ''
      void nextTick(resizeInput)
      await props.messages.send({}, gifFile, target)
      return
    }
  }

  await props.messages.send({ text: raw.replace(/^\n+|\n+$/g, ''), replyTo: reply }, undefined, target)
  replyingTo.value = null
}

async function choose() {
  const f = file.value?.files?.[0]
  if (!f || !file.value) return
  file.value.value = ''
  await sendAttachment(f)
}

function face(index: number) {
  void props.messages.send({ face: index }, undefined, currentDmTarget())
  tray.value = false
}
</script>
<template>
  <div
    class="chat"
    :class="{ 'drag-active': draggingOver }"
    @paste="onPaste"
    @dragover.prevent="draggingOver = true"
    @dragleave.self="draggingOver = false"
    @drop.prevent="onDrop"
  >
    <div v-if="props.messages.connectedPeers().length || log.length" class="chat-top-bar">
      <div class="chat-dm-field" :class="{ open: dmMenuOpen }">
        <span class="chat-dm-label">To:</span>
        <div class="chat-dm-box" @click="dmInputEl?.focus()">
          <span v-if="!activeDmTargets.length && !dmQuery && !dmMenuOpen" class="chat-dm-everyone">
            Everyone
          </span>
          <span v-for="p in activeDmTargets" :key="p.id" class="chat-dm-chip">
            <span class="chat-dm-chip-name">{{ p.name }}</span>
            <button
              type="button"
              class="chat-dm-chip-x"
              :aria-label="'Remove ' + p.name"
              @click.stop="removeDmRecipient(p.id)"
            >
              <Icon :icon="X" />
            </button>
          </span>
          <input
            ref="dmInputEl"
            v-model="dmQuery"
            type="text"
            class="chat-dm-input"
            aria-label="Message recipients"
            autocomplete="off"
            :placeholder="activeDmTargets.length ? 'Add...' : dmMenuOpen ? 'Everyone or name...' : ''"
            @focus="onDmInputFocus"
            @blur="onDmInputBlur"
            @input="
              () => {
                dmMenuOpen = true
                dmMenuIndex = 0
              }
            "
            @keydown="onDmInputKeydown"
          />
          <button
            type="button"
            class="chat-dm-toggle"
            aria-label="Choose recipients"
            aria-haspopup="listbox"
            :aria-expanded="dmMenuOpen"
            @click.stop="toggleDmMenu"
          >
            <Icon :icon="ChevronDown" class="chat-dm-chevron" aria-hidden="true" />
          </button>
        </div>
        <Transition name="menu">
          <div
            v-if="dmMenuOpen && dmSuggestions.length"
            class="chat-dm-menu"
            role="listbox"
            aria-label="Recipients"
          >
            <button
              v-for="(item, idx) in dmSuggestions"
              :key="item.id"
              type="button"
              role="option"
              class="chat-dm-option"
              :class="{ active: idx === dmMenuIndex }"
              :aria-selected="item.isAll ? !activeDmTargets.length : false"
              @mousedown.prevent="addDmRecipient(item.id)"
              @mouseenter="dmMenuIndex = idx"
            >
              <Icon
                :icon="Check"
                class="chat-dm-check"
                :style="{ visibility: item.isAll && !activeDmTargets.length ? 'visible' : 'hidden' }"
              />
              <span class="chat-dm-opt-name">{{ item.label }}</span>
              <span v-if="!item.isAll" class="chat-dm-opt-hint">
                {{ idx === dmMenuIndex && dmQuery.trim() ? 'Tab to add' : 'Direct' }}
              </span>
            </button>
          </div>
        </Transition>
      </div>
      <button
        v-if="log.length"
        type="button"
        class="stage-chip chat-export-btn"
        title="Export chat transcript"
        @click="props.messages.exportTranscript()"
      >
        <Icon :icon="Download" /><span>Export</span>
      </button>
    </div>
    <div class="conversation-wrap">
      <Transition name="chat-fade">
        <div v-if="!log.length" class="chat-empty">
          <!-- Pure inline optical vector emblem matching HomeArt.vue -->
          <svg
            class="chat-empty-art"
            width="220"
            height="176"
            viewBox="0 0 220 176"
            fill="none"
            aria-hidden="true"
          >
            <defs>
              <radialGradient id="chat-art-glow" cx="50%" cy="50%" r="50%">
                <stop
                  offset="0%"
                  stop-color="var(--chat-art-glow)"
                  stop-opacity="var(--chat-art-glow-a)"
                />
                <stop offset="68%" stop-color="var(--chat-art-glow)" stop-opacity="0" />
              </radialGradient>
              <linearGradient
                id="chat-art-tile"
                x1="110"
                y1="59"
                x2="110"
                y2="117"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stop-color="var(--chat-art-tile-top)" />
                <stop offset="100%" stop-color="var(--chat-art-tile-bottom)" />
              </linearGradient>
              <linearGradient
                id="chat-art-rim"
                x1="110"
                y1="59"
                x2="110"
                y2="117"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stop-color="var(--chat-art-rim-top)" />
                <stop offset="100%" stop-color="var(--chat-art-rim-bottom)" />
              </linearGradient>
              <radialGradient id="chat-art-fade" cx="110" cy="88" r="86" gradientUnits="userSpaceOnUse">
                <stop offset="48%" stop-color="#fff" stop-opacity="1" />
                <stop offset="100%" stop-color="#fff" stop-opacity="0" />
              </radialGradient>
              <mask id="chat-art-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="220" height="176">
                <rect x="0" y="0" width="220" height="176" fill="url(#chat-art-fade)" />
              </mask>
            </defs>

            <g mask="url(#chat-art-mask)">
              <ellipse cx="110" cy="88" rx="84" ry="74" fill="url(#chat-art-glow)" />
              <line x1="22" y1="88" x2="198" y2="88" stroke="var(--chat-art-axis)" stroke-width="1" />
              <line x1="110" y1="6" x2="110" y2="170" stroke="var(--chat-art-axis)" stroke-width="1" />
              <circle cx="110" cy="88" r="46" stroke="var(--chat-art-ring-1)" stroke-width="1" />
              <circle cx="110" cy="88" r="62" stroke="var(--chat-art-ring-2)" stroke-width="1" />
              <circle
                cx="110"
                cy="88"
                r="78"
                stroke="var(--chat-art-ring-3)"
                stroke-width="1"
                stroke-dasharray="2 4"
              />
            </g>

            <!-- Quiet orbital markers -->
            <circle cx="52" cy="70" r="2.2" fill="var(--chat-art-dot)" />
            <circle cx="166" cy="106" r="2.2" fill="var(--chat-art-dot)" />
            <circle cx="156" cy="52" r="2" fill="var(--chat-art-accent)" opacity="0.72" />

            <!-- Bounded two-cycle ripple accent -->
            <path
              class="chat-ripple-pulse"
              d="M110 59a29 29 0 1 0 0 58a29 29 0 1 0 0-58Z"
              stroke="var(--chat-art-accent)"
              stroke-width="1.4"
              opacity="0"
            />

            <!-- Centered frosted optical squircle -->
            <rect x="81" y="61" width="58" height="58" rx="16" fill="var(--chat-art-shadow)" />
            <rect
              x="81"
              y="59"
              width="58"
              height="58"
              rx="16"
              fill="url(#chat-art-tile)"
              stroke="url(#chat-art-rim)"
              stroke-width="1"
            />
            <path
              d="M95 60h30"
              stroke="var(--chat-art-specular)"
              stroke-width="1"
              stroke-linecap="round"
            />

            <!-- Precision speech bubble glyph + emerald live dot -->
            <path
              d="M97 86.2a13 10.8 0 1 1 6.2 9.2L96.6 98.4l1.9-5.9A10.4 10.4 0 0 1 97 86.2Z"
              stroke="var(--chat-art-ink)"
              stroke-width="1.8"
              stroke-linejoin="round"
            />
            <path
              d="M104 84.4h12.5M104 89h8"
              stroke="var(--chat-art-ink)"
              stroke-width="1.65"
              stroke-linecap="round"
              opacity="0.82"
            />
            <circle cx="127" cy="71" r="3.5" fill="var(--chat-art-accent)" />
            <circle cx="127" cy="71" r="6" fill="var(--chat-art-accent)" fill-opacity="0.2" />
          </svg>
          <p>Only people in this call receive messages. Chat clears when you leave.</p>
        </div>
      </Transition>
      <div
        ref="scroll"
        class="conversation"
        role="log"
        aria-label="Call messages"
        aria-live="polite"
        @click.self="clearMessageTools"
      >
        <TransitionGroup name="msg">
          <div
            v-for="m in log"
            :key="m.key"
            class="message"
            :class="{
              mine: m.mine,
              'has-poll': !!m.poll,
              'tools-open':
                activeToolMsgId === m.id || reactPickerMsgId === m.id || hoveredToolMsgId === m.id,
              'tools-below':
                (activeToolMsgId === m.id || reactPickerMsgId === m.id || hoveredToolMsgId === m.id) &&
                toolsBelow,
            }"
            @pointerover="onMessagePointerOver(m, $event)"
            @pointerout="onMessagePointerOut(m, $event)"
            @click="onMessageTap(m, $event)"
          >
            <div v-if="!m.deleted" class="chat-msg-tools" role="toolbar" aria-label="Message actions">
              <button
                v-for="face in quickFaces"
                :key="face"
                type="button"
                class="chat-tool-emoji"
                :title="stickers[face]"
                :aria-label="'React ' + stickers[face]"
                @click.stop="pickQuickFace(m.id, face)"
              >
                <svg
                  viewBox="0 0 100 100"
                  class="sticker chat-tool-sticker"
                  :class="'pose-' + (face % 4)"
                  aria-hidden="true"
                >
                  <use :href="'#face-' + face" />
                </svg>
              </button>
              <button
                type="button"
                class="chat-tool-btn"
                title="More reactions"
                aria-label="More reactions"
                :aria-expanded="reactPickerMsgId === m.id"
                @click.stop="toggleReactPicker(m.id)"
              >
                <Icon :icon="Smile" />
              </button>
              <span class="chat-tool-sep" aria-hidden="true" />
              <button
                type="button"
                class="chat-tool-btn"
                title="Reply"
                aria-label="Reply"
                @click.stop="triggerReply(m)"
              >
                <Icon :icon="Reply" />
              </button>
              <button
                v-if="m.mine && m.text"
                type="button"
                class="chat-tool-btn"
                title="Edit"
                aria-label="Edit message"
                @click.stop="triggerEdit(m)"
              >
                <Icon :icon="Pencil" />
              </button>
              <button
                v-if="m.mine"
                type="button"
                class="chat-tool-btn danger"
                title="Delete"
                aria-label="Delete message"
                @click.stop="triggerDelete(m.id)"
              >
                <Icon :icon="Trash2" />
              </button>
            </div>

            <div class="chat-msg-head" :class="{ mine: m.mine }">
              <span v-if="!m.mine || m.dmTo" class="chat-msg-author">
                {{ m.mine ? 'You' : m.name }}
                <span v-if="m.dmTo" class="chat-dm-tag">
                  <Icon :icon="Lock" />{{ m.mine ? `Private to ${m.dmToName || 'peer'}` : 'Private' }}
                </span>
              </span>
              <time
                class="chat-msg-time"
                :datetime="new Date(m.at).toISOString()"
                :title="formatMsgFull(m.at)"
                >{{ formatMsgTime(m.at) }}</time
              >
            </div>
            <div v-if="m.replyTo && !m.deleted" class="chat-reply-quote">
              <strong>{{ m.replyTo.name }}</strong>
              <span>{{ m.replyTo.excerpt }}</span>
            </div>

            <div v-if="m.deleted" class="bubble chat-deleted-bubble">Message deleted</div>

            <template v-else-if="m.text">
              <div class="bubble rich-bubble" dir="auto">
                <template v-for="(block, bi) in parseRichText(m.text)" :key="bi">
                  <div v-if="block.kind === 'code'" class="chat-code-block">
                    <div class="chat-code-head">
                      <span>{{ block.lang || 'code' }}</span>
                      <button
                        type="button"
                        class="chat-code-copy"
                        :aria-label="copiedCode === m.key + ':' + bi ? 'Copied code' : 'Copy code'"
                        @click="copyCodeBlock(m.key + ':' + bi, block.code)"
                      >
                        <Icon :icon="copiedCode === m.key + ':' + bi ? Check : Copy" />
                        <span>{{ copiedCode === m.key + ':' + bi ? 'Copied' : 'Copy' }}</span>
                      </button>
                    </div>
                    <pre><code><span v-for="(tok, ti) in block.tokens" :key="ti" :class="'tok-' + tok.kind">{{ tok.text }}</span></code></pre>
                  </div>
                  <p v-else class="chat-para">
                    <template v-for="(run, ri) in block.runs" :key="ri">
                      <code v-if="run.kind === 'code'" class="chat-inline-code">{{ run.text }}</code>
                      <strong v-else-if="run.kind === 'bold'">{{ run.text }}</strong>
                      <em v-else-if="run.kind === 'italic'">{{ run.text }}</em>
                      <s v-else-if="run.kind === 'strike'">{{ run.text }}</s>
                      <a
                        v-else-if="run.kind === 'link'"
                        class="chat-link"
                        :href="run.href"
                        target="_blank"
                        rel="noopener noreferrer"
                        >{{ run.text }}</a
                      >
                      <template v-else>{{ run.text }}</template>
                    </template>
                  </p>
                </template>
              </div>
              <a
                v-for="linkUrl in extractUrls(m.text)"
                :key="linkUrl"
                class="chat-link-card"
                :href="linkUrl"
                target="_blank"
                rel="noopener noreferrer"
              >
                <img
                  v-if="getPreview(linkUrl).thumbnail && !brokenThumbs[linkUrl]"
                  class="chat-link-thumb"
                  :src="getPreview(linkUrl).thumbnail"
                  :alt="getPreview(linkUrl).title"
                  loading="lazy"
                  @error="brokenThumbs = { ...brokenThumbs, [linkUrl]: true }"
                />
                <div class="chat-link-body">
                  <div class="chat-link-site">
                    <img
                      v-if="getPreview(linkUrl).favicon && !brokenFavicons[linkUrl]"
                      class="chat-link-favicon"
                      :src="getPreview(linkUrl).favicon"
                      alt=""
                      @error="brokenFavicons = { ...brokenFavicons, [linkUrl]: true }"
                    />
                    <span
                      v-else
                      class="chat-link-monogram"
                      :style="{ '--link-accent': getPreview(linkUrl).accent }"
                    >
                      <Icon :icon="Link2" />
                    </span>
                    <span>{{ getPreview(linkUrl).siteName }}</span>
                    <Icon class="chat-link-ext" :icon="ExternalLink" />
                  </div>
                  <strong class="chat-link-title">{{ getPreview(linkUrl).title }}</strong>
                  <small v-if="getPreview(linkUrl).description" class="chat-link-desc">{{
                    getPreview(linkUrl).description
                  }}</small>
                </div>
              </a>
            </template>

            <svg
              v-else-if="m.face !== undefined"
              class="sticker"
              :class="'pose-' + (m.face % 4)"
              viewBox="0 0 100 100"
              role="img"
              :aria-label="stickers[m.face]"
            >
              <use :href="'#face-' + m.face" />
            </svg>

            <div v-else-if="m.poll" class="chat-poll-card" role="group" :aria-label="m.poll.question">
              <div class="chat-poll-head">
                <span class="chat-poll-badge"><Icon :icon="BarChart3" />Poll</span>
                <small>{{ m.poll.multiple ? 'Select multiple' : 'Select one' }}</small>
              </div>
              <strong class="chat-poll-q">{{ m.poll.question }}</strong>
              <div class="chat-poll-options">
                <button
                  v-for="(opt, oi) in m.poll.options"
                  :key="oi"
                  type="button"
                  class="chat-poll-opt"
                  :class="{ chosen: pollVoted(m.poll, oi) }"
                  :aria-pressed="pollVoted(m.poll, oi)"
                  @click="props.messages.votePoll(m.poll.id, oi)"
                >
                  <span
                    class="chat-poll-bar"
                    :style="{ transform: `scaleX(${pollOptionRatio(m.poll, oi)})` }"
                  />
                  <span class="chat-poll-opt-inner">
                    <span class="chat-poll-check" aria-hidden="true">
                      <Icon v-if="pollVoted(m.poll, oi)" :icon="Check" />
                    </span>
                    <span class="chat-poll-opt-label">{{ opt }}</span>
                    <span class="chat-poll-pct">{{
                      pollTotalVotes(m.poll) ? Math.round(pollOptionRatio(m.poll, oi) * 100) + '%' : '0%'
                    }}</span>
                  </span>
                </button>
              </div>
              <div class="chat-poll-foot">
                <span>
                  {{
                    pollVotersCount(m.poll) === 0
                      ? 'No votes yet'
                      : pollVotersCount(m.poll) === 1
                        ? '1 vote'
                        : pollVotersCount(m.poll) + ' votes'
                  }}
                </span>
              </div>
            </div>

            <div
              v-else-if="m.url && m.kind === 'audio'"
              class="chat-voice-card"
              :class="{ sending: m.delivery === 'sending', failed: m.delivery === 'failed' }"
            >
              <audio
                :ref="(el) => bindVoiceAudio(m.id, el)"
                :src="m.url"
                preload="metadata"
                class="sr"
                @loadedmetadata="onVoiceMeta(m, $event)"
                @timeupdate="onVoiceTime(m, $event)"
                @ended="onVoiceEnded(m)"
              ></audio>
              <div class="chat-voice-bubble">
                <button
                  type="button"
                  class="chat-voice-play"
                  :aria-label="playingVoiceId === m.id ? 'Pause voice note' : 'Play voice note'"
                  @click.stop="toggleVoicePlay(m)"
                >
                  <Icon :icon="playingVoiceId === m.id ? Pause : Play" />
                </button>
                <div
                  class="chat-voice-wave"
                  role="slider"
                  tabindex="0"
                  aria-label="Voice note progress"
                  :aria-valuemin="0"
                  :aria-valuemax="100"
                  :aria-valuenow="Math.round((voiceProgress[m.id] || 0) * 100)"
                  @click.stop="seekVoice(m, $event)"
                >
                  <span
                    v-for="(bar, bi) in voiceWavePattern"
                    :key="bi"
                    class="chat-voice-bar"
                    :class="{ played: bi / voiceWavePattern.length < (voiceProgress[m.id] || 0) }"
                    :style="{ height: Math.round(bar * 22) + 'px' }"
                  />
                </div>
                <span class="chat-voice-time">{{ voiceDisplayTime(m) }}</span>
              </div>
              <div v-if="m.delivery === 'sending'" class="chat-voice-progress-track" aria-hidden="true">
                <span
                  class="chat-voice-progress-fill"
                  :style="{ transform: `scaleX(${m.progress ?? 0.25})` }"
                />
              </div>
            </div>

            <div v-else-if="m.url && m.kind === 'video'" class="chat-video-card">
              <video :src="m.url" controls playsinline preload="metadata" />
              <div class="chat-video-foot">
                <span class="chat-video-meta">
                  <Icon :icon="Film" />
                  <span>{{ m.filename || 'Video' }}</span>
                  <small v-if="m.size">{{ formatBytes(m.size) }}</small>
                </span>
                <a
                  class="chat-download-btn"
                  :href="m.url"
                  :download="m.filename || 'video.mp4'"
                  aria-label="Download video"
                >
                  <Icon :icon="Download" />
                </a>
              </div>
            </div>

            <a
              v-else-if="m.url && m.kind === 'file'"
              class="chat-file-card"
              :href="m.url"
              :download="m.filename || 'document'"
            >
              <span
                class="chat-file-badge"
                :style="{ '--badge-tone': fileBadge(m.filename || '', m.mime).tone }"
              >
                <Icon :icon="FileText" />
                <b>{{ fileBadge(m.filename || '', m.mime).label }}</b>
              </span>
              <span class="chat-file-copy">
                <strong>{{ m.filename || 'Document' }}</strong>
                <small>{{ m.size ? formatBytes(m.size) : 'File' }} · Tap to download</small>
              </span>
              <span class="chat-file-dl" aria-hidden="true"><Icon :icon="Download" /></span>
            </a>

            <button
              v-else-if="m.url && (!m.mime || m.mime === 'image/gif')"
              type="button"
              class="gif"
              @click="play(m.key)"
              :aria-label="still === reveal.has(m.key) ? 'Hide GIF' : 'Play GIF'"
            >
              <img v-if="still === reveal.has(m.key)" :src="m.url" alt="Shared GIF" @load="imageReady" />
              <span v-else>Play GIF</span>
            </button>

            <button
              v-else-if="m.url"
              type="button"
              class="gif chat-photo"
              @click="lightbox = m.url"
              aria-label="View shared image"
            >
              <img :src="m.url" alt="Shared image" @load="imageReady" />
            </button>

            <div
              v-if="
                !m.deleted &&
                ((m.reactions && Object.keys(m.reactions).length) ||
                  m.edited ||
                  (m.mine &&
                    (m.readBy?.length ||
                      m.kind === 'audio' ||
                      m.delivery === 'sending' ||
                      m.delivery === 'failed')))
              "
              class="chat-msg-meta"
            >
              <TransitionGroup
                v-if="m.reactions && Object.keys(m.reactions).length"
                name="react-pill"
                tag="div"
                class="chat-msg-reactions"
              >
                <button
                  v-for="(voters, faceKey) in m.reactions"
                  :key="faceKey"
                  type="button"
                  class="chat-react-pill"
                  :class="{ active: voters.includes('me') }"
                  :title="stickers[Number(faceKey)] || 'Reaction'"
                  :aria-label="(stickers[Number(faceKey)] || 'Reaction') + ' ' + voters.length"
                  @click.stop="props.messages.reactMessage(m.id, Number(faceKey))"
                >
                  <svg
                    viewBox="0 0 100 100"
                    class="sticker chat-react-sticker"
                    :class="'pose-' + (Number(faceKey) % 4)"
                    aria-hidden="true"
                  >
                    <use :href="'#face-' + Number(faceKey)" />
                  </svg>
                  <span class="chat-react-count">{{ voters.length }}</span>
                </button>
              </TransitionGroup>
              <small
                v-if="
                  m.edited ||
                  (m.mine &&
                    (m.readBy?.length ||
                      m.kind === 'audio' ||
                      m.delivery === 'sending' ||
                      m.delivery === 'failed'))
                "
                class="chat-msg-status"
                :class="{
                  'is-sending': m.delivery === 'sending',
                  'is-failed': m.delivery === 'failed',
                }"
              >
                <span v-if="m.edited">Edited</span>
                <template v-if="m.mine">
                  <span v-if="m.delivery === 'sending'" class="chat-delivery-pill">
                    <span class="chat-sending-spinner" aria-hidden="true" />Sending…
                  </span>
                  <span v-else-if="m.delivery === 'failed'" class="chat-delivery-pill failed">
                    Not delivered
                  </span>
                  <span v-else-if="m.readBy?.length">
                    {{ m.edited ? ' · ' : '' }}Seen{{
                      m.readBy.length > 1 ? ` (${m.readBy.length})` : ''
                    }}
                  </span>
                  <span v-else-if="m.kind === 'audio'" class="chat-delivery-pill sent">
                    <Icon :icon="Check" />Sent
                  </span>
                </template>
              </small>
            </div>
          </div>
        </TransitionGroup>
      </div>
    </div>

    <div
      v-if="lightbox"
      class="chat-lightbox"
      role="dialog"
      aria-label="Shared image preview"
      @click="lightbox = ''"
    >
      <button
        type="button"
        class="round chat-lightbox-close"
        aria-label="Close image preview"
        @click.stop="lightbox = ''"
      >
        <Icon :icon="X" />
      </button>
      <img :src="lightbox" alt="Shared image preview" @click.stop />
    </div>

    <div class="compose-dock">
      <Transition name="pop">
        <div
          v-if="slash?.mode === 'commands'"
          ref="slashTrayEl"
          class="chat-float-tray slash-menu"
          role="group"
          aria-label="Slash commands"
        >
          <button
            v-for="(cmd, idx) in slash.items"
            :key="cmd.name"
            type="button"
            class="slash-item"
            :class="{ active: idx === slashIndex }"
            @mouseenter="slashIndex = idx"
            @click="runCommand(cmd)"
          >
            <strong>{{ cmd.usage }}</strong>
            <span>{{ cmd.description }}</span>
          </button>
        </div>
      </Transition>

      <Transition name="pop">
        <div
          v-if="slash?.mode === 'gif'"
          ref="slashTrayEl"
          class="chat-float-tray slash-gif-tray"
          role="group"
          aria-label="GIF picker"
        >
          <div class="slash-tray-head">
            <span
              ><Icon :icon="Sparkles" />{{
                slash.query ? `GIFs · “${slash.query}”` : 'Trending GIFs'
              }}</span
            >
            <button type="button" class="slash-upload" @click="file?.click()">Upload file</button>
          </div>
          <div v-if="gifLoading && !gifResults.length" class="slash-gif-grid" aria-busy="true">
            <span v-for="n in 6" :key="n" class="slash-gif-skeleton" aria-hidden="true" />
          </div>
          <div v-else-if="gifError" class="slash-gif-state" role="status">
            <span>{{ gifError }}</span>
            <button type="button" class="slash-gif-retry" @click="loadGifs(slash.query, true)">
              Retry
            </button>
          </div>
          <div v-else-if="!gifResults.length" class="slash-gif-state" role="status">
            <span>No GIFs found for “{{ slash.query }}”.</span>
          </div>
          <template v-else>
            <div class="slash-gif-grid">
              <button
                v-for="(entry, idx) in gifResults"
                :key="entry.id"
                type="button"
                class="slash-gif-card"
                :class="{ active: idx === slashIndex, sending: gifSendingId === entry.id }"
                :aria-label="'Send GIF ' + entry.title"
                :title="entry.title"
                :aria-pressed="idx === slashIndex"
                :disabled="sending || !!gifSendingId"
                @mouseenter="slashIndex = idx"
                @click="sendGif(entry)"
              >
                <img :src="entry.previewUrl" :alt="entry.title" loading="lazy" />
              </button>
            </div>
            <div class="slash-gif-foot">Powered by GIPHY</div>
          </template>
        </div>
      </Transition>

      <Transition name="pop">
        <div
          v-if="slash?.mode === 'sticker'"
          ref="slashTrayEl"
          class="chat-float-tray slash-sticker-tray"
          role="group"
          aria-label="Matching stickers"
        >
          <div class="slash-tray-head">
            <span>Stickers{{ slash.query ? ` · “${slash.query}”` : '' }}</span>
          </div>
          <div class="slash-sticker-grid">
            <button
              v-for="(item, idx) in slashStickers"
              :key="item.label"
              type="button"
              :class="{ active: idx === slashIndex }"
              :aria-label="item.label"
              :title="item.label"
              :disabled="sending"
              @mouseenter="slashIndex = idx"
              @click="
                () => {
                  draft = ''
                  face(item.index)
                }
              "
            >
              <svg
                viewBox="0 0 100 100"
                class="sticker"
                :class="'pose-' + (item.index % 4)"
                aria-hidden="true"
              >
                <use :href="'#face-' + item.index" />
              </svg>
            </button>
          </div>
        </div>
      </Transition>

      <Transition name="pop">
        <div
          class="chat-float-tray sticker-tray"
          v-if="tray"
          role="group"
          aria-label="Animated stickers"
        >
          <button
            v-for="(label, i) in stickers"
            :key="label"
            type="button"
            :aria-label="label"
            :disabled="sending"
            @click="face(i)"
          >
            <svg viewBox="0 0 100 100" class="sticker" :class="'pose-' + (i % 4)" aria-hidden="true">
              <use :href="'#face-' + i" />
            </svg>
          </button>
        </div>
      </Transition>

      <Transition name="pop">
        <form
          v-if="pollOpen"
          class="chat-float-tray poll-composer"
          aria-label="Create poll"
          @submit.prevent="submitPoll"
        >
          <div class="poll-composer-head">
            <span><Icon :icon="BarChart3" />Create poll</span>
            <button
              type="button"
              class="round poll-composer-close"
              aria-label="Close poll composer"
              @click="pollOpen = false"
            >
              <Icon :icon="X" />
            </button>
          </div>
          <input
            ref="pollQuestionEl"
            type="text"
            class="poll-input poll-q-input"
            maxlength="240"
            placeholder="Ask a question..."
            aria-label="Poll question"
            :value="pollQuestion"
            @input="pollQuestion = ($event.target as HTMLInputElement).value"
          />
          <TransitionGroup name="poll-opt" tag="div" class="poll-composer-opts">
            <div v-for="(opt, oi) in pollOptions" :key="opt.id" class="poll-opt-row">
              <input
                type="text"
                class="poll-input"
                maxlength="120"
                :placeholder="'Option ' + (oi + 1)"
                :aria-label="'Poll option ' + (oi + 1)"
                :value="opt.text"
                @input="setPollOption(oi, ($event.target as HTMLInputElement).value)"
              />
              <button
                v-if="pollOptions.length > 2"
                type="button"
                tabindex="-1"
                class="round poll-opt-del"
                :aria-label="'Remove option ' + (oi + 1)"
                @click="removePollOption(oi)"
              >
                <Icon :icon="Trash2" />
              </button>
            </div>
          </TransitionGroup>
          <div class="poll-composer-foot">
            <button
              v-if="pollOptions.length < 6"
              type="button"
              class="poll-add-opt"
              @click="addPollOption"
            >
              <Icon :icon="Plus" /><span>Add option</span>
            </button>
            <button
              type="button"
              class="poll-multi-toggle"
              role="switch"
              :aria-checked="pollMultiple"
              @click="pollMultiple = !pollMultiple"
            >
              <span>Multiple</span>
              <span class="poll-switch-dot" aria-hidden="true" />
            </button>
          </div>
          <button type="submit" class="poll-send-btn" :disabled="sending || !pollValid">
            Send poll
          </button>
        </form>
      </Transition>

      <Transition name="pop">
        <div
          v-if="reactPickerMsgId"
          class="chat-react-picker"
          role="group"
          aria-label="Choose a reaction sticker"
          @click.stop
        >
          <div class="chat-react-picker-head">
            <span>React with a sticker</span>
            <button
              type="button"
              class="round chat-react-picker-close"
              aria-label="Close reaction picker"
              @click="clearMessageTools"
            >
              <Icon :icon="X" />
            </button>
          </div>
          <div class="chat-react-picker-grid">
            <button
              v-for="(label, idx) in stickers"
              :key="label"
              type="button"
              class="chat-tool-emoji"
              :title="label"
              :aria-label="label"
              @click="pickQuickFace(reactPickerMsgId, idx)"
            >
              <svg
                viewBox="0 0 100 100"
                class="sticker chat-picker-sticker"
                :class="'pose-' + (idx % 4)"
                aria-hidden="true"
              >
                <use :href="'#face-' + idx" />
              </svg>
            </button>
          </div>
        </div>
      </Transition>

      <Transition name="pop"
        ><p class="error" role="alert" v-if="error">{{ error }}</p></Transition
      >

      <Transition name="pop">
        <div
          v-if="mentionMatch"
          class="chat-float-tray mention-menu"
          role="listbox"
          aria-label="Mention participant"
        >
          <button
            v-for="(p, idx) in mentionMatch.peers"
            :key="p.id"
            type="button"
            role="option"
            class="slash-item"
            :class="{ active: idx === mentionIndex }"
            :aria-selected="idx === mentionIndex"
            @mouseenter="mentionIndex = idx"
            @mousedown.prevent="insertMention(p.name)"
            @click="insertMention(p.name)"
          >
            <strong>@{{ p.name }}</strong>
            <span>Tab to select</span>
          </button>
        </div>
      </Transition>
      <Transition name="typing-slide">
        <div v-if="typingPeers.length" class="chat-typing-wrap" role="status" aria-live="polite">
          <div class="chat-typing-row">
            <span class="chat-typing-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <span class="chat-typing-text">{{ typingLabel }}</span>
          </div>
        </div>
      </Transition>
      <Transition name="typing-slide">
        <div v-if="replyingTo || editingMsg" class="chat-typing-wrap">
          <div class="chat-context-bar">
            <span>
              {{
                editingMsg
                  ? 'Editing message'
                  : `Replying to ${replyingTo?.name}: ${replyingTo?.excerpt}`
              }}
            </span>
            <button type="button" class="icon-ghost" aria-label="Cancel" @click="cancelContext">
              <Icon :icon="X" />
            </button>
          </div>
        </div>
      </Transition>
      <form class="compose" @submit.prevent="submit">
        <input
          ref="file"
          type="file"
          hidden
          accept="image/gif,image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime,video/ogg,.pdf,.txt,.md,.csv,.json,.xml,.yaml,.yml,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.tar,.gz,.rtf"
          aria-label="Choose GIF"
          @change="choose"
        />
        <div class="compose-pill" :class="{ 'is-recording': recordingVoice }">
          <template v-if="recordingVoice">
            <div class="voice-record-bar" role="status" aria-live="polite">
              <button
                type="button"
                class="round voice-record-cancel"
                aria-label="Cancel voice recording"
                title="Cancel recording"
                @click="cancelVoiceNote"
              >
                <Icon :icon="Trash2" />
              </button>
              <div class="voice-record-live">
                <span class="voice-record-dot" aria-hidden="true" />
                <span class="voice-record-timer">{{ formatDuration(voiceSeconds) }}</span>
                <div class="voice-record-bars" aria-hidden="true">
                  <span
                    v-for="(lvl, bi) in voiceBars"
                    :key="bi"
                    :style="{ height: Math.round(6 + lvl * 18) + 'px' }"
                  />
                </div>
              </div>
              <button
                type="button"
                class="compose-send voice-record-send"
                aria-label="Send voice note"
                title="Send voice note"
                @click="sendVoiceNote"
              >
                <Icon :icon="ArrowUp" />
              </button>
            </div>
          </template>
          <template v-else>
            <Transition
              name="pending-collapse"
              @before-enter="onPendingBeforeEnter"
              @enter="onPendingEnter"
              @after-enter="onPendingAfterEnter"
              @enter-cancelled="onPendingAfterEnter"
              @before-leave="onPendingBeforeLeave"
              @leave="onPendingLeave"
              @after-leave="onPendingAfterLeave"
              @leave-cancelled="onPendingAfterLeave"
            >
              <div v-if="pending" class="chat-pending-collapse">
                <div class="chat-pending" :class="{ 'chat-pending-media': !!pending.previewUrl }">
                  <template v-if="pending.previewUrl">
                    <img :src="pending.previewUrl" :alt="pending.label" @load="onPendingImageLoad" />
                    <button
                      type="button"
                      class="round chat-pending-remove"
                      aria-label="Remove attachment"
                      @mousedown.prevent
                      @click="clearPending(true)"
                    >
                      <Icon :icon="X" />
                    </button>
                  </template>
                  <template v-else>
                    <span
                      class="chat-pending-icon"
                      :style="{ '--badge-tone': fileBadge(pending.file.name, pending.file.type).tone }"
                    >
                      <Icon :icon="pending.kind === 'video' ? Film : FileText" />
                    </span>
                    <div class="chat-pending-copy">
                      <strong>{{ pending.label }}</strong>
                      <small>{{ pending.meta }}</small>
                    </div>
                    <button
                      type="button"
                      class="round chat-pending-remove"
                      aria-label="Remove attachment"
                      @mousedown.prevent
                      @click="clearPending(true)"
                    >
                      <Icon :icon="X" />
                    </button>
                  </template>
                </div>
              </div>
            </Transition>
            <textarea
              ref="inputEl"
              class="compose-input"
              rows="2"
              maxlength="2000"
              aria-label="Message"
              enterkeyhint="send"
              autocomplete="off"
              :placeholder="
                disabled
                  ? 'Chat disabled by host'
                  : activeDmTargets.length
                    ? activeDmTargets.length === 1
                      ? `Private to ${activeDmTargets[0].name}...`
                      : `Private to ${activeDmTargets.length} people...`
                    : 'Message, @mention, or /'
              "
              v-model="draft"
              :disabled="sending || disabled"
              @input="onDraftInput"
              @keydown="onInputKeydown"
              @paste="onPaste"
            />
            <div class="compose-bar">
              <div class="compose-actions">
                <button
                  ref="stickerBtnEl"
                  type="button"
                  class="round compose-action"
                  :aria-pressed="tray"
                  aria-label="Stickers"
                  title="Animated stickers"
                  @click="toggleTray"
                >
                  <Icon :icon="Smile" />
                </button>
                <button
                  type="button"
                  class="round compose-action"
                  aria-label="Attach file, image, or video"
                  title="Attach image, video, or document"
                  :disabled="sending"
                  @click="file?.click()"
                >
                  <Icon :icon="Paperclip" />
                </button>
                <button
                  ref="pollBtnEl"
                  type="button"
                  class="round compose-action"
                  :aria-pressed="pollOpen"
                  aria-label="Create poll"
                  title="Create poll (/poll)"
                  :disabled="sending"
                  @click="togglePoll"
                >
                  <Icon :icon="BarChart3" />
                </button>
                <button
                  type="button"
                  class="round compose-action"
                  aria-label="Record voice note"
                  title="Record voice note"
                  :disabled="sending || disabled"
                  @click="startVoiceNote"
                >
                  <Icon :icon="Mic" />
                </button>
              </div>
              <button
                class="compose-send"
                type="submit"
                :disabled="sending || disabled || (!draft.trim() && !pending)"
                aria-label="Send message"
              >
                <Icon :icon="ArrowUp" />
              </button>
            </div>
          </template>
        </div>
      </form>
      <small class="chat-footnote">{{
        sending ? 'Sending to the call' : 'Shift+Enter for new line · /gif · /poll · Session only'
      }}</small>
    </div>
  </div>
</template>
