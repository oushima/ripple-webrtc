import { onMounted, onBeforeUnmount, type Ref } from 'vue'

// Swipe a phone sheet down by its header to dismiss it, as on iOS. The sheet
// follows the finger 1:1; a drag past a third of its height or a quick flick
// closes it, anything less springs back. Upward drags resist. Only the bottom
// sheet (compact width) is draggable; anchored menus and side panels are not.
const compact = matchMedia('(max-width: 767px), (max-height: 499px)')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const excluded = ['audio-popover', 'meeting-panel', 'call-menu']

export function useSheetSwipe(dialog: Ref<HTMLDialogElement | undefined>, dismiss: () => void) {
  let start = 0,
    last = 0,
    lastTime = 0,
    velocity = 0,
    offset = 0,
    pointer = -1
  let settle: Animation | undefined
  function down(e: PointerEvent) {
    const el = dialog.value
    if (!el?.open || !compact.matches || el.classList.contains('closing')) return
    if (excluded.some((name) => el.classList.contains(name))) return
    const target = e.target as Element | null
    const grabber = target === el && e.clientY - el.getBoundingClientRect().top < 28
    if (!grabber && (!target?.closest('.sheet-head') || target.closest('button, input, textarea, a')))
      return
    pointer = e.pointerId
    start = last = e.clientY
    lastTime = e.timeStamp
    velocity = offset = 0
    settle?.cancel()
    el.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    const el = dialog.value
    if (!el || e.pointerId !== pointer) return
    const dy = e.clientY - start
    offset = dy > 0 ? dy : dy / 4
    const dt = Math.max(1, e.timeStamp - lastTime)
    velocity = (e.clientY - last) / dt
    last = e.clientY
    lastTime = e.timeStamp
    el.style.translate = '0 ' + offset + 'px'
  }
  function up(e: PointerEvent) {
    const el = dialog.value
    if (!el || e.pointerId !== pointer) return
    pointer = -1
    const height = el.getBoundingClientRect().height
    if (offset > height / 3 || (offset > 24 && velocity > 0.5)) {
      // The dismiss animation continues from where the finger let go: its
      // transform composes with the translate still set here.
      dismiss()
      return
    }
    const from = offset
    el.style.translate = ''
    const curve = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim()
    // Element.animate throws on an easing the engine cannot parse.
    const easing = curve && CSS.supports('transition-timing-function', curve) ? curve : 'ease-out'
    if (!reduced.matches && Math.abs(from) > 1)
      settle = el.animate([{ translate: '0 ' + from + 'px' }, { translate: '0 0' }], {
        duration: 420,
        easing,
      })
  }
  // A dismissed sheet starts the next presentation from its resting place.
  const reset = new MutationObserver(() => {
    const el = dialog.value
    if (el && !el.open) el.style.translate = ''
  })
  onMounted(() => {
    const el = dialog.value
    if (!el) return
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    reset.observe(el, { attributes: true, attributeFilter: ['open'] })
  })
  onBeforeUnmount(() => {
    const el = dialog.value
    reset.disconnect()
    if (!el) return
    el.removeEventListener('pointerdown', down)
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', up)
    el.removeEventListener('pointercancel', up)
  })
}
