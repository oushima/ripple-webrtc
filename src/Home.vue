<script setup lang="ts" vapor>
import { computed, ref, watch } from 'vue'
import {
  Radar,
  Phone,
  Grip,
  Bell,
  Copy,
  ShieldCheck,
  LockKeyhole,
  CircleAlert,
  Link2,
  Menu,
  UsersRound,
  Moon,
  Sun,
  Monitor,
  Check,
  Download,
  PanelLeft,
  Settings,
} from 'lucide'
import { themeMode, setTheme, sidebarCollapsed, toggleSidebar, type ThemeMode } from './theme'
import { t } from './i18n'
import type { Nearby, Neighbour } from './nearby'
import NearbyPanel from './NearbyPanel.vue'
import HomeArt from './HomeArt.vue'
import Icon from './Icon.vue'
import AvatarBadge from './AvatarBadge.vue'
import Popover from './Popover.vue'
import { clampCode, normalizeNumber } from './dial'
import type { useLibrary } from './library'
export type Page = 'calls'
const props = defineProps<{
  library: ReturnType<typeof useLibrary>
  nearby: Nearby
  lineReady: boolean
  signal: boolean
  address: string
  photo: string
  name: string
  feedback: string
  alerts: boolean
  alertsPending?: boolean
  alertsHelp?: string
  permissionsAttention?: boolean
  showInstall?: boolean
  callback: string
  expanded: boolean
}>()
const { ready, temporary, options } = props.library
const permissionIcon = computed(() => (props.permissionsAttention ? CircleAlert : LockKeyhole))
const themes: { id: ThemeMode; label: string; title: string; icon: typeof Moon }[] = [
  { id: 'dark', label: 'Dark', title: 'Dark theme', icon: Moon },
  { id: 'light', label: 'Light', title: 'Light theme', icon: Sun },
  { id: 'auto', label: 'Automatic', title: 'Automatic theme (follow system)', icon: Monitor },
]
const themeIcon = computed(() =>
  themeMode.value === 'light' ? Sun : themeMode.value === 'auto' ? Monitor : Moon,
)
// Freeze the checked row shown inside the Theme popover while it folds closed so
// switching themes never flickers the clicked row or checkmark mid-dismissal.
const menuThemeMode = ref<ThemeMode>(themeMode.value)
function syncMenuTheme() {
  menuThemeMode.value = themeMode.value
}
const emit = defineEmits<{
  near: [person: Neighbour]
  preview: []
  digits: [code: string]
  settings: []
  help: []
  alerts: []
  install: []
  share: []
  join: [text: string]
  useInvite: []
  copy: []
  access: []
  capacity: []
}>()
const finding = ref(false)
// KEEP: "Not now" hides the notification card for this visit only (owner, 18 Dec 2026). It comes
// back on the next load until notifications are allowed; the browser's answer ends it (alerts prop).
const notNow = ref(false)
// KEEP: Forward and permission help also open Preview. Stop visibility
// on every exit, even if the Preview button wasn't the opener.
watch([() => props.expanded, () => props.signal], ([expanded, signal]) => {
  if (expanded || !signal) {
    finding.value = false
    props.nearby.stop()
  }
})
const query = ref(props.callback)
watch(
  () => props.callback,
  (value) => {
    if (value !== normalizeNumber(query.value)) query.value = value
  },
)
watch(query, (value) => {
  emit('digits', normalizeNumber(value))
})
function nearbyToggle() {
  if (props.expanded) emit('preview')
  finding.value = !finding.value
}
function submit() {
  const q = query.value.trim()
  if (!q || !normalizeNumber(q)) return
  emit('join', q)
}
function updateQuery(event: Event) {
  const field = event.target as HTMLInputElement
  const value = clampCode(field.value)
  if (value !== field.value) field.value = value
  query.value = value
}
// A press anywhere on the search capsule (not on its button) puts the cursor in the field.
function focusSearch(e: PointerEvent) {
  const form = e.currentTarget as HTMLFormElement
  if ((e.target as Element).closest('button, input')) return
  e.preventDefault()
  form.querySelector('input')?.focus()
}
</script>
<template>
  <div class="home directory">
    <header class="home-head">
      <div class="home-brand">
        <Popover label="Main menu" class="home-menu"
          ><template #trigger="{ toggle, expanded }"
            ><button type="button" aria-label="Main menu" :aria-expanded="expanded" @click="toggle">
              <Icon :icon="Menu" /></button
          ></template>
          <button type="button" role="menuitem" @click="emit('capacity')">
            <Icon :icon="UsersRound" />Capacity
          </button>
          <button type="button" role="menuitem" @click="emit('access')">
            <Icon :icon="ShieldCheck" />Privacy
          </button>
          <button
            type="button"
            role="menuitem"
            :class="{ 'permission-attention': permissionsAttention }"
            @click="emit('help')"
          >
            <Icon :icon="permissionIcon" />Permissions
          </button> </Popover
        ><!-- KEEP: one element, so it never re-creates or re-animates the logo. -->
        <button
          type="button"
          class="sidebar-toggle"
          :aria-label="sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          :title="sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          :aria-expanded="!sidebarCollapsed"
          @click="toggleSidebar"
        >
          <Icon :icon="PanelLeft" />
        </button>
        <button
          type="button"
          class="brand-home"
          :class="{ 'is-install': showInstall }"
          :aria-label="showInstall ? 'Install Ripple' : undefined"
          :title="showInstall ? 'Install Ripple' : undefined"
          :tabindex="showInstall ? 0 : -1"
          @click="showInstall && emit('install')"
        >
          <img src="/ripple.svg" width="64" height="64" alt="" /><span class="brand-wordmark"
            ><span class="brand-install-prefix" :aria-hidden="!showInstall"
              ><span>Install&nbsp;</span></span
            ><span>Ripple</span></span
          ><span class="brand-install-icon" :aria-hidden="!showInstall"
            ><span><Icon :icon="Download" /></span
          ></span>
        </button>
      </div>
      <div class="home-actions">
        <Transition name="pop">
          <button
            v-if="showInstall"
            type="button"
            class="home-install"
            aria-label="Install app"
            :title="t.installApp"
            @click="emit('install')"
          >
            <Icon :icon="Download" /><span>{{ t.installApp }}</span>
          </button>
        </Transition>
        <Popover label="Theme" align="end" @open="syncMenuTheme">
          <template #trigger="{ toggle, expanded }"
            ><button
              type="button"
              aria-label="Theme"
              title="Theme"
              :aria-expanded="expanded"
              @click="toggle"
            >
              <Icon :icon="themeIcon" /></button
          ></template>
          <button
            v-for="item in themes"
            :key="item.id"
            type="button"
            role="menuitemradio"
            :aria-checked="menuThemeMode === item.id"
            @click="setTheme(item.id)"
          >
            <Icon :icon="item.icon" />{{ item.label
            }}<Icon v-if="menuThemeMode === item.id" :icon="Check" class="theme-check" />
          </button>
        </Popover>
        <button
          type="button"
          aria-label="Profile and settings"
          title="Profile and settings"
          class="home-profile"
          @click="emit('settings')"
        >
          <AvatarBadge :photo="photo" :name="name" />
        </button>
        <button
          type="button"
          aria-label="Settings"
          title="Settings"
          class="home-settings"
          @click="emit('settings')"
        >
          <Icon :icon="Settings" />
        </button>
      </div>
    </header>
    <nav class="home-tabs" aria-label="Navigation">
      <button type="button" aria-pressed="true" :title="t.calls">
        <span><Icon :icon="Phone" /></span><span class="nav-label">{{ t.calls }}</span>
      </button>
      <button type="button" class="nav-bottom" title="Capacity" @click="emit('capacity')">
        <span><Icon :icon="UsersRound" /></span><span class="nav-label">Capacity</span>
      </button>
      <button type="button" class="nav-privacy" title="Privacy" @click="emit('access')">
        <span><Icon :icon="ShieldCheck" /></span><span class="nav-label">Privacy</span>
      </button>
      <!-- Permissions (camera and microphone access) lives here, not in Settings (owner, 18 Dec 2026). -->
      <button
        type="button"
        class="nav-privacy nav-permissions"
        :class="{ 'permission-attention': permissionsAttention }"
        title="Permissions"
        @click="emit('help')"
      >
        <span><Icon :icon="permissionIcon" /></span><span class="nav-label">Permissions</span>
      </button>
    </nav>
    <div v-if="!expanded" class="home-content">
      <!-- KEEP: Calls uses this form while the camera preview is inline. App.vue
           renders the standalone dialer separately (automatic-invites.spec.ts). -->
      <div v-if="signal" class="find-box call-entry">
        <form
          @submit.prevent="submit"
          @pointerdown="focusSearch"
          class="contact-dial"
          :class="{ number: !!normalizeNumber(query) }"
        >
          <Icon :icon="Grip" /><input
            type="text"
            :value="query"
            @input="updateQuery"
            aria-label="Their six-digit code"
            placeholder="Six-digit code"
            inputmode="numeric"
            autocomplete="off"
            maxlength="12"
          />
          <button type="submit" :disabled="!lineReady || !normalizeNumber(query)">
            <Icon :icon="Phone" />Dial
          </button>
          <button type="button" class="use-invite" @click="emit('useInvite')">
            <Icon :icon="Link2" />Use invite
          </button>
        </form>
      </div>
      <div class="call-shortcuts">
        <button
          v-if="signal"
          type="button"
          aria-label="Copy your code"
          class="copy-own"
          :disabled="!address"
          @click="emit('copy')"
        >
          Your Ripple Code <b>{{ address || 'Connecting' }}</b><Icon :icon="Copy" />
        </button>
        <button v-if="signal" type="button" @click="emit('share')">
          <Icon :icon="Link2" />Share link
        </button>
        <button v-if="signal" type="button" :aria-expanded="finding" @click="nearbyToggle">
          <Icon :icon="Radar" />Nearby
        </button>
      </div>
      <Transition name="menu">
        <NearbyPanel
          v-if="signal && finding && !expanded"
          :nearby="nearby"
          :name="name"
          :ready="lineReady"
          @close="finding = false"
          @dial="emit('near', $event)"
        />
      </Transition>
      <div role="status" v-if="feedback || temporary" class="home-hint">
        {{
          feedback || (temporary ? 'Browser storage unavailable. Changes last for this tab only.' : '')
        }}
      </div>
      <section class="home-empty" v-if="ready && !expanded && !(finding && signal)">
        <HomeArt :calls="true" :contacts="false" />
        <h1>
          {{ normalizeNumber(query) ? 'Ready to dial?' : 'Connect with someone you know' }}
        </h1>
        <p>
          {{
            normalizeNumber(query)
              ? 'Check their Ripple code before you call.'
              : 'Enter a six-digit Ripple code to call someone.'
          }}
        </p>
      </section>
    </div>
    <Transition name="menu">
      <aside v-if="alerts && options.alerts !== 'on' && !notNow && ready" class="alert-card">
        <h2>
          <Icon :icon="Bell" />{{
            alertsPending ? 'Allow notifications in your browser' : 'Receive incoming call notifications'
          }}
        </h2>
        <p>
          {{ alertsHelp || 'Get incoming call alerts even when Ripple is closed or in the background.' }}
        </p>
        <div>
          <button type="button" @click="notNow = true">Not now</button
          ><button type="button" :disabled="alertsPending" @click="emit('alerts')">
            {{ alertsPending ? 'Waiting…' : 'Allow notifications' }}
          </button>
        </div>
      </aside>
    </Transition>
  </div>
</template>
