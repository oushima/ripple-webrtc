import { computed, ref, watch, watchEffect, onBeforeUnmount, type Ref } from 'vue'
import type { Person } from './call'
import type { Options } from './library'
type Recognizer = {
  processLocally: boolean
  lang: string
  continuous: boolean
  interimResults: boolean
  start(track: MediaStreamTrack): void
  abort(): void
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void
  onend: () => void
  onerror: (e: { error: string }) => void
}
type Speech = {
  new (): Recognizer
  available: (config: { langs: string[]; processLocally: true }) => Promise<string>
  install?: (config: { langs: string[]; processLocally: true }) => Promise<boolean>
}
type Engine = { translate(text: string): Promise<string>; destroy(): void }
const api = window as typeof window & {
  SpeechRecognition?: Speech
  webkitSpeechRecognition?: Speech
  Translator?: { create: (opts: { sourceLanguage: string; targetLanguage: string }) => Promise<Engine> }
}
const SpeechAPI = api.SpeechRecognition ?? api.webkitSpeechRecognition
export const translation = !!api.Translator
export const languages = {
  'en-US': 'English',
  'nl-NL': 'Dutch',
  'ja-JP': 'Japanese',
  'fr-FR': 'French',
  'de-DE': 'German',
  'es-ES': 'Spanish',
  'it-IT': 'Italian',
  'pt-BR': 'Portuguese',
  'ko-KR': 'Korean',
  'zh-CN': 'Chinese',
}
export const sizes = { Default: 20, Tiny: 12, Small: 16, Medium: 20, Large: 24, Huge: 30, Jumbo: 36 }
export const fonts = {
  Default: 'var(--ui)',
  Serif: 'serif',
  'Sans-serif': 'sans-serif',
  Monospace: 'monospace',
  Cursive: 'cursive',
}
export const colors = ['Default', 'White', 'Black', 'Blue', 'Green', 'Red', 'Yellow', 'Cyan', 'Magenta']
export interface TranscriptLine {
  id: number
  at: number
  speaker: string
  text: string
}

