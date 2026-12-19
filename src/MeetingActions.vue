<script setup lang="ts" vapor>
import { computed, onBeforeUnmount, ref } from 'vue'
import { CalendarPlus, Check, Copy, Download, ExternalLink, Pencil, Trash2 } from 'lucide'
import Icon from './Icon.vue'
import Popover from './Popover.vue'
import { googleLink, outlookLink, downloadIcs } from './calendarLinks'
import { noteCopied } from './clipboardTarget'
import type { Entry } from './library'
const props = defineProps<{ item: Entry; link: string }>()
const emit = defineEmits<{ edit: []; remove: []; manualCopy: [room: string] }>()
const event = computed(() => ({
  title: props.item.title,
  start: new Date(props.item.date),
  minutes: 30,
  link: props.link,
}))
// KEEP: a single page status shifted every meeting by 40px and checked all
// copy buttons. Each keyed row owns its notice and timer (meeting-actions.spec.ts).
const copied = ref(false)
let revision = 0
let timer = 0
async function copyLink() {
  const request = ++revision
  copied.value = false
  clearTimeout(timer)
  try {
    await navigator.clipboard.writeText(props.link)
    noteCopied(props.link)
    if (request !== revision) return
    copied.value = true
    timer = window.setTimeout(() => (copied.value = false), 1600)
  } catch {
    if (request !== revision) return
    copied.value = false
    emit('manualCopy', props.item.id)
  }
}
onBeforeUnmount(() => {
  revision++
  clearTimeout(timer)
})
</script>
<template>
  <div class="agenda-actions">
    <template v-if="link">
      <button
        type="button"
        class="agenda-action"
        :class="{ copied }"
        aria-label="Copy meeting link"
        :title="copied ? 'Link copied' : 'Copy meeting link'"
        @click="copyLink"
      >
        <Icon :icon="copied ? Check : Copy" />
        <span class="agenda-caption">Copy link</span>
      </button>
      <span role="status" class="copy-status">{{ copied ? 'Link copied' : '' }}</span>
      <Popover label="Add to calendar" align="end" class="calendar-action">
        <template #trigger="{ toggle, expanded }">
          <button
            type="button"
            class="agenda-action"
            title="Add to calendar"
            aria-label="Add to calendar"
            aria-haspopup="menu"
            :aria-expanded="expanded"
            @click="toggle"
          >
            <Icon :icon="CalendarPlus" /><span class="agenda-caption">Add to calendar</span>
          </button>
        </template>
        <a role="menuitem" :href="googleLink(event)" target="_blank" rel="noopener noreferrer">
          <Icon :icon="ExternalLink" />Google Calendar
        </a>
        <a role="menuitem" :href="outlookLink(event)" target="_blank" rel="noopener noreferrer">
          <Icon :icon="ExternalLink" />Outlook
        </a>
        <button type="button" role="menuitem" @click="downloadIcs(event, item.id)">
          <Icon :icon="Download" />Apple Calendar (.ics)
        </button>
      </Popover>
    </template>
    <button class="agenda-action" type="button" aria-label="Edit" title="Edit" @click="emit('edit')">
      <Icon :icon="Pencil" /><span class="agenda-caption">Edit</span>
    </button>
    <button
      class="agenda-action delete-entry"
      type="button"
      aria-label="Delete"
      title="Delete"
      @click="emit('remove')"
    >
      <Icon :icon="Trash2" /><span class="agenda-caption">Delete</span>
    </button>
  </div>
</template>
