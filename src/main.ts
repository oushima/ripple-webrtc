import './theme'
import { cleanVersionParam } from './version'
import { installCustomScrollbars } from './customScrollbar'
import { createVaporApp } from 'vue'
import App from './App.vue'
import './style.css'
import './workspace.css'
import './conference.css'
import './settings.css'
import './apple.css'
import './settings-frame.css'
import './calls-stage.css'

const navigationKeys = new Set([
  'Tab',
  'Escape',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
])
document.addEventListener(
  'keydown',
  (event) => {
    // Only keys that move focus turn on the focus rings. Typing into a field
    // is not keyboard navigation, so it must not ring a tapped field (H3).
    if (!event.metaKey && !event.ctrlKey && !event.altKey && navigationKeys.has(event.key))
      document.documentElement.dataset.keyboard = 'true'
  },
  true,
)
document.addEventListener(
  'pointerdown',
  () => {
    delete document.documentElement.dataset.keyboard
  },
  true,
)
// Safari can ignore viewport zoom limits. Suppress page magnification
// without interfering with the photo editor's two-pointer crop controls.
if ('ongesturestart' in window) {
  const keepScale = (e: Event) => {
    if (e.cancelable) e.preventDefault()
  }
  for (const name of ['gesturestart', 'gesturechange'])
    document.addEventListener(name, keepScale, { passive: false })
}
cleanVersionParam()
document.documentElement.classList.add('js')
createVaporApp(App).mount('#app')
;(window as Window & { __rippleBooted?: boolean }).__rippleBooted = true
try {
  sessionStorage.removeItem('ripple-boot-recover')
} catch {
  /* Private browsing or restricted storage. */
}
installCustomScrollbars()
