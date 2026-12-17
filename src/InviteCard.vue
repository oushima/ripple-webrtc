<script setup lang="ts" vapor>
import { Check, Copy, UserRoundPlus, X } from 'lucide'
import Icon from './Icon.vue'
defineProps<{ meetingLink: string; copied: boolean }>()
defineEmits<{ dismiss: []; invite: []; copy: [] }>()
</script>
<template>
  <aside class="meeting-invite">
    <div class="rail-head">
      <h2>Your meeting’s ready</h2>
      <button aria-label="Dismiss invitation" type="button" @click="$emit('dismiss')">
        <Icon :icon="X" />
      </button>
    </div>
    <button type="button" class="panel-primary" @click="$emit('invite')">
      <Icon :icon="UserRoundPlus" />Add people
    </button>
    <p>Share this meeting link with the people you want in the meeting.</p>
    <div>
      <input
        aria-label="Joining info"
        readonly
        :value="meetingLink"
        @focus="($event.target as HTMLInputElement).select()"
      /><button type="button" aria-label="Copy joining info" @click="$emit('copy')">
        <Icon :icon="copied ? Check : Copy" />
      </button>
    </div>
    <p>Anyone with this link can join. Share it privately.</p>
  </aside>
</template>
