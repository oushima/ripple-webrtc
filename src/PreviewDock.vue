<script setup lang="ts" vapor>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ArrowUpRight,
  Check,
  ChevronUp,
  CircleHelp,
  Clipboard,
  Copy,
  Download,
  EllipsisVertical,
  Grid3x3,
  Grip,
  Link2,
  LockKeyhole,
  Mic,
  Phone,
  Radar,
  Settings,
  Share,
  Share2,
  Sparkles,
  SwitchCamera,
  Video,
  Volume2,
  X,
} from 'lucide'
import type { useDevices } from './devices'
import type { Nearby, Neighbour } from './nearby'
import { clampCodeOrLink, normalizeNumber } from './dial'
import { t } from './i18n'
import { reducedMotion } from './motion'
import Icon from './Icon.vue'
import MicIcon from './MicIcon.vue'
import CamIcon from './CamIcon.vue'
import DeviceBar from './DeviceBar.vue'
import NearbyPanel from './NearbyPanel.vue'
import EffectsTray from './EffectsTray.vue'

type Tray = 'audio' | 'video' | 'effects' | 'share' | 'nearby' | 'signal' | 'more' | ''

const props = defineProps<{
  sheetOpen?: boolean
  devices: ReturnType<typeof useDevices>
  nearby: Nearby
  shade: number
  audio: boolean
  video: boolean
  mirrorForOthers: boolean
  backdrop?: string
  hasPhoto?: boolean
  backgroundResult?: File
  cameraLocked?: boolean
  canFlip?: boolean
  flipLabel?: string
  switching?: boolean
  effectsActive?: boolean
  signal: boolean
  lineReady: boolean
  address: string
  copied?: boolean
  shareLink: string
  linkCopied?: boolean
  canShare?: boolean
  inviteError?: string
  inviteBusy?: boolean
  code: string
  name: string
  cameraAccess: string
  micAccess: string
  cameraTone: 'good' | 'bad' | 'neutral'
  micTone: 'good' | 'bad' | 'neutral'
  needsRingTap?: boolean
  showInstall?: boolean
  deviceStatus?: { audio: string; video: string; text: string }
}>()

const emit = defineEmits<{
  audio: []
  video: []
  flip: []
  'update:mirrorForOthers': [value: boolean]
  choosePhoto: [file: File]
  editPhoto: []
  removePhoto: []
  speaker: [value: string]
  test: []
  settings: [tab?: string]
  digits: [value: string]
  dial: [code: string]
  copy: []
  prepareShare: []
  copyLink: []
  nativeShare: []
  enterLink: []
  submitInvite: [text: string]
  clearInviteError: []
  useDial: []
  createInvite: []
  enableSignal: []
  near: [person: Neighbour]
  access: []
  checkRing: []
  install: []
}>()

const tray = ref<Tray>('')
const renderedTray = ref<Tray>('')
const trayHeight = ref('0px')
const trayWrap = ref<HTMLElement>()
const trayContent = ref<HTMLElement>()
const root = ref<HTMLElement>()
const controlsRow = ref<HTMLElement>()
const mediaGroup = ref<HTMLElement>()
const midSepEl = ref<HTMLElement>()
const shareBtn = ref<HTMLButtonElement>()
const nearbyBtn = ref<HTMLButtonElement>()
const moreBtn = ref<HTMLButtonElement>()
const effectsInMore = ref(false)
const audioBtn = ref<HTMLButtonElement>()
const videoBtn = ref<HTMLButtonElement>()
const statusPillEl = ref<HTMLElement>()
const statusStyle = ref<Record<string, string>>({})
const lastPressed = ref<'audio' | 'video' | null>(null)
const copyCodeEl = ref<HTMLElement>()
const copyDoneEl = ref<HTMLElement>()
const connectGroup = ref<HTMLElement>()
const callEntryEl = ref<HTMLElement>()
const callShortcutsEl = ref<HTMLElement>()
const copyTrackWidth = ref('')
const copyTrackReady = ref(false)
const connectLockWidth = ref('')
const query = ref(props.code)
const shownConnectError = ref('')
let unmountTimer = 0
let unlockConnectTimer = 0
let connectErrorTimer = 0
let frameId = 0
let copyFrameId = 0
let morphPending = false
let returnTray: Tray = ''
let resizeObserver: ResizeObserver | undefined
let copyResizeObserver: ResizeObserver | undefined
let dockResizeObserver: ResizeObserver | undefined

