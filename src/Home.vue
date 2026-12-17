<script setup lang="ts" vapor>
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import {
  CalendarDays,
  Phone,
  Settings,
  CircleHelp,
  Keyboard,
  Search,
  LayoutGrid,
  Bell,
  UserRound,
  UserRoundPlus,
  Pencil,
  Copy,
  ShieldCheck,
  Video,
  Link2,
  X,
  Check,
  Menu,
} from 'lucide'
import CalendarBar from './CalendarBar.vue'
import HomeArt from './HomeArt.vue'
import NewMeeting from './NewMeeting.vue'
import Icon from './Icon.vue'
import Popover from './Popover.vue'
import { token, compact } from './invites'
import { normalizeNumber } from './dial'
import type { Entry, useLibrary } from './library'
const props = defineProps<{
  library: ReturnType<typeof useLibrary>
  signal: boolean
  address: string
  photo: string
  name: string
  feedback: string
  alerts: boolean
  callback: string
  initialCalls: boolean
}>()
const { entries, ready, temporary, options } = props.library
const emit = defineEmits<{
  preview: []
  settings: []
  profile: []
  help: []
  alerts: []
  share: []
  instant: []
  join: [text: string]
  copy: []
  calls: [value: boolean]
  access: []
}>()
const calls = ref(props.initialCalls)
const query = ref(props.initialCalls ? props.callback : '')
const draft = ref<Entry>()
const form = ref<HTMLDialogElement>()
const confirm = ref(false)
const today = ref(new Date())
const day = ref(new Date())
const hint = ref('')
const tab = (v: boolean) => {
  calls.value = v
  emit('calls', v)
  query.value = v ? props.callback : ''
  hint.value = ''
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
  calls.value
    ? contacts.value.filter((item) =>
        (item.title + ' ' + item.code).toLowerCase().includes(query.value.trim().toLowerCase()),
      )
    : entries.value.filter((item) => item.date.slice(0, 10) === dateKey(day.value)),
)
function edit(row?: Entry) {
  confirm.value = false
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
async function save(remove = false) {
  const v = draft.value
  if (!v) return
  if (remove && !confirm.value) {
    confirm.value = true
    return
  }
  if (!remove && (!v.title.trim() || (!v.date && !normalizeNumber(v.code)))) return
  await props.library.change(
    { ...v, title: v.title.trim(), code: v.date ? '' : normalizeNumber(v.code) },
    remove,
  )
  if (v.date) day.value = new Date(v.date)
  else query.value = ''
  close()
}
async function copy(row: Entry) {
  const link = location.origin + location.pathname + '#' + compact(row.id)
  try {
    await navigator.clipboard.writeText(link)
    hint.value = 'Link copied'
  } catch {
    hint.value = link
  }
}
function submit() {
  const q = query.value.trim()
  if (!q) return
  if (calls.value && !normalizeNumber(q)) return
  emit('join', q)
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
function addContact() {
  tab(true)
  edit()
}
function selectDay(d: Date) {
  day.value = d
  hint.value = ''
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
          <button type="button" role="menuitem" @click="tab(false)">
            <Icon :icon="CalendarDays" />Meetings
          </button>
          <button type="button" role="menuitem" @click="tab(true)"><Icon :icon="Phone" />Calls</button>
          <button type="button" role="menuitem" @click="emit('preview')">
            <Icon :icon="Video" />Camera preview and dialer
          </button> </Popover
        ><img src="/ripple.svg" width="40" height="40" alt="" />Ripple
      </div>
      <div class="home-join" v-if="!calls">
        <form @submit.prevent="submit">
          <Icon :icon="Keyboard" /><input
            v-model="query"
            aria-label="Enter a code or link"
            placeholder="Enter a code or link"
            autocomplete="off"
            spellcheck="false"
            maxlength="64000"
          /><button type="submit" :disabled="!query.trim()">Join</button>
        </form>
        <NewMeeting @create="create" :signal="signal" />
      </div>
      <div class="home-actions">
        <button type="button" aria-label="Help and permissions" title="Help" @click="emit('help')">
          <Icon :icon="CircleHelp" />
        </button>
        <button type="button" aria-label="Settings" title="Settings" @click="emit('settings')">
          <Icon :icon="Settings" />
        </button>
        <Popover label="Quick access" align="end">
          <template #trigger="{ toggle, expanded }"
            ><button
              type="button"
              title="Quick access"
              aria-label="Quick access"
              :aria-expanded="expanded"
              @click="toggle"
            >
              <Icon :icon="LayoutGrid" /></button
          ></template>
          <button type="button" role="menuitem" @click="emit('preview')">
            <Icon :icon="Video" />Camera preview and dialer
          </button>
          <button v-if="signal" type="button" role="menuitem" @click="emit('share')">
            <Icon :icon="Link2" />Share link
          </button>
          <button type="button" role="menuitem" @click="addContact">
            <Icon :icon="UserRoundPlus" />Add contact
          </button>
        </Popover>
        <button
          type="button"
          aria-label="Edit display name"
          title="Your profile"
          class="home-profile"
          @click="emit('profile')"
        >
          <img v-if="photo" :src="photo" alt="" /><span v-else-if="name">{{
            name.substring(0, 1).toUpperCase()
          }}</span
          ><Icon v-else :icon="UserRound" />
        </button>
      </div>
    </header>
    <nav class="home-tabs" aria-label="Navigation">
      <button type="button" :aria-pressed="!calls" @click="tab(false)">
        <span><Icon :icon="CalendarDays" /></span>Meetings
      </button>
      <button type="button" :aria-pressed="calls" @click="tab(true)">
        <span><Icon :icon="Phone" /></span>Calls
      </button>
    </nav>
    <div class="home-content" :key="calls ? 'calls' : 'meetings'">
      <template v-if="!calls">
        <CalendarBar :day="day" @select="selectDay" />
        <div class="safety">
          <Icon :icon="ShieldCheck" />
          <div>
            <strong>Keep your meeting private</strong
            ><span>Anyone with the link can join. Only share it with people you trust.</span>
          </div>
          <button type="button" @click="emit('access')">Learn more</button>
        </div>
      </template>
      <template v-else>
        <div class="find-box">
          <form @submit.prevent="submit">
            <Icon :icon="Search" /><input
              type="search"
              v-model="query"
              aria-label="Search contacts or dial"
              placeholder="Search contacts or dial"
              autocomplete="off"
              maxlength="128"
            />
            <button v-if="normalizeNumber(query)" type="submit"><Icon :icon="Phone" />Dial</button>
            <button v-else type="button" aria-label="Add contact" title="Add contact" @click="edit()">
              <Icon :icon="UserRoundPlus" />
            </button>
          </form>
        </div>
        <div class="call-shortcuts">
          <button v-if="signal" type="button" :disabled="!address" @click="emit('copy')">
            Your Ripple Code <b>{{ address || 'Connecting' }}</b><Icon :icon="Copy" />
          </button>
          <button type="button" @click="emit('preview')"><Icon :icon="Video" />Open dialer</button>
        </div>
      </template>
      <div role="status" v-if="feedback || hint || temporary" class="home-hint">
        {{
          feedback ||
          hint ||
          (temporary ? 'Browser storage unavailable. Changes last for this tab only.' : '')
        }}
      </div>
      <section class="home-empty" v-if="!found.length && ready">
        <HomeArt :calls="calls" />
        <h1>
          {{
            calls
              ? query
                ? 'No matching contacts'
                : 'Connect with someone you know'
              : isToday
                ? 'No meetings scheduled for today'
                : 'No meetings scheduled for this day'
          }}
        </h1>
        <p>
          {{
            calls
              ? 'Search by name or enter a six-digit Ripple code.'
              : 'Schedule a meeting or enjoy the free time'
          }}
        </p>
        <NewMeeting v-if="!calls" @create="create" :signal="signal" />
        <button type="button" class="new-action" v-else-if="query" @click="edit()">
          <Icon :icon="UserRoundPlus" />Add contact
        </button>
      </section>
      <section v-else-if="found.length" class="agenda" aria-label="Saved on this device">
        <div class="agenda-item" v-for="item in found" :key="item.id">
          <Icon :icon="calls ? UserRound : Video" />
          <div>
            <strong>{{ item.title }}</strong><span>{{
              calls ? item.code : item.date.slice(11, 16)
            }}</span>
          </div>
          <button
            type="button"
            title="Copy meeting link"
            aria-label="Copy meeting link"
            v-if="!calls"
            @click="copy(item)"
          >
            <Icon :icon="hint === 'Link copied' ? Check : Copy" />
          </button>
          <button type="button" aria-label="Edit" @click="edit(item)"><Icon :icon="Pencil" /></button>
          <button
            class="new-action"
            type="button"
            @click="emit('join', calls ? item.code : compact(item.id))"
          >
            {{ calls ? 'Dial' : 'Join' }}
          </button>
        </div>
      </section>
    </div>
    <Transition name="menu">
      <aside v-if="alerts && options.alerts === 'ask' && ready" class="alert-card">
        <h2><Icon :icon="Bell" />Receive desktop notifications from Ripple</h2>
        <p>Get an alert for incoming calls while Ripple is open in another tab.</p>
        <div>
          <button type="button" @click="options.alerts = 'later'">Not now</button
          ><button type="button" @click="emit('alerts')">Allow notifications</button>
        </div>
      </aside>
    </Transition>
    <dialog
      v-if="draft"
      class="entry-form"
      aria-label="Save on this device"
      ref="form"
      @cancel.prevent="close"
      @click.self="close"
    >
      <form v-if="draft" @submit.prevent="save()">
        <div>
          <h2>{{ calls ? 'Contact' : 'Schedule a meeting' }}</h2>
          <button type="button" @click="close" aria-label="Close"><Icon :icon="X" /></button>
        </div>
        <label
          >{{ calls ? 'Name' : 'Meeting title'
          }}<input required v-model="draft.title" autofocus maxlength="80"
        /></label>
        <label v-if="calls"
          >Ripple code<input
            v-model="draft.code"
            required
            pattern="[0-9]{6}"
            maxlength="6"
            inputmode="numeric"
        /></label>
        <label v-else>Date and time<input type="datetime-local" required v-model="draft.date" /></label>
        <p>
          {{
            calls
              ? 'Codes can change. Check the code before calling.'
              : 'Send the link after saving. Times use your local time zone.'
          }}
          {{ temporary ? 'Storage is temporary.' : 'Saved only in this browser.' }}
        </p>
        <div>
          <button v-if="entries.some((i) => i.id === draft?.id)" type="button" @click="save(true)">
            {{ confirm ? 'Confirm deletion' : 'Delete' }}</button><span></span
          ><button type="submit" class="new-action" :disabled="!draft.title.trim()">Save</button>
        </div>
      </form>
    </dialog>
  </div>
</template>
