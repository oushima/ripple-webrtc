import { ref, watch, onBeforeUnmount, type Ref } from 'vue'

type Mode = 'picture-in-picture' | 'inline'
type Player = HTMLVideoElement & {
  webkitSupportsPresentationMode?: (mode: Mode) => boolean
  webkitSetPresentationMode?: (mode: Mode) => void
  webkitPresentationMode?: string
}

// Capability belongs to a particular playing video. A browser can offer
// system PiP for files but reject a live MediaStream.
function api(video: Player) {
  if (
    video.disablePictureInPicture ||
    video.readyState < 2 ||
    !video.videoWidth ||
    document.pictureInPictureEnabled === false
  )
    return
  try {
    if (
      video.webkitSupportsPresentationMode &&
      !video.webkitSupportsPresentationMode('picture-in-picture')
    )
      return
    if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function')
      return 'standard'
    if (video.webkitSetPresentationMode && video.webkitSupportsPresentationMode) return 'webkit'
  } catch {
    return
  }
}
function owns(video: Player) {
  return (
    document.pictureInPictureElement === video || video.webkitPresentationMode === 'picture-in-picture'
  )
}
async function exit(video: Player) {
  if (document.pictureInPictureElement === video) await document.exitPictureInPicture()
  else if (video.webkitPresentationMode === 'picture-in-picture')
    video.webkitSetPresentationMode?.('inline')
}

export function usePicture(player: Ref<HTMLVideoElement | undefined>, eligible: () => boolean) {
  const available = ref(false),
    active = ref(false),
    pending = ref(false),
    error = ref('')
  let latestRequest = 0
  let version = 0,
    timer = 0
  function clear() {
    window.clearTimeout(timer)
    error.value = ''
  }
  function refresh() {
    const video = player.value
    active.value = !!video && owns(video)
    available.value = !!video && eligible() && (active.value || !!api(video))
  }
  function detach(video: HTMLVideoElement) {
    version++
    clear()
    pending.value = active.value = available.value = false
    if (owns(video)) void exit(video).catch(() => {})
  }
  watch(
    [player, eligible],
    ([video, on], _, cleanup) => {
      if (!video || !on) return
      refresh()
      const events = [
        'enterpictureinpicture',
        'leavepictureinpicture',
        'webkitpresentationmodechanged',
        'resize',
        'playing',
      ]
      for (const event of events) video.addEventListener(event, refresh)
      cleanup(() => {
        for (const event of events) video.removeEventListener(event, refresh)
        detach(video)
      })
    },
    { flush: 'post' },
  )
  onBeforeUnmount(clear)
  async function toggle() {
    const video: Player | undefined = player.value
    if (!video || !eligible() || pending.value) return
    clear()
    const request = ++latestRequest
    const generation = version
    pending.value = true
    try {
      // Keep the request inside the tap's transient activation.
      if (owns(video)) await exit(video)
      else {
        const method = api(video)
        if (method === 'standard') await video.requestPictureInPicture()
        else if (method === 'webkit') video.webkitSetPresentationMode!('picture-in-picture')
        else throw Error('Unsupported')
      }
      if (generation !== version) {
        // KEEP: late permission for an old camera must not reopen it or
        // close a newer PiP request (focus.spec.ts).
        if (request === latestRequest) await exit(video)
        return
      }
      refresh()
    } catch {
      if (generation === version) {
        refresh()
        error.value = 'Picture in Picture is unavailable for this video.'
        timer = window.setTimeout(clear, 3500)
      }
    } finally {
      if (generation === version) pending.value = false
    }
  }
  return { available, active, pending, error, toggle }
}