function setMediaBtn(kind: 'audio' | 'video', el: unknown) {
  const button = el instanceof HTMLButtonElement ? el : undefined
  if (kind === 'audio') audioBtn.value = button
  else videoBtn.value = button
}

function pressMedia(kind: 'audio' | 'video') {
  lastPressed.value = kind
  if (kind === 'audio') emit('audio')
  else emit('video')
}

const statusBadge = computed(() => {
  const s = props.deviceStatus
  if (!s || !s.text) return null
  if (s.video && !s.audio) return { kind: 'video' as const, text: s.video }
  if (s.audio && !s.video) return { kind: 'audio' as const, text: s.audio }
  if (s.video.startsWith('Starting')) return { kind: 'video' as const, text: s.video }
  if (s.audio.startsWith('Starting')) return { kind: 'audio' as const, text: s.audio }
  if (lastPressed.value === 'audio' && s.audio) return { kind: 'audio' as const, text: s.audio }
  if (lastPressed.value === 'video' && s.video) return { kind: 'video' as const, text: s.video }
  return { kind: 'media' as const, text: s.text }
})

function positionStatusPill() {
  const badge = statusBadge.value
  const dockEl = root.value
  if (!badge || !dockEl) return
  const target =
    badge.kind === 'audio' ? audioBtn.value : badge.kind === 'video' ? videoBtn.value : mediaGroup.value
  if (!target) return
  const dockRect = dockEl.getBoundingClientRect()
  const btnRect = target.getBoundingClientRect()
  const pillW = statusPillEl.value?.offsetWidth || 0
  const rawX = btnRect.left + btnRect.width / 2 - dockRect.left
  const minX = pillW ? pillW / 2 + 6 : 0
  const maxX = pillW ? Math.max(minX, dockRect.width - pillW / 2 - 6) : dockRect.width
  const x = Math.round(Math.min(maxX, Math.max(minX, rawX)))
  const isTopRow = !tray.value && btnRect.top - dockRect.top < 16
  const y = Math.round(isTopRow ? dockRect.height + 10 : dockRect.bottom - btnRect.top + 10)
  statusStyle.value = { left: `${x}px`, bottom: `${y}px` }
}

function syncBrandOcclusion() {
  const dockEl = root.value
  const shell = dockEl?.closest('.shell')
  if (!dockEl || !shell) return
  if (!tray.value || window.innerWidth > 800) {
    shell.classList.remove('brand-occluded')
    return
  }
  if (tray.value === 'effects') {
    shell.classList.add('brand-occluded')
    return
  }
  const brand = shell.querySelector<HTMLElement>('.home-brand')
  if (!brand || getComputedStyle(brand).display === 'none') {
    shell.classList.remove('brand-occluded')
    return
  }
  const dockRect = dockEl.getBoundingClientRect()
  const brandRect = brand.getBoundingClientRect()
  const currentTrayH = trayWrap.value ? trayWrap.value.getBoundingClientRect().height : 0
  const targetTrayH = trayContent.value ? trayContent.value.getBoundingClientRect().height : 0
  const extraH = Math.max(0, targetTrayH - currentTrayH)
  const projectedTop = dockRect.top - extraH
  shell.classList.toggle('brand-occluded', projectedTop <= brandRect.bottom + 14)
}

function measureTray() {
  if (!tray.value || !trayContent.value || morphPending) return
  const h = Math.ceil(trayContent.value.getBoundingClientRect().height)
  if (h > 0) trayHeight.value = `${h}px`
  syncBrandOcclusion()
}

function measureCopyTrack() {
  const active = props.copied ? copyDoneEl.value : copyCodeEl.value
  if (!active) return
  // offsetWidth is unaffected by CSS transform scale() on entering/leaving states.
  const w = Math.ceil(active.offsetWidth)
  if (w <= 0) return
  copyTrackWidth.value = `${w}px`
  if (!copyTrackReady.value) {
    cancelAnimationFrame(copyFrameId)
    copyFrameId = requestAnimationFrame(() => {
      copyTrackReady.value = true
    })
  }
}

function clearConnectLock() {
  clearTimeout(unlockConnectTimer)
  unlockConnectTimer = 0
  connectLockWidth.value = ''
}

