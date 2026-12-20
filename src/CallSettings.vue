<script setup lang="ts" vapor>
import { ref, watch } from 'vue'
import { Moon, Sun, Monitor } from 'lucide'
import { settingsTabs as tabs } from './settingsTabs'
import { themeMode, setTheme, type ThemeMode } from './theme'
import { LOCALES, locale, applyLocale, t } from './i18n'
import Icon from './Icon.vue'
import SwitchRow from './SwitchRow.vue'
import DeviceBar from './DeviceBar.vue'
import Choice from './Choice.vue'
import OptionList from './OptionList.vue'
import type { Options } from './library'
import { colors, fonts, sizes, languages, translation, type useCaptions } from './captions'
import { supported } from './effects'
import type { Quality } from './quality'
import type { useDevices } from './devices'
const props = defineProps<{
  options: Options
  devices: ReturnType<typeof useDevices>
  quality: Quality
  start: string
  captions: ReturnType<typeof useCaptions>
  active: boolean
  canNotify: boolean
  needsHomeScreen?: boolean
  canInstall?: boolean
  isInstalled?: boolean
  alertsHelp?: string
}>()
const emit = defineEmits<{
  speaker: [value: string]
  test: []
  background: []
  notify: []
  install: []
  change: [fields: Partial<Options>]
  quality: [value: Partial<Quality>]
  done: []
  tab: [name: string]
}>()
const current = ref(props.start)
const showUninstallHelp = ref(false)
const uninstallGuide = (() => {
  if (typeof navigator === 'undefined') return 'Remove Ripple from your browser apps menu.'
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/i.test(ua))
    return 'Touch and hold the Ripple icon on your Home Screen, then tap Remove App.'
  if (/Android/i.test(ua)) return 'Touch and hold the Ripple app icon, then tap Uninstall.'
  if (/Edg\//i.test(ua))
    return 'Open the Ripple app window, click ⋯ in the title bar, then choose Uninstall Ripple.'
  if (/Chrome\//i.test(ua))
    return 'Open the Ripple app window, click ⋮ in the title bar, then choose Uninstall Ripple (or visit chrome://apps).'
  if (/Safari\//i.test(ua)) return 'Drag Ripple from your Dock or Applications folder to the Trash.'
  return 'Remove Ripple from your browser’s installed apps menu.'
})()
// The tab follows the side rail outside this component and reports its own changes back.
watch(
  () => props.start,
  (tab) => (current.value = tab),
)
watch(current, (tab) => emit('tab', tab))
const styleFields = [
  ['size', 'Size', 'Text scale for incoming captions.', Object.keys(sizes)],
  ['font', 'Font', 'Typeface used for live captions.', Object.keys(fonts)],
  ['color', 'Text color', 'Foreground color for caption text.', colors],
  ['background', 'Background', 'Backdrop fill behind caption text.', colors],
] as const
function choices(items: string[], active: string) {
  return items.map((id) => ({ id, label: id, selected: active === id }))
}
function lang(target = false) {
  const list = Object.entries(languages).map(([id, label]) => ({
    id,
    label,
    selected: (target ? props.options.target : props.options.language) === id,
  }))
  if (target) list.unshift({ id: 'Off', label: 'Off', selected: props.options.target === 'Off' })
  return list
}
function limits(key: 'send' | 'receive') {
  // Auto, 360p, 720p, 1080p, and 4K (2160p).
  return [0, 360, 720, 1080, 2160].map((n) => ({
    id: String(n),
    label: n === 2160 ? '4K' : n ? n + 'p' : 'Auto',
    selected: props.quality[key] === n,
  }))
}
function update(fields: Partial<Options>) {
  emit('change', fields)
}
function chooseLocale(id: string) {
  applyLocale(id)
  update({ locale: id })
}
const themes: { id: ThemeMode; label: string; icon: typeof Moon }[] = [
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'auto', label: 'Auto', icon: Monitor },
]
</script>
<template>
  <div class="preferences">
    <div class="preferences-nav" role="tablist" aria-label="Settings">
      <button
        type="button"
        v-for="[label, icon] in tabs"
        :key="label"
        role="tab"
        :id="'settings-' + label"
        :aria-controls="current === label ? 'settings-content' : undefined"
        :aria-selected="current === label"
        @click="current = label"
      >
        <Icon :icon="icon" />{{ label }}
      </button>
    </div>
    <div
      class="preferences-body"
      id="settings-content"
      role="tabpanel"
      :aria-labelledby="'settings-' + current"
    >
      <template v-if="current === 'General'">
        <h3>Appearance &amp; Behavior</h3>
        <div class="rows">
          <div class="setting-row theme-row">
            <div class="setting-row-copy">
              <span>Appearance</span>
              <small>Choose dark, light, or match your system automatically.</small>
            </div>
            <div class="theme-switch" role="radiogroup" aria-label="Appearance">
              <button
                v-for="item in themes"
                :key="item.id"
                type="button"
                role="radio"
                :aria-checked="themeMode === item.id"
                @click="setTheme(item.id)"
              >
                <Icon :icon="item.icon" /><span>{{ item.label }}</span>
              </button>
            </div>
          </div>
          <SwitchRow
            v-if="canNotify"
            label="Call notifications"
            :description="
              alertsHelp ||
              'Receive incoming call alerts even when Ripple is closed or in the background.'
            "
            :checked="options.alerts === 'on'"
            @change="$event ? emit('notify') : update({ alerts: 'later' })"
          />
          <div v-else-if="needsHomeScreen" class="setting-row setting-note-row">
            <div class="setting-row-copy">
              <span>Receive calls when closed</span>
              <small
                >Tap Share in Safari and choose Add to Home Screen, then turn on call
                notifications.</small
              >
            </div>
          </div>
          <div v-if="canInstall || isInstalled" class="setting-row install-app-row">
            <img src="/ripple.svg" width="38" height="38" alt="" class="install-app-icon" />
            <div class="setting-row-copy">
              <span>{{ canInstall ? 'Install Ripple app' : 'Ripple app installed' }}</span>
              <small v-if="canInstall">
                Add Ripple to your device for quick launch and lock-screen call alerts.
              </small>
              <small v-else-if="showUninstallHelp">{{ uninstallGuide }}</small>
              <small v-else>Installed for quick launch and call notifications.</small>
            </div>
            <div class="setting-row-control">
              <button
                v-if="canInstall"
                type="button"
                class="pill secondary install-app-btn"
                @click="emit('install')"
              >
                Install
              </button>
              <button
                v-else
                type="button"
                class="pill secondary uninstall-app-btn"
                :aria-expanded="showUninstallHelp"
                @click="showUninstallHelp = !showUninstallHelp"
              >
                {{ showUninstallHelp ? 'Done' : 'Uninstall' }}
              </button>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-row-copy">
              <span>{{ t.language }}</span>
              <small>{{ t.languageDesc }}</small>
            </div>
            <div class="setting-row-control">
              <Choice
                compact
                label="Interface language"
                :items="LOCALES.map((l) => ({ id: l.id, label: l.label, selected: locale === l.id }))"
                @choose="chooseLocale($event)"
              />
            </div>
          </div>
          <SwitchRow
            label="Call waiting"
            description="Notify you of a second incoming call so you can merge or put your current call on hold."
            :checked="options.callWaiting"
            @change="update({ callWaiting: $event })"
          />
          <SwitchRow
            label="Leave empty meetings"
            description="Leave after five minutes alone in a shared meeting."
            :checked="options.leaveEmpty"
            @change="update({ leaveEmpty: $event })"
          />
        </div>
        <slot />
      </template>
      <template v-else-if="current === 'Audio' || current === 'Video'">
        <h3>{{ current === 'Audio' ? 'Devices' : 'Camera' }}</h3>
        <DeviceBar
          settings
          :devices="devices"
          :view="current === 'Audio' ? 'audio' : 'video'"
          @speaker="emit('speaker', $event)"
          @test="emit('test')"
          @background="emit('background')"
        />
        <template v-if="current === 'Audio'">
          <h3>Processing</h3>
          <div class="rows">
            <SwitchRow
              label="Noise suppression"
              description="Reduce background noise when supported by your microphone."
              :checked="quality.noiseSuppression"
              @change="emit('quality', { noiseSuppression: $event })"
            />
            <SwitchRow
              label="Studio noise suppression (Local)"
              description="On-device AudioWorklet spectral noise gate for fans, typing, and room hum."
              :checked="quality.studioNoise"
              :disabled="quality.musicMode"
              @change="emit('quality', { studioNoise: $event })"
            />
            <SwitchRow
              label="Music mode (Stereo 128 kbps)"
              description="High-fidelity stereo Opus audio. Disables voice processing for instruments and vocals."
              :checked="quality.musicMode"
              @change="emit('quality', { musicMode: $event })"
            />
            <SwitchRow
              label="Spatial audio (HRTF)"
              description="Place each participant's voice across a 3D soundstage matching their position."
              :checked="quality.spatialAudio"
              @change="emit('quality', { spatialAudio: $event })"
            />
            <SwitchRow
              label="Push to talk"
              description="Hold the spacebar to unmute while the call has focus."
              :checked="options.push"
              @change="update({ push: $event })"
            />
          </div>
        </template>
        <template v-else>
          <h3>Video Quality</h3>
          <div class="rows">
            <SwitchRow
              v-if="supported"
              label="Auto-framing (Center Stage)"
              description="Gently zooms and frames your camera to keep you centered."
              :checked="quality.autoFrame"
              @change="emit('quality', { autoFrame: $event })"
            />
            <SwitchRow
              label="HDR video"
              description="Prefer high-dynamic-range color capture when supported by your camera."
              :checked="quality.hdr"
              @change="emit('quality', { hdr: $event })"
            />
            <SwitchRow
              v-if="supported"
              label="Adjust video lighting"
              :checked="devices.effectsEnabled.value && devices.touch.Lighting > 0"
              :disabled="!devices.effectsEnabled.value"
              :description="
                devices.effectsEnabled.value
                  ? 'Softly brighten low-light video using local effects.'
                  : 'Turn on Effects to adjust lighting.'
              "
              @change="devices.adjust('Lighting', $event ? 45 : 0)"
            />
            <div v-for="k in ['send', 'receive'] as const" :key="k" class="setting-row">
              <div class="setting-row-copy">
                <span>{{ k === 'send' ? 'Send resolution' : 'Receive resolution' }}</span>
                <small>{{
                  k === 'send'
                    ? 'Maximum video resolution sent to other participants.'
                    : 'Maximum incoming video resolution requested from peers.'
                }}</small>
              </div>
              <div class="setting-row-control">
                <OptionList
                  segmented
                  :label="k === 'send' ? 'Send resolution' : 'Receive resolution'"
                  :items="limits(k)"
                  @choose="emit('quality', { [k]: Number($event) })"
                />
              </div>
            </div>
          </div>
        </template>
      </template>
      <template v-else-if="current === 'Reactions'">
        <h3>Display</h3>
        <div class="rows">
          <SwitchRow
            label="Show reactions from others"
            description="Your own reactions still appear when this is off."
            :checked="options.reactions"
            @change="update({ reactions: $event })"
          />
          <SwitchRow
            label="Animation"
            description="Reactions float across the screen."
            :checked="options.motion"
            @change="update({ motion: $event })"
          />
          <SwitchRow
            label="Sound"
            description="Play a sound when reactions arrive."
            :checked="options.sounds"
            @change="update({ sounds: $event })"
          />
        </div>
        <h3>Accessibility</h3>
        <div class="rows">
          <div class="setting-row">
            <div class="setting-row-copy">
              <span>Announce reactions</span>
              <small>Press Shift + R during a call to cycle through these options.</small>
            </div>
            <div class="setting-row-control">
              <OptionList
                segmented
                label="Announce reactions"
                :items="choices(['Off', 'Sound', 'All reactions', 'With names'], options.announce)"
                @choose="update({ announce: $event })"
              />
            </div>
          </div>
        </div>
      </template>
      <template v-else-if="current === 'Captions'">
        <h3>Recognition</h3>
        <div class="rows">
          <SwitchRow
            v-if="captions.available && active"
            label="Live captions"
            :checked="captions.enabled.value || captions.pending.value"
            description="Use on-device recognition for incoming audio. The browser may download a language pack."
            @change="captions.toggle"
          />
          <div v-else class="setting-row setting-note-row">
            <div class="setting-row-copy">
              <span>Live captions</span>
              <small>{{
                captions.available
                  ? 'Turn captions on from the call bar during an active call.'
                  : 'On-device captions are unavailable in this browser.'
              }}</small>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-row-copy">
              <span>Meeting language</span>
              <small>Spoken language used for on-device recognition.</small>
            </div>
            <div class="setting-row-control">
              <Choice
                compact
                label="Meeting language"
                :items="lang()"
                @choose="update({ language: $event })"
              />
            </div>
          </div>
        </div>
        <p role="status" v-if="captions.status.value">{{ captions.status.value }}</p>
        <div v-if="captions.transcript.value.length" class="setting-row">
          <div class="setting-row-copy">
            <span>Saved transcript ({{ captions.transcript.value.length }} lines)</span>
            <small>Download captions captured during this call.</small>
          </div>
          <div class="setting-row-control attendance-export-btns">
            <button type="button" class="pill secondary" @click="captions.exportTranscript('txt')">
              .txt
            </button>
            <button type="button" class="pill secondary" @click="captions.exportTranscript('vtt')">
              .vtt
            </button>
            <button type="button" class="pill secondary" @click="captions.exportTranscript('md')">
              .md
            </button>
          </div>
        </div>
        <h3>Appearance</h3>
        <div class="rows">
          <div v-for="[key, label, desc, list] in styleFields" :key="key" class="setting-row">
            <div class="setting-row-copy">
              <span>{{ label }}</span>
              <small>{{ desc }}</small>
            </div>
            <div class="setting-row-control">
              <Choice
                compact
                :label="label"
                :items="choices(list, options[key])"
                @choose="update({ [key]: $event })"
              />
            </div>
          </div>
        </div>
        <div class="caption-sample"><span :style="captions.style.value">Live captions</span></div>
      </template>
      <template v-else>
        <h3>Translate captions</h3>
        <p v-if="!translation || !captions.available">
          This browser does not support local caption translation.
        </p>
        <template v-else>
          <p>
            Choose the language to read. Enable captions after changing languages. Language packs may
            require a download.
          </p>
          <div class="rows">
            <div class="setting-row">
              <div class="setting-row-copy">
                <span>Translate into</span>
                <small>Target language for local caption translation.</small>
              </div>
              <div class="setting-row-control">
                <Choice
                  compact
                  label="Translate into"
                  :items="lang(true)"
                  @choose="update({ target: $event })"
                />
              </div>
            </div>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>
