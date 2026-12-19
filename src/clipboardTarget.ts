import { ref } from 'vue'
import { normalizeNumber } from './dial'
import { decode } from './invites'

export type ClipboardTarget =
  { kind: 'code'; value: string } | { kind: 'link'; value: string; room?: string }

export const clipboardTarget = ref<ClipboardTarget | null>(null)

let generation = 0
let started = false
let readGranted = false

export async function parseClipboardTarget(raw: string): Promise<ClipboardTarget | null> {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 65000) return null
  if (!/[#:/?.a-z_]/i.test(trimmed)) {
    const digits = normalizeNumber(trimmed)
    return digits ? { kind: 'code', value: digits } : null
  }
  if (/\s/.test(trimmed)) return null
  try {
    const data = await decode(trimmed)
    if (data.type === 'room') return { kind: 'link', value: trimmed, room: data.room }
    if (data.type === 'offer') return { kind: 'link', value: trimmed }
  } catch {
    return null
  }
  return null
}

async function applyClipboardText(raw: string) {
  const id = ++generation
  const parsed = await parseClipboardTarget(raw)
  if (id !== generation) return
  clipboardTarget.value = parsed
}

export function noteCopied(text: string) {
  void applyClipboardText(text)
}

export async function refreshClipboard() {
  if (!readGranted || typeof navigator === 'undefined' || !navigator.clipboard?.readText) return
  try {
    const text = await navigator.clipboard.readText()
    await applyClipboardText(text)
  } catch {
    // Ignore transient clipboard read restrictions.
  }
}

export function watchClipboard() {
  if (started || typeof window === 'undefined') return
  started = true

  const onVisible = () => {
    if (!document.hidden) void refreshClipboard()
  }
  window.addEventListener('focus', onVisible)
  document.addEventListener('visibilitychange', onVisible)
  document.addEventListener('copy', () => {
    const selected = window.getSelection()?.toString() ?? ''
    if (selected.trim()) noteCopied(selected)
  })

  if (navigator.permissions?.query) {
    void navigator.permissions
      .query({ name: 'clipboard-read' as PermissionName })
      .then((status) => {
        const sync = () => {
          readGranted = status.state === 'granted'
          if (readGranted) void refreshClipboard()
        }
        sync()
        status.addEventListener('change', sync)
      })
      .catch(() => {
        // Browsers like Safari and Firefox do not expose clipboard-read permission queries.
      })
  }
}