function lockConnectWidth() {
  clearTimeout(unlockConnectTimer)
  unlockConnectTimer = 0
  if (connectLockWidth.value) return
  const group = connectGroup.value
  const entry = callEntryEl.value
  const shortcuts = callShortcutsEl.value
  if (!group || !entry || !shortcuts) return
  if (getComputedStyle(group).display === 'contents') return
  const groupRect = group.getBoundingClientRect()
  const entryRect = entry.getBoundingClientRect()
  const shortcutsRect = shortcuts.getBoundingClientRect()
  // Only lock when the input bar and shortcuts share a single horizontal row.
  if (groupRect.width <= 0 || Math.abs(entryRect.top - shortcutsRect.top) >= 8) return
  connectLockWidth.value = `${groupRect.width}px`
}

function scheduleConnectUnlock() {
  clearTimeout(unlockConnectTimer)
  if (!connectLockWidth.value) return
  if (reducedMotion.matches) {
    void nextTick(() => {
      if (!props.copied) clearConnectLock()
    })
    return
  }
  unlockConnectTimer = window.setTimeout(() => {
    if (!props.copied) clearConnectLock()
  }, 320)
}

function onCopyTrackTransitionEnd(e: TransitionEvent) {
  if (e.target !== e.currentTarget || e.propertyName !== 'width') return
  if (!props.copied) clearConnectLock()
}

function updateEffectsOverflow() {
  const row = controlsRow.value
  const media = mediaGroup.value
  const more = moreBtn.value
  if (!row || !media || !more || getComputedStyle(more).display === 'none') {
    effectsInMore.value = false
    return
  }

  const midSep = midSepEl.value
  const isMobileStacked = !!midSep && getComputedStyle(midSep).display !== 'none'
  const rowStyle = getComputedStyle(row)
  const colGap = parseFloat(rowStyle.columnGap) || 0
  const mediaStyle = getComputedStyle(media)
  const mediaGap = parseFloat(mediaStyle.columnGap || mediaStyle.gap) || 0
  const shareW = shareBtn.value?.getBoundingClientRect().width || 0
  const effectsW = shareW || 38

  let fixedMediaW = 0
  let fixedMediaCount = 0
  for (const child of Array.from(media.children)) {
    if (child.classList.contains('dock-effects')) continue
    const w = child.getBoundingClientRect().width
    if (w > 0) {
      fixedMediaW += w
      fixedMediaCount += 1
    }
  }
  const mediaWithEffectsW = fixedMediaW + effectsW + fixedMediaCount * mediaGap

  if (isMobileStacked) {
    const available = row.clientWidth
    if (available <= 0) return
    const sepW = midSep.getBoundingClientRect().width || 1
    const nearbyW = nearbyBtn.value?.getBoundingClientRect().width || 0
    const moreW = more.getBoundingClientRect().width || 0
    // Row 2 has 5 flex items (media, midSep, share, nearby, more) -> 4 column gaps + breathing room
    const needed = mediaWithEffectsW + sepW + shareW + nearbyW + moreW + 4 * colGap + 8
    effectsInMore.value = needed > available
    return
  }

  // Short landscape single-row layout: hide effects if the dock would exceed available slot width.
  const dockEl = root.value
  const slotWidth = dockEl?.parentElement?.clientWidth || window.innerWidth
  const dockStyle = dockEl ? getComputedStyle(dockEl) : null
  const dockPadX = dockStyle
    ? (parseFloat(dockStyle.paddingLeft) || 0) + (parseFloat(dockStyle.paddingRight) || 0)
    : 0
  const available = slotWidth - dockPadX
  if (available <= 0) return
  const extraIfHidden = effectsInMore.value ? effectsW + mediaGap : 0
  effectsInMore.value = row.scrollWidth + extraIfHidden > available
}

function onWindowResize() {
  clearConnectLock()
  positionStatusPill()
  updateEffectsOverflow()
  syncBrandOcclusion()
}

watch(tray, async (next, prev) => {
  clearTimeout(unmountTimer)
  cancelAnimationFrame(frameId)
  if (prev === 'nearby' && next !== 'nearby') props.nearby.stop()
  if (next === 'share' && props.signal) emit('prepareShare')
  if (next) {
    // Hold starting pixel height across the DOM swap so CSS transitions smoothly on the next frame.
    morphPending = true
    if (next === 'effects') syncBrandOcclusion()
    const startH = prev && trayWrap.value ? Math.ceil(trayWrap.value.getBoundingClientRect().height) : 0
    trayHeight.value = `${startH}px`
    renderedTray.value = next
    await nextTick()
    void trayWrap.value?.offsetHeight
    frameId = requestAnimationFrame(() => {
      morphPending = false
      if (tray.value === next) measureTray()
    })
  } else {
    morphPending = false
    if (trayWrap.value) {
      trayHeight.value = `${Math.ceil(trayWrap.value.getBoundingClientRect().height)}px`
      // Force layout commit so collapsing to 0px animates smoothly from the current height.
      void trayWrap.value.offsetHeight
    }
    trayHeight.value = '0px'
    syncBrandOcclusion()
    unmountTimer = window.setTimeout(() => {
      if (!tray.value) renderedTray.value = ''
    }, 280)
  }
})

