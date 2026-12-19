import { watch, watchEffect, onBeforeUnmount, type Ref } from 'vue'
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

export function useCallPip(o: Options) {
  let win: Window | undefined
  let automatic = false
  let stop: (() => void) | undefined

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
    if (!api) return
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

  // Returning to the call's tab closes a window the browser opened by itself.
  function visible() {
    if (document.visibilityState === 'visible' && automatic) close()
  }
  document.addEventListener('visibilitychange', visible)

  const session = navigator.mediaSession as MediaSession | undefined
  const action = 'enterpictureinpicture' as MediaSessionAction
  watch(
    o.active,
    (on) => {
      if (!on) close()
      if (!session || !api) return
      try {
        session.setActionHandler(action, on ? () => void open(true) : null)
      } catch {
        // Browsers without automatic picture in picture reject the action.
      }
    },
    { immediate: true },
  )
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', visible)
    close()
    try {
      session?.setActionHandler(action, null)
    } catch {
      // Same as above.
    }
  })
  return { open: () => open(false) }
}
