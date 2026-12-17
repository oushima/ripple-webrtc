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
  function animate(node: HTMLElement, frames: Keyframe[]) {
    if (leaving) return
    cancel(node)
    const animation = node.animate(frames, { duration: 250, easing: spring })
    active.set(node, animation)
    animation.onfinish = () => {
      if (active.get(node) === animation) active.delete(node)
    }
  }
  onMounted(() => {
    spring = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim()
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
    observer = new ResizeObserver(([entry]) => {
      const el = dialog.value
      if (!el) return
      const next = entry.contentRect.height
      const prev = height
      height = next
      if (
        !el.open ||
        reduced.matches ||
        !prev ||
        !next ||
        Math.abs(next - prev) < 3 ||
        el.classList.contains('closing')
      )
        return
      // KEEP: start at the actual previous edge. Clamping the ratio jumped
      // 113 px in the 320px-wide invitation transition.
      const current = getComputedStyle(el).scale.split(' ').map(Number)
      const ratio = (prev / next) * (current.at(-1) || 1)
      animate(el, [{ scale: '1 ' + ratio }, { scale: '1 1' }])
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
