const SHELL_CACHE = 'ripple-shell-v1'
const APP_NAV_PATH = /^(?:|index\.html|(?:calls|meetings|contacts)(?:\/|\/index\.html)?)$/

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if (typeof caches !== 'undefined') {
        const names = await caches.keys().catch(() => [])
        await Promise.all(
          names.filter((name) => name !== SHELL_CACHE).map((name) => caches.delete(name)),
        )
      }
      await self.clients.claim()
    })(),
  )
})

function ensureBaseHref(html, scope) {
  if (/<base\b/i.test(html)) return html
  const safeScope = scope.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  return html.replace(/<head([^>]*)>/i, '<head$1><base href="' + safeScope + '">')
}

async function handleNavigation(request) {
  const scope = self.registration.scope
  const cacheKey = new URL('./', scope).href
  const freshUrl = new URL('./', scope)
  freshUrl.searchParams.set('_sw', String(Date.now()))
  try {
    const res = await fetch(freshUrl.href, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      },
    })
    const ct = res.headers.get('content-type') || ''
    if (res.ok && ct.includes('text/html')) {
      const raw = await res.text()
      if (/<html\b/i.test(raw)) {
        const html = ensureBaseHref(raw, scope)
        const headers = {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        }
        if (typeof caches !== 'undefined') {
          const cache = await caches.open(SHELL_CACHE).catch(() => null)
          if (cache) {
            await cache.put(cacheKey, new Response(html, { status: 200, headers })).catch(() => {})
          }
        }
        return new Response(html, { status: 200, headers })
      }
    }
  } catch {
    /* Network unavailable; try offline shell fallback below. */
  }
  if (typeof caches !== 'undefined') {
    const cache = await caches.open(SHELL_CACHE).catch(() => null)
    const cached = cache ? await cache.match(cacheKey).catch(() => undefined) : undefined
    if (cached) return cached
  }
  return fetch(request)
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate') return
  let reqUrl, scopeUrl
  try {
    reqUrl = new URL(event.request.url)
    scopeUrl = new URL(self.registration.scope)
  } catch {
    return
  }
  if (reqUrl.origin !== scopeUrl.origin || !reqUrl.pathname.startsWith(scopeUrl.pathname)) return
  const rel = reqUrl.pathname.slice(scopeUrl.pathname.length)
  if (!APP_NAV_PATH.test(rel)) return
  event.respondWith(handleNavigation(event.request))
})

function formatCode(value) {
  return typeof value === 'string' && /^\d{6}$/.test(value)
    ? value.slice(0, 3) + ' ' + value.slice(3)
    : ''
}

function clearBadge() {
  if (self.navigator && typeof self.navigator.clearAppBadge === 'function') {
    self.navigator.clearAppBadge().catch(() => {})
  }
}

function setBadge(count) {
  if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
    self.navigator.setAppBadge(count).catch(() => {})
  }
}

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    return
  }
  if (!data || typeof data.type !== 'string') return

  const scope = self.registration.scope
  const icon = new URL('icon-192.png', scope).href
  const rawName = typeof data.name === 'string' ? data.name.trim().slice(0, 65) : ''
  const code = formatCode(data.number)
  const caller = rawName || code

  if (data.type === 'incoming') {
    setBadge(1)
    const title = caller ? caller + ' is calling' : 'Incoming Ripple call'
    const body =
      rawName && code ? 'Code ' + code + ' · Tap to answer in Ripple' : 'Tap to answer in Ripple'
    const meta = {
      type: 'incoming',
      id: typeof data.id === 'string' ? data.id : '',
      number: typeof data.number === 'string' ? data.number : '',
      callee: typeof data.callee === 'string' ? data.callee : '',
      name: rawName,
      decline: typeof data.decline === 'string' ? data.decline : '',
      declineUrl: typeof data.declineUrl === 'string' ? data.declineUrl : '',
    }
    const options = {
      body,
      icon,
      badge: icon,
      tag: 'ripple-call',
      renotify: true,
      requireInteraction: true,
      vibrate: [280, 140, 280, 140, 420],
      actions: [
        { action: 'answer', title: 'Answer' },
        { action: 'decline', title: 'Decline' },
      ],
      data: meta,
    }
    event.waitUntil(
      self.registration
        .showNotification(title, options)
        .catch(() =>
          self.registration.showNotification(title, { body, icon, tag: 'ripple-call', data: meta }),
        ),
    )
    return
  }

  if (data.type === 'ended') {
    event.waitUntil(
      (async () => {
        const active = await self.registration.getNotifications({ tag: 'ripple-call' })
        for (const n of active) n.close()
        const missedTitle = caller ? 'Missed call from ' + caller : 'Missed Ripple call'
        const suffix = typeof data.id === 'string' && data.id ? data.id.slice(0, 12) : 'call'
        await self.registration
          .showNotification(missedTitle, {
            body: 'Tap to open Ripple',
            icon,
            badge: icon,
            tag: 'ripple-missed-' + suffix,
            silent: true,
            data: {
              type: 'missed',
              number: typeof data.number === 'string' ? data.number : '',
            },
          })
          .catch(() => {})
      })(),
    )
  }
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  clearBadge()
  const data = event.notification.data || {}
  const action = event.action || 'open'
  const scope = self.registration.scope

  if (action === 'decline') {
    event.waitUntil(
      (async () => {
        const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        for (const client of list) {
          client.postMessage({
            type: 'ripple-call-action',
            action: 'decline',
            id: data.id || '',
          })
        }
        if (data.decline && data.callee) {
          const url = data.declineUrl || new URL('push/decline', scope).href
          await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: JSON.stringify({ number: data.callee, token: data.decline }),
          }).catch(() => {})
        }
      })(),
    )
    return
  }

  event.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const target = list.find((c) => c.url.startsWith(scope)) || list[0]
      if (target) {
        target.postMessage({
          type: 'ripple-call-action',
          action,
          id: data.id || '',
          dial: data.type === 'missed' ? data.number || '' : '',
        })
        if ('focus' in target) {
          await target.focus().catch(() => {})
        }
        return
      }
      const url =
        data.type === 'missed' && data.number
          ? new URL('calls?dial=' + encodeURIComponent(data.number), scope)
          : new URL(
              'calls?ring=' +
                encodeURIComponent(action) +
                '&prompt=' +
                encodeURIComponent(data.id || ''),
              scope,
            )
      if (self.clients.openWindow) {
        await self.clients.openWindow(url.href).catch(() => {})
      }
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (!event.data || typeof event.data !== 'object') return
  if (event.data.type === 'ripple-skip-waiting') {
    self.skipWaiting()
    return
  }
  if (event.data.type === 'ripple-purge-cache') {
    if (typeof caches !== 'undefined') {
      event.waitUntil(
        caches
          .keys()
          .then((names) => Promise.all(names.map((n) => caches.delete(n))))
          .catch(() => {}),
      )
    }
    return
  }
  if (event.data.type === 'ripple-clear-call') {
    clearBadge()
    event.waitUntil(
      self.registration.getNotifications({ tag: 'ripple-call' }).then((list) => {
        for (const n of list) n.close()
      }),
    )
  }
})
