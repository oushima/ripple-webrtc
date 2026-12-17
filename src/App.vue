<script setup lang="ts" vapor>
import { computed, ref, reactive, watch, onMounted, onUnmounted, nextTick } from 'vue'
import {
  Settings,
  CircleHelp,
  LayoutGrid,
  UsersRound,
  GalleryVerticalEnd,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Sparkles,
  UserRound,
  Link2,
  LockKeyhole,
  PhoneOff,
  UserRoundPlus,
  X,
  Copy,
  Check,
  SwitchCamera,
  ImagePlus,
  ChevronRight,
  RefreshCw,
  Share,
  ArrowUpRight,
} from 'lucide'
import Icon from './Icon.vue'
import Tile from './Tile.vue'
import Help from './Help.vue'
import QualityPanel from './QualityPanel.vue'
import { defaultQuality, type Quality } from './quality'
import { useLayout } from './layout'
import { useDevices } from './devices'
import { supported } from './effects'
import { useCall, type MediaKind } from './call'
import { decode, iceConfig, type Invitation } from './invites'

const name = ref(''),
  hidden = ref(document.hidden)
const preferences = reactive(defaultQuality())
const devices = useDevices(
  (k) => call.replace(k),
  (message) => {
    warning.value = message
  },
  preferences,
)
const { state, preview, canFlip, processing, secure, effect, blur, facing } = devices
const me = computed(() => ({
  name: name.value.trim(),
  audio: state.audio,
  video: state.video,
  hidden: hidden.value,
}))
const call = useCall(() => me.value, devices.track, preferences)
function setQuality(next: Partial<Quality>) {
  Object.assign(preferences, next)
  devices.resizeCall(call.people.value.length)
  if (
    next.autoGainControl !== undefined ||
    next.echoCancellation !== undefined ||
    next.noiseSuppression !== undefined
  )
    devices.retuneAudio()
  call.retune()
}
const { people, active, assisted, online, busy, notice, problem, output, answering } = call
const { shade } = call
watch(() => people.value.length, devices.resizeCall)
watch(shade, (value) => devices.setShade(value))
const board = ref<HTMLElement>()
const { mode, pins, featured, speaker, grid, count, pin, select, freezeExit } = useLayout(
  people,
  active,
  hidden,
  board,
)
const darkTile = ref(false)
const signalingHost = import.meta.env.RIPPLE_SIGNAL_ORIGIN
  ? new URL(import.meta.env.RIPPLE_SIGNAL_ORIGIN).host
  : location.host
const settings = reactive({ signal: false, ice: false, urls: '', user: '', secret: '' })
const warning = ref(''),
  error = ref(''),
  input = ref(''),
  response = ref('')
const dialog = ref<HTMLDialogElement>(),
  closing = ref(false),
  copied = ref(false)
const pane = ref<
  | 'Call layout'
  | 'Call size'
  | 'Call quality'
  | 'Settings'
  | 'Device access'
  | 'Background'
  | 'Invite someone'
  | 'Join a call'
  | 'Send your reply'
  | ''
>('')
const incoming = ref<Invitation>()
const file = ref<HTMLInputElement>()
const enabled = (kind: MediaKind) => ['on', 'paused', 'starting'].includes(state[kind])
function action(k: MediaKind) {
  if (k === 'audio') return enabled(k) ? 'Mute' : 'Unmute'
  return enabled(k) ? 'Stop video' : 'Start video'
}
let operation = 0
let shareRequest = 0
const supportedCall = typeof RTCPeerConnection !== 'undefined'
const info = computed(
  () =>
    warning.value ||
    notice.value ||
    (!supportedCall
      ? 'Update your browser to use video calls.'
      : !secure
        ? 'Camera and mic need HTTPS or localhost.'
        : ''),
)
const inUseSignal = computed(() => (active.value ? assisted.value : settings.signal))
const localMode = computed(() => !settings.signal && !settings.ice)
const canShare = !!navigator.share
let closeTimer = 0,
  copyTimer = 0,
  previous: HTMLElement | null = null

