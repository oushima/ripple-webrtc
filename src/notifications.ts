import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { service, type PushEndpoint } from './dial'
import { appleMobile } from './effects'
import type { Options } from './library'
import { appRoot } from './route'

export const isEdge = /\bEdg\//.test(navigator.userAgent)

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export interface NotificationBindings {
  line: Ref<string>
  callerName: Ref<string>
  peer: Ref<string>
  unread: Ref<number>
  hidden: Ref<boolean>
  prefs: Options
  ready: Ref<boolean>
  homeMessage: Ref<string>
  signal: () => boolean
  vapid: Ref<string>
  ringEnabled: () => boolean
  onPushSub: (sub: PushEndpoint | null) => void
  onPersistLine: (enabled: boolean) => void
  onCallAction: (action: 'answer' | 'decline' | 'open', promptId?: string, dialCode?: string) => void
}

function formatCode(code: string) {
  return /^\d{6}$/.test(code) ? code.slice(0, 3) + ' ' + code.slice(3) : ''
}

function decodeBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (input.length % 4)) % 4)
  const base64 = (input + pad).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const buffer = new ArrayBuffer(raw.length)
  const bytes = new Uint8Array(buffer)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function sameBytes(a: ArrayBuffer | null | undefined, b: Uint8Array) {
  if (!a || a.byteLength !== b.byteLength) return false
  const left = new Uint8Array(a)
  for (let i = 0; i < b.length; i++) {
    if (left[i] !== b[i]) return false
  }
  return true
}

