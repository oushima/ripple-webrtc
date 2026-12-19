<script setup lang="ts" vapor>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { Phone, Link2, ArrowUpRight, Check, CircleAlert } from 'lucide'
import { clampCodeOrLink, normalizeNumber, type InviteState } from './dial'
import { clipboardTarget, watchClipboard } from './clipboardTarget'
import Icon from './Icon.vue'

const props = defineProps<{
  state?: InviteState
  peer?: string
  startedAt?: number
  message?: string
  resetKey?: string
  ownCode?: string
  currentRoom?: string
}>()

const emit = defineEmits<{
  dial: [target: string]
  cancel: []
  clear: []
}>()

const dialInput = ref('')
const activeState = computed<InviteState>(() => props.state ?? 'idle')
const isDialing = computed(() => activeState.value !== 'idle')

const dialDigits = computed(() => {
  const trimmed = dialInput.value.trim()
  if (!trimmed || /[#:/?.a-z_]/i.test(trimmed)) return ''
  return normalizeNumber(trimmed)
})
const dialLooksLikeLink = computed(() => {
  const trimmed = dialInput.value.trim()
  return !!trimmed && !dialDigits.value && /[#:/?.a-z_]/i.test(trimmed)
})
const clipboardAction = computed(() => {
  if (dialInput.value.trim()) return null
  const clip = clipboardTarget.value
  if (!clip) return null
  if (clip.kind === 'code' && props.ownCode && clip.value === props.ownCode) return null
  if (clip.kind === 'link' && props.currentRoom && clip.room === props.currentRoom) return null
  return clip
})
const effectiveIsLink = computed(() =>
  dialInput.value.trim() ? dialLooksLikeLink.value : clipboardAction.value?.kind === 'link',
)
const canSubmit = computed(
  () => !isDialing.value && (!!dialDigits.value || dialLooksLikeLink.value || !!clipboardAction.value),
)
const submitTitle = computed(() => {
  const clip = clipboardAction.value
  if (clip?.kind === 'code') {
    const formatted = clip.value.replace(/^(\d{3})(\d{3})$/, '$1 $2')
    return `Dial ${formatted} from clipboard`
  }
  if (clip?.kind === 'link') return 'Join invite link from clipboard'
  return effectiveIsLink.value ? 'Join call' : 'Dial'
})
onMounted(watchClipboard)
const formattedPeer = computed(() => (props.peer ? props.peer.replace(/^(\d{3})(\d{3})$/, '$1 $2') : ''))

// Live elapsed timer for active outbound dialing.
const now = ref(Date.now())
let ticker = 0
function startTicker() {
  stopTicker()
  now.value = Date.now()
  ticker = window.setInterval(() => {
    now.value = Date.now()
  }, 250)
}
function stopTicker() {
  if (ticker) {
    clearInterval(ticker)
    ticker = 0
  }
}

watch(
  isDialing,
  (active) => {
    if (active) {
      dialInput.value = ''
      startTicker()
    } else {
      stopTicker()
    }
  },
  { immediate: true },
)
watch(
  () => props.resetKey,
  () => {
    dialInput.value = ''
  },
)
onUnmounted(stopTicker)

const elapsedExact = computed(() =>
  props.startedAt ? Math.max(0, (now.value - props.startedAt) / 1000) : 0,
)
const elapsedSeconds = computed(() => Math.floor(elapsedExact.value))
const elapsedLabel = computed(() => {
  const s = elapsedSeconds.value
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
})
const ringProgress = computed(() => {
  if (activeState.value === 'connecting') return 1
  if (activeState.value !== 'ringing') return 0
  return Math.min(1, elapsedExact.value / 45)
})

const statusHeadline = computed(() => {
  const code = formattedPeer.value
  if (activeState.value === 'calling') return code ? `Dialing ${code}` : 'Dialing'
  if (activeState.value === 'connecting') return code ? `Connecting ${code}` : 'Connecting'
  return code ? `Ringing ${code}` : 'Ringing'
})
const statusDetail = computed(() => {
  if (activeState.value === 'calling') return 'Reaching code'
  if (activeState.value === 'connecting') return 'Answered · Joining call'
  return elapsedSeconds.value >= 15 ? 'Still ringing' : 'Waiting for answer'
})

// Freeze the last feedback message while its collapse transition finishes so text does not snap away.
const shownMessage = ref('')
let msgTimer = 0
watch(
  () => props.message,
  (msg) => {
    clearTimeout(msgTimer)
    if (msg) {
      shownMessage.value = msg
    } else if (shownMessage.value) {
      msgTimer = window.setTimeout(() => {
        if (!props.message) shownMessage.value = ''
      }, 280)
    }
  },
  { immediate: true },
)
onUnmounted(() => clearTimeout(msgTimer))

function onDialInput(event: Event) {
  const field = event.target as HTMLInputElement
  const next = clampCodeOrLink(field.value)
  if (next !== field.value) field.value = next
  dialInput.value = next
  emit('clear')
}
function submitDial() {
  if (isDialing.value) return
  const value = dialInput.value.trim() || clipboardAction.value?.value || ''
  if (!value) return
  emit('dial', value)
}
</script>
<template>
  <div class="panel-dial-wrap">
    <Transition name="dial-swap" mode="out-in">
      <div
        v-if="isDialing"
        key="status"
        class="panel-dial-status"
        :class="'is-' + activeState"
        role="status"
        aria-live="polite"
      >
        <span class="panel-dial-orb" aria-hidden="true">
          <Icon :icon="activeState === 'connecting' ? Check : Phone" />
        </span>
        <div class="panel-dial-copy">
          <Transition name="dial-phase" mode="out-in">
            <span :key="activeState" class="panel-dial-title">{{ statusHeadline }}</span>
          </Transition>
          <span class="panel-dial-meta">
            <Transition name="dial-phase" mode="out-in">
              <span :key="statusDetail" class="panel-dial-sub">{{ statusDetail }}</span>
            </Transition>
            <span class="panel-dial-dot" aria-hidden="true">·</span>
            <time class="panel-dial-time" :datetime="`PT${elapsedSeconds}S`">{{ elapsedLabel }}</time>
          </span>
        </div>
        <button
          v-if="activeState !== 'connecting'"
          type="button"
          class="panel-dial-cancel"
          @click="$emit('cancel')"
        >
          Cancel
        </button>
        <span
          class="panel-dial-bar"
          aria-hidden="true"
          :style="activeState === 'ringing' ? { '--dial-progress': ringProgress } : undefined"
        ></span>
      </div>
      <form v-else key="form" class="panel-dial" @submit.prevent="submitDial">
        <Transition name="dial-icon" mode="out-in">
          <Icon :key="dialLooksLikeLink ? 'link' : 'phone'" :icon="dialLooksLikeLink ? Link2 : Phone" />
        </Transition>
        <input
          type="text"
          :value="dialInput"
          aria-label="Six-digit code or invite link"
          placeholder="Code or invite link"
          autocomplete="off"
          spellcheck="false"
          maxlength="8192"
          @input="onDialInput"
        />
        <button
          type="submit"
          class="panel-dial-go"
          :class="{ 'is-link': effectiveIsLink, 'from-clipboard': !!clipboardAction && canSubmit }"
          :disabled="!canSubmit"
          :aria-label="effectiveIsLink ? 'Join call' : 'Dial'"
          :title="submitTitle"
        >
          <Icon :icon="effectiveIsLink ? ArrowUpRight : Phone" /><span>{{
            effectiveIsLink ? 'Join' : 'Dial'
          }}</span>
        </button>
      </form>
    </Transition>
    <div
      class="panel-dial-msg-wrap"
      :class="{ open: !!message && !isDialing }"
      :aria-hidden="!message || isDialing"
    >
      <div class="panel-dial-msg-inner">
        <p v-if="shownMessage" class="rail-note panel-dial-msg" role="status">
          <Icon :icon="CircleAlert" /><span>{{ shownMessage }}</span>
        </p>
      </div>
    </div>
  </div>
</template>