// KEEP: WebKit does not always focus tapped buttons. Save the actual opener
// so Escape restores keyboard access. Covered by the embedded layout test.
function remember(event: MouseEvent) {
  if (!dialog.value?.open && event.target instanceof Element) previous = event.target.closest('button')
}
function show(value: typeof pane.value) {
  shareRequest++
  clearTimeout(closeTimer)
  error.value = ''
  problem.value = ''
  copied.value = false
  closing.value = false
  pane.value = value
  if (dialog.value && !dialog.value.open) {
    previous ??= document.activeElement as HTMLElement
    dialog.value.showModal()
    dialog.value.focus({ preventScroll: true })
  }
}
function hide(immediate = false) {
  if (!dialog.value?.open) return
  shareRequest++
  clearTimeout(copyTimer)
  closing.value = true
  const finish = () => {
    dialog.value?.close()
    pane.value = ''
    closing.value = false
    const target =
      previous?.isConnected && previous !== document.body
        ? previous
        : document.querySelector<HTMLElement>(active.value ? '.invite-control' : '.field input')
    target?.focus({ preventScroll: true })
    previous = null
  }
  clearTimeout(closeTimer)
  if (immediate || matchMedia('(prefers-reduced-motion: reduce)').matches) finish()
  else closeTimer = window.setTimeout(finish, 180)
}
function config() {
  const servers = iceConfig(settings.ice, settings.urls, settings.user, settings.secret)
  if (servers.length) {
    const probe = new RTCPeerConnection({ iceServers: servers })
    probe.close()
  }
  return servers
}
function save() {
  try {
    config()
    hide()
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Check the server addresses.'
  }
}
function toggle(k: MediaKind) {
  warning.value = ''
  void devices.toggle(k)
}
function retry(k: MediaKind) {
  hide()
  if (!enabled(k)) toggle(k)
}
function cancelInvite() {
  operation++
  incoming.value = undefined
  input.value = ''
}
function replaceInvite() {
  operation++
  response.value = ''
  void call.invite()
}
function openInvite() {
  response.value = ''
  show(answering.value ? 'Send your reply' : 'Invite someone')
  if (!output.value && !busy.value) void call.invite()
}
function start() {
  if (active.value) return
  operation++
  if (incoming.value) {
    void join(incoming.value)
    return
  }
  try {
    call.begin(config(), settings.signal)
    openInvite()
  } catch {
    show('Settings')
    error.value = 'Check your connection settings.'
  }
}
async function loadInvite() {
  if (!location.hash.startsWith('#ripple=')) return
  const hash = location.hash
  const op = ++operation
  incoming.value = undefined
  history.replaceState(null, '', location.pathname + location.search)
  try {
    const data = await decode(hash)
    if (op !== operation) return
    warning.value = ''
    if (data.type === 'answer' || active.value) throw Error()
    incoming.value = data
  } catch {
    warning.value = 'Invalid invite. Ask for a new link.'
  }
}
async function submitJoin() {
  try {
    const data = await decode(input.value)
    if (data.type === 'answer') throw Error()
    if (data.type === 'room' && !settings.signal) {
      incoming.value = data
      hide()
      return
    }
    await join(data)
  } catch {
    error.value = 'Paste a complete invitation link from Ripple.'
  }
}
async function join(data: Invitation) {
  if (active.value) return
  const op = ++operation
  try {
    const task = call.join(data, config())
    if (data.type === 'offer') show('Send your reply')
    else hide()
    const joined = await task
    if (op !== operation) return
    if (!joined) throw Error()
    incoming.value = undefined
    input.value = ''
    if (!answering.value) hide()
  } catch {
    if (op !== operation) return
    show('Join a call')
    error.value = 'Could not join. Check your network or request a fresh invitation.'
  }
}
async function submitReply() {
  const op = ++operation
  try {
    if (!(await call.accept(await decode(response.value)))) throw Error()
    if (op !== operation) return
    response.value = ''
    hide()
  } catch {
    if (op !== operation) return
    error.value = 'This reply does not match your current invitation.'
  }
}
async function copy() {
  const op = operation
  const request = ++shareRequest
  error.value = ''
  try {
    await navigator.clipboard.writeText(output.value)
    if (op !== operation || request !== shareRequest) return
    copied.value = true
    clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => (copied.value = false), 2400)
  } catch {
    if (op !== operation || request !== shareRequest) return
    const area = dialog.value?.querySelector('textarea')
    area?.focus()
    area?.select()
    error.value = 'Copy the selected text and send it privately.'
  }
}
async function share() {
  const op = operation
  const request = ++shareRequest
  error.value = ''
  try {
    await navigator.share({ text: output.value })
  } catch (e) {
    if (op === operation && request === shareRequest && (e as Error).name !== 'AbortError')
      error.value = 'Use Copy instead.'
  }
}
function choose() {
  const image = file.value?.files?.[0]
  if (!image) return
  file.value!.value = ''
  if (!['image/jpeg', 'image/webp', 'image/png'].includes(image.type) || image.size > 12000000) {
    error.value = 'Choose a JPEG, PNG or WebP under 12 MB.'
    return
  }
  error.value = ''
  devices.applyEffect('Photo', image)
}
function end(leaveEvent?: PageTransitionEvent | MouseEvent) {
  operation++
  hide(true)
  call.leave()
  devices.close()
  warning.value = ''
  response.value = ''
  input.value = ''
  incoming.value = undefined
  settings.user = ''
  settings.secret = ''
  if (leaveEvent?.type !== 'pagehide')
    void nextTick(() => {
      document.querySelector<HTMLInputElement>('.field input')?.focus({ preventScroll: true })
    })
  if (settings.ice) settings.ice = false
}
function visibility() {
  hidden.value = document.hidden
  call.update()
}
function dismissOutside(e: MouseEvent) {
  if (e.target !== dialog.value) return
  const b = dialog.value.getBoundingClientRect()
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) hide()
}
watch(output, (code) => {
  copied.value = false
  if (!code && !busy.value && ['Send your reply', 'Invite someone'].includes(pane.value)) hide()
})
watch(answering, (v) => {
  if (!v && pane.value === 'Send your reply') hide()
})
function chooseLayout(view: 'Grid' | 'Speaker') {
  select(view)
  hide()
}
onMounted(() => {
  void loadInvite()
  window.addEventListener('hashchange', loadInvite)
  window.addEventListener('pagehide', end)
  document.addEventListener('visibilitychange', visibility)
})
onUnmounted(() => {
  window.removeEventListener('hashchange', loadInvite)
  window.removeEventListener('pagehide', end)
  document.removeEventListener('visibilitychange', visibility)
  end()
  clearTimeout(copyTimer)
  clearTimeout(closeTimer)
})
</script>
<template>
  <div class="shell" @click.capture="remember" :class="{ calling: active }">
    <header>
      <div class="wordmark"><img src="/ripple.svg" width="44" height="44" alt="" />Ripple</div>
      <div class="tools">
        <Transition name="pop">
          <button
            v-if="active"
            type="button"
            class="layout-button"
            title="Call layout"
            @click="show('Call layout')"
          >
            <Icon :icon="mode === 'Grid' && !pins.length ? LayoutGrid : GalleryVerticalEnd" /><span
              class="layout-label"
              >Call layout</span
            ><span>{{ count }}</span>
          </button>
        </Transition>
        <button
          type="button"
          class="round"
          aria-label="Help and permissions"
          title="Help and permissions"
          @click="show('Device access')"
        >
          <Icon :icon="CircleHelp" /><span class="desktop-label">Help</span>
        </button>
        <button
          type="button"
          class="round"
          aria-label="Settings"
          title="Settings"
          @click="show('Settings')"
        >
          <Icon :icon="Settings" /><span class="desktop-label">Settings</span>
        </button>
      </div>
    </header>
    <main>
      <h1 v-if="active" class="sr">Ripple video call</h1>
      <div class="stage" :class="{ black: darkTile }">
        <div ref="board" class="board" :style="grid.style">
          <Tile
            local
            :cell="grid.slots.get('self')"
            :featured="featured.includes('self')"
            :pinned="pins.includes('self')"
            :pinnable="people.length > 0"
            @pin="pin('self')"
            :user="me"
            :shade="shade"
            :black="darkTile"
            :stream="preview"
            :mirror="facing === 'user' && (effect === 'Original' || effect === 'Blur')"
          />
          <TransitionGroup name="pop" @before-leave="freezeExit">
            <Tile
              v-for="person in people"
              :key="person.id"
              :user="person"
              :shade="person.shade"
              :black="darkTile"
              :cell="grid.slots.get(person.id)"
              :featured="featured.includes(person.id)"
              :pinned="pins.includes(person.id)"
              :speaking="speaker === person.id"
              :pinnable="person.connected || pins.includes(person.id)"
              @pin="pin(person.id)"
              :stream="person.stream"
              :status="person.status"
              :weak="person.weak"
              @remove="call.drop(person.id)"
            />
          </TransitionGroup>
        </div>
        <div class="controls">
          <button
            type="button"
            v-for="k in ['audio', 'video'] as const"
            :key="k"
            class="round"
            :class="{ off: !enabled(k) }"
            :aria-pressed="enabled(k)"
            :aria-label="action(k)"
            :title="action(k)"
            @click="toggle(k)"
          >
            <Icon :icon="k === 'audio' ? (enabled(k) ? Mic : MicOff) : enabled(k) ? Video : VideoOff" />
            <span class="desktop-label" :key="state[k]">{{ action(k) }}</span>
          </button>
          <Transition name="pop"
            ><button
              type="button"
              v-if="canFlip && enabled('video')"
              class="round"
              aria-label="Flip camera"
              title="Switch camera"
              @click="devices.flip"
            >
              <Icon :icon="SwitchCamera" /><span class="desktop-label">Flip</span>
            </button></Transition
          >
          <button
            type="button"
            class="round"
            :class="{ selected: effect !== 'Original' }"
            aria-label="Background"
            title="Background"
            @click="show('Background')"
          >
            <Icon :icon="Sparkles" /><span class="desktop-label">Background</span>
          </button>
          <Transition name="pop"
            ><button
              type="button"
              v-if="active"
              class="round invite-control"
              :aria-label="answering ? 'Show reply' : 'Invite someone'"
              :title="answering ? 'Show reply' : 'Invite someone'"
              @click="openInvite"
            >
              <Icon :icon="UserRoundPlus" /><span class="desktop-label">{{
                answering ? 'Reply' : 'Invite'
              }}</span>
            </button></Transition
          >
          <Transition name="pop"
            ><button
              type="button"
              v-if="active"
              class="round end"
              aria-label="End call"
              title="End call"
              @click="end"
            >
              <Icon :icon="PhoneOff" /><span class="desktop-label">End call</span>
            </button></Transition
          >
        </div>
      </div>
      <Transition name="pop">
        <section v-if="!active" class="setup">
          <h1>{{ incoming ? 'Join a call' : 'New video call' }}</h1>
          <p>
            {{
              incoming
                ? incoming.type === 'room'
                  ? 'This invite uses the signaling service at ' + signalingHost + '.'
                  : 'Join and send a reply to the person who invited you.'
                : 'Invite your team with a private link.'
            }}
          </p>
          <form @submit.prevent="start">
            <label class="field"
              ><Icon :icon="UserRound" /><input
                v-model="name"
                aria-label="Your name"
                placeholder="Your name"
                autocomplete="off"
                maxlength="32"
            /></label>
            <button type="submit" class="pill primary" :disabled="!supportedCall">
              <Icon :icon="Video" /><span>{{ incoming ? 'Join call' : 'Start call' }}</span>
            </button>
          </form>
          <button type="button" v-if="!incoming" class="pill secondary" @click="show('Join a call')">
            <Icon :icon="Link2" /><span>Join with a link</span>
          </button>
          <button type="button" v-else class="pill secondary" @click="cancelInvite">Cancel</button>
          <div class="security">
            <span><Icon :icon="LockKeyhole" />Encrypted media</span
            ><button type="button" class="capacity" @click="show('Call size')">
              <Icon :icon="UsersRound" />Call size
            </button>
          </div>
        </section>
      </Transition>
      <Transition name="pop">
        <div v-if="info" class="banner" role="status">
          <span>{{ info }}</span>
          <button type="button" v-if="!notice" @click="show('Device access')">Help</button>
          <button type="button" v-if="warning" class="round" aria-label="Dismiss" @click="warning = ''">
            <Icon :icon="X" />
          </button>
        </div>
      </Transition>
    </main>
    <dialog
      ref="dialog"
      :class="{ closing }"
      :aria-labelledby="pane ? 'sheet-title' : undefined"
      @cancel.prevent="hide()"
      @click="dismissOutside"
    >
      <div v-if="pane" class="sheet-head">
        <h2 id="sheet-title" :key="pane">{{ pane }}</h2>
        <button type="button" class="round" aria-label="Close" @click="hide()">
          <Icon :icon="X" />
        </button>
      </div>
      <Transition name="pop" mode="out-in">
        <div :key="pane" class="sheet">
          <template v-if="pane === 'Call layout' || pane === 'Call size'">
            <template v-if="pane === 'Call layout'">
              <div class="layout-choices">
                <button
                  type="button"
                  v-for="view in ['Grid', 'Speaker'] as const"
                  :key="view"
                  :aria-pressed="!pins.length && mode === view"
                  @click="chooseLayout(view)"
                >
                  <Icon :icon="view === 'Grid' ? LayoutGrid : GalleryVerticalEnd" />{{ view }}
                </button>
              </div>
              <p>
                Grid keeps everyone the same size. Speaker enlarges the person talking when the browser
                reports their audio level.
              </p>
              <p>Pin up to two people to keep them in view. Choosing a layout clears your pins.</p>
              <h3>{{ count === 1 ? '1 person' : count + ' people' }} connected</h3>
              <p v-if="count > 1">
                A full call with {{ count }} people uses {{ (count * (count - 1)) / 2 }}
                {{ count === 2 ? 'connection' : 'connections' }}. Your device connects to {{ count - 1 }}
                {{ count === 2 ? 'person' : 'people' }}.
              </p>
            </template>
            <p>
              Ripple has no fixed participant limit. Each device sends a separate stream to every other
              person. Upload speed, device performance and browser resources determine how many can join
              smoothly.
            </p>
            <p v-if="count <= 1">
              For example, eight people need seven connections each and 28 across the call.
            </p>
            <p>For larger groups, turn off video or effects to reduce the load.</p>
            <button type="button" class="pill primary" @click="hide()">Done</button>
          </template>
          <template v-else-if="pane === 'Device access'">
            <Help :grants="devices.grants" :secure="secure" @retry="retry" />
          </template>
          <template v-else-if="pane === 'Call quality'">
            <QualityPanel
              :preferences="preferences"
              :count="people.length"
              :active="active"
              :connections="call.connections"
              @change="setQuality"
              @done="hide()"
            />
          </template>
          <template v-else-if="pane === 'Settings'">
            <button type="button" class="row" @click="show('Call quality')">
              Call quality <Icon :icon="ChevronRight" />
            </button>
            <button type="button" class="row" @click="show('Device access')">
              Camera and microphone <Icon :icon="ChevronRight" />
            </button>
            <h3>Connection</h3>
            <p v-if="active">Leave the call to change connection settings.</p>
            <p v-else-if="localMode">
              Direct calls use an invite and a reply. They work best on the same network. Some networks
              need STUN or TURN.
            </p>
            <div class="rows">
              <button
                type="button"
                role="switch"
                :disabled="active"
                :aria-checked="inUseSignal"
                @click="settings.signal = !settings.signal"
              >
                Self-hosted signaling <i></i>
              </button>
              <button
                type="button"
                role="switch"
                :disabled="active"
                :aria-checked="settings.ice"
                @click="settings.ice = !settings.ice"
              >
                STUN or TURN <i></i>
              </button>
            </div>
            <Transition name="pop"
              ><p v-if="inUseSignal">
                Connects to {{ signalingHost }} for shared links and reconnection. Audio and video stay
                between participants unless a TURN relay is configured.
              </p></Transition
            >
            <Transition name="pop">
              <div v-if="settings.ice" class="stack">
                <p>
                  Use a trusted provider. TURN can relay media and may incur charges. Settings stay in
                  memory.
                </p>
                <textarea
                  v-model="settings.urls"
                  aria-label="Server addresses"
                  placeholder="One server address per line"
                  :disabled="active"
                  spellcheck="false"
                ></textarea>
                <input
                  v-model="settings.user"
                  aria-label="TURN username"
                  placeholder="TURN username"
                  :disabled="active"
                  autocomplete="off"
                />
                <input
                  v-model="settings.secret"
                  aria-label="TURN password"
                  placeholder="TURN password"
                  :disabled="active"
                  type="password"
                  autocomplete="off"
                />
              </div>
            </Transition>
            <button type="button" class="pill primary" @click="save">Done</button>
          </template>
          <template v-else-if="pane === 'Background'">
            <h3>Camera off</h3>
            <div class="layout-choices">
              <button type="button" :aria-pressed="!darkTile" @click="darkTile = false">
                <i class="swatch aura-swatch"></i>Animated
              </button>
              <button type="button" :aria-pressed="darkTile" @click="darkTile = true">
                <i class="swatch"></i>Black
              </button>
            </div>
            <template v-if="supported"
              ><h3>Camera on</h3>
              <p>
                {{
                  processing
                    ? 'Preparing your background'
                    : enabled('video')
                      ? 'Effects are applied on this device.'
                      : 'Choose an effect, then turn on the camera to see it.'
                }}
              </p>
              <div class="choices">
                <button
                  type="button"
                  v-for="option in ['Original', 'Blur', 'Aura'] as const"
                  :key="option"
                  :aria-pressed="effect === option"
                  @click="devices.applyEffect(option)"
                >
                  <span :class="option"><Icon v-if="option === 'Original'" :icon="Video" /></span
                  >{{ option }}
                </button>
                <button type="button" :aria-pressed="effect === 'Photo'" @click="file?.click()">
                  <span><Icon :icon="ImagePlus" /></span>Photo
                </button>
              </div>
              <input
                ref="file"
                hidden
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label="Choose a photo"
                @change="choose" />
              <Transition name="pop"
                ><label v-if="effect === 'Blur'"
                  >Blur strength<input
                    v-model.number="blur"
                    type="range"
                    min="4"
                    max="28"
                    @input="devices.applyEffect('Blur')" /></label></Transition
            ></template>
            <button type="button" class="pill primary" @click="hide()">Done</button>
          </template>
          <template v-else-if="pane === 'Join a call'">
            <p>
              Paste a Ripple invitation. Only join people you trust. A direct connection can reveal your
              network address.
            </p>
            <textarea
              v-model="input"
              placeholder="Paste an invite link"
              aria-label="Invite link"
              spellcheck="false"
            ></textarea>
            <button
              type="button"
              class="pill primary trailing-icon"
              :disabled="!input.trim() || busy"
              @click="submitJoin"
            >
              <span>Join call</span><Icon :icon="ArrowUpRight" />
            </button>
          </template>
          <template v-else-if="pane === 'Invite someone' || pane === 'Send your reply'">
            <p v-if="assisted">Share this link privately with your team. Anyone who has it can join.</p>
            <p v-else-if="answering">
              Send this reply back to your caller to finish connecting. Keep this page open.
            </p>
            <p v-else>
              Send this one-time link privately. Paste their reply below. Direct calls work best on the
              same network.
            </p>
            <div v-if="busy || (assisted && !online && !notice)" class="loading" role="status">
              <i></i>{{ assisted ? 'Connecting to signaling' : 'Preparing connection' }}
            </div>
            <template v-else-if="output && (!assisted || online)">
              <textarea
                readonly
                aria-label="Share code"
                v-model="output"
                @focus="($event.target as HTMLTextAreaElement).select()"
              ></textarea>
              <div class="tools">
                <button type="button" class="pill primary" @click="copy">
                  <Icon :icon="copied ? Check : Copy" /><span>{{
                    copied ? 'Copied' : answering ? 'Copy reply' : 'Copy invite link'
                  }}</span>
                </button>
                <button type="button" v-if="canShare" class="round" aria-label="Share" @click="share">
                  <Icon :icon="Share" />
                </button>
              </div>
              <template v-if="!assisted && !answering">
                <textarea
                  v-model="response"
                  placeholder="Paste their reply"
                  aria-label="Their reply"
                  spellcheck="false"
                ></textarea>
                <button
                  type="button"
                  class="pill secondary"
                  :disabled="!response.trim()"
                  @click="submitReply"
                >
                  Connect
                </button>
                <button type="button" class="text" @click="replaceInvite">
                  <Icon :icon="RefreshCw" />Replace invite
                </button>
              </template>
            </template>
            <button type="button" v-else-if="!assisted" class="pill secondary" @click="openInvite">
              Try again
            </button>
            <p v-if="notice" role="status">{{ notice }}</p>
          </template>
          <Transition name="pop"
            ><p v-if="error || problem" class="error" role="alert">{{ error || problem }}</p></Transition
          >
        </div>
      </Transition>
    </dialog>
  </div>
</template>