export function useNotifications(o: NotificationBindings) {
  const standaloneQuery =
    typeof matchMedia === 'function' ? matchMedia('(display-mode: standalone)') : undefined
  const standaloneAtBoot = Boolean(
    standaloneQuery?.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
  )
  const isStandalone = ref(standaloneAtBoot)
  const onStandaloneChange = () => {
    isStandalone.value = Boolean(
      standaloneQuery?.matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    )
  }
  standaloneQuery?.addEventListener?.('change', onStandaloneChange)

  const canNotify =
    window.isSecureContext && typeof Notification !== 'undefined' && (!appleMobile || standaloneAtBoot)
  const needsHomeScreen = window.isSecureContext && appleMobile && !standaloneAtBoot
  const pushSupported =
    canNotify && 'serviceWorker' in navigator && 'PushManager' in window && window.self === window.top

  const permissionState = ref<NotificationPermission>(canNotify ? Notification.permission : 'denied')
  if (permissionState.value === 'granted' && o.prefs.alerts === 'ask') {
    o.prefs.alerts = 'on'
  }
  const promptAlerts = ref(canNotify && permissionState.value === 'default')
  const pendingAlerts = ref(false)
  const pushReady = ref(false)
  const INSTALLED_KEY = 'ripple-pwa-installed'
  const readInstalledFlag = () => {
    try {
      return localStorage.getItem(INSTALLED_KEY) === '1'
    } catch {
      return false
    }
  }
  const writeInstalledFlag = (on: boolean) => {
    try {
      if (on) localStorage.setItem(INSTALLED_KEY, '1')
      else localStorage.removeItem(INSTALLED_KEY)
    } catch {
      /* ignore storage restrictions */
    }
  }
  const earlyPrompt = (window as Window & { __rippleInstall?: BeforeInstallPromptEvent }).__rippleInstall
  const deferredInstall = ref<BeforeInstallPromptEvent | undefined>(
    earlyPrompt && typeof earlyPrompt.prompt === 'function' ? earlyPrompt : undefined,
  )
  const installedThisSession = ref(false)
  const installedFlag = ref(!deferredInstall.value && (isStandalone.value || readInstalledFlag()))
  if (isStandalone.value) writeInstalledFlag(true)
  else if (deferredInstall.value) writeInstalledFlag(false)
  const canInstall = computed(() => !isStandalone.value && Boolean(deferredInstall.value))
  const isInstalled = computed(() => !canInstall.value && (isStandalone.value || installedFlag.value))
  const showInstall = computed(
    () => window.self === window.top && !isStandalone.value && !installedThisSession.value,
  )
  const installGuide = computed(() => {
    const ua = navigator.userAgent
    if (/iPhone|iPad|iPod/i.test(ua) || appleMobile) {
      return 'In Safari, tap Share and choose Add to Home Screen to install Ripple and receive incoming call notifications even when closed.'
    }
    if (/Android/i.test(ua)) {
      return 'Tap your browser menu (⋮) and choose Install app or Add to Home screen.'
    }
    if (/Safari\//i.test(ua) && !/Chrom|CriOS|FxiOS|Edg|OPR/i.test(ua)) {
      return 'In Safari on Mac, choose File → Add to Dock (or click Share → Add to Dock) to install Ripple as a standalone app.'
    }
    if (/Edg\//i.test(ua)) {
      return 'Click the App available icon in the address bar, or open menu (⋯) → Apps → Install Ripple.'
    }
    if (/Chrom/i.test(ua)) {
      return 'Click the Install icon on the right side of the address bar, or open menu (⋮) → Cast, save, and share → Install page as app.'
    }
    return 'Open your browser menu to add Ripple as an installed web app, or open this address in Chrome, Edge, or Safari.'
  })

  const onBeforeInstall = (e: Event) => {
    if ('prompt' in e && typeof (e as BeforeInstallPromptEvent).prompt === 'function') {
      ;(window as Window & { __rippleInstall?: BeforeInstallPromptEvent }).__rippleInstall =
        e as BeforeInstallPromptEvent
      deferredInstall.value = e as BeforeInstallPromptEvent
      installedThisSession.value = false
      installedFlag.value = false
      writeInstalledFlag(false)
    }
  }
  const onAppInstalled = () => {
    ;(window as Window & { __rippleInstall?: BeforeInstallPromptEvent }).__rippleInstall = undefined
    deferredInstall.value = undefined
    installedThisSession.value = true
    installedFlag.value = true
    writeInstalledFlag(true)
  }
  window.addEventListener('beforeinstallprompt', onBeforeInstall)
  window.addEventListener('appinstalled', onAppInstalled)

  async function installApp() {
    const prompt = deferredInstall.value
    if (!prompt) return
    try {
      await prompt.prompt()
      const choice = await prompt.userChoice
      if (choice?.outcome === 'accepted') {
        ;(window as Window & { __rippleInstall?: BeforeInstallPromptEvent }).__rippleInstall = undefined
        deferredInstall.value = undefined
        installedThisSession.value = true
        installedFlag.value = true
        writeInstalledFlag(true)
        o.homeMessage.value = 'Ripple was installed on your device.'
      }
    } catch {
      /* Browser dismissed or already handled the install prompt. */
    }
  }

  const alertHelp = computed(() => {
    if (pendingAlerts.value) return 'Check your browser’s address bar to allow notifications.'
    if (permissionState.value === 'denied') {
      return appleMobile
        ? 'Blocked in iOS Settings. Allow notifications for Ripple under Settings > Notifications.'
        : 'Blocked in your browser settings. Allow notifications from the address bar.'
    }
    return pushSupported
      ? 'Receive incoming call alerts even when Ripple is closed or your screen is locked.'
      : 'Get incoming call alerts while Ripple is open in another tab.'
  })

  let permissionStatus: PermissionStatus | undefined
  function syncPermission(state: PermissionState | NotificationPermission) {
    const normalized: NotificationPermission = state === 'prompt' ? 'default' : state
    permissionState.value = normalized
    if (normalized === 'granted') {
      o.prefs.alerts = 'on'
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

  let swReg: ServiceWorkerRegistration | undefined
  const swScope = location.origin + appRoot
  const swPromise: Promise<ServiceWorkerRegistration | undefined> =
    window.isSecureContext && 'serviceWorker' in navigator && window.self === window.top
      ? navigator.serviceWorker
          .register(new URL('sw.js', swScope).href, {
            scope: swScope,
            updateViaCache: 'none',
          })
          .then((reg) => {
            swReg = reg
            if (reg.waiting) reg.waiting.postMessage({ type: 'ripple-skip-waiting' })
            void reg.update().catch(() => {})
            return reg
          })
          .catch(() => undefined)
      : Promise.resolve(undefined)

  const onSwMessage = (event: MessageEvent) => {
    const data = event.data as { type?: string; action?: string; id?: string; dial?: string } | undefined
    if (data?.type !== 'ripple-call-action') return
    const action = data.action === 'answer' || data.action === 'decline' ? data.action : 'open'
    o.onCallAction(action, typeof data.id === 'string' ? data.id : '', data.dial)
  }
  if (window.isSecureContext && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', onSwMessage)
  }

  function clearSwCallNotifications() {
    if (!swReg) return
    swReg
      .getNotifications({ tag: 'ripple-call' })
      .then((list) => {
        for (const n of list) n.close()
      })
      .catch(() => {})
  }

  let pushEpoch = 0
  async function syncPush() {
    const epoch = ++pushEpoch
    const enabled =
      canNotify && permissionState.value === 'granted' && o.prefs.alerts === 'on' && o.signal()
    if (enabled || o.ready.value) {
      o.onPersistLine(enabled)
    }
    const vapidKey = o.vapid.value
    if (!enabled || !pushSupported || !vapidKey) {
      pushReady.value = false
      o.onPushSub(null)
      return
    }
    try {
      const reg = swReg ?? (await swPromise)
      if (epoch !== pushEpoch || !reg?.pushManager) return
      const appKey = decodeBase64Url(vapidKey)
      let sub = await reg.pushManager.getSubscription()
      if (sub && !sameBytes(sub.options?.applicationServerKey, appKey)) {
        await sub.unsubscribe().catch(() => {})
        sub = null
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appKey,
        })
      }
      if (epoch !== pushEpoch) return
      const json = sub.toJSON()
      const p256dh = json.keys?.p256dh
      const auth = json.keys?.auth
      if (!json.endpoint || !p256dh || !auth) {
        pushReady.value = false
        o.onPushSub(null)
        return
      }
      const declineUrl = new URL('/push/decline', service || location.href).href
      pushReady.value = true
      o.onPushSub({
        endpoint: json.endpoint,
        keys: { p256dh, auth },
        declineUrl,
      })
    } catch {
      if (epoch === pushEpoch) {
        pushReady.value = false
        o.onPushSub(null)
      }
    }
  }

  watch(
    [permissionState, () => o.prefs.alerts, o.ready, o.vapid, o.signal],
    () => {
      void syncPush()
    },
    { immediate: true },
  )

  async function notifyChoice() {
    if (!canNotify || pendingAlerts.value) return
    if (Notification.permission !== 'default') {
      syncPermission(Notification.permission)
      if (Notification.permission === 'denied') o.homeMessage.value = alertHelp.value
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
        o.homeMessage.value = pushSupported
          ? 'Call notifications are on.'
          : 'Desktop notifications are on.'
      } else {
        o.prefs.alerts = 'later'
        o.homeMessage.value =
          permission === 'denied' ? alertHelp.value : 'Notification permission was dismissed.'
      }
    } catch {
      o.prefs.alerts = 'later'
      o.homeMessage.value = 'Notifications could not be enabled in this browser.'
    } finally {
      pendingAlerts.value = false
      promptAlerts.value = false
    }
  }

  // App icon badging for missed calls and background unread messages.
  const missedCalls = ref(0)
  watch(o.line, (next, prev) => {
    if (prev === 'incoming' && next === 'ready' && o.hidden.value) {
      missedCalls.value++
    }
    if (next !== 'incoming') {
      clearSwCallNotifications()
    }
  })
  watch(o.hidden, (isHidden) => {
    if (!isHidden) {
      missedCalls.value = 0
      if (o.line.value !== 'incoming') clearSwCallNotifications()
    }
  })
  watch([missedCalls, o.unread, o.hidden, permissionState], ([missed, unread, isHidden, perm]) => {
    const nav = navigator as Navigator & {
      setAppBadge?: (contents?: number) => Promise<void>
      clearAppBadge?: () => Promise<void>
    }
    if (!window.isSecureContext) return
    const total = missed + (isHidden ? unread : 0)
    if (total > 0 && (!appleMobile || (canNotify && perm === 'granted'))) {
      nav.setAppBadge?.(total).catch(() => {})
    } else {
      nav.clearAppBadge?.().catch(() => {})
    }
  })

  // Tactile vibration pulse on mobile devices during an active incoming ring.
  watch(
    [o.line, o.ringEnabled],
    ([value, audible], _, cleanup) => {
      const activated =
        (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation
          ?.hasBeenActive === true
      if (value !== 'incoming' || !audible || !activated || typeof navigator.vibrate !== 'function')
        return
      const pulse = () => {
        try {
          navigator.vibrate([280, 140, 280, 140, 420])
        } catch {
          /* Ignore unsupported hardware. */
        }
      }
      pulse()
      const interval = window.setInterval(pulse, 2400)
      cleanup(() => {
        clearInterval(interval)
        try {
          navigator.vibrate(0)
        } catch {
          /* Ignore cleanup failure. */
        }
      })
    },
    { immediate: true },
  )

  // Local incoming-call notification when Ripple is already open in a background tab.
  watch(o.line, (value, _, cleanup) => {
    if (
      value !== 'incoming' ||
      !o.hidden.value ||
      o.prefs.alerts !== 'on' ||
      !canNotify ||
      Notification.permission !== 'granted'
    )
      return
    const caller = o.callerName.value.trim() || formatCode(o.peer.value)
    const title = caller ? caller + ' is calling' : 'Incoming Ripple call'
    const icon = new URL('icon-192.png', document.baseURI).href
    if (swReg) {
      void swReg
        .showNotification(title, {
          body: 'Tap to answer in Ripple',
          icon,
          badge: icon,
          tag: 'ripple-call',
          renotify: true,
          requireInteraction: true,
          actions: [
            { action: 'answer', title: 'Answer' },
            { action: 'decline', title: 'Decline' },
          ],
          data: {
            type: 'incoming',
            number: o.peer.value,
            name: o.callerName.value.trim(),
          },
        } as NotificationOptions)
        .catch(() => {})
      cleanup(() => clearSwCallNotifications())
      return
    }
    try {
      const n = new Notification(title, {
        body: 'Tap to answer in Ripple',
        icon,
        tag: 'ripple-call',
        silent: true,
      })
      n.onclick = () => {
        window.focus()
        n.close()
      }
      cleanup(() => n.close())
    } catch {
      /* ServiceWorker notifications remain the fallback on mobile browsers. */
    }
  })

  onBeforeUnmount(() => {
    pushEpoch++
    permissionStatus?.removeEventListener('change', onPermissionChange)
    standaloneQuery?.removeEventListener?.('change', onStandaloneChange)
    window.removeEventListener('beforeinstallprompt', onBeforeInstall)
    window.removeEventListener('appinstalled', onAppInstalled)
    if (window.isSecureContext && 'serviceWorker' in navigator) {
      navigator.serviceWorker.removeEventListener('message', onSwMessage)
    }
  })

  return {
    canNotify,
    needsHomeScreen,
    isStandalone,
    canInstall,
    isInstalled,
    showInstall,
    installGuide,
    pushSupported,
    pushReady,
    permissionState,
    promptAlerts,
    pendingAlerts,
    alertHelp,
    notifyChoice,
    installApp,
  }
}
