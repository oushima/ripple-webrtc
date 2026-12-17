import { createVaporApp } from 'vue'
import App from './App.vue'
import './style.css'
import './workspace.css'
import './conference.css'
import './settings.css'

document.addEventListener(
  'keydown',
  (event) => {
    if (!event.metaKey && !event.ctrlKey && !event.altKey)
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
document.documentElement.classList.add('js')
createVaporApp(App).mount('#app')
