import { computed, ref, shallowRef } from 'vue'

type Kind = 'audioinput' | 'audiooutput'
interface Device {
  deviceId: string
  groupId: string
  label: string
  kind: MediaDeviceKind
}
type Choice = { id: string; label: string; selected: boolean }
const storageKey = 'ripple:audio:v1'
const outputSupported = typeof HTMLMediaElement.prototype.setSinkId === 'function'
function preferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    const valid = (id: unknown) => (typeof id === 'string' && id.length <= 512 ? id : '')
    return { mic: valid(saved?.mic), speaker: valid(saved?.speaker) }
  } catch {
    return { mic: '', speaker: '' }
  }
}
const physical = (d: Device) =>
  !!d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'
const name = (d: Device) => d.label.replace(/^(default|communications)\s*[-–:]\s*/i, '').trim()

// KEEP: merge the browser's default and communications aliases with the
// physical route. Never infer an output just from the mic (audio-routes.spec.ts).
export function choices(
  devices: Device[],
  kind: Kind,
  selected: string,
  actual?: MediaTrackSettings,
): Choice[] {
  const visible = devices.filter((d) => d.kind === kind && d.deviceId)
  const alias = visible.find((d) => d.deviceId === 'default')
  const matches = (a: Device, b: Device) =>
    a.deviceId === b.deviceId || !!(a.groupId && a.groupId === b.groupId && name(a) === name(b))
  const rows: Device[] = []
  for (const d of visible) {
    if (physical(d) && !rows.some((r) => matches(r, d))) rows.push(d)
  }
  const lookup = (id: string) => rows.find((r) => r.deviceId === id)
  const paired = (group?: string) => {
    const matches = rows.filter((d) => group && d.groupId === group)
    return matches.length === 1 ? matches[0] : undefined
  }
  const primary = alias
    ? (paired(alias.groupId) ?? rows.find((r) => name(r) && name(r) === name(alias)))
    : kind === 'audioinput' || rows.length === 1
      ? rows[0]
      : undefined
  const current = actual
    ? (lookup(actual.deviceId ?? '') ??
      paired(actual.groupId) ??
      (actual.deviceId === 'default' ? primary : undefined))
    : undefined
  const active = current ?? lookup(selected) ?? primary
  const list = rows.map((d, i) => ({
    id: d.deviceId,
    label: d.label || (kind === 'audioinput' ? 'Microphone ' : 'Speaker ') + (i + 1),
    selected: d === active,
  }))
  if (!primary) list.unshift({ id: '', label: 'System default', selected: !active })
  return list
}

export function useAudioDevices() {
  const saved = preferences()
  const sources = shallowRef<Device[]>([])
  const micId = ref(saved.mic),
    speakerId = ref(outputSupported ? saved.speaker : '')
  const actual = shallowRef<MediaTrackSettings>()
  const inputs = computed(() => choices(sources.value, 'audioinput', micId.value, actual.value))
  const outputs = computed(() =>
    choices(outputSupported ? sources.value : [], 'audiooutput', speakerId.value),
  )
  const selectedOutput = shallowRef<Device>()
  const error = ref('')
  function remember(kind: Kind, id: string) {
    if (kind === 'audioinput') saved.mic = id
    else saved.speaker = id
    try {
      localStorage.setItem(storageKey, JSON.stringify(saved))
    } catch {
      /* The current tab still has the selection. */
    }
  }
  function update(list: MediaDeviceInfo[], changed: boolean) {
    const audio: Device[] = list.filter((d) => d.kind !== 'videoinput' && d.deviceId)
    const manual = selectedOutput.value
    if (
      manual &&
      !changed &&
      !audio.some((d) => d.deviceId === manual.deviceId && d.kind === 'audiooutput')
    )
      audio.push(manual)
    if (changed) selectedOutput.value = undefined
    sources.value = audio
    const available = (kind: Kind, id: string) => audio.some((d) => d.kind === kind && d.deviceId === id)
    if (
      (changed || audio.some((d) => d.kind === 'audiooutput')) &&
      speakerId.value &&
      !available('audiooutput', speakerId.value)
    ) {
      speakerId.value = ''
      error.value = 'Speaker disconnected. Using the system default.'
    } else if (
      !speakerId.value &&
      saved.speaker &&
      outputSupported &&
      available('audiooutput', saved.speaker)
    ) {
      speakerId.value = saved.speaker
      error.value = ''
    }
    if (!micId.value && saved.mic && available('audioinput', saved.mic)) micId.value = saved.mic
  }
  function speaker(id: string, device?: MediaDeviceInfo) {
    error.value = ''
    if (device)
      selectedOutput.value = {
        kind: 'audiooutput',
        deviceId: id,
        groupId: device.groupId || '',
        label: device.label || 'Selected speaker',
      }
    else if (!id) selectedOutput.value = undefined
    speakerId.value = id
    remember('audiooutput', id)
  }
  function rejectSpeaker() {
    speaker('')
    error.value = 'Audio output unavailable. Using the device default.'
  }
  function selectMic(id: string) {
    error.value = ''
    micId.value = id
    remember('audioinput', id)
  }
  return { inputs, outputs, actual, update, selectMic, speaker, rejectSpeaker, micId, speakerId, error }
}
