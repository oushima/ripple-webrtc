import { computed, watch, watchEffect, onBeforeUnmount, type Ref } from 'vue'
import { createElement, Mic, MicOff, Video, VideoOff, PhoneOff, type IconNode } from 'lucide'
import type { Person } from './call'
import { hue } from './aura'

// A floating mini call, as Google Meet and FaceTime offer when the call's tab
// is left. Chrome opens it by itself when the page registers the Media
// Session "enterpictureinpicture" action and the call uses the camera or
// microphone; the browser asks the person first. The same window opens from
// Call options. It shows the person speaking (or yourself when alone) and the
// microphone, camera and End controls. Audio keeps playing from the main page.
type PictureWindowApi = {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>
}
const api = (window as Window & { documentPictureInPicture?: PictureWindowApi }).documentPictureInPicture
export const pipSupported = !!api

interface Options {
  active: Ref<boolean>
  ringing?: Ref<boolean>
  people: Ref<Person[]>
  talking: Ref<string[]>
  featured: Ref<string[]>
  self: () => { stream?: MediaStream; name: string; video: boolean }
  mic: () => boolean
  camera: () => boolean
  toggle: (kind: 'audio' | 'video') => void
  end: () => void
}

const style = `
:root { color-scheme: dark; }
html, body { margin: 0; height: 100%; overflow: hidden; background: #000; color: #fff;
  font: 500 13px/18px -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
  -webkit-font-smoothing: antialiased; user-select: none; }
main { position: relative; height: 100%; display: grid; place-items: center;
  background: radial-gradient(70% 55% at 28% 30%, hsl(var(--hue) 62% 72% / 0.9), transparent 70%),
    radial-gradient(60% 65% at 78% 72%, hsl(var(--hue) 58% 64% / 0.8), transparent 70%),
    hsl(var(--hue) 45% 92%); }
video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
video.mirror { transform: scaleX(-1); }
video[hidden], .avatar[hidden] { display: none; }
.avatar { width: 76px; height: 76px; border-radius: 50%; display: grid; place-items: center;
  font: 600 32px/1 -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.18);
  background: linear-gradient(165deg, hsl(var(--hue) 70% 46%), hsl(var(--hue) 72% 32%) 55%,
    hsl(var(--hue) 78% 24%)); }
.name { position: absolute; left: 10px; top: 10px; max-width: calc(100% - 20px); padding: 4px 10px;
  border-radius: 12px; background: rgb(0 0 0 / 0.45); -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px); white-space: nowrap; overflow: hidden; }
nav { position: absolute; left: 50%; bottom: 10px; translate: -50% 0; display: flex; gap: 8px;
  padding: 6px; border-radius: 28px; background: rgb(40 40 44 / 0.62);
  -webkit-backdrop-filter: blur(24px) saturate(180%); backdrop-filter: blur(24px) saturate(180%);
  box-shadow: 0 0 0 0.5px rgb(255 255 255 / 0.14), inset 0 0.5px 0 rgb(255 255 255 / 0.18); }
button { all: unset; box-sizing: border-box; cursor: pointer; width: 40px; height: 40px;
  border-radius: 20px; display: grid; place-items: center; background: rgb(255 255 255 / 0.14);
  color: #fff; transition: background-color 160ms ease, color 160ms ease,
  scale 300ms cubic-bezier(0.2, 0.8, 0.2, 1); }
button:active { scale: 0.94; }
button.off { background: rgb(255 255 255 / 0.14); color: #ff453a; }
button.end { width: 52px; background: #ff3b30; }
button svg { width: 20px; height: 20px; }
button:focus-visible { outline: 2px solid #3dd68c; outline-offset: 2px; }
@media (hover: hover) {
  button:hover { background: rgb(255 255 255 / 0.24); }
  button.off:hover { background: rgb(255 255 255 / 0.24); }
  button.end:hover { background: #ff5147; }
}
@media (prefers-reduced-motion: reduce) { button { transition: none; } }
`

function icon(node: IconNode) {
  return createElement(node, { 'stroke-width': '2.1', 'aria-hidden': 'true' })
}

type PipVideo = HTMLVideoElement & {
  autoPictureInPicture?: boolean
  webkitSupportsPresentationMode?: (mode: 'picture-in-picture' | 'inline') => boolean
  webkitSetPresentationMode?: (mode: 'picture-in-picture' | 'inline') => void
  webkitPresentationMode?: string
}
type RichMediaSession = MediaSession & {
  setMicrophoneActive?: (active: boolean) => void
  setCameraActive?: (active: boolean) => void
}
type WakeSentinel = { released?: boolean; release: () => Promise<void> }

