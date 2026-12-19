const assetPattern = /assets\/index-([\w-]+)\.js/
const tabPattern = /^(.*\/)(?:calls|meetings|contacts)\/?$/
const storageKey = 'ripple-updated-hash'
const bootRecoverKey = 'ripple-boot-recover'

type UpdateAttempt = { hash: string; count: number; at: number }

function resolveAppRoot(href: string) {
  const url = new URL(href)
  const match = url.pathname.match(tabPattern)
  const rootPath = match
    ? match[1]
    : url.pathname.endsWith('/')
      ? url.pathname
      : url.pathname.replace(/[^/]*$/, '')
  return url.origin + rootPath
}

function readAttempt(): UpdateAttempt | null {
  try {
    const raw = sessionStorage.getItem(storageKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<UpdateAttempt>
    if (
      typeof parsed.hash === 'string' &&
      typeof parsed.count === 'number' &&
      typeof parsed.at === 'number'
    ) {
      return { hash: parsed.hash, count: parsed.count, at: parsed.at }
    }
  } catch {
    /* Ignore legacy string values or blocked storage. */
  }
  return null
}

function clearUpdateMarkers() {
  try {
    sessionStorage.removeItem(storageKey)
    sessionStorage.removeItem(bootRecoverKey)
  } catch {
    /* Private browsing or restricted storage. */
  }
}

export function cleanVersionParam() {
  try {
    const url = new URL(location.href)
    if (!url.searchParams.has('_v')) return
    url.searchParams.delete('_v')
    history.replaceState(history.state, '', url.pathname + url.search + url.hash)
    clearUpdateMarkers()
    // Refresh the bare start_url HTTP cache in the background using the same-origin
    // cache partition so the next cold launch from an iOS Home Screen icon gets fresh HTML.
    if (typeof document !== 'undefined' && typeof fetch === 'function') {
      const rootUrl = resolveAppRoot(url.href)
      void fetch(rootUrl, {
        method: 'GET',
        cache: 'reload',
        credentials: 'same-origin',
      }).catch(() => {})
    }
  } catch {
    /* Ignore malformed URL environments. */
  }
}

export function extractBuildHash(html: string) {
  return assetPattern.exec(html)?.[1] ?? ''
}

function currentBuildHash() {
  const own = assetPattern.exec(import.meta.url)
  if (own) return own[1]
  if (typeof document === 'undefined') return ''
  for (const script of Array.from(document.scripts)) {
    const found = assetPattern.exec(script.getAttribute('src') || '')
    if (found) return found[1]
  }
  return ''
}

function hasMissingMainStylesheet() {
  if (typeof document === 'undefined' || document.readyState !== 'complete') return false
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
  for (const link of Array.from(links)) {
    const href = link.getAttribute('href') || ''
    if (href.includes('assets/index-') && !link.sheet) return true
  }
  return false
}

export function watchBuildUpdates(isBusy: () => boolean) {
  const localHash = currentBuildHash()
  if (!localHash || typeof window === 'undefined') {
    return {
      checkNow: () => {},
      notifyIdle: () => {},
      stop: () => {},
    }
  }
  let checking = false,
    stopped = false,
    lastChecked = 0,
    lastSwUpdate = 0,
    pendingHash = ''

  function nudgeServiceWorker(purge = false) {
    if (!window.isSecureContext || !('serviceWorker' in navigator)) return
    try {
      if (purge && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'ripple-purge-cache' })
      }
      const now = Date.now()
      if (!purge && now - lastSwUpdate < 30000) return
      lastSwUpdate = now
      void navigator.serviceWorker
        .getRegistration(resolveAppRoot(location.href))
        .then((reg) => {
          if (!reg) return
          if (reg.waiting) reg.waiting.postMessage({ type: 'ripple-skip-waiting' })
          return reg.update()
        })
        .catch(() => {})
    } catch {
      /* Ignore restricted service worker contexts. */
    }
  }

  async function applyUpdate(remoteHash: string) {
    if (stopped || !remoteHash) return
    if (isBusy()) {
      pendingHash = remoteHash
      return
    }
    const now = Date.now()
    const prior = readAttempt()
    const sameActive = prior && prior.hash === remoteHash && now - prior.at < 60000
    const nextCount = sameActive ? prior.count + 1 : 1
    if (nextCount > 2) return
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ hash: remoteHash, count: nextCount, at: now }))
    } catch {
      /* Private browsing still navigates once with _v. */
    }
    nudgeServiceWorker(true)
    const rootUrl = resolveAppRoot(location.href)
    const warmTargets = new Set<string>([rootUrl, location.origin + location.pathname])
    await Promise.all(
      Array.from(warmTargets).map((target) =>
        fetch(target, {
          method: 'GET',
          cache: 'reload',
          credentials: 'same-origin',
        }).catch(() => {}),
      ),
    )
    if (stopped || isBusy()) {
      pendingHash = remoteHash
      return
    }
    const next = new URL(location.href)
    next.searchParams.set('_v', nextCount === 1 ? remoteHash : `${remoteHash}-${now}`)
    location.replace(next.href)
  }

  async function check(force = false) {
    if (stopped || checking || navigator.onLine === false) return
    if (pendingHash) {
      if (!isBusy()) void applyUpdate(pendingHash)
      return
    }
    const now = Date.now()
    if (!force && now - lastChecked < 2000) return
    checking = true
    lastChecked = now
    nudgeServiceWorker(false)
    try {
      const probe = new URL(resolveAppRoot(location.href))
      probe.searchParams.set('_v', String(now))
      const response = await fetch(probe.href, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          Accept: 'text/html,application/xhtml+xml',
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        },
      })
      if (!response.ok) return
      const remoteHash = extractBuildHash(await response.text())
      if (remoteHash && remoteHash !== localHash) {
        await applyUpdate(remoteHash)
      } else if (hasMissingMainStylesheet()) {
        await applyUpdate(remoteHash || `css-${now}`)
      } else if (remoteHash === localHash) {
        clearUpdateMarkers()
      }
    } catch {
      /* Offline or captive portal; retry on next wake. */
    } finally {
      checking = false
    }
  }

  function onWake(event?: Event) {
    if (document.hidden) return
    const persisted = Boolean(event && 'persisted' in event && (event as PageTransitionEvent).persisted)
    void check(persisted)
  }

  function onPreloadError(event: Event) {
    if (isBusy()) return
    event.preventDefault()
    void check(true)
  }

  function onControllerChange() {
    if (!stopped && !isBusy()) void check(true)
  }

  document.addEventListener('visibilitychange', onWake)
  window.addEventListener('pageshow', onWake)
  window.addEventListener('focus', onWake)
  window.addEventListener('online', onWake)
  window.addEventListener('vite:preloadError', onPreloadError)
  if (window.isSecureContext && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
  }
  const interval = window.setInterval(() => {
    if (!document.hidden && !isBusy()) void check()
  }, 180000)
  void check(true)

  return {
    checkNow: () => {
      void check(true)
    },
    notifyIdle: () => {
      if (pendingHash && !isBusy()) {
        const target = pendingHash
        pendingHash = ''
        void applyUpdate(target)
      }
    },
    stop: () => {
      stopped = true
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('pageshow', onWake)
      window.removeEventListener('focus', onWake)
      window.removeEventListener('online', onWake)
      window.removeEventListener('vite:preloadError', onPreloadError)
      if (window.isSecureContext && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
      }
    },
  }
}
