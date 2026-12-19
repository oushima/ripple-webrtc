// Lightweight 100% peer-to-peer collaboration & state sync over the
// 'ripple-collab' WebRTC DataChannel. Zero server cost; includes automatic
// late-joiner full-state sync.

import { reactive, ref, shallowRef } from 'vue'
import type { Person } from './call'

export interface StrokePoint {
  x: number // normalized 0..1
  y: number // normalized 0..1
}

export interface Stroke {
  id: string
  author: string
  authorName: string
  target: 'screen' | 'board'
  tool: 'pen' | 'highlighter' | 'arrow' | 'rect' | 'laser'
  color: string
  width: number
  points: StrokePoint[]
  createdAt: number
}

export interface StickyNote {
  id: string
  author: string
  text: string
  x: number // normalized 0..1
  y: number // normalized 0..1
  color: string
}

export interface PeerCursor {
  id: string
  name: string
  color: string
  x: number
  y: number
  seen: number
}

export interface WatchState {
  url: string
  playing: boolean
  time: number
  rate: number
  updatedAt: number
  updatedBy: string
}

export interface QaItem {
  id: string
  author: string
  text: string
  at: number
  votes: string[]
  answered: boolean
}

export interface AttendanceRecord {
  id: string
  name: string
  joinedAt: number
  leftAt?: number
}

export type ActivityKind = '' | 'whiteboard' | 'notes' | 'watch'

const COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#ef4444']

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
}

