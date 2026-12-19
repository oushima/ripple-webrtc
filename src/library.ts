import { ref, shallowRef, onBeforeUnmount, watch, reactive } from 'vue'
import { validId } from './invites'
import { SCENES, STUDIO_DEFAULT_COLOR } from './backgrounds'

export type Entry = { id: string; title: string; date: string; code: string }
export const defaults = {
  alerts: 'ask',
  push: false,
  reactions: true,
  motion: true,
  sounds: false,
  announce: 'Off',
  language: 'en-US',
  size: 'Default',
  font: 'Default',
  color: 'Default',
  background: 'Default',
  leaveEmpty: false,
  target: 'Off',
  displayName: '',
  surname: '',
  role: '',
  portrait: '',
  send: 0,
  receive: 0,
  fps: 0,
  receiveFps: 0,
  upload: 0,
  audio: 0,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  layoutMode: 'Auto',
  fill: true,
  effectsEnabled: true,
  effect: 'Original',
  blur: 12,
  sceneId: SCENES[0].id as string,
  studioColor: STUDIO_DEFAULT_COLOR as string,
  animatedId: 'silk-wave',
  touchPolish: 0,
  touchLighting: 0,
  touchWarmth: 0,
  darkTile: false,
  mirrorForOthers: false,
  mirrorPreference: '',
}
export type Options = typeof defaults
const dbName = 'ripple-library-v1'
function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(dbName, 1)
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore('entries', { keyPath: 'id' })
      store.createIndex('date', 'date')
      req.result.createObjectStore('options')
    }
    req.onerror = req.onblocked = () => reject(Error('Storage unavailable'))
    req.onsuccess = () => resolve(req.result)
  })
}
function access<T>(
  db: IDBDatabase,
  store: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
) {
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode)
    const result = fn(tx.objectStore(store))
    tx.oncomplete = () => resolve(result.result)
    tx.onabort = tx.onerror = () => reject(Error('Could not save changes'))
  })
}
export function useLibrary() {
  const entries = shallowRef<Entry[]>([])
  const options = reactive({ ...defaults })
  const ready = ref(false)
  const temporary = ref(false)
  let channel: BroadcastChannel | undefined
  try {
    if (typeof BroadcastChannel === 'function') channel = new BroadcastChannel(dbName)
  } catch {
    /* Isolated frames still have their own view. */
  }
  let db: IDBDatabase | undefined
  let closed = false
  let revision = 0
  function fallback() {
    temporary.value = true
    db?.close()
    db = undefined
  }
  async function refresh() {
    if (!db) return
    const id = ++revision
    const rows: Entry[] = await access(db, 'entries', 'readonly', (s) => s.index('date').getAll())
    if (id === revision)
      entries.value = rows.filter(
        (row) =>
          validId(row.id) &&
          typeof row.title === 'string' &&
          typeof row.date === 'string' &&
          typeof row.code === 'string',
      )
  }
  if (channel) channel.onmessage = () => void refresh().catch(fallback)
  async function init() {
    try {
      const handle = await open()
      if (closed) {
        handle.close()
        return
      }
      db = handle
      db.onversionchange = fallback
      const stored = await access(db, 'options', 'readonly', (s) => s.get('settings'))
      if (stored)
        for (const [key, value] of Object.entries(defaults)) {
          if (typeof stored[key] === typeof value && options[key as keyof Options] === value)
            Object.assign(options, { [key]: stored[key] })
        }
      await refresh()
    } catch {
      fallback()
    } finally {
      ready.value = true
    }
  }
  void init()
  // KEEP: merge changed fields inside a single transaction. Saving a stale
  // tab’s full snapshot restored a forgotten profile (workspace.spec.ts).
  watch(
    () => ({ ...options }),
    (next, before) => {
      if (!db || !ready.value) return
      const keys = (Object.keys(next) as (keyof Options)[]).filter((k) => next[k] !== before[k])
      if (!keys.length) return
      if (keys.some((k) => ['portrait', 'displayName', 'surname', 'role'].includes(k)))
        keys.push('portrait', 'displayName', 'surname', 'role')
      const patch = Object.fromEntries(keys.map((k) => [k, next[k]]))
      void access(db, 'options', 'readwrite', (s) => {
        const read = s.get('settings')
        read.onsuccess = () => s.put({ ...read.result, ...patch }, 'settings')
        return read
      }).catch(fallback)
    },
  )
  async function change(entry: Entry, remove = false) {
    try {
      if (db) {
        if (remove) await access(db, 'entries', 'readwrite', (s) => s.delete(entry.id))
        else await access(db, 'entries', 'readwrite', (s) => s.put({ ...entry }))
        await refresh()
        if (!closed) channel?.postMessage('changed')
        return
      }
    } catch {
      fallback()
    }
    const rows = entries.value.filter((item) => item.id !== entry.id)
    if (!remove) rows.push({ ...entry })
    entries.value = rows.sort((a, b) => a.date.localeCompare(b.date))
  }
  onBeforeUnmount(() => {
    closed = true
    channel?.close()
    db?.close()
  })
  return { entries, options, ready, temporary, change }
}