watch(
  () => props.sheetOpen,
  (open, wasOpen) => {
    if (wasOpen && !open && returnTray) {
      const target = returnTray
      returnTray = ''
      tray.value = target
    }
  },
)

watch(
  [() => props.inviteError, tray],
  ([err, currentTray]) => {
    clearTimeout(connectErrorTimer)
    if (err && !currentTray) {
      shownConnectError.value = err
    } else if (shownConnectError.value) {
      connectErrorTimer = window.setTimeout(() => {
        if (!props.inviteError || tray.value) shownConnectError.value = ''
      }, 260)
    }
  },
  { immediate: true },
)

function isValidInviteUrl(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  try {
    const url = new URL(trimmed)
    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.hostname &&
      (url.hostname.includes('.') || url.hostname === 'localhost' || url.hostname.startsWith('['))
    ) {
      return true
    }
  } catch {
    /* Not a full URL; check Ripple invite fragment/token formats below. */
  }
  const raw = trimmed
    .split('#')
    .pop()!
    .replace(/^ripple=/, '')
  if (/^[a-zA-Z0-9_-]{21}[AQgw]$/.test(raw)) return true
  if (/^H4sI[a-zA-Z0-9_-]{20,}$/.test(raw)) return true
  return false
}

const dialDigits = computed(() => {
  const trimmed = query.value.trim()
  if (!trimmed || /[#:/?.a-z_]/i.test(trimmed)) return ''
  return normalizeNumber(trimmed)
})

const looksLikeLink = computed(() => {
  const trimmed = query.value.trim()
  return !!trimmed && !dialDigits.value && isValidInviteUrl(trimmed)
})

const effectiveIsLink = computed(() => looksLikeLink.value)

const canSubmitConnect = computed(() => {
  if (!query.value.trim()) return false
  if (looksLikeLink.value) return !props.inviteBusy
  if (dialDigits.value) return props.signal ? props.lineReady : true
  return false
})

const connectTitle = computed(() => (effectiveIsLink.value ? 'Join call' : 'Dial'))

watch(
  () => props.code,
  (value) => {
    if (!looksLikeLink.value && value !== query.value) query.value = value
  },
)

watch(
  () => props.signal,
  async (signal) => {
    if (!signal) {
      clearConnectLock()
      props.nearby.stop()
    } else {
      if (tray.value === 'signal') tray.value = ''
      else if (tray.value === 'share') emit('prepareShare')
    }
    if (tray.value) {
      await nextTick()
      measureTray()
    }
  },
)

function toggle(t: Tray) {
  returnTray = ''
  tray.value = tray.value === t ? '' : t
}

function closeTray() {
  tray.value = ''
}

function outside(e: Event) {
  if (props.sheetOpen) return
  if (e.target instanceof Node && !root.value?.contains(e.target)) {
    returnTray = ''
    tray.value = ''
  }
}

function onEscape(e: KeyboardEvent) {
  if (props.sheetOpen) return
  if (e.key === 'Escape' && tray.value) {
    returnTray = ''
    tray.value = ''
  }
}

watch(
  [copyCodeEl, copyDoneEl],
  async ([codeEl, doneEl]) => {
    copyResizeObserver?.disconnect()
    if (!codeEl || !doneEl) {
      copyTrackReady.value = false
      copyTrackWidth.value = ''
      return
    }
    await nextTick()
    measureCopyTrack()
    if (typeof ResizeObserver !== 'undefined') {
      copyResizeObserver = new ResizeObserver(() => measureCopyTrack())
      copyResizeObserver.observe(codeEl)
      copyResizeObserver.observe(doneEl)
    }
  },
  { flush: 'post' },
)

watch(
  () => props.copied,
  (copied) => {
    if (copied) {
      lockConnectWidth()
      measureCopyTrack()
    } else {
      measureCopyTrack()
      scheduleConnectUnlock()
    }
  },
)

watch(
  () => props.address,
  async () => {
    await nextTick()
    measureCopyTrack()
  },
  { flush: 'post' },
)

watch(
  [statusBadge, tray],
  async () => {
    await nextTick()
    positionStatusPill()
  },
  { flush: 'post', immediate: true },
)

watch(
  [() => props.canFlip, () => props.video, () => props.signal, () => props.address],
  async () => {
    await nextTick()
    updateEffectsOverflow()
  },
  { flush: 'post' },
)

onMounted(() => {
  document.addEventListener('pointerdown', outside)
  document.addEventListener('keydown', onEscape)
  window.addEventListener('resize', onWindowResize)
  updateEffectsOverflow()
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => measureTray())
    if (trayContent.value) resizeObserver.observe(trayContent.value)
    dockResizeObserver = new ResizeObserver(() => {
      positionStatusPill()
      updateEffectsOverflow()
      syncBrandOcclusion()
    })
    if (root.value) dockResizeObserver.observe(root.value)
  }
  if (typeof document !== 'undefined' && 'fonts' in document) {
    void document.fonts.ready.then(() => {
      measureCopyTrack()
      positionStatusPill()
      updateEffectsOverflow()
    })
  }
})