export function useCallPip(o: Options) {
  let win: Window | undefined
  let autoVideo: PipVideo | undefined
  let automatic = false
  let stop: (() => void) | undefined
  let screenLock: WakeSentinel | undefined
  let releaseWebLock: (() => void) | undefined
  let lockEpoch = 0

  function primaryRemoteId() {
    const remote = o.people.value.filter((p) => p.video === 'on')
    const pick =
      remote.find((p) => o.talking.value.includes(p.id)) ??
      remote.find((p) => o.featured.value.includes(p.id)) ??
      remote[0]
    return pick?.id ?? ''
  }

  function findRemoteVideo(memberId?: string): PipVideo | undefined {
    if (typeof document === 'undefined') return undefined
    if (memberId) {
      const exact = document.querySelector<PipVideo>(`.tile[data-member="${memberId}"] video`)
      if (exact && exact.readyState >= 2 && exact.videoWidth > 0) return exact
    }
    const candidates = Array.from(document.querySelectorAll<PipVideo>('.tile:not(.local).live video'))
    return candidates.find((v) => v.readyState >= 2 && v.videoWidth > 0)
  }

  function subject() {
    const remote = o.people.value
    const pick =
      remote.find((p) => o.talking.value.includes(p.id)) ??
      remote.find((p) => o.featured.value.includes(p.id)) ??
      remote[0]
    if (pick)
      return {
        stream: pick.stream,
        name: pick.name || 'Guest',
        mirror: false,
        video: pick.video === 'on',
        hue: hue(pick.shade),
      }
    const me = o.self()
    return { stream: me.stream, name: me.name || 'You', mirror: true, video: me.video, hue: hue(0) }
  }

  function close() {
    stop?.()
    stop = undefined
    win?.close()
    win = undefined
    if (autoVideo) {
      if (document.pictureInPictureElement === autoVideo)
        void document.exitPictureInPicture().catch(() => {})
      else if (autoVideo.webkitPresentationMode === 'picture-in-picture')
        autoVideo.webkitSetPresentationMode?.('inline')
      autoVideo = undefined
    }
    automatic = false
  }

  function build(w: Window) {
    const doc = w.document
    doc.title = 'Ripple call'
    const sheet = doc.createElement('style')
    sheet.textContent = style
    doc.head.append(sheet)
    const main = doc.createElement('main')
    const video = doc.createElement('video')
    video.autoplay = video.muted = video.playsInline = true
    const avatar = doc.createElement('div')
    avatar.className = 'avatar'
    const name = doc.createElement('span')
    name.className = 'name'
    const nav = doc.createElement('nav')
    const mic = doc.createElement('button')
    const camera = doc.createElement('button')
    const end = doc.createElement('button')
    for (const b of [mic, camera, end]) b.type = 'button'
    end.className = 'end'
    end.setAttribute('aria-label', 'End call')
    end.append(icon(PhoneOff))
    mic.onclick = () => o.toggle('audio')
    camera.onclick = () => o.toggle('video')
    end.onclick = () => {
      o.end()
      close()
    }
    nav.append(mic, camera, end)
    main.append(video, avatar, name, nav)
    doc.body.append(main)
    let shown: MediaStream | undefined
    stop = watchEffect(() => {
      const s = subject()
      if (s.stream !== shown) {
        shown = s.stream
        video.srcObject = s.stream ?? null
        void video.play().catch(() => {})
      }
      main.style.setProperty('--hue', String(s.hue))
      video.hidden = !s.video
      video.classList.toggle('mirror', s.mirror)
      avatar.hidden = s.video
      avatar.textContent = s.name.slice(0, 1).toUpperCase()
      name.textContent = s.name
      const on = o.mic()
      mic.classList.toggle('off', !on)
      mic.setAttribute('aria-label', on ? 'Mute' : 'Unmute')
      mic.replaceChildren(icon(on ? Mic : MicOff))
      const live = o.camera()
      camera.classList.toggle('off', !live)
      camera.setAttribute('aria-label', live ? 'Stop video' : 'Start video')
      camera.replaceChildren(icon(live ? Video : VideoOff))
    })
    w.addEventListener('pagehide', () => {
      stop?.()
      stop = undefined
      win = undefined
      automatic = false
    })
  }

  async function open(auto = false) {
    if (!o.active.value) return
    if (win && !win.closed) return win.focus()
    if (!api) {
      const video = findRemoteVideo(primaryRemoteId())
      if (
        !video ||
        document.pictureInPictureElement ||
        video.webkitPresentationMode === 'picture-in-picture'
      )
        return
      try {
        if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') {
          await video.requestPictureInPicture()
          autoVideo = auto ? video : undefined
          automatic = auto
        } else if (
          video.webkitSetPresentationMode &&
          video.webkitSupportsPresentationMode?.('picture-in-picture')
        ) {
          video.webkitSetPresentationMode('picture-in-picture')
          autoVideo = auto ? video : undefined
          automatic = auto
        }
      } catch {
        autoVideo = undefined
      }
      return
    }
    try {
      const w = await api.requestWindow({ width: 320, height: 300 })
      if (!o.active.value) return w.close()
      win = w
      automatic = auto
      build(w)
    } catch {
      win = undefined
    }
  }

  async function syncScreenWakeLock() {
    const epoch = ++lockEpoch
    const keepAwake = o.active.value || Boolean(o.ringing?.value)
    if (!keepAwake || document.hidden) {
      const current = screenLock
      screenLock = undefined
      if (current && !current.released) await current.release().catch(() => {})
      return
    }
    if (screenLock && !screenLock.released) return
    const wakeApi = (
      navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeSentinel> } }
    ).wakeLock
    if (!window.isSecureContext || !wakeApi?.request) return
    try {
      const sentinel = await wakeApi.request('screen')
      if (epoch !== lockEpoch || !(o.active.value || Boolean(o.ringing?.value)) || document.hidden) {
        await sentinel.release().catch(() => {})
        return
      }
      screenLock = sentinel
    } catch {
      /* Screen Wake Lock may be disallowed by battery saver or policy. */
    }
  }

  function acquireBackgroundLock(on: boolean) {
    releaseWebLock?.()
    releaseWebLock = undefined
    if (!on || !window.isSecureContext || !navigator.locks?.request) return
    try {
      void navigator.locks
        .request(
          'ripple-active-call',
          { mode: 'shared' },
          () =>
            new Promise<void>((resolve) => {
              releaseWebLock = resolve
            }),
        )
        .catch(() => {})
    } catch {
      /* Ignore environments without Web Locks. */
    }
  }

  // Returning to the call's tab closes a window the browser opened by itself
  // and re-acquires the foreground screen wake lock.
  function visible() {
    if (document.visibilityState === 'visible' && automatic && (win || autoVideo)) close()
    void syncScreenWakeLock()
  }
  document.addEventListener('visibilitychange', visible)

  const session = navigator.mediaSession as RichMediaSession | undefined
  const enterAction = 'enterpictureinpicture' as MediaSessionAction
  const micAction = 'togglemicrophone' as MediaSessionAction
  const camAction = 'togglecamera' as MediaSessionAction
  const hangupAction = 'hangup' as MediaSessionAction

  function setHandler(name: MediaSessionAction, handler: MediaSessionActionHandler | null) {
    if (!session) return
    try {
      session.setActionHandler(name, handler)
    } catch {
      /* Unsupported MediaSession actions throw TypeError on older engines. */
    }
  }

  const targetId = computed(() => (o.active.value ? primaryRemoteId() : ''))

  // Keep OS MediaSession metadata and hardware mic/camera states synchronized
  // so Lock Screen, Control Center, Dynamic Island, Android notifications,
  // headsets, and native PiP controls stay live while backgrounded.
  const stopSessionSync = watchEffect(() => {
    if (!session) return
    if (!o.active.value) {
      try {
        session.playbackState = 'none'
        session.metadata = null
      } catch {
        /* Ignore read-only implementations. */
      }
      return
    }
    const names = o.people.value
      .map((p) => p.name?.trim() || 'Guest')
      .filter(Boolean)
      .slice(0, 2)
      .join(', ')
    try {
      session.playbackState = 'playing'
      if (typeof MediaMetadata === 'function') {
        const icon192 = new URL('icon-192.png', document.baseURI).href
        const icon512 = new URL('icon-512.png', document.baseURI).href
        session.metadata = new MediaMetadata({
          title: names ? 'Call with ' + names : 'Ripple call',
          artist: 'Ripple',
          artwork: [
            { src: icon192, sizes: '192x192', type: 'image/png' },
            { src: icon512, sizes: '512x512', type: 'image/png' },
          ],
        })
      }
      void Promise.resolve(session.setMicrophoneActive?.(o.mic())).catch(() => {})
      void Promise.resolve(session.setCameraActive?.(o.camera())).catch(() => {})
    } catch {
      /* Partial MediaSession support is fine. */
    }
  })

  watch(
    o.active,
    (on) => {
      if (!on) close()
      acquireBackgroundLock(on)
      void syncScreenWakeLock()
      setHandler(enterAction, on ? () => void open(true) : null)
      setHandler(micAction, on ? () => o.toggle('audio') : null)
      setHandler(camAction, on ? () => o.toggle('video') : null)
      setHandler(
        hangupAction,
        on
          ? () => {
              o.end()
              close()
            }
          : null,
      )
    },
    { immediate: true },
  )
  if (o.ringing) {
    watch(o.ringing, () => {
      void syncScreenWakeLock()
    })
  }
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', visible)
    stopSessionSync()
    acquireBackgroundLock(false)
    lockEpoch++
    const current = screenLock
    screenLock = undefined
    if (current && !current.released) void current.release().catch(() => {})
    close()
    for (const act of [enterAction, micAction, camAction, hangupAction]) setHandler(act, null)
    try {
      if (session) {
        session.playbackState = 'none'
        session.metadata = null
      }
    } catch {
      /* Ignore cleanup errors. */
    }
  })
  return { open: () => open(false), targetId }
}

