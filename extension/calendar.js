/* global crypto, document, Event, navigator, MutationObserver */
// Injects a clean "Add Ripple video call" button into Google Calendar event editors.
const RIPPLE_BASE = 'https://oushima.github.io/ripple-webrtc/'

function makeRippleRoom() {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return RIPPLE_BASE + '#room=' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function injectButton() {
  if (document.getElementById('ripple-gcal-btn')) return
  const host =
    document.querySelector('[data-key="location"]') ||
    document.querySelector('input[aria-label*="location" i]')?.parentElement
  if (!host || !host.parentElement) return
  const btn = document.createElement('button')
  btn.id = 'ripple-gcal-btn'
  btn.type = 'button'
  btn.textContent = 'Add Ripple video call'
  btn.style.cssText =
    'margin:6px 0;padding:7px 12px;border:none;border-radius:999px;background:#10b981;color:#052e16;font:600 13px/16px system-ui,sans-serif;cursor:pointer;'
  btn.addEventListener('click', () => {
    const link = makeRippleRoom()
    const loc = document.querySelector('input[aria-label*="location" i]')
    if (loc) {
      loc.focus()
      loc.value = link
      loc.dispatchEvent(new Event('input', { bubbles: true }))
    }
    void navigator.clipboard?.writeText(link).catch(() => {})
    btn.textContent = 'Ripple link added & copied'
  })
  host.parentElement.appendChild(btn)
}

const observer = new MutationObserver(() => injectButton())
observer.observe(document.documentElement, { childList: true, subtree: true })
injectButton()
