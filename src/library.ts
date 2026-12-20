import { ref, shallowRef, onBeforeUnmount, watch, reactive } from 'vue'
import { validId } from './invites'
import { SCENES, STUDIO_DEFAULT_COLOR } from './backgrounds'

export type RepeatRule = 'none' | 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'yearly'
export type AlertOffset = 'none' | '0' | '5' | '15' | '30' | '60' | '120' | '1440'
export type TravelTime = 'none' | '5' | '15' | '30' | '60'

export type ContactLabeledValue = {
  id: string
  label: string
  value: string
}

export type ContactAddress = {
  id: string
  label: string
  street: string
  city: string
  state: string
  postalCode: string
  country: string
}

export type Entry = {
  id: string
  title: string
  date: string
  code: string
  endDate?: string
  allDay?: boolean
  repeat?: RepeatRule
  location?: string
  videoCall?: boolean
  invitees?: string[]
  calendarId?: string
  alert?: AlertOffset
  alert2?: AlertOffset
  travelTime?: TravelTime
  notes?: string
  url?: string
  declined?: boolean
  // Rich contact fields (when date === '')
  firstName?: string
  lastName?: string
  company?: string
  isCompany?: boolean
  photo?: string
  avatarColor?: string
  pronouns?: string
  nickname?: string
  jobTitle?: string
  department?: string
  phones?: ContactLabeledValue[]
  emails?: ContactLabeledValue[]
  urls?: ContactLabeledValue[]
  addresses?: ContactAddress[]
  birthday?: string
  dates?: ContactLabeledValue[]
  relatedNames?: ContactLabeledValue[]
  socialProfiles?: ContactLabeledValue[]
  instantMessages?: ContactLabeledValue[]
  verificationCode?: string
  ringtone?: string
  textTone?: string
  favorite?: boolean
  favoriteAction?: 'audio' | 'video' | 'message'
  blocked?: boolean
  downtime?: boolean
  emergency?: boolean
  linkedContactIds?: string[]
}
export type CallRecord = {
  id: string
  peer: string
  code: string
  direction: 'out' | 'in' | 'room'
  status: 'answered' | 'missed' | 'declined' | 'no-answer'
  at: string
  duration: number
}
export const defaults = {
  alerts: 'ask',
  push: false,
  callWaiting: true,
  reactions: true,
  motion: true,
  sounds: true,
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
  studioNoise: false,
  musicMode: false,
  spatialAudio: false,
  hdr: false,
  autoFrame: false,
  togetherMode: false,
  locale: 'en',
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
    const req = indexedDB.open(dbName, 2)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('entries')) {
        const store = db.createObjectStore('entries', { keyPath: 'id' })
        store.createIndex('date', 'date')
      }
      if (!db.objectStoreNames.contains('options')) db.createObjectStore('options')
      if (!db.objectStoreNames.contains('history')) {
        const hist = db.createObjectStore('history', { keyPath: 'id' })
        hist.createIndex('at', 'at')
      }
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
  const history = shallowRef<CallRecord[]>([])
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
    const logs: CallRecord[] = db.objectStoreNames.contains('history')
      ? await access(db, 'history', 'readonly', (s) => s.index('at').getAll())
      : []
    if (id === revision) {
      entries.value = rows.filter(
        (row) =>
          validId(row.id) &&
          typeof row.title === 'string' &&
          typeof row.date === 'string' &&
          typeof row.code === 'string',
      )
      history.value = logs
        .filter(
          (item) =>
            validId(item.id) &&
            typeof item.peer === 'string' &&
            typeof item.code === 'string' &&
            typeof item.at === 'string' &&
            typeof item.duration === 'number',
        )
        .reverse()
        .slice(0, 100)
    }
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
  async function logCall(record: CallRecord) {
    try {
      if (db && db.objectStoreNames.contains('history')) {
        await access(db, 'history', 'readwrite', (s) => s.put({ ...record }))
        const all = await access(db, 'history', 'readonly', (s) => s.index('at').getAll())
        if (all.length > 100) {
          for (const stale of all.slice(0, all.length - 100)) {
            await access(db, 'history', 'readwrite', (s) => s.delete(stale.id))
          }
        }
        await refresh()
        if (!closed) channel?.postMessage('changed')
        return
      }
    } catch {
      fallback()
    }
    history.value = [record, ...history.value.filter((item) => item.id !== record.id)].slice(0, 100)
  }
  async function removeHistory(id: string) {
    try {
      if (db && db.objectStoreNames.contains('history')) {
        await access(db, 'history', 'readwrite', (s) => s.delete(id))
        await refresh()
        if (!closed) channel?.postMessage('changed')
        return
      }
    } catch {
      fallback()
    }
    history.value = history.value.filter((item) => item.id !== id)
  }
  async function clearHistory() {
    try {
      if (db && db.objectStoreNames.contains('history')) {
        await access(db, 'history', 'readwrite', (s) => s.clear())
        await refresh()
        if (!closed) channel?.postMessage('changed')
        return
      }
    } catch {
      fallback()
    }
    history.value = []
  }
  onBeforeUnmount(() => {
    closed = true
    channel?.close()
    db?.close()
  })
  return { entries, history, options, ready, temporary, change, logCall, removeHistory, clearHistory }
}
