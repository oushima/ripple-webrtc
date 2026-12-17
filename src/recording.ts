import { ref, watch, watchEffect, onUnmounted, type Ref } from 'vue'
import { token } from './invites'
import type { Person, useCall } from './call'
export type RecordingEvent = 'request' | 'agree' | 'started' | 'stop'
type Phase = 'idle' | 'asking' | 'incoming' | 'waiting' | 'recording' | 'remote' | 'finishing' | 'ready'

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
  const phase = ref<Phase>('idle'),
    info = ref(''),
    url = ref(''),
    file = ref(''),
    owner = ref(''),
    remaining = ref(0)
  let id = '',
    requester = '',
    timer = 0,
    limit = 0,
    stopCapture: (() => void) | undefined
  let audio: AudioContext | undefined
  const awaiting = new Set<string>()
  const ids = new Set<string>()
  let disposed = false,
    generation = 0
  const send = (to: string, event: RecordingEvent) => call.recordEvent(to, id, event)
  function discard() {
    generation++
    if (url.value) URL.revokeObjectURL(url.value)
    url.value = file.value = info.value = ''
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
        videoBitsPerSecond: 1000000,
      })
      const parts: Blob[] = []
      let bytes = 0
      recorder.ondataavailable = ({ data }) => {
        if (!data.size || version !== generation) return
        bytes += data.size
        parts.push(data)
        if (bytes >= 64 * 1024 * 1024) stop('Recording reached its size limit.')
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
        if (!bytes) {
          phase.value = 'idle'
          info.value = 'No recording was captured.'
          return
        }
        const type = recorder.mimeType || parts[0].type
        file.value = 'Ripple-call.' + (type.includes('mp4') ? 'mp4' : 'webm')
        url.value = URL.createObjectURL(new Blob(parts, { type }))
        phase.value = 'ready'
        show()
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
      limit = window.setTimeout(() => stop('Recording reached ten minutes.'), 600000)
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
  return { phase, info, owner, remaining, file, url, supported, request, allow, stop, discard, close }
}
