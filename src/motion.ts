import { onMounted, onBeforeUnmount, watch, nextTick, type Ref, type WatchSource } from 'vue'

// Shared motion for persistent controls and dialog geometry. Vue transitions
// own conditional children. Do not copy media, credentials or message contents.
export function useMotion(dialog: Ref<HTMLDialogElement | undefined>, changes: WatchSource[]) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const active = new Map<Element, Animation>()
  const cancel = (node: Element) => {
    active.get(node)?.cancel()
    active.delete(node)
  }
  const reset = () => {
    for (const node of active.keys()) cancel(node)
  }
  // KEEP: pagehide triggered three control animations during teardown.
  // WebKit can reject animations on a departing document (sounds.spec.ts).
  let leaving = false
  function leave() {
    leaving = true
    reset()
  }
  function restore() {
    leaving = false
  }
  let observer: ResizeObserver | undefined
  let visibility: MutationObserver | undefined
  let spring = 'ease-out'
  let springTime = 250
  function animate(node: HTMLElement, frames: Keyframe[]) {
    if (leaving) return
    cancel(node)
    const animation = node.animate(frames, { duration: springTime, easing: spring })
    active.set(node, animation)
    animation.onfinish = () => {
      if (active.get(node) === animation) active.delete(node)
    }
  }
  onMounted(() => {
    // Element.animate throws on an easing it cannot parse, where CSS only
    // drops the declaration. linear() springs need the settle time as duration.
    const root = getComputedStyle(document.documentElement)
    const curve = root.getPropertyValue('--spring').trim()
    if (curve && CSS.supports('transition-timing-function', curve)) spring = curve
    // KEEP: read the unit. The production build minifies 420ms to .42s, and
    // parseFloat alone gave 0.42 ms, so sheet heights snapped in one frame
    // (verify sheets-01, 18 Dec 2026).
    const time = root.getPropertyValue('--spring-time').trim()
    const amount = parseFloat(time)
    if (amount > 0) springTime = /ms$/.test(time) ? amount : /s$/.test(time) ? amount * 1000 : amount
    reduced.addEventListener('change', reset)
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', restore)
    let height = 0
    // A close and a new open may land between resize deliveries. Never
    // scale a newly opened sheet from an unrelated dialog's old bounds.
    visibility = new MutationObserver(() => {
      height = 0
      if (dialog.value) cancel(dialog.value)
    })
    if (dialog.value) visibility.observe(dialog.value, { attributes: true, attributeFilter: ['open'] })
    // KEEP: animate the dialog's height, never a vertical scale. The scale
    // drew text, the close button and the corners squashed (scaleY 0.446 on
    // Invite someone at 390 px, title 12.5 px tall instead of 28; Settings to
    // Display name stretched it to 1.515). Content clips inside the moving
    // edge instead. Resize deliveries caused by this animation are ignored;
    // when it ends, any change that arrived meanwhile animates from there.
    // Evidence: ripple-visual-audit 17 Dec 2026, findings sheets-02 and
    // motion-01. The animation still starts at the real previous edge.
    let settle: (() => void) | undefined
    const resize = (el: HTMLDialogElement, prev: number, next: number) => {
      if (!el.open || reduced.matches || el.classList.contains('closing')) return
      if (!prev || !next || Math.abs(next - prev) < 3) return
      // KEEP: stop observing while this animation resizes the box. Observing
      // it logged "ResizeObserver loop completed with undelivered
      // notifications" in WebKit on every push and pop (verify sheets-11).
      observer?.unobserve(el)
      animate(el, [{ height: prev + 'px' }, { height: next + 'px' }])
      const running = active.get(el)
      const resume = () => {
        if (el.isConnected && !active.has(el)) observer?.observe(el)
      }
      if (!running) return resume()
      settle = () => {
        if (active.get(el) === running) return
        // offsetHeight ignores the form sheet's entrance scale.
        const natural = el.offsetHeight
        height = natural
        resize(el, next, natural)
      }
      running.addEventListener(
        'finish',
        () => {
          settle?.()
          resume()
        },
        { once: true },
      )
      running.addEventListener('cancel', resume, { once: true })
    }
    observer = new ResizeObserver(([entry]) => {
      const el = dialog.value
      if (!el) return
      const next = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height
      if (active.has(el)) return
      const prev = height
      height = next
      resize(el, prev, next)
    })
    if (dialog.value) observer.observe(dialog.value)
  })
  onBeforeUnmount(() => {
    reset()
    observer?.disconnect()
    visibility?.disconnect()
    reduced.removeEventListener('change', reset)
    window.removeEventListener('pagehide', leave)
    window.removeEventListener('pageshow', restore)
  })
  const before = new WeakMap<Element, DOMRect>()
  // KEEP: removing controls from flex only at the end of their fade moved
  // End call 296px and snapped surviving buttons on a 320px phone.
  function freezeControl(el: Element) {
    if (reduced.matches || !(el instanceof HTMLElement)) return
    const box = before.get(el) ?? el.getBoundingClientRect()
    el.inert = true
    Object.assign(el.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: box.width + 'px',
      height: box.height + 'px',
      minWidth: '0',
      maxWidth: 'none',
      right: 'auto',
      bottom: 'auto',
      zIndex: '6',
    })
    void nextTick(() => {
      if (!el.isConnected) return
      const origin = el.getBoundingClientRect()
      el.style.translate = box.x - origin.x + 'px ' + (box.y - origin.y) + 'px'
    })
  }
  let pending = false
  watch(
    changes,
    () => {
      if (leaving || reduced.matches || pending) return
      pending = true
      const items = Array.from(
        document.querySelectorAll<HTMLElement>('header .tools>button,.controls>button,.setup'),
      )
      const rects = items.map((node) => {
        const rect = node.getBoundingClientRect()
        before.set(node, rect)
        return rect
      })
      for (const node of items) cancel(node)
      void nextTick(() => {
        pending = false
        if (leaving || reduced.matches) return
        const after = items.map((node) => node.getBoundingClientRect())
        items.forEach((node, i) => {
          if (!node.isConnected || node.classList.contains('pop-leave-active')) return
          const dx = rects[i].x - after[i].x,
            dy = rects[i].y - after[i].y
          if (Math.abs(dx) + Math.abs(dy) > 1)
            animate(node, [{ translate: dx + 'px ' + dy + 'px' }, { translate: '0px 0px' }])
        })
      })
    },
    { flush: 'sync' },
  )
  return freezeControl
}

// KEEP: Safari sampled the dark page behind the white home and preview
// (callback.spec.ts). Change the browser tint and the page canvas together.
export function usePageTheme(page: Ref<'home' | 'phone' | 'call'>) {
  const tint = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  const colors = { home: '#ffffff', phone: '#09634a', call: '#000000' }
  watch(
    page,
    (value) => {
      document.documentElement.dataset.screen = value
      if (tint) tint.content = colors[value]
    },
    { immediate: true, flush: 'sync' },
  )
}
