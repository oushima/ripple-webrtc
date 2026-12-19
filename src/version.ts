const assetPattern = /assets\/index-([\w-]+)\.js/
const storageKey = 'ripple-updated-hash'

export function cleanVersionParam() {
  try {
    const url = new URL(location.href)
    if (!url.searchParams.has('_v')) return
    url.searchParams.delete('_v')
    history.replaceState(history.state, '', url.pathname + url.search + url.hash)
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
    pendingHash = ''

  async function applyUpdate(remoteHash: string) {
    if (stopped || !remoteHash || remoteHash === localHash) return
    if (isBusy()) {
      pendingHash = remoteHash
      return
    }
    try {
      if (sessionStorage.getItem(storageKey) === remoteHash) return
      sessionStorage.setItem(storageKey, remoteHash)
    } catch {
      /* Private browsing still navigates once with _v. */
    }
    let bareFresh = false
    try {
      const warm = await fetch(location.pathname, {
        method: 'GET',
        cache: 'reload',
        credentials: 'omit',
      })
      if (warm.ok) bareFresh = extractBuildHash(await warm.text()) === remoteHash
    } catch {
      /* Fall back to query-busted navigation below. */
    }
    if (stopped || isBusy()) {
      pendingHash = remoteHash
      return
    }
    if (bareFresh) {
      location.reload()
      return
    }
    const next = new URL(location.href)
    next.searchParams.set('_v', remoteHash)
    location.replace(next.href)
  }

  async function check(force = false) {
    if (stopped || checking || navigator.onLine === false) return
    if (pendingHash) {
      if (!isBusy()) void applyUpdate(pendingHash)
      return
    }
    const now = Date.now()
    if (!force && now - lastChecked < 15000) return
    checking = true
    lastChecked = now
    try {
      const probe = new URL('index.html', document.baseURI)
      probe.searchParams.set('_v', String(now))
      const response = await fetch(probe.href, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      })
      if (!response.ok) return
      const remoteHash = extractBuildHash(await response.text())
      if (remoteHash && remoteHash !== localHash) await applyUpdate(remoteHash)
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

  document.addEventListener('visibilitychange', onWake)
  window.addEventListener('pageshow', onWake)
  window.addEventListener('focus', onWake)
  window.addEventListener('online', onWake)
  window.addEventListener('vite:preloadError', onPreloadError)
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
    },
  }
}
