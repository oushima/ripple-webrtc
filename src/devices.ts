import { reactive, ref, shallowRef, onMounted, onUnmounted } from 'vue'
import { cameraBudget, defaultQuality } from './quality'
import { processVideo, type Effect } from './effects'
import type { DeviceState, MediaKind } from './call'

const permissions = { audio: 'microphone', video: 'camera' } as const
const kinds = ['audio', 'video'] as const
export function useDevices(
  changed: (kind: MediaKind) => void,
  notify: (message: string) => void,
  quality = defaultQuality(),
) {
  const state = reactive<Record<MediaKind, DeviceState>>({ audio: 'off', video: 'off' })
  const grants = reactive<Record<MediaKind, string>>({ audio: 'Unknown', video: 'Unknown' })
  const preview = shallowRef<MediaStream>()
  const effect = ref<Effect>('Original'),
    blur = ref(12),
    facing = ref<'user' | 'environment'>('user')
  const touch = reactive({ Polish: 0, Lighting: 0, Warmth: 0 })
  const touched = () => !!(touch.Polish || touch.Lighting || touch.Warmth)
  function adjust(key: keyof typeof touch, value: number) {
    touch[key] = Math.max(0, Math.min(100, value))
    if (pipeline && (touched() || effect.value !== 'Original')) pipeline.adjust({ ...touch })
    else applyEffect(effect.value)
  }
  function reset() {
    touch.Polish = touch.Lighting = touch.Warmth = 0
    if (effect.value === 'Original') applyEffect('Original')
    else pipeline?.adjust({ ...touch })
  }
  const processing = ref(false),
    canFlip = ref(false)
  let outgoing: MediaStreamTrack | undefined
  let adjusting: MediaStreamTrack | undefined
  const raw: Partial<Record<MediaKind, MediaStreamTrack>> = {}
  let budget = cameraBudget(0, quality)
  const audioSettings = () => ({
    echoCancellation: quality.echoCancellation,
    noiseSuppression: quality.noiseSuppression,
    autoGainControl: quality.autoGainControl,
    channelCount: 1,
  })
  let audioVersion = 0
  function retuneAudio() {
    audioVersion++
    const t = raw.audio
    if (t?.applyConstraints)
      void t.applyConstraints(audioSettings()).catch(() => {
        if (t === raw.audio) notify('The microphone could not apply all audio settings.')
      })
  }
  function constraints() {
    return {
      facingMode: { ideal: facing.value },
      width: { ideal: budget.width, max: Math.max(budget.width, 640) },
      height: { ideal: budget.height, max: Math.max(budget.height, 360) },
      frameRate: { ideal: budget.fps, max: budget.fps },
    }
  }
  function resizeCall(peers: number) {
    const next = cameraBudget(peers, quality)
    if (budget.width === next.width && budget.fps === next.fps) return
    budget = next
    const target = constraints()
    for (const media of [raw.video, outgoing]) {
      if (media?.applyConstraints)
        void media
          .applyConstraints(target)
          .then(() => {
            if (media === outgoing) changed('video')
          })
          .catch(() => {
            /* The per-peer limits still apply. */
          })
    }
  }
  let shade = 0
  function setShade(value: number) {
    shade = value
    pipeline?.setShade(value)
  }
  let filtered: MediaStreamTrack | undefined
  let pipeline: ReturnType<typeof processVideo> | undefined
  let photo: File | undefined
  let cameras: string[] = []
  const version = { audio: 0, video: 0 }
  const watchers: PermissionStatus[] = []
  let disposed = false
  const secure = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia
  function track(kind: MediaKind) {
    if (kind === 'video')
      return (effect.value === 'Original' && !touched() ? outgoing : filtered) ?? null
    return raw[kind] ?? null
  }
  function publish(kind: MediaKind) {
    const media = track(kind)
    if (kind === 'video') {
      const input = effect.value === 'Original' && !touched() ? raw.video : filtered
      if (preview.value?.getVideoTracks()[0] !== input)
        preview.value = input ? new MediaStream([input]) : undefined
    }
    if (raw[kind]) state[kind] = raw[kind].muted ? 'paused' : media ? 'on' : 'starting'
    changed(kind)
  }
  function clearFilter() {
    pipeline?.stop()
    pipeline = undefined
    filtered = undefined
    processing.value = false
  }
  function stop(kind: MediaKind, next: DeviceState = 'off') {
    version[kind]++
    if (kind === 'video') {
      adjusting?.stop()
      adjusting = undefined
      clearFilter()
      outgoing?.stop()
      outgoing = undefined
      canFlip.value = false
    }
    const t = raw[kind]
    delete raw[kind]
    t?.stop()
    state[kind] = next
    publish(kind)
  }
  function applyEffect(next: Effect, file?: File) {
    if (file) photo = file
    effect.value = next
    if (next === 'Original' && !touched()) {
      clearFilter()
      if (!outgoing) outgoing = raw.video?.clone()
      publish('video')
      return
    }
    // KEEP: stopping the outgoing clone is synchronous. A pending ICE restart
    // must never keep publishing the unfiltered camera after choosing an effect.
    outgoing?.stop()
    outgoing = undefined
    const source = raw.video
    if (!source) return
    if (!pipeline) {
      processing.value = true
      publish('video')
      const fail = () => {
        stop('video', 'unavailable')
        notify(
          'Background unavailable. Camera stopped to keep your room private. Choose Original to retry.',
        )
      }
      try {
        pipeline = processVideo(
          source,
          (t) => {
            filtered = t
            processing.value = false
            publish('video')
          },
          fail,
        )
      } catch {
        fail()
        return
      }
    }
    pipeline.adjust({ ...touch })
    if (next === 'Aura') pipeline.setShade(shade)
    void pipeline.set(next, blur.value, photo)
  }
  async function toggle(kind: MediaKind, deviceId?: string) {
    if (raw[kind] || state[kind] === 'starting') {
      stop(kind)
      return
    }
    if (!secure) {
      notify('Open Ripple over HTTPS or localhost to use your camera and microphone.')
      return
    }
    const id = ++version[kind]
    state[kind] = 'starting'
    changed(kind)
    const requested = budget
    const micRequest = audioVersion
    const video: MediaTrackConstraints = constraints()
    if (deviceId) video.deviceId = { exact: deviceId }
    const audio = audioSettings()
    try {
      const stream = await navigator.mediaDevices.getUserMedia(kind === 'audio' ? { audio } : { video })
      if (id !== version[kind]) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const t = stream.getTracks()[0]
      t.onended = () => {
        if (t !== raw[kind] && t !== adjusting) return
        stop(kind, 'unavailable')
        notify('The ' + permissions[kind] + ' stopped. Check access or reconnect the device.')
      }
      if (kind === 'video' && budget !== requested && t.applyConstraints) {
        // KEEP: own the track immediately without publishing it until ready.
        // The team test holds resizing and checks cancellation before it resolves.
        adjusting = t
        try {
          let applied = requested
          while (id === version.video && applied !== budget) {
            applied = budget
            await t.applyConstraints(constraints())
          }
        } catch {
          /* Sender limits still apply. */
        } finally {
          if (adjusting === t) adjusting = undefined
        }
        if (id !== version.video) {
          t.stop()
          return
        }
      }
      if (t.readyState === 'ended') throw Error('Capture ended')
      raw[kind] = t
      grants[kind] = 'Allowed'
      t.onmute = t.onunmute = () => {
        if (raw[kind] === t) publish(kind)
      }
      if (kind === 'video') {
        const actual = t.getSettings().facingMode
        if (actual === 'user' || actual === 'environment') facing.value = actual
        void listCameras()
        applyEffect(effect.value)
      } else {
        if (micRequest !== audioVersion) retuneAudio()
        publish(kind)
      }
    } catch (error) {
      if (id !== version[kind]) return
      const blocked =
        error instanceof DOMException && ['SecurityError', 'NotAllowedError'].includes(error.name)
      if (blocked) grants[kind] = 'Blocked'
      stop(kind, blocked ? 'blocked' : 'unavailable')
      const label = kind === 'audio' ? 'Microphone' : 'Camera'
      notify(
        label +
          (blocked
            ? ' access is blocked. Check permissions and try again.'
            : ' unavailable. Check the device or close other apps using it.'),
      )
    }
  }
  async function listCameras() {
    const source = raw.video
    if (!source) return
    try {
      const list = await navigator.mediaDevices.enumerateDevices()
      if (source !== raw.video) return
      cameras = Array.from(
        new Set(
          list
            .filter((d) => d.kind === 'videoinput')
            .map((d) => d.deviceId)
            .filter(Boolean),
        ),
      )
      canFlip.value = cameras.length > 1
    } catch {
      if (source === raw.video) canFlip.value = false
    }
  }
  async function retryCamera() {
    const current = raw.video?.getSettings().deviceId
    stop('video')
    await toggle('video', current && cameras.includes(current) ? current : undefined)
  }
  async function flip() {
    const current = raw.video?.getSettings().deviceId
    if (!raw.video || !canFlip.value) return
    const next = cameras[(cameras.indexOf(current ?? '') + 1) % cameras.length]
    stop('video')
    await toggle('video', next)
  }
  async function observe(kind: MediaKind) {
    try {
      const status = await navigator.permissions.query({ name: permissions[kind] as PermissionName })
      if (disposed) return
      watchers.push(status)
      function refresh() {
        grants[kind] =
          status.state === 'denied' ? 'Blocked' : status.state === 'granted' ? 'Allowed' : 'Ask'
        if (status.state === 'denied') {
          const used = !!raw[kind] || state[kind] === 'starting'
          stop(kind, 'blocked')
          if (used) notify('Access to the ' + permissions[kind] + ' was removed.')
        } else if (state[kind] === 'blocked') {
          state[kind] = 'off'
          changed(kind)
        }
      }
      status.onchange = refresh
      refresh()
    } catch {
      /* Some browsers expose permission state only through capture. */
    }
  }
  function close() {
    for (const kind of kinds) stop(kind)
    effect.value = 'Original'
    touch.Polish = touch.Lighting = touch.Warmth = 0
    photo = undefined
  }
  let checks = Promise.resolve()
  onMounted(() => {
    if (secure) {
      const queries: Promise<void>[] = []
      const policy = (
        document as Document & { featurePolicy?: { allowsFeature: (kind: string) => boolean } }
      ).featurePolicy
      for (const kind of kinds) {
        if (policy && !policy.allowsFeature(permissions[kind])) grants[kind] = 'Blocked'
        else queries.push(observe(kind))
      }
      checks = new Promise<void>((resolve) => {
        const fallback = window.setTimeout(resolve, 1000)
        void Promise.all(queries).then(() => {
          clearTimeout(fallback)
          resolve()
        })
      })
      navigator.mediaDevices.addEventListener?.('devicechange', listCameras)
    }
  })
  onUnmounted(() => {
    disposed = true
    navigator.mediaDevices?.removeEventListener?.('devicechange', listCameras)
    watchers.forEach((s) => (s.onchange = null))
    close()
  })
  return {
    state,
    permissionsReady: () => checks,
    grants,
    setShade,
    resizeCall,
    retuneAudio,
    canFlip,
    preview,
    processing,
    touch,
    adjust,
    reset,
    secure,
    track,
    toggle,
    retryCamera,
    close,
    applyEffect,
    flip,
    facing,
    effect,
    blur,
  }
}
