import { ref, watch, watchEffect, onUnmounted, type Ref } from 'vue'
import { token } from './invites'
import type { Person, useCall } from './call'
export type RecordingEvent = 'request' | 'agree' | 'started' | 'stop'
type Phase = 'idle' | 'asking' | 'incoming' | 'waiting' | 'recording' | 'remote' | 'finishing' | 'ready'

export interface TrackDownload {
  name: string
  url: string
  file: string
}

type SaveFilePicker = (opts?: {
  suggestedName?: string
  types?: Array<{ description: string; accept: Record<string, string[]> }>
}) => Promise<{ createWritable: () => Promise<FileSystemWritableFileStream> }>

export function useRecording(
  call: ReturnType<typeof useCall>,
  board: Ref<HTMLElement | undefined>,
  microphone: () => MediaStreamTrack | null,
  muted: Set<string>,
  show: () => void,
) {
  const supported =
    typeof MediaRecorder !== 'undefined' &&
    typeof AudioContext !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype
  const diskSupported =
    typeof window !== 'undefined' &&
    ('showSaveFilePicker' in window || typeof navigator.storage?.getDirectory === 'function')
  const phase = ref<Phase>('idle'),
    info = ref(''),
    url = ref(''),
    file = ref(''),
    owner = ref(''),
    remaining = ref(0),
    diskStreaming = ref(false),
    multitrack = ref(false),
    savedToDisk = ref(false),
    trackDownloads = ref<TrackDownload[]>([])
  let id = '',
    requester = '',
    timer = 0,
    limit = 0,
    stopCapture: (() => void) | undefined
  let diskWritable: FileSystemWritableFileStream | undefined
  let opfsFileName = ''
  let audio: AudioContext | undefined
  const awaiting = new Set<string>()
  const ids = new Set<string>()
  let disposed = false,
    generation = 0
  const send = (to: string, event: RecordingEvent) => call.recordEvent(to, id, event)
  function discard() {
    generation++
    if (url.value) URL.revokeObjectURL(url.value)
    for (const tr of trackDownloads.value) URL.revokeObjectURL(tr.url)
    trackDownloads.value = []
    url.value = file.value = info.value = ''
    savedToDisk.value = false
    if (phase.value === 'ready' || phase.value === 'finishing') phase.value = 'idle'
  }
  function stop(reason = '') {
    if (!id) return
    clearTimeout(timer)
    clearTimeout(limit)
    const ending = id
    id = ''
    for (const to of ids) call.recordEvent(to, ending, 'stop')
    ids.clear()
    awaiting.clear()
    requester = ''
    info.value = reason
    if (stopCapture) {
      phase.value = 'finishing'
      stopCapture()
      stopCapture = undefined
    } else phase.value = 'idle'
    if (audio) {
      void audio.close()
      audio = undefined
    }
  }
  function timeout() {
    timer = window.setTimeout(() => stop('Recording request expired.'), 30000)
  }
  async function prepareDiskTarget(ext: string) {
    diskWritable = undefined
    opfsFileName = ''
    if (!diskStreaming.value) return
    const win = window as Window & { showSaveFilePicker?: SaveFilePicker }
    if (win.showSaveFilePicker) {
      try {
        const handle = await win.showSaveFilePicker({
          suggestedName: `Ripple-call-${new Date().toISOString().slice(0, 10)}.${ext}`,
          types: [{ description: 'Video recording', accept: { [`video/${ext}`]: [`.${ext}`] } }],
        })
        diskWritable = await handle.createWritable()
        return
      } catch {
        /* user cancelled picker -> fall back to OPFS or RAM */
      }
    }
    if (typeof navigator.storage?.getDirectory === 'function') {
      try {
        const dir = await navigator.storage.getDirectory()
        opfsFileName = `ripple-rec-${Date.now()}.${ext}`
        const fh = await dir.getFileHandle(opfsFileName, { create: true })
        diskWritable = await fh.createWritable()
      } catch {
        diskWritable = undefined
        opfsFileName = ''
      }
    }
  }
  function request() {
    if (
      !supported ||
      phase.value !== 'idle' ||
      !call.active.value ||
      !call.people.value.length ||
      call.people.value.some((p) => !p.connected)
    )
      return
    info.value = ''
    savedToDisk.value = false
    for (const tr of trackDownloads.value) URL.revokeObjectURL(tr.url)
    trackDownloads.value = []
    if (diskStreaming.value) void prepareDiskTarget('webm')
    try {
      const context = new AudioContext()
      audio = context
      void context.resume().then(
        () => {
          if (audio === context) start()
        },
        () => {
          if (audio === context) stop('Audio could not start.')
        },
      )
    } catch {
      info.value = 'Recording is unavailable in this browser.'
      return
    }
    id = token()
    for (const person of call.people.value) {
      ids.add(person.id)
      awaiting.add(person.id)
    }
    remaining.value = ids.size
    phase.value = 'asking'
    timeout()
    for (const to of ids)
      if (!send(to, 'request')) {
        stop('A participant could not be reached.')
        break
      }
  }
  function allow() {
    if (phase.value !== 'incoming') return
    if (send(requester, 'agree')) phase.value = 'waiting'
    else stop('The request ended.')
  }
  function start() {
    if (!audio || audio.state !== 'running' || !board.value || phase.value !== 'asking' || awaiting.size)
      return
    clearTimeout(timer)
    const capture = audio
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 540
    const ctx = canvas.getContext('2d')!
    let mixTrack: MediaStreamTrack | undefined
    let stream: MediaStream | undefined,
      interval = 0
    const version = ++generation
    let releaseAudio: (() => void) | undefined
    function release() {
      releaseAudio?.()
      releaseAudio = undefined
      clearInterval(interval)
      mixTrack?.stop()
      stream?.getTracks().forEach((t) => {
        if (t !== mixTrack) t.stop()
      })
    }
    try {
      const mix = capture.createMediaStreamDestination()
      mixTrack = mix.stream.getAudioTracks()[0]
      // KEEP: the muted-call recording test returned an empty file in Chromium
      // and WebKit without a clocked track. Silence only feeds the file mix.
      const clock = capture.createConstantSource()
      clock.offset.value = 0
      clock.connect(mix)
      clock.start()
      const inputs = new Map<MediaStreamTrack, MediaStreamAudioSourceNode>()
      // KEEP: capture only the agreed roster, even during a join animation.
      // The consent tests cover exit, revocation and membership changes.
      const roster = [...call.people.value]
      const players = [
        board.value.querySelector<HTMLVideoElement>('.tile.local video'),
        ...roster.map((p) =>
          board.value!.querySelector<HTMLVideoElement>('[data-member="' + p.id + '"] video'),
        ),
      ]
      const cols = Math.ceil(Math.sqrt(players.length)),
        w = 960 / cols,
        h = 540 / Math.ceil(players.length / cols)
      function syncAudio() {
        const tracks = new Set<MediaStreamTrack>()
        const own = microphone()
        if (own?.readyState === 'live') tracks.add(own)
        for (const p of roster) {
          const incoming = p.receiver?.track
          if (incoming && incoming.readyState === 'live' && !muted.has(p.id) && p.audio === 'on')
            tracks.add(incoming)
          if (!muted.has(p.id) && p.audio === 'on')
            for (const track of p.stream.getAudioTracks())
              if (track.readyState === 'live') tracks.add(track)
        }
        for (const [t, node] of inputs)
          if (!tracks.has(t)) {
            node.disconnect()
            inputs.delete(t)
          }
        for (const track of tracks)
          if (!inputs.has(track)) {
            const node = capture.createMediaStreamSource(new MediaStream([track]))
            node.connect(mix)
            inputs.set(track, node)
          }
      }
      let initialized = false,
        failed = false
      const updateAudio = () => {
        try {
          syncAudio()
        } catch {
          failed = true
          if (initialized) stop('Recording interrupted.')
        }
      }
      releaseAudio = watchEffect(updateAudio, { flush: 'sync' })
      for (const p of roster) p.stream.addEventListener('addtrack', updateAudio)
      const stopAudio = releaseAudio
      releaseAudio = () => {
        stopAudio()
        for (const p of roster) p.stream.removeEventListener('addtrack', updateAudio)
        for (const node of inputs.values()) node.disconnect()
        inputs.clear()
      }
      if (failed) throw Error('Missing recording input')
      initialized = true
      function paint() {
        ctx.fillStyle = '#061610'
        ctx.fillRect(0, 0, 960, 540)
        players.forEach((v, i) => {
          const x = (i % cols) * w,
            y = Math.floor(i / cols) * h
          const visible = v && v.readyState >= 2 && v.videoWidth && v.videoHeight && v.closest('.live')
          if (visible) {
            const fit = Math.min(w / v.videoWidth, h / v.videoHeight)
            const dw = v.videoWidth * fit,
              dh = v.videoHeight * fit
            const flipped = v.hasAttribute('data-mirror-out')
            if (flipped) {
              ctx.save()
              ctx.translate(2 * x + w, 0)
              ctx.scale(-1, 1)
            }
            ctx.drawImage(v, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
            if (flipped) ctx.restore()
          } else {
            ctx.fillStyle = '#184336'
            ctx.fillRect(x + 2, y + 2, w - 4, h - 4)
            ctx.font = '600 ' + Math.min(26, h / 4) + 'px system-ui'
            ctx.textAlign = 'center'
            ctx.fillStyle = 'white'
            ctx.fillText(i ? roster[i - 1].name : 'You', x + w / 2, y + h / 2, w - 18)
          }
        })
      }
      paint()
      stream = canvas.captureStream(15)
      stream.addTrack(mixTrack)
      const mimeType = ['video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm'].find((t) =>
        MediaRecorder.isTypeSupported(t),
      )
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 1400000,
      })
      const parts: Blob[] = []
      const writable = diskWritable
      let writeChain = Promise.resolve()
      let bytes = 0
      const isoRecorders: Array<{ name: string; rec: MediaRecorder; chunks: Blob[] }> = []
      if (multitrack.value) {
        const isoMime = ['video/webm;codecs=vp8,opus', 'audio/webm;codecs=opus', 'video/webm'].find(
          (t) => MediaRecorder.isTypeSupported(t),
        )
        for (const p of roster) {
          if (p.stream.getTracks().length) {
            try {
              const iso = new MediaRecorder(p.stream, isoMime ? { mimeType: isoMime } : undefined)
              const entry = { name: p.name || 'Guest', rec: iso, chunks: [] as Blob[] }
              iso.ondataavailable = ({ data }) => {
                if (data.size) entry.chunks.push(data)
              }
              iso.start(2000)
              isoRecorders.push(entry)
            } catch {
              /* skip unsupported peer stream */
            }
          }
        }
      }
      recorder.ondataavailable = ({ data }) => {
        if (!data.size || version !== generation) return
        bytes += data.size
        if (writable) {
          writeChain = writeChain.then(() => writable.write(data)).catch(() => {})
        } else {
          parts.push(data)
          if (bytes >= 128 * 1024 * 1024) stop('Recording reached its in-memory size limit.')
        }
      }
      recorder.onerror = () => {
        if (version === generation) stop('Recording interrupted.')
      }
      recorder.onstop = () => {
        if (version !== generation) {
          release()
          return
        }
        if (stopCapture) stop('Recording ended.')
        release()
        if (disposed) return
        void (async () => {
          for (const iso of isoRecorders) {
            if (iso.rec.state !== 'inactive') {
              await new Promise<void>((res) => {
                iso.rec.onstop = () => res()
                iso.rec.stop()
              })
            }
            if (iso.chunks.length) {
              const isoType = iso.rec.mimeType || 'video/webm'
              const ext = isoType.includes('mp4') ? 'mp4' : 'webm'
              const safe = iso.name.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'participant'
              trackDownloads.value = [
                ...trackDownloads.value,
                {
                  name: iso.name,
                  file: `Ripple-${safe}.${ext}`,
                  url: URL.createObjectURL(new Blob(iso.chunks, { type: isoType })),
                },
              ]
            }
          }
          if (!bytes) {
            phase.value = 'idle'
            info.value = 'No recording was captured.'
            return
          }
          const type = recorder.mimeType || parts[0]?.type || 'video/webm'
          const ext = type.includes('mp4') ? 'mp4' : 'webm'
          file.value = 'Ripple-call.' + ext
          if (writable) {
            await writeChain
            await writable.close().catch(() => {})
            diskWritable = undefined
            if (opfsFileName && typeof navigator.storage?.getDirectory === 'function') {
              try {
                const dir = await navigator.storage.getDirectory()
                const fh = await dir.getFileHandle(opfsFileName)
                const diskFile = await fh.getFile()
                url.value = URL.createObjectURL(diskFile)
              } catch {
                savedToDisk.value = true
              }
            } else {
              savedToDisk.value = true
              info.value = 'Saved directly to disk.'
            }
          } else {
            url.value = URL.createObjectURL(new Blob(parts, { type }))
          }
          phase.value = 'ready'
          show()
        })()
      }
      for (const to of ids) if (!send(to, 'started')) throw Error()
      recorder.start(1000)
      stopCapture = () => {
        if (recorder.state !== 'inactive') recorder.stop()
        release()
      }
      phase.value = 'recording'
      interval = window.setInterval(() => {
        try {
          paint()
        } catch {
          stop('Recording interrupted.')
        }
      }, 1000 / 15)
      if (!writable) {
        limit = window.setTimeout(() => stop('Recording reached ten minutes.'), 600000)
      }
    } catch {
      release()
      stop('Unable to start a recording on this device.')
    }
  }
  call.onRecording((person: Person, key: string, action: RecordingEvent) => {
    if (!call.active.value || !person.connected) return
    if (action === 'request') {
      if (phase.value !== 'idle' || !supported) {
        call.recordEvent(person.id, key, 'stop')
        return
      }
      id = key
      requester = person.id
      owner.value = person.name.trim() || 'Guest'
      ids.add(requester)
      info.value = ''
      phase.value = 'incoming'
      timeout()
      show()
      return
    }
    if (key !== id || !ids.has(person.id)) return
    if (action === 'stop') {
      // KEEP: the departing peer already stopped. Echoing to its closing
      // channel raised a WebKit send error (recording.spec.ts).
      ids.delete(person.id)
      stop(phase.value === 'asking' ? 'Recording was declined.' : 'Recording stopped.')
      return
    }
    if (action === 'agree' && phase.value === 'asking') {
      awaiting.delete(person.id)
      remaining.value = awaiting.size
      if (!awaiting.size) start()
    }
    if (action === 'started' && requester === person.id && phase.value === 'waiting') {
      clearTimeout(timer)
      phase.value = 'remote'
      limit = window.setTimeout(() => stop(), 605000)
    }
  })
  watch(
    () => call.people.value.map((p) => p.id + ':' + p.connected).join(),
    () => {
      if (id) stop('The call changed. Recording stopped.')
    },
    { flush: 'sync' },
  )
  function close() {
    disposed = true
    stop()
    discard()
  }
  onUnmounted(close)
  return {
    phase,
    info,
    owner,
    remaining,
    file,
    url,
    supported,
    diskSupported,
    diskStreaming,
    multitrack,
    savedToDisk,
    trackDownloads,
    request,
    allow,
    stop,
    discard,
    close,
  }
}
