import { createVaporApp } from 'vue'
import App from './App.vue'
import './style.css'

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
document.documentElement.classList.add('js')
createVaporApp(App).mount('#app')
