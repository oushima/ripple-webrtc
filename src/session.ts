import { onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import type { useDevices } from './devices'
import type { Options } from './library'
import { createPresenterOverlay, type OverlayMode, type PresenterCompositor } from './presenterOverlay'

export function usePresentation(
  warn: (message: string) => void,
  cameraTrack?: () => MediaStreamTrack | null,
) {
  const supported = typeof navigator.mediaDevices?.getDisplayMedia === 'function'
  const rawStream = shallowRef<MediaStream>()
  const stream = shallowRef<MediaStream>()
  const shareAudio = ref(true)
  const hasAudio = ref(false)
  const overlayMode = ref<OverlayMode>('off')
  const sourceKind = ref<'screen' | 'camera' | ''>('')
  let compositor: PresenterCompositor | undefined
  let revision = 0
  const pending = ref(false)

  function rebuildOutput() {
    compositor?.stop()
    compositor = undefined
    const raw = rawStream.value
    if (!raw) {
      stream.value = undefined
      return
    }
    const video = raw.getVideoTracks()[0]
    if (!video || video.readyState === 'ended') {
      stream.value = undefined
      return
    }
    if (sourceKind.value === 'screen' && overlayMode.value !== 'off') {
      compositor = createPresenterOverlay(video, cameraTrack?.() ?? null, overlayMode.value)
      const combined = new MediaStream(compositor.stream.getVideoTracks())
      for (const a of raw.getAudioTracks()) combined.addTrack(a)
      stream.value = combined
    } else {
      stream.value = raw
    }
  }

  watch(overlayMode, () => {
    if (!rawStream.value || sourceKind.value !== 'screen') return
    if (compositor && overlayMode.value !== 'off') {
      compositor.setMode(overlayMode.value)
    } else {
      rebuildOutput()
    }
  })

  function syncCamera(track: MediaStreamTrack | null) {
    compositor?.setCamera(track)
  }

  function stop() {
    revision++
    pending.value = false
    compositor?.stop()
    compositor = undefined
    const former = rawStream.value
    rawStream.value = undefined
    stream.value = undefined
    hasAudio.value = false
    sourceKind.value = ''
    former?.getTracks().forEach((t) => t.stop())
  }

  async function toggle(withAudio?: boolean) {
    if (rawStream.value || pending.value) {
      stop()
      return
    }
    const useAudio = withAudio ?? shareAudio.value
    const id = ++revision
    pending.value = true
    try {
      const next = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 } },
        audio: useAudio
          ? ({
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            } as MediaTrackConstraints)
          : false,
      })
      if (id !== revision) {
        next.getTracks().forEach((t) => t.stop())
        return
      }
      const track = next.getVideoTracks()[0]
      if (!track || track.readyState === 'ended') {
        next.getTracks().forEach((t) => t.stop())
        return
      }
      if ('contentHint' in track) track.contentHint = 'detail'
      track.onended = () => {
        if (id === revision) stop()
      }
      rawStream.value = next
      hasAudio.value = next.getAudioTracks().length > 0
      sourceKind.value = 'screen'
      rebuildOutput()
    } catch (e) {
      if (id === revision && (e as Error).name !== 'NotAllowedError')
        warn('Screen sharing is unavailable. Check your browser permissions.')
    } finally {
      if (id === revision) pending.value = false
    }
  }

  async function startSecondCamera(deviceId?: string) {
    if (rawStream.value || pending.value) stop()
    const id = ++revision
    pending.value = true
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        video: deviceId ? { deviceId: { exact: deviceId } } : true,
        audio: false,
      })
      if (id !== revision) {
        next.getTracks().forEach((t) => t.stop())
        return
      }
      const track = next.getVideoTracks()[0]
      if (!track || track.readyState === 'ended') {
        next.getTracks().forEach((t) => t.stop())
        return
      }
      track.onended = () => {
        if (id === revision) stop()
      }
      rawStream.value = next
      hasAudio.value = false
      sourceKind.value = 'camera'
      rebuildOutput()
    } catch (e) {
      if (id === revision && (e as Error).name !== 'NotAllowedError')
        warn('Could not start second camera. Check camera permissions.')
    } finally {
      if (id === revision) pending.value = false
    }
  }

  onBeforeUnmount(stop)
  return {
    supported,
    stream,
    rawStream,
    shareAudio,
    hasAudio,
    overlayMode,
    sourceKind,
    syncCamera,
    stop,
    toggle,
    startSecondCamera,
    pending,
  }
}
export function useShortcuts(
  active: Ref<boolean>,
  devices: ReturnType<typeof useDevices>,
  prefs: Options,
  raise: () => void,
  cameraLocked: Ref<boolean>,
) {
  let holding = false
  function release() {
    if (!holding) return
    holding = false
    devices.release('audio')
  }
  function key(e: KeyboardEvent) {
    if (e.code === 'Space' && e.type === 'keyup') {
      release()
      return
    }
    if (
      !active.value ||
      e.type === 'keyup' ||
      e.repeat ||
      e.isComposing ||
      document.querySelector('dialog:modal') ||
      (e.target instanceof Element && e.target.closest('input,textarea,[contenteditable=true]'))
    )
      return
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      if (e.code === 'KeyD') void devices.toggle('audio')
      else if (e.code === 'KeyE' && !cameraLocked.value) void devices.toggle('video')
      else if (e.shiftKey && e.code === 'KeyH') raise()
      else return
    } else if (
      e.code === 'Space' &&
      prefs.push &&
      !holding &&
      devices.state.audio === 'off' &&
      !(e.target instanceof Element && e.target.closest('button,a'))
    ) {
      holding = true
      void devices.toggle('audio')
    } else if (e.shiftKey && e.code === 'KeyR') {
      const modes = ['Off', 'Sound', 'All reactions', 'With names']
      prefs.announce = modes[(modes.indexOf(prefs.announce) + 1) % modes.length]
    } else return
    e.preventDefault()
  }
  watch(active, (live, _, cleanup) => {
    if (!live) return
    addEventListener('keydown', key)
    addEventListener('keyup', key)
    addEventListener('blur', release)
    cleanup(() => {
      release()
      removeEventListener('keydown', key)
      removeEventListener('keyup', key)
      removeEventListener('blur', release)
    })
  })
}
export function useTimer(active: Ref<boolean>, done: () => void) {
  const seconds = ref(0),
    running = ref(false)
  let deadline = 0,
    timer = 0
  function clear() {
    window.clearTimeout(timer)
    running.value = false
    seconds.value = 0
  }
  function tick() {
    seconds.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
    if (seconds.value > 0)
      timer = window.setTimeout(tick, deadline - Date.now() - (seconds.value - 1) * 1000 + 5)
    else {
      clear()
      done()
    }
  }
  function start(total: number) {
    clear()
    if (!active.value || !Number.isInteger(total) || total <= 0 || total > 359999) return
    running.value = true
    deadline = Date.now() + total * 1000
    tick()
  }
  watch(active, clear)
  onBeforeUnmount(clear)
  return { start, clear, seconds, running }
}
