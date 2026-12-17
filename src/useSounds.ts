import { computed, ref, reactive, watch, onMounted, onUnmounted, type Ref } from 'vue'
import { tones, defaultTone, renderSound, type Sound, type Cue, type Ringtone } from './sounds'

const storageKey = 'ripple:sounds:v1'
function preferences() {
  const defaults = { tone: defaultTone.name, ring: true, effects: true, volume: 65 }
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (saved && typeof saved === 'object') {
      if (tones.some((t) => t.name === saved.tone)) defaults.tone = saved.tone
      if (typeof saved.effects === 'boolean') defaults.effects = saved.effects
      if (typeof saved.ring === 'boolean') defaults.ring = saved.ring
      if (Number.isInteger(saved.volume) && saved.volume >= 0 && saved.volume <= 100)
        defaults.volume = saved.volume
    }
  } catch {
    // Storage can be disabled in an embedded demo.
  }
  return defaults
}
type Purpose = 'incoming' | 'ringback' | 'preview' | 'cue'
type Playback = { purpose: Purpose; source?: AudioBufferSourceNode; gain?: GainNode; weight: number }

export function useSounds(line: Ref<string>, speaker: Ref<string>) {
  const settings = reactive(preferences())
  const selected = computed(() => tones.find((t) => t.name === settings.tone) ?? defaultTone)
  const supported = typeof AudioContext !== 'undefined' && typeof OfflineAudioContext !== 'undefined'
  const previewing = ref(''),
    blocked = ref(false),
    quiet = ref(false),
    failure = ref('')
  const ringAction = computed(() => {
    if (!supported || line.value !== 'incoming' || !settings.ring || !settings.volume) return ''
    if (blocked.value) return 'Enable sound'
    return quiet.value ? 'Play ringtone' : 'Silence'
  })
  let saveTimer = 0
  function save() {
    window.clearTimeout(saveTimer)
    saveTimer = 0
    try {
      localStorage.setItem(storageKey, JSON.stringify(settings))
    } catch {
      // In-memory preferences remain usable.
    }
  }
  watch(settings, () => {
    window.clearTimeout(saveTimer)
    saveTimer = window.setTimeout(save, 160)
  })
  let ctx: AudioContext | undefined, current: Playback | undefined
  let activation: Promise<void> | undefined
  let suspension: Promise<void> | undefined
  function resume(audio: AudioContext): Promise<void> {
    // KEEP: a pending idle suspend can finish after the next Play.
    // Wait for that transition before testing the context state (sounds.spec.ts).
    if (suspension)
      return suspension.then(() => {
        if (ctx === audio && current) return resume(audio)
      })
    if (audio.state === 'running') return Promise.resolve()
    if (!activation) {
      const result = audio.resume().finally(() => {
        if (activation === result) activation = undefined
      })
      activation = result
    }
    return activation
  }
  let idle = 0,
    stopped = false,
    lastChat = -Infinity
  let cached: { tone: Sound; audio: Promise<AudioBuffer> } | undefined
  const cues = new Map<Sound, Promise<AudioBuffer>>()
  // Keep compressed bytes for the selection and at most one other preview.
  // Visiting the dialer should never download the entire collection.
  const music = new Map<Ringtone, { bytes: Promise<ArrayBuffer>; controller: AbortController }>()
  // KEEP: removing just the cache entry left nine transfers running on
  // a quick audition. Cancel abandoned requests too (sounds.spec.ts).
  function releaseMusic(keep?: Ringtone) {
    for (const [tone, request] of music) {
      if (tone === keep) continue
      if (
        !stopped &&
        tone === selected.value &&
        (line.value !== 'offline' || current?.source) &&
        settings.ring &&
        settings.volume
      )
        continue
      request.controller.abort()
      music.delete(tone)
      if (cached?.tone === tone) cached = undefined
    }
  }
  const refreshMusic = new Set<Ringtone>()
  function loadMusic(tone: Ringtone) {
    const existing = music.get(tone)
    if (existing) return existing.bytes
    releaseMusic(tone)
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 12000)
    const pending = fetch(new URL(tone.file, document.baseURI), {
      credentials: 'omit',
      cache: refreshMusic.has(tone) ? 'reload' : 'force-cache',
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw Error('Ringtone unavailable')
        return response.arrayBuffer()
      })
      .finally(() => window.clearTimeout(timeout))
    music.set(tone, { bytes: pending, controller })
    void pending.catch(() => {
      if (music.get(tone)?.bytes === pending) music.delete(tone)
    })
    return pending
  }
  watch([line, selected, () => settings.ring, () => settings.volume], () => {
    if (supported && line.value === 'ready' && settings.ring && settings.volume)
      void loadMusic(selected.value)
  })
  async function decodeMusic(tone: Ringtone) {
    const request = loadMusic(tone)
    const bytes = await request
    if (stopped || music.get(tone)?.bytes !== request) throw Error('Superseded preview')
    const audio = new OfflineAudioContext(2, 1, 32000)
    let data: AudioBuffer
    try {
      if (bytes.byteLength !== tone.bytes) throw Error('Incomplete ringtone')
      data = await audio.decodeAudioData(bytes.slice(0))
      if (data.numberOfChannels !== 2 || Math.abs(data.duration - tone.duration) > 0.15)
        throw Error('Unexpected ringtone')
      if (music.get(tone)?.bytes === request) refreshMusic.delete(tone)
    } catch (error) {
      // KEEP: evict bad bytes too. A successful response with damaged audio
      // previously replayed the short arrangement forever (sounds.spec.ts).
      if (music.get(tone)?.bytes === request) {
        music.delete(tone)
        refreshMusic.add(tone)
      }
      throw error
    }
    // Some MP3 decoders leave a few nonzero samples in the silent margins.
    for (let channel = 0; channel < 2; channel++) {
      const samples = data.getChannelData(channel)
      for (let i = 0; i < 128; i++) {
        samples[i] *= i / 128
        samples[samples.length - 1 - i] *= i / 128
      }
    }
    return data
  }
  // KEEP: a slow line must still ring. Keep the full decode for the next play.
  // Previews give the requested recording more time (sounds.spec.ts).
  async function readyMusic(tone: Ringtone, recording: Promise<AudioBuffer>, item: Playback) {
    let timer = 0
    try {
      return await Promise.race([
        recording,
        new Promise<never>((_, reject) => {
          timer = window.setTimeout(reject, item.purpose === 'preview' ? 8000 : 650)
        }),
      ])
    } catch (error) {
      if (current !== item) throw error
      return renderSound(tone)
    } finally {
      clearTimeout(timer)
    }
  }
  function buffer(tone: Sound, item: Playback) {
    if (typeof tone === 'string') {
      let b = cues.get(tone)
      if (!b) {
        b = renderSound(tone)
        cues.set(tone, b)
        void b.catch(() => cues.delete(tone))
      }
      return b
    }
    if (cached?.tone !== tone) {
      const audio = decodeMusic(tone)
      cached = { tone, audio }
      void audio.catch(() => {
        if (cached?.audio === audio) cached = undefined
      })
    }
    return readyMusic(tone, cached.audio, item)
  }
  function park() {
    window.clearTimeout(idle)
    if (stopped || !ctx || current) return
    idle = window.setTimeout(() => {
      if (current || ctx?.state !== 'running' || suspension) return
      const task = ctx
        .suspend()
        .catch(() => {})
        .finally(() => {
          if (suspension === task) suspension = undefined
        })
      suspension = task
    }, 900)
  }
  // KEEP: a slow switch to headphones let a preview reach the default
  // speaker first. Wait for routing before connecting audio (sounds.spec.ts).
  let routed = Promise.resolve(true)
  function route() {
    const context = ctx as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | undefined
    const id = speaker.value
    if (!context) return
    if (!context.setSinkId) {
      routed = Promise.resolve(!id)
      return
    }
    routed = routed.then(async () => {
      if (context !== ctx || id !== speaker.value) return false
      try {
        await context.setSinkId!(id)
        return true
      } catch {
        return false
      }
    })
  }
  watch(
    speaker,
    () => {
      if (!ctx) return
      const ringing = current?.purpose === 'incoming' || current?.purpose === 'ringback'
      stop()
      route()
      if (ringing) ring()
    },
    { flush: 'sync' },
  )
  function unlock() {
    if (stopped || !supported) return
    try {
      if (!ctx || ctx.state === 'closed') {
        ctx = new AudioContext()
        if (speaker.value) route()
      }
      return ctx
    } catch {
      return
    }
  }
  // Safari can require activation in the input handler, before permission
  // checks or signaling return. Do not initialize a device on page load.
  // KEEP: an explicit tap must work even when userActivation is missing.
  // Skipping incoming gestures stranded Enable sound (sounds.spec.ts).
  function prime(event: Event) {
    if (!event.isTrusted || ctx || !settings.volume || (!settings.ring && !settings.effects)) return
    const audio = unlock()
    if (!audio) return
    if (audio.state === 'running') park()
    else
      void resume(audio)
        .then(() => {
          if (ctx === audio && !current) park()
        })
        .catch(() => {})
  }
  function stop() {
    const old = current
    if (old?.purpose === 'preview') releaseMusic()
    current = undefined
    previewing.value = ''
    blocked.value = false
    failure.value = ''
    if (old?.source && old.gain) {
      const t = old.source.context.currentTime
      old.gain.gain.cancelScheduledValues(t)
      old.gain.gain.setTargetAtTime(0, t, 0.003)
      old.source.stop(t + 0.02)
    }
    park()
  }
  const level = (item: Playback) => (settings.volume / 100) * item.weight
  async function play(tone: Sound, purpose: Purpose, weight = 1) {
    stop()
    if (stopped || !supported || !settings.volume) return
    if (purpose === 'incoming' && !ctx && !navigator.userActivation?.hasBeenActive) {
      blocked.value = true
      return
    }
    const audio = unlock()
    if (!audio) {
      blocked.value = true
      if (purpose === 'preview') failure.value = 'Audio is unavailable in this browser.'
      return
    }
    window.clearTimeout(idle)
    const item: Playback = { purpose, weight }
    current = item
    if (purpose === 'preview' && typeof tone !== 'string') previewing.value = tone.name
    let timeout = 0
    try {
      const [data, outputReady] = await Promise.race([
        Promise.all([buffer(tone, item), routed, resume(audio)]),
        new Promise<never>((_, reject) => {
          timeout = window.setTimeout(reject, purpose === 'preview' ? 9500 : 1800)
        }),
      ])
      if (current !== item) return
      if (!outputReady) {
        if (purpose === 'preview')
          failure.value = 'This output cannot play sounds. Choose System default in Audio devices.'
        blocked.value = true
        current = undefined
        previewing.value = ''
        park()
        return
      }
      if (audio.state !== 'running') throw Error()
      const source = audio.createBufferSource(),
        gain = audio.createGain()
      item.source = source
      item.gain = gain
      source.buffer = data
      source.loop = purpose === 'incoming' || purpose === 'ringback'
      gain.gain.value = level(item)
      source.connect(gain).connect(audio.destination)
      source.onended = () => {
        source.disconnect()
        gain.disconnect()
        if (current !== item) return
        current = undefined
        previewing.value = ''
        park()
      }
      source.start()
    } catch {
      if (current !== item) return
      activation = undefined
      current = undefined
      previewing.value = ''
      blocked.value = true
      if (purpose === 'preview') failure.value = 'Playback paused. Tap a ringtone to retry.'
      park()
    } finally {
      clearTimeout(timeout)
    }
  }
  function stopPreview() {
    if (current?.purpose === 'preview') stop()
    failure.value = ''
  }
  function preview(name: string) {
    if (line.value === 'incoming' || line.value === 'ringing') return
    const tone = tones.find((t) => t.name === name)
    if (!tone) return
    if (previewing.value === name) {
      stopPreview()
      return
    }
    if (!settings.volume) {
      failure.value = 'Raise the sound volume to preview.'
      return
    }
    if (blocked.value && speaker.value) route()
    void play(tone, 'preview')
  }
  function choose(name: string) {
    if (!tones.some((t) => t.name === name)) return
    settings.tone = name
    if (previewing.value !== name) preview(name)
  }
  function toggleRing() {
    if (!ringAction.value) return
    quiet.value = blocked.value ? false : !quiet.value
    if (quiet.value) stop()
    else {
      if (blocked.value && speaker.value) route()
      void play(selected.value, 'incoming')
    }
  }
  function cue(sound: Exclude<Cue, 'ringback'>) {
    if (
      !settings.effects ||
      !settings.volume ||
      document.hidden ||
      stopped ||
      !ctx ||
      quiet.value ||
      line.value === 'incoming' ||
      line.value === 'ringing'
    )
      return
    if (current && current.purpose !== 'cue') return
    if (sound === 'sent' || sound === 'receive') {
      const now = performance.now()
      if (now - lastChat < 480) return
      lastChat = now
    }
    void play(sound, 'cue', 0.5)
  }
  function ring() {
    if (line.value === 'incoming' && settings.ring && !quiet.value) void play(selected.value, 'incoming')
    else if (line.value === 'ringing' && settings.effects) void play('ringback', 'ringback', 0.68)
  }
  watch(
    line,
    (state, prior) => {
      if (state === 'incoming' || state === 'ringing' || prior === 'incoming' || prior === 'ringing') {
        stop()
        quiet.value = false
        ring()
      }
    },
    { flush: 'sync' },
  )
  watch(
    () => settings.volume,
    (value, old) => {
      if (!value) stop()
      else if (!old) {
        failure.value = ''
        ring()
      } else if (current?.gain)
        current.gain.gain.setTargetAtTime(level(current), current.gain.context.currentTime, 0.01)
    },
    { flush: 'sync' },
  )
  watch(
    () => settings.effects,
    (enabled) => {
      if (!enabled && (current?.purpose === 'cue' || current?.purpose === 'ringback')) stop()
    },
  )
  watch(
    () => settings.ring,
    (enabled) => {
      if (!enabled && (current?.purpose === 'incoming' || current?.purpose === 'preview')) stop()
    },
  )
  function dispose() {
    if (saveTimer) save()
    activation = suspension = undefined
    stopped = true
    stop()
    cached = undefined
    releaseMusic()
    refreshMusic.clear()
    cues.clear()
    routed = Promise.resolve(true)
    if (ctx) void ctx.close().catch(() => {})
    ctx = undefined
  }
  function show() {
    stopped = false
  }
  function visibility() {
    if (document.hidden) {
      if (current?.purpose === 'cue' || current?.purpose === 'preview') stop()
    } else if (
      current &&
      (current.purpose === 'incoming' || current.purpose === 'ringback') &&
      ctx?.state !== 'running'
    )
      ring()
  }
  onMounted(() => {
    window.addEventListener('pointerup', prime, true)
    window.addEventListener('click', prime, true)
    window.addEventListener('keydown', prime, true)
    window.addEventListener('pagehide', dispose)
    window.addEventListener('pageshow', show)
    document.addEventListener('visibilitychange', visibility)
  })
  onUnmounted(() => {
    window.removeEventListener('pointerup', prime, true)
    window.removeEventListener('click', prime, true)
    window.removeEventListener('keydown', prime, true)
    window.removeEventListener('pagehide', dispose)
    window.removeEventListener('pageshow', show)
    document.removeEventListener('visibilitychange', visibility)
    dispose()
  })
  return {
    supported,
    settings,
    previewing,
    preview,
    choose,
    stopPreview,
    ringAction,
    toggleRing,
    cue,
    failure,
  }
}
