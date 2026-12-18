<script setup lang="ts" vapor>
import { ref, watch } from 'vue'
import { settingsTabs as tabs } from './settingsTabs'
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
}>()
const emit = defineEmits<{
  speaker: [value: string]
  test: []
  background: []
  notify: []
  change: [fields: Partial<Options>]
  quality: [value: Partial<Quality>]
  done: []
  tab: [name: string]
}>()
const current = ref(props.start)
// The tab follows the side rail outside this component and reports its own changes back.
watch(
  () => props.start,
  (tab) => (current.value = tab),
)
watch(current, (tab) => emit('tab', tab))
const styleFields = [
  ['size', 'Size', Object.keys(sizes)],
  ['font', 'Font', Object.keys(fonts)],
  ['color', 'Color', colors],
  ['background', 'Background', colors],
] as const
function choices(items: string[], current: string) {
  return items.map((id) => ({ id, label: id, selected: current === id }))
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
  // Same four choices as Call quality; Audio only lives in Call layout.
  return [0, 360, 720, 1080].map((n) => ({
    id: String(n),
    label: n ? n + 'p' : 'Auto',
    selected: props.quality[key] === n,
  }))
}
function update(fields: Partial<Options>) {
  emit('change', fields)
}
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
      :key="current"
    >
      <template v-if="current === 'General'">
        <slot />
        <SwitchRow
          v-if="canNotify"
          label="Desktop notifications"
          description="Get incoming call alerts while this tab is in the background."
          :checked="options.alerts === 'on'"
          @change="$event ? emit('notify') : update({ alerts: 'later' })"
        />
        <SwitchRow
          label="Leave empty meetings"
          description="Leave after five minutes alone in a shared meeting."
          :checked="options.leaveEmpty"
          @change="update({ leaveEmpty: $event })"
        />
      </template>
      <template v-else-if="current === 'Audio' || current === 'Video'">
        <DeviceBar
          settings
          :devices="devices"
          :view="current === 'Audio' ? 'audio' : 'video'"
          @speaker="emit('speaker', $event)"
          @test="emit('test')"
          @background="emit('background')"
        />
        <template v-if="current === 'Audio'">
          <SwitchRow
            label="Noise suppression"
            description="Reduce background noise when supported by your microphone."
            :checked="quality.noiseSuppression"
            @change="emit('quality', { noiseSuppression: $event })"
          />
          <SwitchRow
            label="Push to talk"
            description="Hold the spacebar to unmute while the call has focus."
            :checked="options.push"
            @change="update({ push: $event })"
          />
        </template>
        <template v-else>
          <SwitchRow
            v-if="supported"
            label="Adjust video lighting"
            :checked="devices.effectsEnabled.value && devices.touch.Lighting > 0"
            :disabled="!devices.effectsEnabled.value"
            :description="
              devices.effectsEnabled.value ? undefined : 'Turn on Effects to adjust lighting.'
            "
            @change="devices.adjust('Lighting', $event ? 45 : 0)"
          />
          <template v-for="k in ['send', 'receive'] as const" :key="k">
            <span>{{ k === 'send' ? 'Send' : 'Receive' }} resolution (maximum)</span>
            <OptionList
              :label="k === 'send' ? 'Send resolution' : 'Receive resolution'"
              :items="limits(k)"
              @choose="emit('quality', { [k]: Number($event) })"
            />
          </template>
        </template>
      </template>
      <template v-else-if="current === 'Reactions'">
        <SwitchRow
          label="Show reactions from others"
          description="Your own reactions still appear when this is off."
          :checked="options.reactions"
          @change="update({ reactions: $event })"
        />
        <SwitchRow
          label="Animation"
          description="Reactions move on the screen."
          :checked="options.motion"
          @change="update({ motion: $event })"
        />
        <SwitchRow
          label="Sound"
          description="Play a sound when reactions arrive."
          :checked="options.sounds"
          @change="update({ sounds: $event })"
        />
        <h3>Accessibility</h3>
        <p>Choose how to announce reactions. Press Shift + R to cycle through these options.</p>
        <OptionList
          label="Announce reactions"
          :items="choices(['Off', 'Sound', 'All reactions', 'With names'], options.announce)"
          @choose="update({ announce: $event })"
        />
      </template>
      <template v-else-if="current === 'Captions'">
        <SwitchRow
          v-if="captions.available && active"
          label="Live captions"
          :checked="captions.enabled.value || captions.pending.value"
          description="Use on-device recognition for incoming audio. The browser may download a language pack."
          @change="captions.toggle"
        />
        <p v-else>
          {{
            captions.available
              ? 'Turn captions on during a call.'
              : 'On-device captions are unavailable in this browser.'
          }}
        </p>
        <p role="status" v-if="captions.status.value">{{ captions.status.value }}</p>
        <span>Meeting language</span>
        <Choice label="Meeting language" :items="lang()" @choose="update({ language: $event })" />
        <h3>Customize your captions</h3>
        <div class="caption-options">
          <div v-for="[key, label, list] in styleFields" :key="key">
            <span>{{ label }}</span><Choice
              :label="label"
              :items="choices(list, options[key])"
              @choose="update({ [key]: $event })"
            />
          </div>
        </div>
        <div class="caption-sample"><span :style="captions.style.value">Live captions</span></div>
      </template>
      <template v-else>
        <h3>Translate captions</h3>
        <p v-if="!translation || !captions.available">
          This browser does not support local caption translation.
        </p>
        <template v-else
          ><p>
            Choose the language to read. Enable captions after changing languages. Language packs may
            require a download.
          </p>
          <OptionList label="Translate into" :items="lang(true)" @choose="update({ target: $event })"
        /></template>
      </template>
      <!-- No Done button (owner, 18 Dec 2026): settings apply at once and the sheet has a close button. -->
    </div>
  </div>
</template>
