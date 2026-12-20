<script setup lang="ts" vapor>
import { Check, Copy, Lock, UserRoundPlus, X } from 'lucide'
import Icon from './Icon.vue'
defineProps<{ meetingLink: string; copied: boolean }>()
defineEmits<{ dismiss: []; invite: []; copy: [] }>()
</script>
<template>
  <aside class="meeting-invite">
    <div class="rail-head">
      <h2>Your meeting’s ready</h2>
      <button
        class="invite-close"
        aria-label="Dismiss invitation"
        type="button"
        @click="$emit('dismiss')"
      >
        <Icon :icon="X" />
      </button>
    </div>
    <p class="invite-lead">Share this link with anyone you want to join.</p>
    <div class="invite-link-pill">
      <input
        aria-label="Joining info"
        readonly
        :value="meetingLink"
        @focus="($event.target as HTMLInputElement).select()"
      /><button
        type="button"
        class="invite-copy"
        :class="{ copied }"
        aria-label="Copy joining info"
        :title="copied ? 'Copied' : 'Copy link'"
        @click="$emit('copy')"
      >
        <Icon :icon="copied ? Check : Copy" />
      </button>
    </div>
    <button type="button" class="panel-primary" @click="$emit('invite')">
      <Icon :icon="UserRoundPlus" />Add people
    </button>
    <p class="invite-note"><Icon :icon="Lock" />Anyone with this link can join.</p>
  </aside>
</template>