export function useCaptions(
  people: Ref<Person[]>,
  active: Ref<boolean>,
  prefs: Options,
  localMic?: Ref<MediaStreamTrack | undefined>,
  localName?: Ref<string>,
) {
  const localSupported =
    !!SpeechAPI && 'processLocally' in SpeechAPI.prototype && typeof SpeechAPI.available === 'function'
  const available = localSupported || !!SpeechAPI
  const enabled = ref(false),
    text = ref(''),
    status = ref(''),
    pending = ref(false),
    transcript = ref<TranscriptLine[]>([])
  let lineSerial = 0
  let lastSavedLine = ''
  let revision = 0,
    expiry = 0,
    translator: Engine | undefined

  function pushTranscript(speaker: string, line: string) {
    const clean = line.trim()
    if (!clean || clean === lastSavedLine) return
    lastSavedLine = clean
    transcript.value = [
      ...transcript.value.slice(-500),
      { id: ++lineSerial, at: Date.now(), speaker, text: clean },
    ]
  }

  function exportTranscript(format: 'txt' | 'vtt' | 'md') {
    const lines = transcript.value
    let body: string
    if (format === 'vtt') {
      const startAt = lines[0]?.at ?? Date.now()
      const fmtTs = (ms: number) => {
        const s = Math.max(0, Math.floor(ms / 1000))
        const hh = String(Math.floor(s / 3600)).padStart(2, '0')
        const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0')
        const ss = String(s % 60).padStart(2, '0')
        return `${hh}:${mm}:${ss}.000`
      }
      body =
        'WEBVTT\n\n' +
        lines
          .map((l, idx) => {
            const from = fmtTs(l.at - startAt)
            const to = fmtTs((lines[idx + 1]?.at ?? l.at + 4000) - startAt)
            return `${from} --> ${to}\n${l.speaker}: ${l.text}\n`
          })
          .join('\n')
    } else if (format === 'md') {
      body =
        '# Ripple Call Transcript\n\n' +
        lines
          .map((l) => {
            const t = new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            return `- **${l.speaker}** (${t}): ${l.text}`
          })
          .join('\n') +
        '\n'
    } else {
      body =
        lines
          .map((l) => {
            const t = new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            return `[${t}] ${l.speaker}: ${l.text}`
          })
          .join('\n') + '\n'
    }
    const blob = new Blob([body], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `ripple-transcript-${new Date().toISOString().slice(0, 10)}.${format}`
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const style = computed(() => ({
    fontSize: (sizes[prefs.size as keyof typeof sizes] || 20) + 'px',
    fontFamily: fonts[prefs.font as keyof typeof fonts] || fonts.Default,
    color: prefs.color === 'Default' ? 'white' : prefs.color,
    backgroundColor: prefs.background === 'Default' ? 'rgba(0,0,0,.8)' : prefs.background,
  }))
  function stop() {
    revision++
    enabled.value = pending.value = false
    status.value = text.value = ''
    clearTimeout(expiry)
    translator?.destroy()
    translator = undefined
  }
  async function toggle() {
    if (pending.value || enabled.value) {
      stop()
      return
    }
    if (!available || !SpeechAPI || !active.value) return
    const id = ++revision
    pending.value = true
    const config = { langs: [prefs.language], processLocally: true as const }
    try {
      if (localSupported) {
        const support = await SpeechAPI.available(config)
        if (id !== revision) return
        if (support !== 'available') {
          if (support === 'unavailable' || !SpeechAPI.install) throw Error()
          status.value = 'Installing the on-device language pack'
          if (!(await SpeechAPI.install(config))) throw Error()
        }
      }
      if (id !== revision) return
      if (prefs.target !== 'Off' && prefs.target !== prefs.language) {
        if (!api.Translator) throw Error()
        const model = await api.Translator.create({
          sourceLanguage: prefs.language.split('-')[0],
          targetLanguage: prefs.target.split('-')[0],
        })
        if (id !== revision) {
          model.destroy()
          return
        }
        translator = model
      }
      status.value = ''
      enabled.value = true
    } catch {
      if (id === revision) status.value = 'This language is unavailable on this device.'
    } finally {
      if (id === revision) pending.value = false
    }
  }
  const tracks = ref(0)
  watchEffect((cleanup) => {
    if (!enabled.value || !SpeechAPI) return
    void tracks.value
    const refresh = () => {
      tracks.value++
    }
    const resources: (() => void)[] = []
    cleanup(() => {
      for (const release of resources.reverse()) release()
    })
    const remoteInputs = people.value
      .filter((p) => p.connected && p.audio === 'on')
      .map((p) => {
        const stream = p.stream
        const track = stream.getAudioTracks().find((t) => t.readyState === 'live')
        stream.addEventListener('addtrack', refresh)
        stream.addEventListener('removetrack', refresh)
        track?.addEventListener('ended', refresh)
        resources.push(() => {
          stream.removeEventListener('addtrack', refresh)
          stream.removeEventListener('removetrack', refresh)
          track?.removeEventListener('ended', refresh)
        })
        return track
      })
      .filter((t): t is MediaStreamTrack => !!t)
    const ownTrack = localMic?.value
    const ownLive = ownTrack && ownTrack.readyState === 'live' && ownTrack.enabled ? ownTrack : undefined
    if (ownLive) {
      ownLive.addEventListener('ended', refresh)
      resources.push(() => ownLive.removeEventListener('ended', refresh))
    }
    const inputs = ownLive ? [...remoteInputs, ownLive] : remoteInputs
    status.value = inputs.length ? '' : 'Waiting for another microphone'
    if (!inputs.length) return
    let disposed = false,
      request = 0,
      retry = 0
    function fail() {
      if (!disposed) {
        stop()
        status.value = 'Captions stopped. Check local language support.'
      }
    }
    try {
      const ctx = new AudioContext()
      resources.push(() => void ctx.close().catch(() => {}))
      const mix = ctx.createMediaStreamDestination()
      const track = mix.stream.getAudioTracks()[0]
      resources.push(() => track.stop())
      for (const input of inputs) {
        const node = ctx.createMediaStreamSource(new MediaStream([input]))
        resources.push(() => node.disconnect())
        node.connect(mix)
      }
      const recognition = new SpeechAPI()
      resources.push(() => {
        disposed = true
        clearTimeout(retry)
        recognition.abort()
      })
      if (localSupported) recognition.processLocally = true
      recognition.lang = prefs.language
      recognition.continuous = true
      recognition.interimResults = !translator

      function listen() {
        try {
          if (!disposed) {
            if (localSupported) recognition.start(track)
            else (recognition as unknown as { start: () => void }).start()
          }
        } catch {
          fail()
        }
      }
      recognition.onend = () => {
        if (!disposed) retry = window.setTimeout(listen, 500)
      }
      recognition.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return
        if (!localSupported && e.error === 'network') {
          status.value = 'Speech service unreachable. Check connection.'
          return
        }
        fail()
      }
      recognition.onresult = async (event) => {
        const id = ++request
        try {
          const item = event.results[event.results.length - 1]
          const last = item[0].transcript.slice(-360)
          const isFinal = Boolean((item as unknown as { isFinal?: boolean }).isFinal)
          const output = translator ? await translator.translate(last) : last
          if (disposed || id !== request) return
          status.value = ''
          text.value = output
          if (isFinal || output.length > 48) {
            const speaker = people.value.find((p) => p.audio === 'on')?.name || localName?.value || 'You'
            pushTranscript(speaker, output)
          }
          clearTimeout(expiry)
          expiry = window.setTimeout(() => (text.value = ''), 5500)
        } catch {
          fail()
        }
      }
      if (!localSupported) {
        listen()
      } else {
        void ctx.resume().then(listen, fail)
      }
    } catch {
      fail()
      for (const release of resources.splice(0).reverse()) release()
    }
  })
  watch(active, (live) => {
    if (!live) {
      stop()
      transcript.value = []
      lastSavedLine = ''
    }
  })
  watch([() => prefs.language, () => prefs.target], stop)
  onBeforeUnmount(stop)
  return {
    available,
    localSupported,
    enabled,
    text,
    style,
    status,
    toggle,
    pending,
    transcript,
    exportTranscript,
  }
}
