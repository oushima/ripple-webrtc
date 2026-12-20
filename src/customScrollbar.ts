// Global macOS-style overlay scrollbar for all scrollable panels across Ripple.
// - Automatically discovers ANY scrollable container (modals, sheets, sidebars, lists, timelines)
// - Never overlaps content (sits in outer right margin with clean content inset)
// - Respects container & ancestor rounded corners (never scrolls past the curve)
// - Elastic rubber-band thumb compression when top/bottom boundary is overscrolled
// - Auto-fades when idle, widens & stays visible on hover or thumb drag

const SCROLL_SELECTOR = [
  '.conversation',
  '.rail-body',
  '.sheet-scroll',
  '.settings-rail-list',
  '.reaction-grid',
  '.dock-inline-list',
  '.chat-dm-menu',
  '.slash-menu',
  '.mention-menu',
  '.slash-gif-tray',
  '.slash-sticker-tray',
  '.poll-composer',
  '.chat-react-picker-grid',
  '.menu-list',
  '.sticker-tray',
  '.home-content',
  '.preferences-body',
  '.stage.has-stage-pane > .board',
].join(',')

const CANDIDATE_SELECTOR = 'div, section, aside, main, ul, ol, nav, dialog'
const SKIP_TAGS = new Set([
  'HTML',
  'BODY',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'SVG',
  'CANVAS',
  'VIDEO',
  'IFRAME',
])

function isScrollableCandidate(el: HTMLElement): boolean {
  if (SKIP_TAGS.has(el.tagName)) return false
  if (el.classList.contains('mac-scrollbar') || el.classList.contains('mac-scrollbar-thumb'))
    return false
  if (el.matches(SCROLL_SELECTOR)) return true
  const ov = getComputedStyle(el).overflowY
  return ov === 'auto' || ov === 'scroll'
}

interface ManagedScroller {
  el: HTMLElement
  host: HTMLElement
  fixedInSelf: boolean
  track: HTMLDivElement
  thumb: HTMLDivElement
  hideTimer: number
  decayRaf: number
  updateRaf: number
  overTop: number
  overBottom: number
  lastDecayAt: number
  dragging: boolean
  hovered: boolean
  dragStartY: number
  dragStartScrollTop: number
  lastTrackH: number
  lastThumbH: number
  resizeObs: ResizeObserver
  mutObs: MutationObserver
  sync: () => void
  cleanup: () => void
}

const managed = new WeakMap<HTMLElement, ManagedScroller>()
const activeSet = new Set<ManagedScroller>()

function parsePx(value: string): number {
  const n = parseFloat(value)
  return Number.isFinite(n) ? n : 0
}

function findOverlayHost(el: HTMLElement): HTMLElement {
  const dlg = el.closest('dialog')
  let cur = el.parentElement
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const pos = getComputedStyle(cur).position
    if (pos !== 'static') return cur
    if (cur === dlg) return cur
    cur = cur.parentElement
  }
  return (dlg as HTMLElement | null) ?? document.body
}

function computeCornerInsets(el: HTMLElement, elRect: DOMRect): { top: number; bottom: number } {
  let topInset = 6
  let bottomInset = 6

  let cur: HTMLElement | null = el
  for (let depth = 0; depth < 5 && cur && cur !== document.body; depth++) {
    const style = getComputedStyle(cur)
    const tr = parsePx(style.borderTopRightRadius)
    const br = parsePx(style.borderBottomRightRadius)
    const rect = cur === el ? elRect : cur.getBoundingClientRect()

    if (tr > 4) {
      const distTop = elRect.top - rect.top
      if (distTop >= -2 && distTop < tr) {
        topInset = Math.max(topInset, Math.ceil(tr - Math.max(0, distTop)) * 0.78 + 2)
      }
    }
    if (br > 4) {
      const distBottom = rect.bottom - elRect.bottom
      if (distBottom >= -2 && distBottom < br) {
        bottomInset = Math.max(bottomInset, Math.ceil(br - Math.max(0, distBottom)) * 0.78 + 2)
      }
    }
    if (cur.tagName === 'DIALOG' || cur.classList.contains('meeting-panel')) break
    cur = cur.parentElement
  }

  const maxInset = Math.max(6, Math.floor(elRect.height * 0.22))
  return {
    top: Math.min(maxInset, Math.round(topInset)),
    bottom: Math.min(maxInset, Math.round(bottomInset)),
  }
}

