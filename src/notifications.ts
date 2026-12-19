import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { appleMobile } from './effects'
import type { Options } from './library'

export const isEdge = /\bEdg\//.test(navigator.userAgent)

export function useNotifications(
  line: Ref<string>,
  hidden: Ref<boolean>,
  prefs: Options,
  homeMessage: Ref<string>,
) {
  const canNotify = window.isSecureContext && typeof Notification !== 'undefined' && !appleMobile
  const permissionState = ref<NotificationPermission>(canNotify ? Notification.permission : 'denied')
  const promptAlerts = ref(canNotify && permissionState.value === 'default')
  const pendingAlerts = ref(false)
  const alertHelp = computed(() => {
    if (pendingAlerts.value) return 'Check your browser’s address bar to allow notifications.'
    if (permissionState.value === 'denied')
      return 'Blocked in your browser settings. Allow notifications from the address bar.'
    return 'Get incoming call alerts while Ripple is open in another tab.'
  })
  let permissionStatus: PermissionStatus | undefined
  function syncPermission(state: PermissionState | NotificationPermission) {
    const normalized: NotificationPermission = state === 'prompt' ? 'default' : state
    permissionState.value = normalized
    if (normalized === 'granted') {
      prefs.alerts = 'on'
      promptAlerts.value = false
    } else if (normalized === 'denied') {
      promptAlerts.value = false
    }
  }
  const onPermissionChange = () => {
    if (permissionStatus) syncPermission(permissionStatus.state)
  }
  if (canNotify && navigator.permissions?.query) {
    navigator.permissions
      .query({ name: 'notifications' })
      .then((status) => {
        permissionStatus = status
        syncPermission(status.state)
        status.addEventListener('change', onPermissionChange)
      })
      .catch(() => {
        /* Fall back to Notification.permission. */
      })
  }
  onBeforeUnmount(() => {
    permissionStatus?.removeEventListener('change', onPermissionChange)
  })
  async function notifyChoice() {
    if (!canNotify || pendingAlerts.value) return
    if (Notification.permission !== 'default') {
      syncPermission(Notification.permission)
      if (Notification.permission === 'denied') homeMessage.value = alertHelp.value
      return
    }
    pendingAlerts.value = true
    try {
      const permission = await new Promise<NotificationPermission>((resolve, reject) => {
        try {
          const result = Notification.requestPermission()
          if (result && typeof result.then === 'function') result.then(resolve, reject)
          else Notification.requestPermission(resolve)
        } catch (err) {
          reject(err)
        }
      })
      syncPermission(permission)
      if (permission === 'granted') {
        homeMessage.value = 'Desktop notifications are on.'
      } else {
        prefs.alerts = 'later'
        homeMessage.value =
          permission === 'denied' ? alertHelp.value : 'Notification permission was dismissed.'
      }
    } catch {
      prefs.alerts = 'later'
      homeMessage.value = 'Notifications could not be enabled in this browser.'
    } finally {
      pendingAlerts.value = false
      promptAlerts.value = false
    }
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
  return { canNotify, permissionState, promptAlerts, pendingAlerts, alertHelp, notifyChoice }
}
