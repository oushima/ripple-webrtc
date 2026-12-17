import { ref, watch, type Ref } from 'vue'
import { appleMobile } from './effects'
import type { Options } from './library'
export function useNotifications(
  line: Ref<string>,
  hidden: Ref<boolean>,
  prefs: Options,
  homeMessage: Ref<string>,
) {
  const canNotify = window.isSecureContext && typeof Notification !== 'undefined' && !appleMobile
  const promptAlerts = ref(canNotify && Notification.permission === 'default')
  async function notifyChoice() {
    if (!canNotify) return
    try {
      const permission = await Notification.requestPermission()
      prefs.alerts = permission === 'granted' ? 'on' : 'later'
      if (permission === 'denied') homeMessage.value = 'Notifications are blocked in this browser.'
    } catch {
      prefs.alerts = 'later'
    }
    promptAlerts.value = false
  }
  watch(line, (value, _, cleanup) => {
    if (
      value !== 'incoming' ||
      !hidden.value ||
      prefs.alerts !== 'on' ||
      !canNotify ||
      Notification.permission !== 'granted'
    )
      return
    try {
      const n = new Notification('Incoming Ripple call', { tag: 'ripple-call', silent: true })
      n.onclick = () => {
        window.focus()
        n.close()
      }
      cleanup(() => n.close())
    } catch {
      /* The incoming screen remains available. */
    }
  })
  return { canNotify, promptAlerts, notifyChoice }
}
