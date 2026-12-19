<script setup lang="ts" vapor>
import { ExternalLink, Video, Mic, Bell, CircleCheck, CircleX, CircleHelp } from 'lucide'
import Icon from './Icon.vue'
import type { MediaKind } from './call'
import { isEdge } from './notifications'
const props = defineProps<{
  grants: Record<MediaKind, string>
  secure: boolean
  canNotify?: boolean
  needsHomeScreen?: boolean
  notifications?: 'default' | 'granted' | 'denied'
  notificationsPending?: boolean
  alertsHelp?: string
}>()
defineEmits<{ retry: [kind: MediaKind]; notify: [] }>()
const notifyGrant = () =>
  props.notifications === 'granted'
    ? 'Allowed'
    : props.notifications === 'denied'
      ? 'Blocked'
      : 'Not set'
// Allowed is green with a check, Blocked red with a cross, anything else grey ("Not set").
const label = (grant: string) =>
  grant === 'Allowed' ? 'Allowed' : grant === 'Blocked' ? 'Blocked' : 'Not set'
const state = (grant: string) =>
  grant === 'Allowed' ? 'allowed' : grant === 'Blocked' ? 'blocked' : 'unset'
const ua = navigator.userAgent
const embedded = window.self !== window.top
const ios = /iP(ad|hone|od)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
const guide = ios
  ? {
      name: 'iPhone or iPad',
      step: 'In Safari, open the Page Menu next to the address, then Website Settings. Set Camera and Microphone to Allow. For another browser, check its access in Settings under Apps.',
      url: 'https://support.apple.com/guide/iphone/iphb01fc3c85/ios',
    }
  : /Firefox/.test(ua)
    ? {
        name: 'Firefox',
        step: 'Open the permissions icon next to the address. Clear the blocked camera or microphone with the × button. When you retry, choose Allow.',
        url: 'https://support.mozilla.org/en-US/kb/how-manage-your-camera-and-microphone-permissions',
      }
    : isEdge
      ? {
          name: 'Edge',
          step: 'In Settings, open Privacy, search, and services, then Site permissions and All sites. Choose this site and allow camera, microphone, and notifications access.',
          url: 'https://support.microsoft.com/en-us/windows/privacy/windows-camera-microphone-and-privacy',
        }
      : /Android/.test(ua)
        ? {
            name: 'Chrome for Android',
            step: 'In Chrome, open Settings and Site settings. Choose Camera or Microphone. Find this site under Blocked and choose Allow.',
            url: 'https://support.google.com/chrome/answer/2693767?hl=en&co=GENIE.Platform%3DAndroid',
          }
        : /Safari/.test(ua) && !/Chrom/.test(ua)
          ? {
              name: 'Safari',
              step: 'Open Safari Settings, then Websites. Under Camera and Microphone, choose Allow for this site.',
              url: 'https://support.apple.com/guide/safari/ibrw7f78f7fe/mac',
            }
          : {
              name: 'Chrome',
              step: 'Click the sliders beside the address and open Site settings. Change Camera or Microphone from Block to Allow.',
              url: 'https://support.google.com/chrome/answer/114662?hl=en&co=GENIE.Platform%3DDesktop',
            }
</script>
<template>
  <p v-if="!secure">
    Open this page over HTTPS or on localhost. Browsers block device access on an insecure network
    address.
  </p>
  <p v-if="embedded">
    If this page is embedded, the host must allow the camera and microphone. You can also
    <a href="./" target="_blank" rel="noopener">open Ripple separately <Icon :icon="ExternalLink" /></a>.
  </p>
  <div class="rows">
    <template v-for="k in ['video', 'audio'] as const" :key="k">
      <component
        :is="grants[k] === 'Allowed' ? 'div' : 'button'"
        :type="grants[k] === 'Allowed' ? undefined : 'button'"
        class="access-row"
        :class="state(grants[k])"
        :aria-label="
          (k === 'video' ? 'Camera' : 'Microphone') +
          ', ' +
          label(grants[k]) +
          (grants[k] === 'Allowed' ? '' : '. Check again')
        "
        @click="grants[k] !== 'Allowed' && $emit('retry', k)"
      >
        <Icon :icon="k === 'video' ? Video : Mic" class="access-kind" />
        <span class="access-name">{{ k === 'video' ? 'Camera' : 'Microphone' }}</span>
        <span class="access-state"
          ><Icon
            :icon="
              grants[k] === 'Allowed' ? CircleCheck : grants[k] === 'Blocked' ? CircleX : CircleHelp
            "
          />{{ label(grants[k]) }}</span
        >
      </component>
    </template>
    <component
      v-if="canNotify"
      :is="notifyGrant() === 'Allowed' ? 'div' : 'button'"
      :type="notifyGrant() === 'Allowed' ? undefined : 'button'"
      class="access-row"
      :class="state(notifyGrant())"
      :disabled="notifyGrant() !== 'Allowed' && notificationsPending"
      :aria-label="
        'Notifications, ' +
        (notificationsPending ? 'Waiting' : label(notifyGrant())) +
        (notifyGrant() === 'Allowed' ? '' : '. Allow notifications')
      "
      @click="notifyGrant() !== 'Allowed' && $emit('notify')"
    >
      <Icon :icon="Bell" class="access-kind" />
      <span class="access-name">Notifications</span>
      <span class="access-state"
        ><Icon
          :icon="
            notifyGrant() === 'Allowed'
              ? CircleCheck
              : notifyGrant() === 'Blocked'
                ? CircleX
                : CircleHelp
          "
        />{{ notificationsPending ? 'Waiting…' : label(notifyGrant()) }}</span
      >
    </component>
  </div>
  <p v-if="needsHomeScreen">
    To receive incoming calls on iPhone or iPad when Ripple is closed, tap Share in Safari and choose
    <strong>Add to Home Screen</strong>, then allow notifications inside the Home Screen app.
  </p>
  <h3>{{ guide.name }}</h3>
  <p>{{ guide.step }}</p>
  <figure>
    <img
      src="/block.png"
      width="942"
      height="150"
      alt="Chrome site permissions with Camera and Microphone set to Block"
    />
    <img
      src="/allow.png"
      width="942"
      height="150"
      alt="Chrome site permissions after choosing Allow for Camera and Microphone"
    />
    <figcaption>Example in desktop Chrome, before and after.</figcaption>
  </figure>
  <p>
    Check that your device also allows the browser to use the camera and microphone. Then tap Camera or
    Microphone to check again. After a refresh you can rejoin a shared room. For a direct call, ask for a
    new invitation.
  </p>
  <a :href="guide.url" target="_blank" rel="noopener noreferrer"
    >Open the browser guide <Icon :icon="ExternalLink"
  /></a>
</template>