function attachScroller(el: HTMLElement) {
  if (managed.has(el) || !el.isConnected) return
  const fixedInSelf = el.hasAttribute('popover')
  const host = fixedInSelf ? el : findOverlayHost(el)
  if (!host) return

  el.classList.add('mac-scroll-host')

  const track = document.createElement('div')
  track.className = fixedInSelf ? 'mac-scrollbar mac-scrollbar-fixed' : 'mac-scrollbar'
  track.setAttribute('aria-hidden', 'true')
  const thumb = document.createElement('div')
  thumb.className = 'mac-scrollbar-thumb'
  track.appendChild(thumb)
  host.appendChild(track)

  const state: ManagedScroller = {
    el,
    host,
    fixedInSelf,
    track,
    thumb,
    hideTimer: 0,
    decayRaf: 0,
    updateRaf: 0,
    overTop: 0,
    overBottom: 0,
    lastDecayAt: 0,
    dragging: false,
    hovered: false,
    dragStartY: 0,
    dragStartScrollTop: 0,
    lastTrackH: 0,
    lastThumbH: 0,
    resizeObs: new ResizeObserver(() => scheduleUpdate()),
    mutObs: new MutationObserver(() => scheduleUpdate()),
    sync: () => scheduleUpdate(),
    cleanup: () => {},
  }

  function reveal(hold = false) {
    track.classList.add('visible')
    clearTimeout(state.hideTimer)
    if (!hold && !state.dragging && !state.hovered) {
      state.hideTimer = window.setTimeout(() => {
        if (!state.dragging && !state.hovered && state.overTop < 0.5 && state.overBottom < 0.5) {
          track.classList.remove('visible')
        }
      }, 700)
    }
  }

  function update() {
    state.updateRaf = 0
    if (!el.isConnected || !host.isConnected) {
      detachScroller(el)
      return
    }
    const scrollH = el.scrollHeight
    const clientH = el.clientHeight
    const maxScroll = scrollH - clientH
    const elRect = el.getBoundingClientRect()

    if (elRect.width < 12 || elRect.height < 28 || maxScroll <= 2) {
      track.classList.remove('scrollable', 'visible')
      el.classList.remove('has-mac-scroll')
      track.style.height = '0px'
      return
    }

    const { top: topInset, bottom: bottomInset } = computeCornerInsets(el, elRect)
    const trackH = Math.max(0, elRect.height - topInset - bottomInset)
    if (trackH < 18) {
      track.classList.remove('scrollable', 'visible')
      el.classList.remove('has-mac-scroll')
      return
    }

    el.classList.add('has-mac-scroll')
    if (state.fixedInSelf) {
      track.style.top = `${Math.round(elRect.top + topInset)}px`
      track.style.left = `${Math.round(elRect.right - 12)}px`
    } else {
      const hostRect = host.getBoundingClientRect()
      const trackTop = elRect.top - hostRect.top - host.clientTop + topInset
      const trackLeft = elRect.right - hostRect.left - host.clientLeft - 12
      track.style.top = `${Math.round(trackTop)}px`
      track.style.left = `${Math.round(trackLeft)}px`
    }

    track.classList.add('scrollable')
    track.style.height = `${Math.round(trackH)}px`

    const scrollTop = el.scrollTop
    const nativeOverTop = scrollTop < 0 ? -scrollTop : 0
    const nativeOverBottom = scrollTop > maxScroll ? scrollTop - maxScroll : 0
    const totalOverTop = Math.max(nativeOverTop, state.overTop)
    const totalOverBottom = Math.max(nativeOverBottom, state.overBottom)

    const baseThumbH = Math.max(26, Math.min(trackH, (clientH / scrollH) * trackH))
    let thumbH = baseThumbH
    let thumbY: number

    if (totalOverTop > 0.5) {
      const compression = 1 / (1 + totalOverTop / 85)
      thumbH = Math.max(14, baseThumbH * compression)
      thumbY = 0
    } else if (totalOverBottom > 0.5) {
      const compression = 1 / (1 + totalOverBottom / 85)
      thumbH = Math.max(14, baseThumbH * compression)
      thumbY = trackH - thumbH
    } else {
      const progress = Math.min(1, Math.max(0, scrollTop / maxScroll))
      thumbY = progress * (trackH - thumbH)
    }

    state.lastTrackH = trackH
    state.lastThumbH = baseThumbH
    thumb.style.height = `${thumbH.toFixed(1)}px`
    thumb.style.transform = `translate3d(0, ${thumbY.toFixed(1)}px, 0)`
  }

  function scheduleUpdate() {
    if (!state.updateRaf) {
      state.updateRaf = requestAnimationFrame(update)
    }
  }

  function stepDecay(now: number) {
    state.decayRaf = 0
    const dt = state.lastDecayAt
      ? Math.min(0.05, Math.max(0.004, (now - state.lastDecayAt) / 1000))
      : 0.016
    state.lastDecayAt = now
    // Smooth, frame-rate independent macOS elastic rebound with zero stall delay.
    const factor = Math.exp(-15 * dt)
    state.overTop *= factor
    state.overBottom *= factor
    if (state.overTop < 0.35) state.overTop = 0
    if (state.overBottom < 0.35) state.overBottom = 0
    update()
    if (state.overTop > 0 || state.overBottom > 0) {
      state.decayRaf = requestAnimationFrame(stepDecay)
    } else {
      state.lastDecayAt = 0
      reveal(false)
    }
  }

  function startDecay() {
    if (!state.decayRaf) {
      state.lastDecayAt = performance.now()
      state.decayRaf = requestAnimationFrame(stepDecay)
    }
  }

  function onScroll() {
    if (el.scrollTop > 1) state.overTop = 0
    if (el.scrollTop < el.scrollHeight - el.clientHeight - 1) state.overBottom = 0
    update()
    reveal(false)
  }

  function onWheel(e: WheelEvent) {
    const maxScroll = el.scrollHeight - el.clientHeight
    if (maxScroll <= 2) return
    if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return
    const atTop = el.scrollTop <= 0.5
    const atBottom = el.scrollTop >= maxScroll - 0.5
    // Soft rubber-band resistance curve: immediate compression + instant spring expansion when eased.
    if (atTop && e.deltaY < 0) {
      state.overBottom = 0
      const step = (Math.abs(e.deltaY) * 0.48) / (1 + state.overTop / 70)
      state.overTop = Math.min(180, state.overTop + step)
      reveal(true)
      update()
      startDecay()
    } else if (atBottom && e.deltaY > 0) {
      state.overTop = 0
      const step = (Math.abs(e.deltaY) * 0.48) / (1 + state.overBottom / 70)
      state.overBottom = Math.min(180, state.overBottom + step)
      reveal(true)
      update()
      startDecay()
    } else {
      if (state.overTop > 0 && e.deltaY > 0) state.overTop = 0
      if (state.overBottom > 0 && e.deltaY < 0) state.overBottom = 0
    }
  }

  function onTrackEnter() {
    state.hovered = true
    track.classList.add('hovered')
    update()
    reveal(true)
  }

  function onTrackLeave() {
    state.hovered = false
    track.classList.remove('hovered')
    reveal(false)
  }

  function onTrackPointerDown(e: PointerEvent) {
    if (e.button !== 0) return
    const maxScroll = el.scrollHeight - el.clientHeight
    if (maxScroll <= 2) return
    e.preventDefault()
    e.stopPropagation()
    update()
    const thumbRect = thumb.getBoundingClientRect()
    const trackRect = track.getBoundingClientRect()
    if (e.clientY < thumbRect.top || e.clientY > thumbRect.bottom) {
      const clickRatio = Math.min(
        1,
        Math.max(
          0,
          (e.clientY - trackRect.top - state.lastThumbH / 2) /
            Math.max(1, state.lastTrackH - state.lastThumbH),
        ),
      )
      el.scrollTop = clickRatio * maxScroll
      update()
    }
    state.dragging = true
    state.dragStartY = e.clientY
    state.dragStartScrollTop = el.scrollTop
    track.classList.add('dragging')
    track.setPointerCapture(e.pointerId)
    reveal(true)
  }

  function onTrackPointerMove(e: PointerEvent) {
    if (!state.dragging) return
    const maxScroll = el.scrollHeight - el.clientHeight
    const travel = Math.max(1, state.lastTrackH - state.lastThumbH)
    const dy = e.clientY - state.dragStartY
    el.scrollTop = Math.min(maxScroll, Math.max(0, state.dragStartScrollTop + (dy / travel) * maxScroll))
    update()
  }

  function onTrackPointerUp(e: PointerEvent) {
    if (!state.dragging) return
    state.dragging = false
    track.classList.remove('dragging')
    if (track.hasPointerCapture(e.pointerId)) track.releasePointerCapture(e.pointerId)
    reveal(false)
  }

  el.addEventListener('scroll', onScroll, { passive: true })
  el.addEventListener('wheel', onWheel, { passive: true })
  track.addEventListener('pointerenter', onTrackEnter)
  track.addEventListener('pointerleave', onTrackLeave)
  track.addEventListener('pointerdown', onTrackPointerDown)
  track.addEventListener('pointermove', onTrackPointerMove)
  track.addEventListener('pointerup', onTrackPointerUp)
  track.addEventListener('pointercancel', onTrackPointerUp)

  state.resizeObs.observe(el)
  if (host !== document.body) state.resizeObs.observe(host)
  state.mutObs.observe(el, { childList: true, subtree: true, attributes: false })

  state.cleanup = () => {
    clearTimeout(state.hideTimer)
    cancelAnimationFrame(state.decayRaf)
    cancelAnimationFrame(state.updateRaf)
    state.resizeObs.disconnect()
    state.mutObs.disconnect()
    el.removeEventListener('scroll', onScroll)
    el.removeEventListener('wheel', onWheel)
    track.removeEventListener('pointerenter', onTrackEnter)
    track.removeEventListener('pointerleave', onTrackLeave)
    track.removeEventListener('pointerdown', onTrackPointerDown)
    track.removeEventListener('pointermove', onTrackPointerMove)
    track.removeEventListener('pointerup', onTrackPointerUp)
    track.removeEventListener('pointercancel', onTrackPointerUp)
    track.remove()
    el.classList.remove('mac-scroll-host', 'has-mac-scroll')
  }

  managed.set(el, state)
  activeSet.add(state)
  scheduleUpdate()
}

