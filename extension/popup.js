/* global chrome, crypto, document, navigator, window */
const APP_URL = 'https://oushima.github.io/ripple-webrtc/'

function randomRoom() {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function makeLink() {
  return APP_URL + '#room=' + randomRoom()
}

const status = document.getElementById('status')

document.getElementById('start').addEventListener('click', () => {
  chrome.tabs.create({ url: makeLink() })
  window.close()
})

document.getElementById('copy').addEventListener('click', async () => {
  const url = makeLink()
  try {
    await navigator.clipboard.writeText(url)
    status.textContent = 'Invite link copied!'
  } catch {
    status.textContent = url
  }
})

document.getElementById('open').addEventListener('click', () => {
  chrome.tabs.create({ url: APP_URL })
  window.close()
})
