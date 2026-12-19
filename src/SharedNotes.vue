<script setup lang="ts" vapor>
import { computed, ref } from 'vue'
import { Check, Copy, Download, FileText, X } from 'lucide'
import Icon from './Icon.vue'

const props = defineProps<{
  text: string
  updatedBy: string
}>()

const emit = defineEmits<{
  update: [text: string]
  close: []
}>()

const copied = ref(false)
const words = computed(() => {
  const s = props.text.trim()
  return s ? s.split(/\s+/).length : 0
})

async function copyNotes() {
  try {
    await navigator.clipboard.writeText(props.text)
    copied.value = true
    window.setTimeout(() => (copied.value = false), 1500)
  } catch {
    /* ignore */
  }
}

function downloadMd() {
  const blob = new Blob([props.text || '# Meeting Notes\n'], {
    type: 'text/markdown;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `ripple-notes-${new Date().toISOString().slice(0, 10)}.md`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<template>
  <section class="activity-stage notes-stage" aria-label="Shared meeting notes">
    <div class="activity-header">
      <div class="activity-title">
        <Icon :icon="FileText" /><strong>Shared notes</strong>
        <span v-if="updatedBy" class="activity-meta">Edited by {{ updatedBy }}</span>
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
    <textarea
      class="shared-notes-editor"
      :value="text"
      placeholder="# Meeting Notes&#10;- Write agenda items, decisions, and action items here.&#10;- Everyone in the call sees updates live (peer-to-peer)."
      aria-label="Shared meeting notes editor"
      @input="emit('update', ($event.target as HTMLTextAreaElement).value)"
    ></textarea>
  </section>
</template>
