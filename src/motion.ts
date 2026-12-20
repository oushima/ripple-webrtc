import { onMounted, onBeforeUnmount, watch, nextTick, type Ref, type WatchSource } from 'vue'
import {
  animate as motionAnimate,
  type AnimationPlaybackControlsWithThen,
  type DOMKeyframesDefinition,
  type ValueAnimationTransition,
} from 'motion'

// Shared Motion framework layer for persistent controls, dialog geometry,
// sheet swipe settle, icon swaps, and tile layout transitions. Vue transitions
// own conditional children. Do not copy media, credentials or message contents.
export const reducedMotion =
  typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)')
    : ({ matches: false, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList)

// Springs matching Apple's duration and bounce model (WWDC23 10158).
// The owner rejected bouncy motion, so nothing here overshoots visibly.
export const snappySpring: ValueAnimationTransition = {
  type: 'spring',
  duration: 0.42,
  bounce: 0.15,
}
export const smoothSpring: ValueAnimationTransition = {
  type: 'spring',
  duration: 0.42,
  bounce: 0,
}
export const layoutSpring: ValueAnimationTransition = {
  type: 'spring',
  duration: 0.25,
  bounce: 0,
}
export const easeOut: [number, number, number, number] = [0.2, 0.8, 0.2, 1]

export type MotionControls = AnimationPlaybackControlsWithThen

// KEEP: pagehide triggered three control animations during teardown.
// WebKit can reject animations on a departing document (sounds.spec.ts).
let leaving = false
const tracked = new Set<() => void>()
function handlePageHide() {
  leaving = true
  for (const stop of tracked) stop()
}
function handlePageShow() {
  leaving = false
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', handlePageHide)
  window.addEventListener('pageshow', handlePageShow)
}

export function runMotion(
  node: HTMLElement,
  keyframes: DOMKeyframesDefinition,
  options: ValueAnimationTransition = snappySpring,
): MotionControls | undefined {
  if (leaving || reducedMotion.matches) return
  return motionAnimate(node, keyframes, options)
}

export function useMotion(dialog: Ref<HTMLDialogElement | undefined>, changes: WatchSource[]) {
  const active = new Map<Element, MotionControls>()
  const cancel = (node: Element) => {
    active.get(node)?.cancel()
    active.delete(node)
  }
  const reset = () => {
    for (const node of active.keys()) cancel(node)
  }
  let observer: ResizeObserver | undefined
  let visibility: MutationObserver | undefined
  function animateNode(
    node: HTMLElement,
    keyframes: DOMKeyframesDefinition,
    options: ValueAnimationTransition = snappySpring,
  ): MotionControls | undefined {
    cancel(node)
    const controls = runMotion(node, keyframes, options)
    if (!controls) return
    active.set(node, controls)
    controls.then(
      () => {
        if (active.get(node) === controls) active.delete(node)
      },
      () => {
        if (active.get(node) === controls) active.delete(node)
      },
    )
    return controls
  }
  onMounted(() => {
    tracked.add(reset)
    reducedMotion.addEventListener('change', reset)
    let height = 0
    // A close and a new open may land between resize deliveries. Never
    // scale a newly opened sheet from an unrelated dialog's old bounds.
    visibility = new MutationObserver(() => {
      height = 0
      if (dialog.value) {
        cancel(dialog.value)
        dialog.value.style.removeProperty('height')
      }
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
    const resize = (el: HTMLDialogElement, prev: number, next: number) => {
      if (
        !el.open ||
        reducedMotion.matches ||
        el.classList.contains('closing') ||
        el.classList.contains('settings-frame') ||
        el.classList.contains('chat-sheet') ||
        el.classList.contains('chat-rail')
      )
        return
      if (!prev || !next || Math.abs(next - prev) < 3) return
      // KEEP: stop observing while this animation resizes the box. Observing
      // it logged "ResizeObserver loop completed with undelivered
      // notifications" in WebKit on every push and pop (verify sheets-11).
      observer?.unobserve(el)
      const running = animateNode(el, { height: [prev + 'px', next + 'px'] }, snappySpring)
      const resume = () => {
        el.style.removeProperty('height')
        if (el.isConnected && !active.has(el)) observer?.observe(el)
      }
      if (!running) return resume()
      running.then(
        () => {
          if (active.get(el) !== running && active.has(el)) return
          el.style.removeProperty('height')
          // offsetHeight ignores the form sheet's entrance scale.
          const natural = el.offsetHeight
          height = natural
          resize(el, next, natural)
          resume()
        },
        () => resume(),
      )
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
    tracked.delete(reset)
    observer?.disconnect()
    visibility?.disconnect()
    reducedMotion.removeEventListener('change', reset)
  })
  const before = new WeakMap<Element, DOMRect>()
  // KEEP: removing controls from flex only at the end of their fade moved
  // End call 296px and snapped surviving buttons on a 320px phone.
  function freezeControl(el: Element) {
    if (reducedMotion.matches || !(el instanceof HTMLElement)) return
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
      if (leaving || reducedMotion.matches || pending) return
      pending = true
      const items = Array.from(
        document.querySelectorAll<HTMLElement>(
          'header .tools>button,.compact-top-tools>button,.controls>button,.controls>.split-control,.setup',
        ),
      )
      const rects = items.map((node) => {
        const rect = node.getBoundingClientRect()
        before.set(node, rect)
        return rect
      })
      for (const node of items) cancel(node)
      void nextTick(() => {
        pending = false
        if (leaving || reducedMotion.matches) return
        const after = items.map((node) => node.getBoundingClientRect())
        items.forEach((node, i) => {
          if (!node.isConnected || node.classList.contains('pop-leave-active')) return
          const dx = rects[i].x - after[i].x,
            dy = rects[i].y - after[i].y
          if (Math.abs(dx) + Math.abs(dy) > 1)
            animateNode(node, { translate: [dx + 'px ' + dy + 'px', '0px 0px'] }, snappySpring)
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
