import {
  computed,
  reactive,
  shallowReactive,
  ref,
  shallowRef,
  onMounted,
  onUnmounted,
  nextTick,
} from 'vue'
import { useAudioDevices } from './audioDevices'
import { cameraBudget, defaultQuality, type CameraMode } from './quality'
import { appleMobile, processVideo, type Effect } from './effects'
import { createStudioDenoiser, type StudioAudioPipeline } from './audioEnhance'
import { SCENES, STUDIO_DEFAULT_COLOR, sceneById, type AnimatedId, type SceneId } from './backgrounds'
import type { DeviceState, MediaKind } from './call'

const permissions = { audio: 'microphone', video: 'camera' } as const
const kinds = ['audio', 'video'] as const
export function useDevices(
  changed: (kind: MediaKind) => void,
  notify: (message: string) => void,
  quality = defaultQuality(),
) {
  const switching = ref(false)
  const cameraLabel = ref('Camera'),
    flipLabel = ref('Switch')
  const routes = useAudioDevices()
  const { micId, speakerId } = routes
  const state = reactive<Record<MediaKind, DeviceState>>({ audio: 'off', video: 'off' })
  const grants = reactive<Record<MediaKind, string>>({ audio: 'Unknown', video: 'Unknown' })
  const preview = shallowRef<MediaStream>()
  const rawVideo = shallowRef<MediaStream>()
  const effectsEnabled = ref(true)
  const effect = ref<Effect>('Original'),
    blur = ref(12),
    facing = ref<'user' | 'environment'>('user'),
    sceneId = ref<SceneId>(SCENES[0].id),
    studioColor = ref<string>(STUDIO_DEFAULT_COLOR),
    animatedId = ref<AnimatedId>('silk-wave')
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
  // Track replacement must also refresh the recorder while state stays on.
  const raw = shallowReactive<Partial<Record<MediaKind, MediaStreamTrack>>>({})
  const mode = computed<CameraMode>(() => {
    if (!effectsEnabled.value) return 'raw'
    return effect.value === 'Blur' ? 'blur' : effect.value !== 'Original' || touched() ? 'effect' : 'raw'
  })
  let groupSize = 0
  function captureBudget(peers: number) {
    const target = cameraBudget(peers, quality, mode.value)
    // KEEP: native-only sensors may need a higher ceiling than the ideal.
    // Track that ceiling too. A 1080p to 360p switch kept a stale 1920
    // maximum throughout a blurred call (blur.spec.ts).
    const ceiling = mode.value === 'blur' ? cameraBudget(peers, quality) : target
    return {
      ...target,
      maxWidth: Math.max(ceiling.width, 640),
      maxHeight: Math.max(ceiling.height, 360),
    }
  }
  let budget = captureBudget(0)
  const cameraRate = ref(0)
  function readRate(t?: MediaStreamTrack) {
    cameraRate.value = t?.getSettings().frameRate ?? 0
  }
  const audioSettings = () => ({
    echoCancellation: quality.musicMode ? false : quality.echoCancellation,
    noiseSuppression: quality.musicMode ? false : quality.noiseSuppression,
    autoGainControl: quality.musicMode ? false : quality.autoGainControl,
    channelCount: quality.musicMode ? 2 : 1,
  })
  let audioPipeline: StudioAudioPipeline | undefined
  let audioVersion = 0
  function stopAudioPipeline() {
    audioPipeline?.stop()
    audioPipeline = undefined
  }
  async function syncAudioPipeline() {
    const version = ++audioVersion
    const src = raw.audio
    if (!src || !quality.studioNoise || quality.musicMode) {
      if (audioPipeline) {
        stopAudioPipeline()
        publish('audio')
      }
      return
    }
    if (audioPipeline) {
      audioPipeline.setEnabled(true)
      return
    }
    const next = await createStudioDenoiser(src, true)
    if (version !== audioVersion || disposed || raw.audio !== src) {
      next?.stop()
      return
    }
    if (next) {
      audioPipeline = next
      publish('audio')
    }
  }
  function retuneAudio() {
    audioVersion++
    const t = raw.audio
    if (t?.applyConstraints)
      void t.applyConstraints(audioSettings()).catch(() => {
        if (t === raw.audio) notify('The microphone could not apply all audio settings.')
      })
    void syncAudioPipeline()
  }
  function constraints() {
    // KEEP: a 640 × 360 ideal cropped a 360 × 640 sensor to 360 × 203
    // during Blur. Bound the long edge on either axis and let the camera
    // keep its orientation across turns (phone-video.spec.ts).
    const edge = Math.max(640, budget.width)
    return {
      facingMode: { ideal: facing.value },
      width: appleMobile ? { max: edge } : { ideal: budget.width, max: budget.maxWidth },
      height: appleMobile ? { max: edge } : { ideal: budget.height, max: budget.maxHeight },
      frameRate: { ideal: budget.fps, max: budget.fps },
    }
  }
  function resizeCall(peers: number) {
    groupSize = peers
    const next = captureBudget(peers)
    if (budget.width === next.width && budget.fps === next.fps && budget.maxWidth === next.maxWidth)
      return
    budget = next
    const target = constraints()
    for (const media of new Set([raw.video, outgoing])) {
      if (media?.applyConstraints)
        void media
          .applyConstraints(target)
          .then(() => {
            if (media === raw.video) readRate(media)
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
  let cameras: MediaDeviceInfo[] = []
  const cameraChoices = shallowRef<{ id: string; label: string; selected: boolean }[]>([])
  const chosenCamera = ref('')
  async function selectCamera(id: string) {
    if (switching.value || !cameras.some((c) => c.deviceId === id)) return
    chosenCamera.value = id
    if (!raw.video) {
      cameraChoices.value = cameraChoices.value.map((c) => ({ ...c, selected: c.id === id }))
      return
    }
    if (id === raw.video.getSettings().deviceId) return
    await switchTo(id)
  }
  let listing = 0
  let nextCamera: MediaDeviceInfo | undefined
  let direction: 'user' | 'environment' | undefined
  function lens(label: string) {
    if (/\b(front|facetime|selfie|voorzijde|frontal)\b/i.test(label)) return 'user'
    if (/\b(back|rear|environment|achterzijde|trasera)\b/i.test(label)) return 'environment'
  }
  function describeCamera(track: MediaStreamTrack) {
    const settings = track.getSettings()
    const index = cameras.findIndex((d) => d.deviceId === settings.deviceId)
    const actual = settings.facingMode
    direction =
      actual === 'user' || actual === 'environment'
        ? actual
        : (lens(track.label || '') ?? lens(cameras[index]?.label || ''))
    if (direction) facing.value = direction
    cameraLabel.value =
      direction === 'user'
        ? 'Front'
        : direction === 'environment'
          ? 'Back'
          : index >= 0
            ? 'Camera ' + (index + 1)
            : 'Camera'
    const opposite = direction === 'user' ? 'environment' : 'user'
    const different = cameras.find((c) => c.deviceId !== settings.deviceId && lens(c.label) === opposite)
    nextCamera = different ?? cameras[(index + 1) % cameras.length]
    flipLabel.value =
      different || (direction && mobile() && (!nextCamera?.label || !lens(nextCamera.label)))
        ? opposite === 'user'
          ? 'Front'
          : 'Back'
        : nextCamera
          ? 'Cam ' + (cameras.indexOf(nextCamera) + 1)
          : 'Switch'
  }
  const mobile = () =>
    /iPhone|iPad|Android|iPod/.test(navigator.userAgent) || navigator.maxTouchPoints > 1

  const version = { audio: 0, video: 0 }
  const interrupted: Record<MediaKind, boolean> = { audio: false, video: false }
  const interruptedDevice: Partial<Record<MediaKind, string>> = {}
  const unmuteTimers: Partial<Record<MediaKind, number>> = {}
  let backgrounded = document.hidden
  function clearUnmuteTimer(kind: MediaKind) {
    clearTimeout(unmuteTimers[kind])
    delete unmuteTimers[kind]
  }
  const watchers: PermissionStatus[] = []
  let disposed = false
  const secure = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia
  function track(kind: MediaKind) {
    if (kind === 'video') return (mode.value === 'raw' ? outgoing : filtered) ?? null
    return (audioPipeline ? audioPipeline.track : raw[kind]) ?? null
  }
  function publish(kind: MediaKind) {
    const media = track(kind)
    if (kind === 'video') {
      const input = mode.value === 'raw' ? raw.video : filtered
      if (preview.value?.getVideoTracks()[0] !== input)
        preview.value = input ? new MediaStream([input]) : undefined
      if (rawVideo.value?.getVideoTracks()[0] !== raw.video)
        rawVideo.value = raw.video ? new MediaStream([raw.video]) : undefined
    }
    const capture = raw[kind]
    if (capture)
      state[kind] = !capture.enabled ? 'off' : capture.muted ? 'paused' : media ? 'on' : 'starting'
    changed(kind)
  }
  function clearFilter() {
    pipeline?.stop()
    pipeline = undefined
    filtered = undefined
    processing.value = false
  }
  function stop(kind: MediaKind, next: DeviceState = 'off', replacing = false) {
    version[kind]++
    clearUnmuteTimer(kind)
    if (!replacing) {
      interrupted[kind] = false
      delete interruptedDevice[kind]
    }
    if (kind === 'video') {
      listing++
      readRate()
      adjusting?.stop()
      adjusting = undefined
      clearFilter()
      outgoing?.stop()
      outgoing = undefined
      if (!replacing) {
        canFlip.value = false
        switching.value = false
        cameraLabel.value = 'Camera'
      }
    }
    if (kind === 'audio') routes.actual.value = undefined
    const t = raw[kind]
    delete raw[kind]
    // KEEP: disabling alone kept capture live. Release the hardware and
    // ignore stale device callbacks after explicit mute (focus.spec.ts).
    if (t && kind === 'audio') {
      t.onmute = t.onunmute = t.onended = null
      t.enabled = false
    }
    t?.stop()
    if (!replacing) {
      state[kind] = next
      publish(kind)
    }
  }
  function bindCamera(t: MediaStreamTrack) {
    raw.video = t
    t.onended = () => {
      if (raw.video !== t) return
      if (document.hidden) {
        const saved = chosenCamera.value || t.getSettings().deviceId
        stop('video', 'paused')
        interrupted.video = true
        interruptedDevice.video = saved
        return
      }
      stop('video', 'unavailable')
      notify('The camera stopped. Check access or reconnect the device.')
    }
    t.onmute = () => {
      if (raw.video === t) publish('video')
    }
    t.onunmute = () => {
      clearUnmuteTimer('video')
      if (raw.video === t) publish('video')
    }
  }
  // The chosen effect and adjustments survive bypass. Capture, the sender
  // and the outgoing preview all use the same effective camera mode.
  function setEffectsEnabled(enabled: boolean) {
    if (effectsEnabled.value === enabled) return
    effectsEnabled.value = enabled
    applyEffect(effect.value)
  }
  function applyEffect(next: Effect, file?: File) {
    if (file) photo = file
    effect.value = next
    if (mode.value === 'raw') {
      resizeCall(groupSize)
      clearFilter()
      // KEEP: on iPhone send the sensor track shown in the preview.
      // A clone can carry different dimensions (WebKit 262375).
      if (!outgoing) outgoing = appleMobile ? raw.video : raw.video?.clone()
      publish('video')
      return
    }
    // KEEP: retire every unfiltered sender synchronously before preparing
    // an effect, even during a queued ICE restart (phone-video.spec.ts).
    if (outgoing && outgoing === raw.video) {
      try {
        const nextSource = outgoing.clone()
        if (nextSource.readyState !== 'live') throw Error('Camera unavailable')
        bindCamera(nextSource)
        void listCameras()
      } catch {
        stop('video', 'unavailable')
        notify('Camera stopped. Tap Start video to try the background again.')
        return
      }
    }
    outgoing?.stop()
    outgoing = undefined
    // KEEP: resize the surviving track. The old one may be retired before
    // its constraints or lens list resolve (phone-video.spec.ts).
    resizeCall(groupSize)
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
          // KEEP: sample the latest slider value only when a frame is sent.
          // Reconfiguring on every drag discarded all but one of the frames
          // in a 1.4 s test (blur.spec.ts). Effect changes still use revisions.
          () => blur.value,
          () => budget.fps,
          (t) => {
            filtered = t
            processing.value = false
            publish('video')
          },
          fail,
        )
        pipeline.setAutoFrame(!!quality.autoFrame)
      } catch {
        fail()
        return
      }
    }
    pipeline.adjust({ ...touch })
    if (next === 'Aura') pipeline.setShade(shade)
    void pipeline.set(next, {
      file: photo,
      sceneFile: sceneById(sceneId.value).file,
      studioColor: studioColor.value,
      animatedId: animatedId.value,
    })
  }
  function applyScene(id: SceneId) {
    sceneId.value = id
    applyEffect('Scene')
  }
  function applyStudio(color?: string) {
    if (color) studioColor.value = color
    applyEffect('Studio')
  }
  function setStudioColor(color: string) {
    studioColor.value = color
    if (effect.value === 'Studio' && effectsEnabled.value) pipeline?.setStudioColor(color)
  }
  function applyAnimated(id: AnimatedId) {
    animatedId.value = id
    applyEffect('Animated')
  }
  async function toggle(
    kind: MediaKind,
    deviceId?: string,
    swap = false,
    opposite?: 'user' | 'environment',
    restoring = false,
  ) {
    if (
      !swap &&
      !restoring &&
      (raw[kind] ||
        ['starting', 'on', 'paused'].includes(state[kind]) ||
        (kind === 'video' && switching.value))
    ) {
      stop(kind)
      return
    }
    if (!secure) {
      notify('Open Ripple over HTTPS or localhost to use your camera and microphone.')
      return
    }
    const id = ++version[kind]
    clearUnmuteTimer(kind)
    interrupted[kind] = false
    if (!swap) {
      state[kind] = 'starting'
      changed(kind)
    }
    const requested = budget
    const micRequest = audioVersion
    const video: MediaTrackConstraints = constraints()
    if (!deviceId && !swap && kind === 'video' && chosenCamera.value) deviceId = chosenCamera.value
    if (deviceId && kind === 'video') {
      video.deviceId = { exact: deviceId }
      delete video.facingMode
    } else if (!opposite && kind === 'video' && mobile()) {
      // Force the requested lens (front/inside by default) on mobile browsers so iOS Safari
      // does not opportunistically pick the rear wide camera to satisfy resolution ideals.
      video.facingMode = { exact: facing.value }
    }
    if (opposite) {
      delete video.deviceId
      video.facingMode = { exact: opposite }
    }
    const audio: MediaTrackConstraints = audioSettings()
    const input = kind === 'audio' && swap ? deviceId : micId.value
    if (input) audio.deviceId = { exact: input }
    try {
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia(kind === 'audio' ? { audio } : { video })
      } catch (e) {
        if (
          kind === 'audio' &&
          audio.deviceId &&
          id === version.audio &&
          !swap &&
          ['NotFoundError', 'OverconstrainedError'].includes((e as Error).name)
        ) {
          delete audio.deviceId
          micId.value = ''
          stream = await navigator.mediaDevices.getUserMedia({ audio })
          routes.error.value = 'Saved microphone unavailable. Using the system default.'
        } else if (
          kind === 'video' &&
          restoring &&
          video.deviceId &&
          id === version.video &&
          ['NotFoundError', 'OverconstrainedError'].includes((e as Error).name)
        ) {
          stream = await navigator.mediaDevices.getUserMedia({ video: constraints() })
        } else if (
          kind === 'video' &&
          !deviceId &&
          !opposite &&
          id === version.video &&
          ['NotFoundError', 'OverconstrainedError'].includes((e as Error).name)
        ) {
          video.facingMode = { ideal: facing.value }
          stream = await navigator.mediaDevices.getUserMedia({ video })
        } else {
          if (
            !opposite ||
            !deviceId ||
            id !== version.video ||
            !['NotFoundError', 'OverconstrainedError'].includes((e as Error).name)
          )
            throw e
          delete video.facingMode
          video.deviceId = { exact: deviceId }
          stream = await navigator.mediaDevices.getUserMedia({ video })
        }
      }
      if (id !== version[kind]) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const t = stream.getTracks()[0]
      t.onended = () => {
        if (t !== raw[kind] && t !== adjusting) return
        if (document.hidden) {
          const saved =
            kind === 'video' ? chosenCamera.value || t.getSettings().deviceId : micId.value || undefined
          stop(kind, 'paused')
          interrupted[kind] = true
          interruptedDevice[kind] = saved
          return
        }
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
      grants[kind] = 'Allowed'
      if (kind === 'video') {
        bindCamera(t)
        readRate(t)
        describeCamera(t)
        void listCameras()
        applyEffect(effect.value)
      } else {
        const previous = raw.audio
        if (previous) t.enabled = previous.enabled
        raw.audio = t
        if (swap) routes.selectMic(input ?? '')
        routes.actual.value = t.getSettings()
        previous?.stop()
        t.onmute = () => {
          if (raw.audio === t) publish('audio')
        }
        t.onunmute = () => {
          clearUnmuteTimer('audio')
          if (raw.audio === t) publish('audio')
        }
        void listCameras()
        if (micRequest !== audioVersion) retuneAudio()
        publish(kind)
      }
    } catch (error) {
      if (id !== version[kind]) return
      if (kind === 'audio' && swap && raw.audio?.readyState === 'live') {
        routes.error.value = 'Could not switch microphone. The previous microphone is still selected.'
        return
      }
      const blocked =
        error instanceof DOMException && ['SecurityError', 'NotAllowedError'].includes(error.name)
      if (restoring && document.hidden && !blocked) {
        stop(kind, 'paused')
        interrupted[kind] = true
        interruptedDevice[kind] = deviceId
        return
      }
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
  async function listCameras(change?: Event) {
    const source = raw.video,
      serial = ++listing
    try {
      const list = await navigator.mediaDevices.enumerateDevices()
      if (serial !== listing || disposed) return
      routes.update(list, change?.type === 'devicechange')
      if (raw.audio) routes.actual.value = raw.audio.getSettings()
      cameras = Array.from(
        new Map(
          list.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d) => [d.deviceId, d]),
        ).values(),
      )
      const current = source?.getSettings().deviceId
      if (chosenCamera.value && !cameras.some((c) => c.deviceId === chosenCamera.value))
        chosenCamera.value = ''
      const selected = current || chosenCamera.value || cameras[0]?.deviceId
      cameraChoices.value = cameras.map((camera, i) => ({
        id: camera.deviceId,
        label: camera.label || 'Camera ' + (i + 1),
        selected: camera.deviceId === selected,
      }))
      if (!source || source !== raw.video) return
      describeCamera(source)
      canFlip.value = cameras.length > 1
    } catch {
      if (source && source === raw.video && serial === listing && !switching.value) canFlip.value = false
    }
  }
  async function retryCamera() {
    if (!raw.video || switching.value) return
    const current = raw.video.getSettings().deviceId
    stop('video')
    await toggle('video', cameras.some((d) => d.deviceId === current) ? current : undefined)
  }
  // KEEP: hold the last displayed frame and reserve the switch button's slot
  // until the new lens supplies pixels. The three-lens test delays that grant.
  async function flip() {
    if (!raw.video || !canFlip.value || switching.value) return
    const opposite = direction && mobile() ? (direction === 'user' ? 'environment' : 'user') : undefined
    chosenCamera.value = ''
    await switchTo(nextCamera?.deviceId, opposite)
  }
  async function setFacing(next: 'user' | 'environment') {
    if (switching.value) return
    chosenCamera.value = ''
    if (!raw.video) {
      facing.value = next
      cameraLabel.value = next === 'user' ? 'Front' : 'Back'
      flipLabel.value = next === 'user' ? 'Back' : 'Front'
      return
    }
    if (direction === next || (!direction && facing.value === next)) return
    const currentId = raw.video.getSettings().deviceId
    const match = cameras.find((c) => c.deviceId !== currentId && lens(c.label) === next)
    await switchTo(match?.deviceId ?? nextCamera?.deviceId, next)
  }
  async function switchTo(id?: string, opposite?: 'user' | 'environment') {
    switching.value = true
    const generation = version.video
    // Allow the tile to keep its last displayed frame before releasing the lens.
    await nextTick()
    if (generation !== version.video || !switching.value) return
    stop('video', 'off', true)
    await toggle('video', id, true, opposite)
  }
  function selectMic(device: string) {
    const previous = raw.audio
    if (previous?.enabled) {
      // KEEP: save the new mic only after successful capture. An early
      // save made a failed selection impossible to retry (audio-routes.spec.ts).
      if (device === previous.getSettings().deviceId || (!device && !micId.value)) {
        version.audio++
        routes.selectMic(device)
        return
      }
      void toggle('audio', device, true)
      return
    }
    routes.selectMic(device)
    if (previous) {
      // Choosing a new input while muted must never open it.
      stop('audio')
    } else if (state.audio === 'starting') {
      stop('audio')
      void toggle('audio')
    }
  }
  function finishSwitch() {
    if (switching.value && !raw.video) {
      stop('video', 'unavailable')
      notify('Camera switch timed out. Tap Start video to try again.')
      return
    }
    switching.value = false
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
          const used = !!raw[kind] || ['starting', 'on', 'paused'].includes(state[kind])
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
  function reacquire(kind: MediaKind) {
    if (disposed || document.hidden || (kind === 'video' && switching.value)) return
    const saved =
      interruptedDevice[kind] ?? (kind === 'video' ? raw.video?.getSettings().deviceId : undefined)
    interrupted[kind] = false
    delete interruptedDevice[kind]
    if (raw[kind]) stop(kind, 'paused', true)
    const preferred =
      kind === 'video' && saved && (!cameras.length || cameras.some((d) => d.deviceId === saved))
        ? saved
        : undefined
    void toggle(kind, preferred, false, undefined, true)
  }
  function handleVisibility() {
    if (disposed) return
    if (document.hidden) {
      backgrounded = true
      for (const kind of kinds) clearUnmuteTimer(kind)
      return
    }
    const fromBackground = backgrounded
    backgrounded = false
    for (const kind of kinds) {
      const current = raw[kind]
      if (
        interrupted[kind] ||
        (fromBackground &&
          current?.readyState === 'ended' &&
          ['on', 'paused', 'starting'].includes(state[kind]))
      ) {
        reacquire(kind)
      } else if (
        fromBackground &&
        current?.readyState === 'live' &&
        current.muted &&
        !(kind === 'video' && switching.value)
      ) {
        clearUnmuteTimer(kind)
        unmuteTimers[kind] = window.setTimeout(() => {
          delete unmuteTimers[kind]
          if (
            !disposed &&
            !document.hidden &&
            raw[kind] === current &&
            current.readyState === 'live' &&
            current.muted &&
            !(kind === 'video' && switching.value)
          )
            reacquire(kind)
        }, 1800)
      }
    }
  }
  function close() {
    for (const kind of kinds) stop(kind)
    resizeCall(0)
    facing.value = 'user'
    chosenCamera.value = ''
    direction = nextCamera = undefined
    cameras = []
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
      if (speakerId.value || micId.value) void listCameras()
      navigator.mediaDevices.addEventListener?.('devicechange', listCameras)
      document.addEventListener('visibilitychange', handleVisibility)
      window.addEventListener('pageshow', handleVisibility)
      window.addEventListener('focus', handleVisibility)
    }
  })
  onUnmounted(() => {
    disposed = true
    for (const kind of kinds) clearUnmuteTimer(kind)
    navigator.mediaDevices?.removeEventListener?.('devicechange', listCameras)
    document.removeEventListener('visibilitychange', handleVisibility)
    window.removeEventListener('pageshow', handleVisibility)
    window.removeEventListener('focus', handleVisibility)
    watchers.forEach((s) => (s.onchange = null))
    close()
  })
  return {
    state,
    canFlipLabel: flipLabel,
    cameraLabel,
    switching,
    finishSwitch,
    listAudio: listCameras,
    cameraChoices,
    selectCamera,
    selectMic,
    routes,
    release: stop,
    micId,
    speakerId,
    permissionsReady: () => checks,
    grants,
    setShade,
    resizeCall,
    retuneAudio,
    setAutoFrame: (on: boolean) => {
      quality.autoFrame = on
      pipeline?.setAutoFrame(on)
      if (on && mode.value === 'raw' && raw.video) void applyEffect('Original')
    },
    canFlip,
    preview,
    rawVideo,
    micTrack: () => raw.audio,
    mode,
    cameraRate,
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
    applyScene,
    applyStudio,
    setStudioColor,
    applyAnimated,
    sceneId,
    studioColor,
    animatedId,
    effectsEnabled,
    setEffectsEnabled,
    discardPhoto: () => {
      photo = undefined
    },
    flip,
    setFacing,
    facing,
    effect,
    blur,
  }
}
