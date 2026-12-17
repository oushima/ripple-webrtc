<script setup lang="ts" vapor>
import { ExternalLink } from 'lucide'
import Icon from './Icon.vue'
import type { MediaKind } from './call'
defineProps<{ grants: Record<MediaKind, string>; secure: boolean }>()
defineEmits<{ retry: [kind: MediaKind] }>()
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
    : /Edg/.test(ua)
      ? {
          name: 'Edge',
          step: 'In Settings, open Privacy, search, and services, then Site permissions and All sites. Choose this site and allow camera and microphone access.',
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
    <button v-for="k in ['video', 'audio'] as const" :key="k" @click="$emit('retry', k)">
      <span
        >{{ k === 'video' ? 'Camera' : 'Microphone' }} <small>{{ grants[k] }}</small></span
      >
      Try now
    </button>
  </div>
  <h3>{{ guide.name }}</h3>
  <p>{{ guide.step }}</p>
  <figure>
    <img src="/block.png" alt="Chrome site permissions with Camera and Microphone set to Block" />
    <img src="/allow.png" alt="Chrome site permissions after choosing Allow for Camera and Microphone" />
    <figcaption>Example in desktop Chrome, before and after.</figcaption>
  </figure>
  <p>
    Check that your device also allows the browser to use the camera and microphone. Tap Try now. After a
    refresh you can rejoin a shared room. For a direct call, ask for a new invitation.
  </p>
  <a :href="guide.url" target="_blank" rel="noopener noreferrer"
    >Open the browser guide <Icon :icon="ExternalLink"
  /></a>
</template>
