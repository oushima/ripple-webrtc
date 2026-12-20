// The home screen lives at /calls. Legacy /meetings, /contacts, and ?view= addresses
// normalize back to /calls while preserving any sub-folder app root (vite base is './').
export type Tab = 'calls'
const tabPattern = /^(.*\/)(calls|meetings|contacts)\/?$/

export function readTab(): { tab: Tab; legacy: string | null } {
  const legacy = new URLSearchParams(location.search).get('view')
  return { tab: 'calls', legacy }
}

/** The folder the app is served from, with a trailing slash ("/" or "/ripple/"). */
export const appRoot = (() => {
  const match = location.pathname.match(tabPattern)
  if (match) return match[1]
  return location.pathname.endsWith('/') ? location.pathname : location.pathname.replace(/[^/]*$/, '')
})()

// Pin the asset root before pushState changes a directory URL to a tab path.
const base = document.querySelector('base')
if (base) base.href = appRoot

/** The address of a tab, keeping any other query parameters but not the old ?view=. */
export function tabPath(tab: Tab) {
  const url = new URL(location.href)
  url.searchParams.delete('view')
  return appRoot + tab + url.search
}

/** Whether the address already names the calls tab. */
export const tabInPath = /^(.*\/)calls\/?$/.test(location.pathname)