onBeforeUnmount(() => {
  root.value?.closest('.shell')?.classList.remove('brand-occluded')
  clearTimeout(unmountTimer)
  clearTimeout(unlockConnectTimer)
  clearTimeout(connectErrorTimer)
  cancelAnimationFrame(frameId)
  cancelAnimationFrame(copyFrameId)
  resizeObserver?.disconnect()
  copyResizeObserver?.disconnect()
  dockResizeObserver?.disconnect()
  window.removeEventListener('resize', onWindowResize)
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('keydown', onEscape)
})

function updateQuery(event: Event) {
  const field = event.target as HTMLInputElement
  const next = clampCodeOrLink(field.value)
  if (next !== field.value) field.value = next
  query.value = next
  if (props.inviteError) emit('clearInviteError')
  emit('digits', dialDigits.value)
}

function submitConnect() {
  const q = query.value.trim()
  if (!q) return
  if (dialDigits.value) {
    if (!props.signal) {
      tray.value = 'signal'
      return
    }
    if (!props.lineReady) return
    returnTray = ''
    closeTray()
    emit('dial', dialDigits.value)
    return
  }
  if (looksLikeLink.value && !props.inviteBusy) {
    returnTray = ''
    closeTray()
    emit('submitInvite', q)
  }
}

function focusDial(e: PointerEvent) {
  const form = e.currentTarget as HTMLFormElement
  if ((e.target as Element).closest('button, input')) return
  e.preventDefault()
  form.querySelector('input')?.focus()
}

function openDeviceSettings() {
  const tab = tray.value === 'video' ? 'Video' : 'Audio'
  openSheetFromTray(() => emit('settings', tab))
}

function openSheetFromTray(fn: () => void) {
  returnTray = tray.value
  closeTray()
  fn()
}

function runAction(fn: () => void) {
  returnTray = ''
  closeTray()
  fn()
}
</script>

