// The home screen's tabs live in the path: /calls, /meetings, /contacts. Calls is the default.
// The app can be served from a sub-folder (vite base is './'), so the tab is always the last
// path segment and everything before it is the app root. Old ?view= links still open the right tab.
export type Tab = 'calls' | 'meetings' | 'contacts'
const tabPattern = /^(.*\/)(calls|meetings|contacts)\/?$/

export function readTab(): { tab: Tab; legacy: string | null } {
  const legacy = new URLSearchParams(location.search).get('view')
  const match = location.pathname.match(tabPattern)
  if (match) return { tab: match[2] as Tab, legacy }
  if (legacy === 'contacts') return { tab: 'contacts', legacy }
  if (legacy === 'meetings') return { tab: 'meetings', legacy }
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

/** Whether the address already names a tab. */
export const tabInPath = tabPattern.test(location.pathname)