export function extractYouTubeId(raw: string): string {
  const s = raw.trim()
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s
  try {
    const u = new URL(s)
    if (u.hostname.includes('youtu.be')) return u.pathname.replace(/^\//, '').slice(0, 11)
    if (u.hostname.includes('youtube.com')) {
      const v = u.searchParams.get('v')
      if (v) return v.slice(0, 11)
      const parts = u.pathname.split('/').filter(Boolean)
      const idx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live')
      if (idx >= 0 && parts[idx + 1]) return parts[idx + 1].slice(0, 11)
    }
  } catch {
    /* not a URL */
  }
  return ''
}

export function useCollab(selfId: () => string, selfName: () => string) {
  const channels = new Map<string, RTCDataChannel>()

  const screenStrokes = ref<Stroke[]>([])
  const boardStrokes = ref<Stroke[]>([])
  const stickyNotes = ref<StickyNote[]>([])
  const cursors = reactive<Record<string, PeerCursor>>({})
  const notesText = ref('')
  const notesVersion = ref(0)
  const notesUpdatedBy = ref('')
  const notesEditors = ref<string[]>([])
  const notesEditorTimers = new Map<string, number>()
  const activeActivity = ref<ActivityKind>('')
  const watchState = ref<WatchState>({
    url: '',
    playing: false,
    time: 0,
    rate: 1,
    updatedAt: 0,
    updatedBy: '',
  })
  const qaItems = ref<QaItem[]>([])
  const attendance = ref<AttendanceRecord[]>([])

  function broadcast(payload: Record<string, unknown>, excludeId?: string) {
    const raw = JSON.stringify(payload)
    if (raw.length > 240000) return
    for (const [id, ch] of channels) {
      if (id === excludeId || ch.readyState !== 'open') continue
      try {
        ch.send(raw)
      } catch {
        /* ignore backpressure */
      }
    }
  }

  function snapshot() {
    return {
      t: 'sync',
      screenStrokes: screenStrokes.value.slice(-120),
      boardStrokes: boardStrokes.value.slice(-240),
      stickyNotes: stickyNotes.value.slice(-60),
      notesText: notesText.value,
      notesVersion: notesVersion.value,
      notesUpdatedBy: notesUpdatedBy.value,
      activeActivity: activeActivity.value,
      watchState: watchState.value,
      qaItems: qaItems.value.slice(-100),
    }
  }

  function applyMessage(peer: Person, msg: Record<string, unknown>) {
    switch (msg.t) {
      case 'sync': {
        if (Array.isArray(msg.screenStrokes) && !screenStrokes.value.length)
          screenStrokes.value = msg.screenStrokes as Stroke[]
        if (Array.isArray(msg.boardStrokes) && !boardStrokes.value.length)
          boardStrokes.value = msg.boardStrokes as Stroke[]
        if (Array.isArray(msg.stickyNotes) && !stickyNotes.value.length)
          stickyNotes.value = msg.stickyNotes as StickyNote[]
        if (
          typeof msg.notesText === 'string' &&
          typeof msg.notesVersion === 'number' &&
          msg.notesVersion > notesVersion.value
        ) {
          notesText.value = msg.notesText
          notesVersion.value = msg.notesVersion
          notesUpdatedBy.value = String(msg.notesUpdatedBy || '')
        }
        if (
          typeof msg.activeActivity === 'string' &&
          ['', 'whiteboard', 'notes', 'watch'].includes(msg.activeActivity) &&
          !activeActivity.value &&
          msg.activeActivity
        ) {
          activeActivity.value = msg.activeActivity as ActivityKind
        }
        if (msg.watchState && typeof msg.watchState === 'object') {
          const incoming = msg.watchState as WatchState
          if (incoming.updatedAt > watchState.value.updatedAt) watchState.value = incoming
        }
        if (Array.isArray(msg.qaItems) && msg.qaItems.length > qaItems.value.length) {
          qaItems.value = msg.qaItems as QaItem[]
        }
        break
      }
      case 'stroke': {
        const s = msg.stroke as Stroke
        if (!s || !Array.isArray(s.points)) return
        if (s.tool === 'laser') {
          const list = s.target === 'screen' ? screenStrokes : boardStrokes
          list.value = [...list.value.slice(-160), s]
          window.setTimeout(() => {
            list.value = list.value.filter((x) => x.id !== s.id)
          }, 1800)
          return
        }
        const list = s.target === 'screen' ? screenStrokes : boardStrokes
        const idx = list.value.findIndex((x) => x.id === s.id)
        if (idx >= 0) {
          const copy = list.value.slice()
          copy[idx] = s
          list.value = copy
        } else {
          list.value = [...list.value.slice(-240), s]
        }
        break
      }
      case 'clear-strokes': {
        if (msg.target === 'screen') screenStrokes.value = []
        else if (msg.target === 'board') {
          boardStrokes.value = []
          stickyNotes.value = []
        }
        break
      }
      case 'undo-stroke': {
        const list = msg.target === 'screen' ? screenStrokes : boardStrokes
        list.value = list.value.filter((x) => x.id !== msg.id)
        break
      }
      case 'sticky-upsert': {
        const note = msg.note as StickyNote
        if (!note || typeof note.id !== 'string') return
        const idx = stickyNotes.value.findIndex((n) => n.id === note.id)
        if (idx >= 0) {
          const copy = stickyNotes.value.slice()
          copy[idx] = note
          stickyNotes.value = copy
        } else {
          stickyNotes.value = [...stickyNotes.value.slice(-60), note]
        }
        break
      }
      case 'sticky-delete': {
        stickyNotes.value = stickyNotes.value.filter((n) => n.id !== msg.id)
        break
      }
      case 'cursor': {
        if (typeof msg.x !== 'number' || typeof msg.y !== 'number') return
        cursors[peer.id] = {
          id: peer.id,
          name: peer.name || 'Guest',
          color: COLORS[peer.shade % COLORS.length],
          x: Math.max(0, Math.min(1, msg.x)),
          y: Math.max(0, Math.min(1, msg.y)),
          seen: Date.now(),
        }
        break
      }
      case 'notes': {
        if (
          typeof msg.text === 'string' &&
          typeof msg.version === 'number' &&
          msg.version >= notesVersion.value
        ) {
          notesText.value = msg.text.slice(0, 60000)
          notesVersion.value = msg.version
          notesUpdatedBy.value = peer.name || 'Guest'
        }
        break
      }
      case 'notes-editing': {
        const clean = (peer.name || 'Guest').trim() || 'Guest'
        if (msg.active === true) {
          if (!notesEditors.value.includes(clean)) notesEditors.value = [...notesEditors.value, clean]
          clearTimeout(notesEditorTimers.get(clean))
          notesEditorTimers.set(
            clean,
            window.setTimeout(() => {
              notesEditorTimers.delete(clean)
              notesEditors.value = notesEditors.value.filter((n) => n !== clean)
            }, 3000),
          )
        } else {
          clearTimeout(notesEditorTimers.get(clean))
          notesEditorTimers.delete(clean)
          notesEditors.value = notesEditors.value.filter((n) => n !== clean)
        }
        break
      }
      case 'activity': {
        if (typeof msg.kind === 'string' && ['', 'whiteboard', 'notes', 'watch'].includes(msg.kind)) {
          activeActivity.value = msg.kind as ActivityKind
        }
        break
      }
      case 'watch': {
        const next = msg.state as WatchState
        if (next && typeof next.url === 'string' && next.updatedAt >= watchState.value.updatedAt) {
          watchState.value = next
        }
        break
      }
      case 'qa-add': {
        const item = msg.item as QaItem
        if (!item || typeof item.text !== 'string') return
        if (!qaItems.value.some((q) => q.id === item.id)) {
          qaItems.value = [...qaItems.value.slice(-100), item]
        }
        break
      }
      case 'qa-vote': {
        const id = String(msg.id || '')
        const voter = String(msg.voter || peer.id)
        qaItems.value = qaItems.value.map((q) => {
          if (q.id !== id) return q
          const has = q.votes.includes(voter)
          return { ...q, votes: has ? q.votes.filter((v) => v !== voter) : [...q.votes, voter] }
        })
        break
      }
      case 'qa-answer': {
        const id = String(msg.id || '')
        qaItems.value = qaItems.value.map((q) =>
          q.id === id ? { ...q, answered: msg.answered === true } : q,
        )
        break
      }
      case 'qa-remove': {
        qaItems.value = qaItems.value.filter((q) => q.id !== msg.id)
        break
      }
    }
  }

  function attach(person: Person, channel: RTCDataChannel, signal: AbortSignal) {
    channels.set(person.id, channel)
    recordJoin(person.id, person.name)
    const sendSync = () => {
      if (channel.readyState !== 'open') return
      try {
        channel.send(JSON.stringify(snapshot()))
      } catch {
        /* ignore */
      }
    }
    if (channel.readyState === 'open') sendSync()
    channel.onopen = sendSync
    channel.onmessage = ({ data }) => {
      if (typeof data !== 'string' || data.length > 260000) return
      try {
        applyMessage(person, JSON.parse(data))
      } catch {
        /* ignore malformed */
      }
    }
    const cleanup = () => {
      if (channels.get(person.id) === channel) channels.delete(person.id)
      delete cursors[person.id]
      const clean = (person.name || 'Guest').trim() || 'Guest'
      clearTimeout(notesEditorTimers.get(clean))
      notesEditorTimers.delete(clean)
      notesEditors.value = notesEditors.value.filter((n) => n !== clean)
      recordLeave(person.id)
    }
    channel.onclose = cleanup
    signal.addEventListener('abort', cleanup, { once: true })
  }

  function recordJoin(id: string, name: string) {
    const cleanName = name?.trim() || 'Guest'
    const existing = attendance.value.find((r) => r.id === id && !r.leftAt)
    if (existing) {
      existing.name = cleanName
      return
    }
    attendance.value = [...attendance.value, { id, name: cleanName, joinedAt: Date.now() }]
  }

  function recordLeave(id: string) {
    const now = Date.now()
    attendance.value = attendance.value.map((r) =>
      r.id === id && !r.leftAt ? { ...r, leftAt: now } : r,
    )
  }

  function pushStroke(
    stroke: Omit<Stroke, 'id' | 'author' | 'authorName' | 'createdAt'> & { id?: string },
  ) {
    const full: Stroke = {
      ...stroke,
      id: stroke.id || uid(),
      author: selfId() || 'self',
      authorName: selfName() || 'You',
      createdAt: Date.now(),
    }
    const list = full.target === 'screen' ? screenStrokes : boardStrokes
    const idx = list.value.findIndex((x) => x.id === full.id)
    if (idx >= 0) {
      const copy = list.value.slice()
      copy[idx] = full
      list.value = copy
    } else {
      list.value = [...list.value.slice(-240), full]
    }
    if (full.tool === 'laser') {
      window.setTimeout(() => {
        list.value = list.value.filter((x) => x.id !== full.id)
      }, 1800)
    }
    broadcast({ t: 'stroke', stroke: full })
    return full.id
  }

  function undoStroke(target: 'screen' | 'board') {
    const me = selfId() || 'self'
    const list = target === 'screen' ? screenStrokes : boardStrokes
    for (let i = list.value.length - 1; i >= 0; i--) {
      if (list.value[i].author === me) {
        const id = list.value[i].id
        list.value = list.value.filter((x) => x.id !== id)
        broadcast({ t: 'undo-stroke', target, id })
        return
      }
    }
  }

  function clearStrokes(target: 'screen' | 'board') {
    if (target === 'screen') screenStrokes.value = []
    else {
      boardStrokes.value = []
      stickyNotes.value = []
    }
    broadcast({ t: 'clear-strokes', target })
  }

  function upsertSticky(note: StickyNote) {
    const idx = stickyNotes.value.findIndex((n) => n.id === note.id)
    if (idx >= 0) {
      const copy = stickyNotes.value.slice()
      copy[idx] = note
      stickyNotes.value = copy
    } else {
      stickyNotes.value = [...stickyNotes.value.slice(-60), note]
    }
    broadcast({ t: 'sticky-upsert', note })
  }

  function deleteSticky(id: string) {
    stickyNotes.value = stickyNotes.value.filter((n) => n.id !== id)
    broadcast({ t: 'sticky-delete', id })
  }

  let lastCursorSent = 0
  function sendCursor(x: number, y: number) {
    const now = performance.now()
    if (now - lastCursorSent < 45) return
    lastCursorSent = now
    broadcast({ t: 'cursor', x, y })
  }

  let lastNotesEdit = 0
  let notesEditActive = false
  function notifyNotesEditing(active: boolean) {
    if (!active) {
      if (!notesEditActive) return
      notesEditActive = false
      lastNotesEdit = 0
      broadcast({ t: 'notes-editing', active: false })
      return
    }
    const now = performance.now()
    if (notesEditActive && now - lastNotesEdit < 1500) return
    notesEditActive = true
    lastNotesEdit = now
    broadcast({ t: 'notes-editing', active: true })
  }

  function updateNotes(text: string) {
    notesText.value = text.slice(0, 60000)
    notesVersion.value++
    notesUpdatedBy.value = selfName() || 'You'
    broadcast({ t: 'notes', text: notesText.value, version: notesVersion.value })
    notifyNotesEditing(true)
  }

  function setActivity(kind: ActivityKind) {
    activeActivity.value = kind
    broadcast({ t: 'activity', kind })
  }

  function updateWatch(partial: Partial<WatchState>) {
    const next: WatchState = {
      ...watchState.value,
      ...partial,
      updatedAt: Date.now(),
      updatedBy: selfName() || 'You',
    }
    watchState.value = next
    broadcast({ t: 'watch', state: next })
  }

  function addQuestion(text: string) {
    const clean = text.trim().slice(0, 400)
    if (!clean) return
    const item: QaItem = {
      id: uid(),
      author: selfName() || 'You',
      text: clean,
      at: Date.now(),
      votes: [selfId() || 'self'],
      answered: false,
    }
    qaItems.value = [...qaItems.value.slice(-100), item]
    broadcast({ t: 'qa-add', item })
  }

  function toggleVote(id: string) {
    const voter = selfId() || 'self'
    qaItems.value = qaItems.value.map((q) => {
      if (q.id !== id) return q
      const has = q.votes.includes(voter)
      return { ...q, votes: has ? q.votes.filter((v) => v !== voter) : [...q.votes, voter] }
    })
    broadcast({ t: 'qa-vote', id, voter })
  }

  function markAnswered(id: string, answered: boolean) {
    qaItems.value = qaItems.value.map((q) => (q.id === id ? { ...q, answered } : q))
    broadcast({ t: 'qa-answer', id, answered })
  }

  function removeQuestion(id: string) {
    qaItems.value = qaItems.value.filter((q) => q.id !== id)
    broadcast({ t: 'qa-remove', id })
  }

  function exportAttendance(format: 'csv' | 'json') {
    const rows = attendance.value.map((r) => ({
      name: r.name,
      joinedAt: new Date(r.joinedAt).toISOString(),
      leftAt: r.leftAt ? new Date(r.leftAt).toISOString() : 'Still in call',
      durationSec: Math.round(((r.leftAt ?? Date.now()) - r.joinedAt) / 1000),
    }))
    const content =
      format === 'json'
        ? JSON.stringify(rows, null, 2)
        : [
            'Name,Joined At,Left At,Duration (s)',
            ...rows.map(
              (r) => `"${r.name.replace(/"/g, '""')}","${r.joinedAt}","${r.leftAt}",${r.durationSec}`,
            ),
          ].join('\n')
    const blob = new Blob([content], {
      type: format === 'json' ? 'application/json' : 'text/csv;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `ripple-attendance-${new Date().toISOString().slice(0, 10)}.${format}`
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function reset() {
    channels.clear()
    screenStrokes.value = []
    boardStrokes.value = []
    stickyNotes.value = []
    for (const k of Object.keys(cursors)) delete cursors[k]
    notesText.value = ''
    notesVersion.value = 0
    notesUpdatedBy.value = ''
    notesEditors.value = []
    notesEditActive = false
    lastNotesEdit = 0
    for (const t of notesEditorTimers.values()) clearTimeout(t)
    notesEditorTimers.clear()
    activeActivity.value = ''
    watchState.value = { url: '', playing: false, time: 0, rate: 1, updatedAt: 0, updatedBy: '' }
    qaItems.value = []
    attendance.value = []
  }

  const localVideoFileUrl = shallowRef('')

  return {
    attach,
    recordJoin,
    recordLeave,
    screenStrokes,
    boardStrokes,
    stickyNotes,
    cursors,
    notesText,
    notesUpdatedBy,
    notesEditors,
    activeActivity,
    watchState,
    qaItems,
    attendance,
    localVideoFileUrl,
    pushStroke,
    undoStroke,
    clearStrokes,
    upsertSticky,
    deleteSticky,
    sendCursor,
    updateNotes,
    notifyNotesEditing,
    setActivity,
    updateWatch,
    addQuestion,
    toggleVote,
    markAnswered,
    removeQuestion,
    exportAttendance,
    reset,
  }
}
