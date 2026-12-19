<script setup lang="ts" vapor>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Check, Copy, Download, FileText, Lock, X } from 'lucide'
import Icon from './Icon.vue'

const props = defineProps<{
  text: string
  updatedBy: string
  editors?: string[]
  readonly?: boolean
}>()

const emit = defineEmits<{
  update: [text: string]
  editing: [active: boolean]
  close: []
}>()

const PERSONAL_KEY = 'ripple-personal-notes-v1'
const scope = ref<'shared' | 'personal'>('shared')
const personalText = ref('')
try {
  personalText.value = localStorage.getItem(PERSONAL_KEY) ?? ''
} catch {
  /* ignore */
}

const editorEl = ref<HTMLTextAreaElement>()
const copied = ref(false)
const locked = computed(() => scope.value === 'shared' && !!props.readonly)
const activeText = computed(() => (scope.value === 'shared' ? props.text : personalText.value))
const words = computed(() => {
  const s = activeText.value.trim()
  return s ? s.split(/\s+/).length : 0
})
const liveEditorLabel = computed(() => {
  if (scope.value !== 'shared' || !props.editors?.length) return ''
  if (props.editors.length === 1) return `${props.editors[0]} is editing`
  if (props.editors.length === 2) return `${props.editors[0]} and ${props.editors[1]} are editing`
  return `${props.editors.length} people are editing`
})

// Preserve user caret position cleanly when remote live edits arrive in Shared Notes.
watch(
  () => props.text,
  (next) => {
    const el = editorEl.value
    if (scope.value !== 'shared' || !el || el.value === next) return
    const start = el.selectionStart
    const end = el.selectionEnd
    el.value = next
    if (document.activeElement === el) {
      el.setSelectionRange(Math.min(start, next.length), Math.min(end, next.length))
    }
  },
)

function onInput(val: string) {
  if (scope.value === 'personal') {
    personalText.value = val.slice(0, 60000)
    try {
      localStorage.setItem(PERSONAL_KEY, personalText.value)
    } catch {
      /* ignore */
    }
    return
  }
  if (locked.value) return
  emit('update', val)
  if (!val.trim()) emit('editing', false)
}

function onBlur() {
  emit('editing', false)
}

watch(scope, (next) => {
  if (next === 'personal') emit('editing', false)
})

onBeforeUnmount(() => emit('editing', false))

async function copyNotes() {
  try {
    await navigator.clipboard.writeText(activeText.value)
    copied.value = true
    window.setTimeout(() => (copied.value = false), 1500)
  } catch {
    /* ignore */
  }
}

function downloadMd() {
  const title = scope.value === 'shared' ? '# Shared Meeting Notes\n' : '# Personal Notes\n'
  const blob = new Blob([activeText.value || title], {
    type: 'text/markdown;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `ripple-${scope.value}-notes-${new Date().toISOString().slice(0, 10)}.md`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<template>
  <section class="activity-stage notes-stage" aria-label="Meeting notes">
    <div class="activity-header">
      <div class="activity-title">
        <Icon :icon="FileText" /><strong>Notes</strong>
        <div class="scope-switch" role="tablist" aria-label="Notes scope">
          <button type="button" role="tab" :aria-selected="scope === 'shared'" @click="scope = 'shared'">
            Shared
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="scope === 'personal'"
            @click="scope = 'personal'"
          >
            Personal
          </button>
        </div>
        <span v-if="locked" class="activity-lock-badge"><Icon :icon="Lock" />View only</span>
        <span v-else-if="scope === 'shared' && updatedBy" class="activity-meta"
          >Edited by {{ updatedBy }}</span
        >
        <span v-else-if="scope === 'personal'" class="activity-meta">Private to this device</span>
      </div>
      <div class="activity-tools">
        <span class="activity-meta">{{ words }} words</span>
        <button type="button" class="stage-chip" title="Copy notes" @click="copyNotes">
          <Icon :icon="copied ? Check : Copy" /><span>{{ copied ? 'Copied' : 'Copy' }}</span>
        </button>
        <button type="button" class="stage-chip" title="Download Markdown" @click="downloadMd">
          <Icon :icon="Download" /><span>.md</span>
        </button>
        <button type="button" class="stage-chip danger" title="Close notes" @click="emit('close')">
          <Icon :icon="X" />
        </button>
      </div>
    </div>
    <Transition name="typing-slide">
      <div v-if="liveEditorLabel" class="chat-typing-wrap" role="status" aria-live="polite">
        <div class="chat-typing-row notes-editing-row">
          <span class="chat-typing-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span class="chat-typing-text">{{ liveEditorLabel }}</span>
        </div>
      </div>
    </Transition>
    <textarea
      ref="editorEl"
      class="shared-notes-editor"
      :value="activeText"
      :readonly="locked"
      :placeholder="
        scope === 'personal'
          ? '# Personal Notes\n- Private to your device (never shared with the call).'
          : locked
            ? 'Shared notes are currently view-only (locked by the host). Switch to Personal to take your own notes.'
            : '# Shared Meeting Notes\n- Everyone in this call sees and edits updates live (peer-to-peer).'
      "
      aria-label="Meeting notes editor"
      @input="onInput(($event.target as HTMLTextAreaElement).value)"
      @blur="onBlur"
    ></textarea>
  </section>
</template>
