<script setup lang="ts" vapor>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  CalendarDays,
  Radar,
  Phone,
  Grip,
  Search,
  Bell,
  UserRound,
  UserRoundPlus,
  Copy,
  ShieldCheck,
  LockKeyhole,
  CircleAlert,
  Video,
  Link2,
  X,
  Menu,
  UsersRound,
  BookUser,
  Moon,
  Sun,
  Monitor,
  Check,
  PanelLeft,
  Settings,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Trash2,
  Clock,
} from 'lucide'
import { themeMode, setTheme, sidebarCollapsed, toggleSidebar, type ThemeMode } from './theme'
import { t } from './i18n'
import type { Nearby, Neighbour } from './nearby'
import NearbyPanel from './NearbyPanel.vue'
import CalendarBar from './CalendarBar.vue'
import HomeArt from './HomeArt.vue'
import MeetingActions from './MeetingActions.vue'
import NewMeeting from './NewMeeting.vue'
import Icon from './Icon.vue'
import AvatarBadge from './AvatarBadge.vue'
import Popover from './Popover.vue'
import SaveActions from './SaveActions.vue'
import DateTimeField from './DateTimeField.vue'
import { token, compact } from './invites'
import { clampCode, normalizeNumber } from './dial'
import { appRoot } from './route'
import type { CallRecord, Entry, useLibrary } from './library'
export type Page = 'meetings' | 'calls' | 'contacts'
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
  callback: string
  initialPage: Page
  expanded: boolean
}>()
const { entries, history, ready, temporary, options } = props.library
const peopleSub = ref<'contacts' | 'recents'>('contacts')
const missedCount = computed(() => history.value.filter((item) => item.status === 'missed').length)
function formatDuration(sec: number) {
  if (!sec || sec < 1) return ''
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return m ? `${m}m ${s}s` : `${s}s`
}
function formatWhen(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  return sameDay
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
function recordIcon(item: CallRecord) {
  if (item.status === 'missed') return PhoneMissed
  if (item.direction === 'in') return PhoneIncoming
  if (item.direction === 'out') return PhoneOutgoing
  return Video
}
function saveRecentAsContact(item: CallRecord) {
  if (!/^\d{6}$/.test(item.code)) return
  edit({ id: token(), title: item.peer || item.code, date: '', code: item.code })
}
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
  share: []
  manualCopy: [room: string]
  remove: [entry: Entry]
  instant: []
  join: [text: string]
  useInvite: []
  copy: []
  page: [value: Page]
  access: []
  capacity: []
}>()
// Meetings, Calls (dial and camera preview) and Contacts (saved people) are separate tabs.
const page = ref<Page>(props.initialPage)
// Calls and Contacts share the directory layout and the "no date" entries.
const calls = computed(() => page.value !== 'meetings')
const contactsTab = computed(() => page.value === 'contacts')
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
// KEEP: the callback belongs to Calls. Reusing it as a contact search hid
// unrelated contacts when switching tabs (automatic-invites.spec.ts).
const query = ref(page.value === 'calls' ? props.callback : '')
watch(
  () => props.initialPage,
  (value) => {
    page.value = value
    query.value = value === 'calls' ? props.callback : ''
    finding.value = false
  },
)
watch(query, (value) => {
  if (page.value === 'calls') emit('digits', normalizeNumber(value))
})
function nearbyToggle() {
  if (props.expanded) emit('preview')
  finding.value = !finding.value
}
const draft = ref<Entry>()
const form = ref<HTMLDialogElement>()
const today = ref(new Date())
const day = ref(new Date())
const tab = (v: Page) => {
  finding.value = false
  page.value = v
  emit('page', v)
  query.value = v === 'calls' ? props.callback : ''
}
const dateKey = (d: Date) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
const isToday = computed(() => dateKey(day.value) === dateKey(today.value))
const contacts = computed(() => entries.value.filter((item) => !item.date))
const found = computed(() =>
  contactsTab.value
    ? contacts.value.filter((item) =>
        (item.title + ' ' + item.code).toLowerCase().includes(query.value.trim().toLowerCase()),
      )
    : calls.value
      ? []
      : entries.value.filter((item) => item.date.slice(0, 10) === dateKey(day.value)),
)
function edit(row?: Entry) {
  const start = new Date()
  start.setMinutes(start.getMinutes() + 30)
  draft.value = row
    ? { ...row }
    : {
        id: token(),
        title: '',
        code: normalizeNumber(query.value),
        date: calls.value ? '' : dateKey(day.value) + 'T' + start.toTimeString().slice(0, 5),
      }
  void nextTick(() => form.value?.showModal())
}
function create(mode: 'schedule' | 'instant' | 'share' | 'direct') {
  if (mode === 'schedule') edit()
  else if (mode === 'direct') emit('preview')
  else if (mode === 'instant') emit('instant')
  else emit('share')
}
function close() {
  form.value?.close()
  draft.value = undefined
}
async function save() {
  const v = draft.value
  if (!v || !v.title.trim() || (!v.date && !normalizeNumber(v.code))) return
  await props.library.change({
    ...v,
    title: v.title.trim(),
    code: v.date ? '' : normalizeNumber(v.code),
  })
  if (v.date) day.value = new Date(v.date)
  else query.value = ''
  close()
}
const meetingLink = (row: Entry) => location.origin + appRoot + '#' + compact(row.id)
function submit() {
  const q = query.value.trim()
  if (!q) return
  if (calls.value && !normalizeNumber(q)) return
  emit('join', q)
}
function updateQuery(event: Event) {
  const field = event.target as HTMLInputElement
  const value = contactsTab.value ? field.value : clampCode(field.value)
  if (value !== field.value) field.value = value
  query.value = value
}
let timer = 0
function tick() {
  if (isToday.value) day.value = new Date()
  today.value = new Date()
  const next = new Date()
  next.setHours(24, 0, 0, 0)
  timer = window.setTimeout(tick, next.getTime() - Date.now() + 10)
}
onMounted(tick)
onUnmounted(() => clearTimeout(timer))
function selectDay(d: Date) {
  day.value = d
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
  <div class="home" :class="{ directory: calls }">
    <header class="home-head">
      <div class="home-brand">
        <Popover label="Main menu" class="home-menu"
          ><template #trigger="{ toggle, expanded }"
            ><button type="button" aria-label="Main menu" :aria-expanded="expanded" @click="toggle">
              <Icon :icon="Menu" /></button
          ></template>
          <button type="button" role="menuitem" @click="tab('calls')">
            <Icon :icon="Phone" />Calls
          </button>
          <button type="button" role="menuitem" @click="tab('meetings')">
            <Icon :icon="CalendarDays" />Meetings
          </button>
          <button type="button" role="menuitem" @click="tab('contacts')">
            <Icon :icon="BookUser" />Contacts
          </button>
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
        ><!-- KEEP: one element on both tabs, so switching tabs never re-creates (and re-animates) the logo. -->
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
          :aria-label="page !== 'calls' ? 'Return to home screen' : 'Ripple'"
          :tabindex="page !== 'calls' ? undefined : -1"
          @click="page !== 'calls' && tab('calls')"
        >
          <img src="/ripple.svg" width="64" height="64" alt="" />Ripple
        </button>
      </div>
      <div class="home-actions">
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
      <button type="button" :aria-pressed="page === 'calls'" :title="t.calls" @click="tab('calls')">
        <span><Icon :icon="Phone" /></span><span class="nav-label">{{ t.calls }}</span>
      </button>
      <button
        type="button"
        :aria-pressed="page === 'meetings'"
        :title="t.meetings"
        @click="tab('meetings')"
      >
        <span><Icon :icon="CalendarDays" /></span><span class="nav-label">{{ t.meetings }}</span>
      </button>
      <button
        type="button"
        :aria-pressed="page === 'contacts'"
        :title="t.contacts"
        @click="tab('contacts')"
      >
        <span><Icon :icon="BookUser" /></span><span class="nav-label">{{ t.contacts }}</span>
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
    <div v-if="!(page === 'calls' && expanded)" class="home-content" :key="page">
      <template v-if="!calls">
        <CalendarBar :day="day" @select="selectDay" />
      </template>
      <template v-else>
        <div v-if="contactsTab" class="people-segment" role="tablist" aria-label="People views">
          <button
            type="button"
            role="tab"
            :aria-selected="peopleSub === 'contacts'"
            @click="peopleSub = 'contacts'"
          >
            <Icon :icon="BookUser" />{{ t.contacts }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="peopleSub === 'recents'"
            @click="peopleSub = 'recents'"
          >
            <Icon :icon="Clock" />{{ t.recents
            }}<span v-if="missedCount" class="recents-badge">{{
              missedCount > 9 ? '9+' : missedCount
            }}</span>
          </button>
        </div>
        <!-- KEEP: Calls uses this form while the camera preview is inline. App.vue
             renders the standalone dialer separately (automatic-invites.spec.ts). -->
        <div
          v-if="contactsTab ? peopleSub === 'contacts' && (contacts.length || query) : signal"
          class="find-box"
          :class="{ 'call-entry': !contactsTab }"
        >
          <form
            @submit.prevent="submit"
            @pointerdown="focusSearch"
            class="contact-dial"
            :class="{ number: !!normalizeNumber(query) }"
          >
            <Icon :icon="contactsTab ? Search : Grip" /><input
              :type="contactsTab ? 'search' : 'text'"
              :value="query"
              @input="updateQuery"
              :aria-label="contactsTab ? 'Search contacts' : 'Their six-digit code'"
              :placeholder="contactsTab ? 'Search contacts' : 'Six-digit code'"
              :inputmode="contactsTab ? undefined : 'numeric'"
              autocomplete="off"
              :maxlength="contactsTab ? 128 : 12"
            />
            <button
              v-if="!contactsTab || normalizeNumber(query)"
              type="submit"
              :disabled="!lineReady || !normalizeNumber(query)"
            >
              <Icon :icon="Phone" />Dial
            </button>
            <button v-else type="button" aria-label="Add contact" title="Add contact" @click="edit()">
              <Icon :icon="UserRoundPlus" />
            </button>
            <button v-if="!contactsTab" type="button" class="use-invite" @click="emit('useInvite')">
              <Icon :icon="Link2" />Use invite
            </button>
          </form>
        </div>
        <div class="call-shortcuts" v-if="!contactsTab">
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
      </template>
      <Transition name="menu">
        <NearbyPanel
          v-if="page === 'calls' && signal && finding && !expanded"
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
      <section
        v-if="contactsTab && peopleSub === 'recents'"
        class="agenda recents-list"
        aria-label="Recent calls"
      >
        <div class="recents-head">
          <h1 class="agenda-title">Recents</h1>
          <button
            v-if="history.length"
            type="button"
            class="text recents-clear"
            @click="library.clearHistory()"
          >
            Clear all
          </button>
        </div>
        <div v-if="!history.length" class="home-empty recents-empty">
          <Icon :icon="Clock" class="recents-empty-icon" />
          <h1>No recent calls</h1>
          <p>Answered, missed, and dialed calls appear here on this device.</p>
        </div>
        <div
          v-else
          class="agenda-item recent-row"
          :class="{ missed: item.status === 'missed' }"
          v-for="item in history"
          :key="item.id"
        >
          <Icon :icon="recordIcon(item)" class="recent-dir" />
          <div class="agenda-details">
            <strong>{{ item.peer || item.code || 'Room call' }}</strong><span
              >{{
                item.status === 'missed'
                  ? 'Missed'
                  : item.status === 'declined'
                    ? 'Declined'
                    : item.status === 'no-answer'
                      ? 'No answer'
                      : formatDuration(item.duration) || 'Answered'
              }}
              · {{ formatWhen(item.at) }}</span
            >
          </div>
          <button
            v-if="/^\d{6}$/.test(item.code) && !contacts.some((c) => c.code === item.code)"
            type="button"
            class="icon-ghost"
            aria-label="Save contact"
            title="Save contact"
            @click="saveRecentAsContact(item)"
          >
            <Icon :icon="UserRoundPlus" />
          </button>
          <button
            type="button"
            class="icon-ghost"
            aria-label="Remove entry"
            title="Remove entry"
            @click="library.removeHistory(item.id)"
          >
            <Icon :icon="Trash2" />
          </button>
          <button v-if="item.code" class="new-action" type="button" @click="emit('join', item.code)">
            {{ /^\d{6}$/.test(item.code) ? 'Dial' : 'Rejoin' }}
          </button>
        </div>
      </section>
      <section
        class="home-empty"
        v-else-if="!found.length && ready && !(page === 'calls' && expanded) && !(finding && signal)"
      >
        <HomeArt :calls="calls" :contacts="contactsTab" />
        <h1>
          {{
            contactsTab
              ? query
                ? 'No matching contacts'
                : 'No contacts yet'
              : calls
                ? normalizeNumber(query)
                  ? 'Ready to dial?'
                  : 'Connect with someone you know'
                : isToday
                  ? 'No meetings scheduled for today'
                  : 'No meetings scheduled for this day'
          }}
        </h1>
        <p>
          {{
            contactsTab
              ? 'Save the people you call often with their Ripple code.'
              : calls
                ? normalizeNumber(query)
                  ? 'Check their Ripple code before you call.'
                  : 'Enter a six-digit Ripple code to call someone.'
                : 'Schedule a meeting or enjoy the free time'
          }}
        </p>
        <NewMeeting v-if="!calls" @create="create" :signal="signal" />
        <button type="button" class="new-action" v-else-if="contactsTab" @click="edit()">
          <Icon :icon="UserRoundPlus" />Add contact
        </button>
      </section>
      <section v-else-if="found.length && !finding" class="agenda" aria-label="Saved on this device">
        <h1 class="agenda-title">{{ calls ? 'Contacts' : 'Meetings' }}</h1>
        <div class="agenda-item" v-for="item in found" :key="item.id">
          <Icon :icon="calls ? UserRound : Video" />
          <div class="agenda-details">
            <strong>{{ item.title }}</strong><span>{{
              calls ? item.code : item.date.slice(11, 16)
            }}</span>
          </div>
          <MeetingActions
            :item="item"
            :link="calls ? '' : meetingLink(item)"
            @edit="edit(item)"
            @manual-copy="emit('manualCopy', $event)"
            @remove="emit('remove', item)"
          />
          <button
            class="new-action"
            type="button"
            @click="emit('join', calls ? item.code : compact(item.id))"
          >
            {{ calls ? 'Dial' : 'Join' }}
          </button>
        </div>
        <div v-if="!calls" class="agenda-new"><NewMeeting @create="create" :signal="signal" /></div>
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
    <dialog
      v-if="draft"
      class="entry-form"
      aria-label="Save on this device"
      ref="form"
      @cancel.self.prevent="close"
      @click.self="close"
    >
      <form v-if="draft" @submit.prevent="save()">
        <div>
          <h2>{{ calls ? 'Contact' : 'Schedule a meeting' }}</h2>
          <button type="button" @click="close" aria-label="Close"><Icon :icon="X" /></button>
        </div>
        <label
          >{{ calls ? 'Name' : 'Meeting title'
          }}<input
            required
            v-model="draft.title"
            autofocus
            maxlength="80"
            :placeholder="calls ? 'Name' : 'Meeting title'"
        /></label>
        <label v-if="calls"
          >Ripple code<input
            v-model="draft.code"
            required
            pattern="[0-9]{6}"
            maxlength="6"
            inputmode="numeric"
            placeholder="6-digit code"
        /></label>
        <div v-else class="field-label">
          <span>Date and time</span>
          <DateTimeField v-model="draft.date" />
        </div>
        <p>
          {{
            calls
              ? 'Codes can change. Check the code before calling.'
              : signal
                ? 'Send the link after saving, or add it to your calendar. Times use your local time zone.'
                : 'Saved as a reminder. Meeting links need Self-hosted signaling, which you can turn on in Settings.'
          }}
          {{ temporary ? 'Storage is temporary.' : 'Saved only in this browser.' }}
        </p>
        <SaveActions :disabled="!draft.title.trim()" @cancel="close" />
      </form>
    </dialog>
  </div>
</template>
