import { onMounted, onBeforeUnmount, type Ref } from 'vue'
import { runMotion, snappySpring, type MotionControls } from './motion'

// Swipe a phone sheet down by its header to dismiss it, as on iOS. The sheet
// follows the finger 1:1; a drag past a third of its height or a quick flick
// closes it, anything less springs back. Upward drags resist. Only the bottom
// sheet (compact width) is draggable; anchored menus and side panels are not.
// When a nested page is open inside a sheet, swiping right (including from the
// left edge on iOS Safari) interactively pops back one page instead of letting
// the browser navigate history away from Settings.
const compact = matchMedia('(max-width: 767px), (max-height: 499px)')
const excluded = ['audio-popover', 'meeting-panel']
const horizontalBlockers =
  'input[type="range"], [role="slider"], .reaction-carousel, .emoji-cats, .segmented-control, .theme-switch, .quality-choices, .quality-tabs, .preferences-nav'

export interface BackSwipe {
  canGoBack: () => boolean
  goBack: () => void
}

export function useSheetSwipe(
  dialog: Ref<HTMLDialogElement | undefined>,
  dismiss: () => void,
  back?: BackSwipe,
) {
  let start = 0,
    last = 0,
    lastTime = 0,
    velocity = 0,
    offset = 0,
    pointer = -1
  let settle: MotionControls | undefined

  // Horizontal swipe-back state (touch + pointer)
  let hActive = false,
    hLocked = false,
    hStartX = 0,
    hStartY = 0,
    hLastX = 0,
    hLastTime = 0,
    hVelocity = 0,
    hOffset = 0
  let hSheet: HTMLElement | null = null
  let hSettle: MotionControls | undefined

  function activeSheet(el: HTMLDialogElement) {
    return el.querySelector<HTMLElement>('.sheet:not([inert])')
  }

  function clearHorizontal() {
    if (hSheet) {
      hSheet.style.transform = ''
      hSheet.style.willChange = ''
    }
    hActive = false
    hLocked = false
    hOffset = 0
    hVelocity = 0
    hSheet = null
  }

  function onTouchStart(e: TouchEvent) {
    const el = dialog.value
    if (!el?.open || el.classList.contains('closing') || !back?.canGoBack()) return
    if (excluded.some((name) => el.classList.contains(name))) return
    if (e.touches.length !== 1) {
      clearHorizontal()
      return
    }
    const target = e.target as Element | null
    if (target?.closest(horizontalBlockers)) return
    const touch = e.touches[0]
    const rect = el.getBoundingClientRect()
    // Block iOS Safari's native browser-history back-swipe when starting in the left edge zone
    // so swiping from the left edge pops the Settings subpage instead of sliding the whole app.
    if (
      touch.clientX - rect.left <= 30 &&
      !target?.closest('button, a, input, textarea, select, label')
    ) {
      e.preventDefault()
    }
    hSettle?.cancel()
    hActive = true
    hLocked = false
    hStartX = hLastX = touch.clientX
    hStartY = touch.clientY
    hLastTime = e.timeStamp
    hVelocity = 0
    hOffset = 0
    hSheet = activeSheet(el)
  }

  function onTouchMove(e: TouchEvent) {
    const el = dialog.value
    if (!hActive || !el?.open || e.touches.length !== 1) return
    const touch = e.touches[0]
    const dx = touch.clientX - hStartX
    const dy = touch.clientY - hStartY
    if (!hLocked) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
        hActive = false
        return
      }
      if (dx > 10 && dx > Math.abs(dy) * 1.25) {
        hLocked = true
        if (hSheet) hSheet.style.willChange = 'transform'
      } else {
        return
      }
    }
    e.preventDefault()
    const dt = Math.max(1, e.timeStamp - hLastTime)
    hVelocity = (touch.clientX - hLastX) / dt
    hLastX = touch.clientX
    hLastTime = e.timeStamp
    hOffset = Math.max(0, dx)
    if (hSheet) hSheet.style.transform = `translateX(${hOffset}px)`
  }

  function onTouchEnd(e: TouchEvent) {
    const el = dialog.value
    if (!hActive) return
    const wasLocked = hLocked
    const moved = hOffset
    const vel = hVelocity
    const sheet = hSheet
    clearHorizontal()
    if (!wasLocked || !el?.open) return
    const width = el.getBoundingClientRect().width || 360
    if (e.type === 'touchend' && (moved > Math.min(100, width * 0.28) || (moved > 28 && vel > 0.45))) {
      back?.goBack()
      return
    }
    if (sheet && moved > 1) {
      hSettle = runMotion(
        sheet,
        { transform: [`translateX(${moved}px)`, 'translateX(0px)'] },
        snappySpring,
      )
    }
  }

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
    if (Math.abs(from) > 1)
      settle = runMotion(el, { translate: ['0 ' + from + 'px', '0 0'] }, snappySpring)
  }
  // A dismissed sheet starts the next presentation from its resting place.
  const reset = new MutationObserver(() => {
    const el = dialog.value
    if (el && !el.open) {
      el.style.translate = ''
      clearHorizontal()
    }
  })
  onMounted(() => {
    const el = dialog.value
    if (!el) return
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('touchstart', onTouchStart, { passive: false })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', onTouchEnd)
    reset.observe(el, { attributes: true, attributeFilter: ['open'] })
  })
  onBeforeUnmount(() => {
    const el = dialog.value
    reset.disconnect()
    clearHorizontal()
    if (!el) return
    el.removeEventListener('pointerdown', down)
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', up)
    el.removeEventListener('pointercancel', up)
    el.removeEventListener('touchstart', onTouchStart)
    el.removeEventListener('touchmove', onTouchMove)
    el.removeEventListener('touchend', onTouchEnd)
    el.removeEventListener('touchcancel', onTouchEnd)
  })
}