<template>
  <div class="preview-dock-slot">
    <div
      ref="root"
      class="call-dock preview-dock"
      :class="{ morphed: !!tray }"
      :data-tray="tray || undefined"
    >
      <Transition name="pop" mode="out-in">
        <div
          v-if="statusBadge"
          ref="statusPillEl"
          :key="statusBadge.text"
          class="dock-status status"
          role="status"
          :style="statusStyle"
        >
          {{ statusBadge.text }}
        </div>
      </Transition>
      <div
        ref="trayWrap"
        class="dock-tray-collapse"
        :class="{ open: !!tray }"
        :style="{ height: trayHeight }"
        :aria-hidden="!tray"
        :inert="!tray"
      >
        <div
          ref="trayContent"
          class="dock-tray"
          :class="{
            'nearby-tray': renderedTray === 'nearby',
            'more-tray': renderedTray === 'more',
            'effects-tray': renderedTray === 'effects',
            'share-tray': renderedTray === 'share',
            'signal-tray': renderedTray === 'signal',
          }"
        >
          <template v-if="renderedTray">
            <DeviceBar
              v-if="renderedTray === 'audio' || renderedTray === 'video'"
              :key="renderedTray"
              :view="renderedTray"
              :devices="devices"
              inline
              :camera-on="video"
              @test="$emit('test')"
              @background="tray = 'effects'"
              @speaker="$emit('speaker', $event)"
              @settings="openDeviceSettings"
            />
            <EffectsTray
              v-else-if="renderedTray === 'effects'"
              key="effects"
              :devices="devices"
              :shade="shade"
              :video-live="video"
              :mirror-for-others="mirrorForOthers"
              :backdrop="backdrop"
              :has-photo="hasPhoto"
              :background-result="backgroundResult"
              @update:mirror-for-others="$emit('update:mirrorForOthers', $event)"
              @choose-photo="$emit('choosePhoto', $event)"
              @edit-photo="runAction(() => $emit('editPhoto'))"
              @remove-photo="$emit('removePhoto')"
              @close="closeTray"
            />
            <div v-else-if="renderedTray === 'share'" key="share" class="dock-inline-sheet">
              <template v-if="signal">
                <div class="dock-tray-head">
                  <div class="dock-tray-title">
                    <Icon :icon="Share2" />
                    <strong>Share link</strong>
                    <span :class="{ positive: linkCopied }">{{
                      linkCopied
                        ? 'Link copied. Paste it in a message.'
                        : 'Anyone with this link can join.'
                    }}</span>
                  </div>
                  <button
                    type="button"
                    class="dock-tray-close"
                    aria-label="Close share link"
                    @click="closeTray"
                  >
                    <Icon :icon="X" />
                  </button>
                </div>
                <div class="dock-inline-bar">
                  <input
                    type="text"
                    class="dock-inline-input"
                    aria-label="Share code"
                    readonly
                    :value="shareLink"
                    @focus="($event.target as HTMLInputElement).select()"
                  />
                  <button
                    type="button"
                    class="dock-action-pill copy-link-pill"
                    :class="{ copied: linkCopied }"
                    aria-label="Copy link"
                    @click="$emit('copyLink')"
                  >
                    <span class="copy-swap">
                      <span class="copy-swap-item copy-swap-idle" :aria-hidden="linkCopied">
                        <Icon :icon="Clipboard" /><span>Copy</span>
                      </span>
                      <span class="copy-swap-item copy-swap-done" :aria-hidden="!linkCopied">
                        <Icon :icon="Check" /><span>Copied</span>
                      </span>
                    </span>
                  </button>
                  <button
                    v-if="canShare"
                    type="button"
                    class="dock-action-pill"
                    @click="$emit('nativeShare')"
                  >
                    <Icon :icon="Share" /><span>Share</span>
                  </button>
                  <button
                    type="button"
                    class="dock-action-pill primary"
                    @click="runAction(() => $emit('enterLink'))"
                  >
                    <Icon :icon="Video" /><span>Enter</span>
                  </button>
                </div>
              </template>
              <template v-else>
                <div class="dock-tray-head">
                  <div class="dock-tray-title">
                    <Icon :icon="Share2" />
                    <strong>Direct invite</strong>
                    <span>Create a direct peer-to-peer invite or enable signaling for short links.</span>
                  </div>
                  <button
                    type="button"
                    class="dock-tray-close"
                    aria-label="Close share link"
                    @click="closeTray"
                  >
                    <Icon :icon="X" />
                  </button>
                </div>
                <div class="dock-inline-bar dock-inline-actions">
                  <button
                    type="button"
                    class="dock-action-pill primary"
                    @click="runAction(() => $emit('createInvite'))"
                  >
                    <Icon :icon="Video" /><span>Create invite</span>
                  </button>
                  <button type="button" class="dock-action-pill" @click="$emit('enableSignal')">
                    <Icon :icon="Grid3x3" /><span>Enable signaling</span>
                  </button>
                </div>
              </template>
            </div>
            <div v-else-if="renderedTray === 'signal'" key="signal" class="dock-inline-sheet">
              <div class="dock-tray-head">
                <div class="dock-tray-title">
                  <Icon :icon="Grid3x3" />
                  <strong>Dial codes &amp; signaling</strong>
                  <span>Turn on signaling to get your 6-digit Ripple code and dial others.</span>
                </div>
                <button
                  type="button"
                  class="dock-tray-close"
                  aria-label="Close dial code options"
                  @click="closeTray"
                >
                  <Icon :icon="X" />
                </button>
              </div>
              <div class="dock-inline-bar dock-inline-actions">
                <button type="button" class="dock-action-pill primary" @click="$emit('enableSignal')">
                  <Icon :icon="Phone" /><span>Enable signaling</span>
                </button>
                <button
                  type="button"
                  class="dock-action-pill"
                  @click="runAction(() => $emit('createInvite'))"
                >
                  <Icon :icon="Video" /><span>Create direct invite</span>
                </button>
              </div>
            </div>
            <NearbyPanel
              v-else-if="renderedTray === 'nearby' && signal"
              key="nearby"
              :nearby="nearby"
              :name="name"
              :ready="lineReady"
              @close="closeTray"
              @dial="$emit('near', $event)"
            />
            <div v-else-if="renderedTray === 'nearby'" key="nearby-off" class="dock-inline-sheet">
              <div class="dock-tray-head">
                <div class="dock-tray-title">
                  <Icon :icon="Radar" />
                  <strong>Nearby</strong>
                  <span>Turn on signaling to discover and call people on the same network.</span>
                </div>
                <button
                  type="button"
                  class="dock-tray-close"
                  aria-label="Close nearby"
                  @click="closeTray"
                >
                  <Icon :icon="X" />
                </button>
              </div>
              <div class="dock-inline-bar dock-inline-actions">
                <button type="button" class="dock-action-pill primary" @click="$emit('enableSignal')">
                  <Icon :icon="Radar" /><span>Enable signaling</span>
                </button>
              </div>
            </div>
            <div v-else-if="renderedTray === 'more'" key="more" class="dock-more-menu">
              <button
                type="button"
                class="preflight-row"
                @click="openSheetFromTray(() => $emit('access'))"
              >
                <span class="preflight-statuses">
                  <span class="status-dot" :class="cameraTone"><i></i>Camera</span>
                  <span class="status-dot" :class="micTone"><i></i>Microphone</span>
                </span>
                <span class="status-enc"><Icon :icon="LockKeyhole" />End-to-end encrypted</span>
              </button>
              <div class="dock-more-grid">
                <button
                  v-if="signal && needsRingTap"
                  type="button"
                  data-check-ring
                  :disabled="!lineReady"
                  @click="runAction(() => $emit('checkRing'))"
                >
                  <Icon :icon="Volume2" /><span>Enable ringtone</span>
                </button>
                <button type="button" class="dock-more-mobile" @click="tray = 'audio'">
                  <Icon :icon="Mic" /><span>Audio options</span>
                </button>
                <button type="button" class="dock-more-mobile" @click="tray = 'video'">
                  <Icon :icon="Video" /><span>Video options</span>
                </button>
                <button type="button" :aria-pressed="effectsActive" @click="tray = 'effects'">
                  <Icon :icon="Sparkles" /><span>Backgrounds & effects</span>
                </button>
                <button type="button" @click="openSheetFromTray(() => $emit('access'))">
                  <Icon :icon="CircleHelp" /><span>Help & permissions</span>
                </button>
                <button
                  v-if="showInstall"
                  type="button"
                  class="dock-more-mobile"
                  @click="openSheetFromTray(() => $emit('install'))"
                >
                  <Icon :icon="Download" /><span>{{ t.installApp }}</span>
                </button>
                <button type="button" @click="openSheetFromTray(() => $emit('settings'))">
                  <Icon :icon="Settings" /><span>Settings</span>
                </button>
              </div>
            </div>
          </template>
        </div>
      </div>

      <div ref="controlsRow" class="dock-row controls">
        <div ref="mediaGroup" class="dock-group dock-media">
          <div
            class="split-control"
            v-for="k in ['audio', 'video'] as const"
            :key="k"
            :class="{ stopped: k === 'audio' ? !audio : !video }"
          >
            <button
              type="button"
              :aria-expanded="tray === k"
              :aria-label="k === 'audio' ? 'Audio options' : 'Video options'"
              :title="k === 'audio' ? 'Audio options' : 'Video options'"
              @click="toggle(k)"
            >
              <Icon :icon="ChevronUp" />
            </button>
            <button
              :ref="(el) => setMediaBtn(k, el)"
              type="button"
              :disabled="k === 'video' && cameraLocked"
              :aria-label="
                k === 'audio' ? (audio ? 'Mute' : 'Unmute') : video ? 'Stop video' : 'Start video'
              "
              :title="k === 'audio' ? (audio ? 'Mute' : 'Unmute') : video ? 'Stop video' : 'Start video'"
              @click="pressMedia(k)"
            >
              <MicIcon v-if="k === 'audio'" :muted="!audio" /><CamIcon v-else :off="!video" />
            </button>
          </div>

          <button
            v-if="canFlip && video"
            type="button"
            class="flip-button"
            :aria-label="'Switch camera to ' + (flipLabel || 'other camera')"
            :title="'Switch camera to ' + (flipLabel || 'other camera')"
            :disabled="switching"
            @click="$emit('flip')"
          >
            <Icon :icon="SwitchCamera" />
          </button>

          <button
            v-if="!effectsInMore"
            type="button"
            class="dock-effects"
            :aria-pressed="effectsActive"
            :aria-expanded="tray === 'effects'"
            aria-label="Background"
            title="Backgrounds and effects"
            @click="toggle('effects')"
          >
            <Icon :icon="Sparkles" />
          </button>
        </div>

        <span class="dock-sep" aria-hidden="true"></span>
        <span ref="midSepEl" class="dock-mid-sep" aria-hidden="true"></span>

        <div
          ref="connectGroup"
          class="dock-group dock-connect"
          :style="
            connectLockWidth ? { width: connectLockWidth, flex: `0 0 ${connectLockWidth}` } : undefined
          "
        >
          <div ref="callEntryEl" class="call-entry">
            <form
              class="contact-dial"
              :class="{ number: canSubmitConnect }"
              @submit.prevent="submitConnect"
              @pointerdown="focusDial"
            >
              <Icon :icon="looksLikeLink ? Link2 : Grip" />
              <input
                type="text"
                :value="query"
                @input="updateQuery"
                aria-label="Six-digit code or invite link"
                placeholder="Code or invite link"
                autocomplete="off"
                spellcheck="false"
                maxlength="8192"
              />
              <button
                type="submit"
                class="dock-dial"
                :disabled="!canSubmitConnect"
                :aria-label="effectiveIsLink ? 'Join call' : 'Dial'"
                :title="connectTitle"
              >
                <Icon :icon="effectiveIsLink ? ArrowUpRight : Phone" /><span>{{
                  effectiveIsLink ? 'Join' : 'Dial'
                }}</span>
              </button>
            </form>
          </div>

          <div ref="callShortcutsEl" class="call-shortcuts">
            <button
              v-if="signal"
              type="button"
              class="copy-own"
              :class="{ copied }"
              aria-label="Copy your code"
              :title="address ? 'Your Ripple Code: ' + address + ' — click to copy' : 'Connecting'"
              :disabled="!address"
              @click="$emit('copy')"
            >
              <span
                class="copy-own-track"
                :class="{ measured: copyTrackReady }"
                :style="copyTrackWidth ? { width: copyTrackWidth } : undefined"
                @transitionend="onCopyTrackTransitionEnd"
              >
                <span ref="copyCodeEl" class="copy-own-state copy-own-code" :aria-hidden="copied">
                  <b>{{ address || '···' }}</b><Icon :icon="Copy" />
                </span>
                <span ref="copyDoneEl" class="copy-own-state copy-own-done" :aria-hidden="!copied">
                  <b>Copied</b><Icon :icon="Check" />
                </span>
              </span>
            </button>
            <button
              v-else
              type="button"
              class="copy-own signal-off"
              aria-label="Get dial code"
              title="Enable signaling to get a 6-digit Ripple Code"
              :aria-expanded="tray === 'signal'"
              @click="toggle('signal')"
            >
              <span class="signal-off-dot" aria-hidden="true"></span><b>Get code</b>
            </button>
            <button
              ref="shareBtn"
              type="button"
              aria-label="Share link"
              :title="signal ? 'Share link' : 'Direct invite'"
              :aria-expanded="tray === 'share'"
              @click="toggle('share')"
            >
              <Icon :icon="Share2" />
            </button>
            <button
              ref="nearbyBtn"
              type="button"
              aria-label="Nearby"
              title="Nearby"
              :aria-expanded="tray === 'nearby'"
              @click="toggle('nearby')"
            >
              <Icon :icon="Radar" />
            </button>
          </div>
        </div>

        <button
          ref="moreBtn"
          type="button"
          class="dock-more"
          aria-label="Preview options"
          title="More options"
          :aria-expanded="tray === 'more'"
          aria-haspopup="menu"
          @click="toggle('more')"
        >
          <Icon :icon="EllipsisVertical" />
        </button>
      </div>

      <div
        class="dock-connect-error-wrap"
        :class="{ open: !!(inviteError && !tray) }"
        :aria-hidden="!(inviteError && !tray)"
      >
        <div class="dock-connect-error-inner">
          <p v-if="shownConnectError" class="dock-connect-error" role="status">
            {{ shownConnectError }}
          </p>
        </div>
      </div>
    </div>
  </div>
</template>