// Dual-monitor secondary pop-out window (works across all desktop browsers, no Document PiP needed).
export function openDualMonitorWindow(
  getFeeds: () => Array<{
    id: string
    name: string
    stream?: MediaStream
    video: boolean
    screen?: boolean
  }>,
  active: Ref<boolean>,
) {
  const popup = window.open('', 'ripple-dual-monitor', 'width=1120,height=680,resizable=yes')
  if (!popup) return false
  popup.document.title = 'Ripple — Second Monitor'
  popup.document.head.innerHTML = `<style>
    html,body{margin:0;height:100%;background:#0a0b0e;color:#f5f5f7;font:500 13px/18px -apple-system,BlinkMacSystemFont,system-ui,sans-serif;overflow:hidden}
    .grid{display:grid;gap:10px;padding:12px;height:100%;box-sizing:border-box;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));align-content:center}
    .cell{position:relative;border-radius:16px;overflow:hidden;background:#16181d;aspect-ratio:16/9;display:grid;place-items:center}
    video{width:100%;height:100%;object-fit:contain;background:#000}
    .label{position:absolute;left:10px;bottom:10px;padding:4px 10px;border-radius:10px;background:rgba(0,0,0,0.58);backdrop-filter:blur(10px);font-size:12px}
  </style>`
  popup.document.body.innerHTML = '<div class="grid" id="grid"></div>'
  const grid = popup.document.getElementById('grid')!
  const els = new Map<string, { cell: HTMLDivElement; video: HTMLVideoElement; label: HTMLDivElement }>()

  const sync = () => {
    if (popup.closed) return
    const feeds = getFeeds().filter((f) => f.video && f.stream?.getVideoTracks().length)
    const liveIds = new Set(feeds.map((f) => f.id))
    for (const [id, item] of els) {
      if (!liveIds.has(id)) {
        item.video.srcObject = null
        item.cell.remove()
        els.delete(id)
      }
    }
    for (const feed of feeds) {
      let item = els.get(feed.id)
      if (!item) {
        const cell = popup.document.createElement('div')
        cell.className = 'cell'
        const video = popup.document.createElement('video')
        video.autoplay = true
        video.muted = true
        video.playsInline = true
        const label = popup.document.createElement('div')
        label.className = 'label'
        cell.append(video, label)
        grid.append(cell)
        item = { cell, video, label }
        els.set(feed.id, item)
      }
      item.label.textContent = feed.screen ? `${feed.name} · Screen` : feed.name
      if (item.video.srcObject !== feed.stream) {
        item.video.srcObject = feed.stream ?? null
        void item.video.play().catch(() => {})
      }
    }
  }

  const stopWatch = watch(active, (on) => {
    if (!on && !popup.closed) popup.close()
  })
  const interval = window.setInterval(() => {
    if (popup.closed) {
      window.clearInterval(interval)
      stopWatch()
      return
    }
    sync()
  }, 500)
  sync()
  return true
}