function detachScroller(el: HTMLElement) {
  const state = managed.get(el)
  if (!state) return
  state.cleanup()
  managed.delete(el)
  activeSet.delete(state)
}

function scanTree(root: ParentNode) {
  if (root instanceof HTMLElement && isScrollableCandidate(root)) {
    attachScroller(root)
  }
  const nodes = root.querySelectorAll<HTMLElement>(CANDIDATE_SELECTOR)
  for (const node of nodes) {
    if (isScrollableCandidate(node)) attachScroller(node)
  }
}

function attachAncestorsOnInteract(target: EventTarget | null) {
  let cur = target instanceof HTMLElement ? target : null
  while (cur && cur !== document.body && cur !== document.documentElement) {
    if (!managed.has(cur) && isScrollableCandidate(cur)) {
      attachScroller(cur)
    }
    cur = cur.parentElement
  }
}

function pruneDisconnected() {
  for (const state of [...activeSet]) {
    if (!state.el.isConnected || !state.host.isConnected) {
      detachScroller(state.el)
    }
  }
}

let installed = false

export function installCustomScrollbars() {
  if (installed || typeof document === 'undefined') return
  installed = true

  let scanTimer = 0
  const scheduleScan = () => {
    if (scanTimer) return
    scanTimer = requestAnimationFrame(() => {
      scanTimer = 0
      pruneDisconnected()
      scanTree(document)
      for (const state of activeSet) {
        state.sync()
      }
    })
  }

  const rootObs = new MutationObserver((records) => {
    let relevant = false
    for (const r of records) {
      if (
        r.target instanceof HTMLElement &&
        (r.target.classList.contains('mac-scrollbar') ||
          r.target.classList.contains('mac-scrollbar-thumb'))
      ) {
        continue
      }
      if (r.type === 'attributes') {
        relevant = true
        break
      }
      for (const n of r.addedNodes) {
        if (n instanceof HTMLElement && !n.classList.contains('mac-scrollbar')) {
          relevant = true
          break
        }
      }
      for (const n of r.removedNodes) {
        if (n instanceof HTMLElement && !n.classList.contains('mac-scrollbar')) {
          relevant = true
          break
        }
      }
      if (relevant) break
    }
    if (relevant) scheduleScan()
  })

  rootObs.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['open', 'class'],
  })

  window.addEventListener(
    'resize',
    () => {
      for (const state of activeSet) state.sync()
    },
    { passive: true },
  )

  document.addEventListener(
    'scroll',
    (e) => {
      attachAncestorsOnInteract(e.target)
    },
    { capture: true, passive: true },
  )

  document.addEventListener(
    'wheel',
    (e) => {
      attachAncestorsOnInteract(e.target)
    },
    { capture: true, passive: true },
  )

  scanTree(document)
}
