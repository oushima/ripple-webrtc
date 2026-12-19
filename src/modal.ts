import { onBeforeUnmount, type Ref } from 'vue'
import { reducedMotion } from './motion'

// KEEP: a 600px backdrop gesture used to move the page by 600px (mobile.spec.ts).
// Closing stays modal until the actual animation ends. On iOS locking only
// the dialog's scroller still lets a drag on the backdrop move the page.
export function useModal(
  element: Ref<HTMLDialogElement | undefined>,
  scroller: Ref<HTMLElement | undefined>,
) {
  let locked = false,
    x = 0,
    y = 0,
    version = 0
  let cleanup: (() => void) | undefined
  let rootObserver: ResizeObserver | undefined
  function preventOutside(e: TouchEvent) {
    const dialog = element.value
    if (e.touches.length !== 1 || !dialog) return
    if (e.target === dialog || !(e.target instanceof Node) || !dialog.contains(e.target))
      e.preventDefault()
  }
  function syncLockedWidth() {
    if (!locked) return
    document.body.style.setProperty('--locked-width', document.documentElement.clientWidth + 'px')
  }
  function unlock() {
    if (!locked) return
    locked = false
    window.removeEventListener('resize', syncLockedWidth)
    window.visualViewport?.removeEventListener('resize', syncLockedWidth)
    rootObserver?.disconnect()
    rootObserver = undefined
    document.removeEventListener('touchmove', preventOutside)
    document.documentElement.classList.remove('has-modal')
    document.body.style.removeProperty('--scroll-y')
    document.body.style.removeProperty('--scroll-x')
    document.body.style.removeProperty('--locked-width')
    window.scrollTo({ left: x, top: y, behavior: 'instant' })
  }
  function open(side = false) {
    const dialog = element.value
    if (!dialog) return
    version++
    cleanup?.()
    if (dialog.open && dialog.matches(':modal') === side) dialog.close()
    if (side) {
      unlock()
      if (!dialog.open) dialog.show()
      dialog.focus({ preventScroll: true })
      if (scroller.value) scroller.value.scrollTop = 0
      return
    }
    if (!locked) {
      x = window.scrollX
      y = window.scrollY
      document.body.style.setProperty('--scroll-y', -y + 'px')
      document.body.style.setProperty('--scroll-x', -x + 'px')
      document.body.style.setProperty('--locked-width', document.documentElement.clientWidth + 'px')
      document.documentElement.classList.add('has-modal')
      document.addEventListener('touchmove', preventOutside, { passive: false })
      window.addEventListener('resize', syncLockedWidth, { passive: true })
      window.visualViewport?.addEventListener('resize', syncLockedWidth, { passive: true })
      if (typeof ResizeObserver !== 'undefined') {
        rootObserver = new ResizeObserver(syncLockedWidth)
        rootObserver.observe(document.documentElement)
      }
      locked = true
    } else {
      syncLockedWidth()
    }
    if (!dialog.open) dialog.showModal()
    dialog.focus({ preventScroll: true })
    if (scroller.value) scroller.value.scrollTop = 0
  }
  function close(immediate: boolean, after: () => void) {
    const dialog = element.value
    const turn = ++version
    cleanup?.()
    const finish = () => {
      if (turn !== version) return
      cleanup?.()
      dialog?.close()
      unlock()
      after()
    }
    if (immediate || !dialog?.open || reducedMotion.matches) {
      finish()
      return
    }
    const done = (e: AnimationEvent) => {
      if (
        e.target === dialog &&
        ['sheet-dismiss', 'route-dismiss', 'panel-out', 'settings-out'].includes(e.animationName)
      )
        finish()
    }
    dialog.addEventListener('animationend', done)
    const fallback = window.setTimeout(finish, 550)
    cleanup = () => {
      clearTimeout(fallback)
      dialog.removeEventListener('animationend', done)
      cleanup = undefined
    }
  }
  onBeforeUnmount(() => {
    version++
    cleanup?.()
    unlock()
  })
  return { open, close }
}
