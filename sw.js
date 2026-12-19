self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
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
  if (event.data && event.data.type === 'ripple-clear-call') {
    clearBadge()
    event.waitUntil(
      self.registration.getNotifications({ tag: 'ripple-call' }).then((list) => {
        for (const n of list) n.close()
      }),
    )
  }
})
