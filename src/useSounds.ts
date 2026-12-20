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
type Purpose = 'incoming' | 'ringback' | 'preview' | 'check' | 'cue'
type Playback = {
  purpose: Purpose
  source?: AudioBufferSourceNode
  gain?: GainNode
  weight: number
  releaseOutput?: () => void
}

export function useSounds(line: Ref<string>, speaker: Ref<string>, inCall: () => boolean) {
  // KEEP: iOS can render Web Audio into a silent ambient session despite
  // a running clock (WebKit 237322). Borrow playback only for a ringtone.
  // The microphone and any existing explicit route take priority (sounds.spec.ts).
  let borrowed: { type: string } | undefined
  function restoreSession() {
    const session = borrowed
    borrowed = undefined
    try {
      if (session?.type === 'playback') session.type = 'auto'
    } catch {
      /* The browser may have revoked control of audio routing. */
    }
  }
  function selectSession() {
    if (inCall()) return
    try {
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
      if (!session || (session.type !== 'auto' && session.type !== 'ambient')) return
      session.type = 'playback'
      borrowed = session
    } catch {
      /* Keep the browser's default route when unsupported. */
    }
  }
  watch(
    inCall,
    (active) => {
      if (active) restoreSession()
    },
    { flush: 'sync' },
  )
  const settings = reactive(preferences())
  const selected = computed(() => tones.find((t) => t.name === settings.tone) ?? defaultTone)
  const supported = typeof AudioContext !== 'undefined' && typeof OfflineAudioContext !== 'undefined'
  const previewing = ref(''),
    ringingAudio = ref(false),
    previewBands = reactive({ bass: 0, mid: 0, high: 0, beat: 0 }),
    blocked = ref(false),
    quiet = ref(false),
    failure = ref('')
  const armed = ref(false)
  const checkFailed = ref(false)
  const needsTap = computed(() => supported && settings.ring && settings.volume > 0 && !armed.value)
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
  function resume(audio: AudioContext, gesture = false): Promise<void> {
    // KEEP: a pending idle suspend can finish after the next Play.
    // Wait for that transition before testing the context state (sounds.spec.ts).
    if (suspension)
      return suspension.then(() => {
        if (ctx === audio && (current || gesture)) return resume(audio, gesture)
      })
    if (audio.state === 'running') return Promise.resolve()
    // KEEP: Safari may leave a disallowed resume pending. A real tap must
    // issue its own request while activation is still valid (sounds.spec.ts).
    if (!activation || gesture) {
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
  const keepWarmOnIos = () =>
    /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  function park() {
    window.clearTimeout(idle)
    if (stopped || !ctx || current || keepWarmOnIos()) return
    idle = window.setTimeout(() => {
      if (current || ctx?.state !== 'running' || suspension || keepWarmOnIos()) return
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
      routed = Promise.resolve(!id || typeof HTMLMediaElement.prototype.setSinkId === 'function')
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
  // Safari can route media elements without exposing AudioContext.setSinkId.
  // Never send the ringtone to a different device while routing is pending.
  async function destination(audio: AudioContext, item: Playback): Promise<AudioNode | null> {
    const id = speaker.value
    if (!(await routed) || current !== item) return null
    if (!id || ('setSinkId' in audio && typeof audio.setSinkId === 'function')) return audio.destination
    const out = document.createElement('audio')
    const mix = audio.createMediaStreamDestination()
    item.releaseOutput = () => {
      out.pause()
      out.srcObject = null
      mix.stream.getTracks().forEach((t) => t.stop())
    }
    try {
      await out.setSinkId(id)
      if (current !== item) return null
      out.srcObject = mix.stream
      await out.play()
      return mix
    } catch {
      item.releaseOutput()
      return null
    }
  }
  watch(
    speaker,
    () => {
      if (!ctx) return
      // KEEP: a failed sink clears current. Retry by call state when
      // the listener picks a working output (sounds.spec.ts).
      const ringing = line.value === 'incoming' || line.value === 'ringing'
      stop()
      route()
      if (ringing && !quiet.value) ring()
    },
    { flush: 'sync' },
  )
  function unlock() {
    if (stopped || !supported) return
    try {
      if (!ctx || ctx.state === 'closed') {
        ctx = new AudioContext()
        ctx.onstatechange = stateChanged
        if (speaker.value) route()
      }
      return ctx
    } catch {
      return
    }
  }
  // Safari can require activation in the input handler, before permission
  // checks or signaling return. Do not initialize a device on page load.
  function stateChanged() {
    if (!ctx || stopped) return
    if (ctx.state === 'running') {
      armed.value = true
      // Safari can recover from an interruption without changing tabs.
      if (!document.hidden && !current && blocked.value && !quiet.value) ring()
      return
    }
    // Intentional idle suspension preserves the permission granted by a tap.
    if (ctx.state === 'suspended' && !current) return
    armed.value = false
    if (current?.source && (current.purpose === 'preview' || current.purpose === 'check')) stop()
    if (current?.source && (current.purpose === 'incoming' || current.purpose === 'ringback')) {
      stop()
      blocked.value = true
    }
  }
  function warmHardware(audio: AudioContext) {
    if (!keepWarmOnIos()) return
    try {
      const osc = audio.createOscillator()
      const zero = audio.createGain()
      zero.gain.value = 0
      osc.connect(zero).connect(audio.destination)
      osc.start()
      osc.stop(audio.currentTime + 0.001)
      osc.onended = () => {
        osc.disconnect()
        zero.disconnect()
      }
    } catch {
      /* Ignore synthetic AudioContext mocks without createOscillator. */
    }
  }
  function prime(event: Event) {
    if (!event.isTrusted || armed.value || !settings.volume || (!settings.ring && !settings.effects))
      return
    // Keep the tap target mounted until its own click handler runs.
    if (
      line.value === 'incoming' ||
      (event.target instanceof Element && event.target.closest('[data-check-ring]'))
    )
      return
    const audio = unlock()
    if (!audio) return
    warmHardware(audio)
    void resume(audio, true)
      .then(() => {
        if (ctx !== audio) return
        armed.value = audio.state === 'running'
        if (!current) park()
      })
      .catch(() => {})
  }
  let energyFrame = 0
  let analyser: AnalyserNode | undefined
  let energyData: Uint8Array<ArrayBuffer> | undefined
  function stopEnergy() {
    if (energyFrame) {
      cancelAnimationFrame(energyFrame)
      energyFrame = 0
    }
    try {
      analyser?.disconnect()
    } catch {
      /* Already disconnected. */
    }
    analyser = undefined
    ringingAudio.value = false
    previewBands.bass = 0
    previewBands.mid = 0
    previewBands.high = 0
    previewBands.beat = 0
  }
  function startEnergy(audio: AudioContext, gain: GainNode, item: Playback) {
    stopEnergy()
    if (typeof audio.createAnalyser !== 'function') return false
    try {
      const node = audio.createAnalyser()
      node.fftSize = 256
      node.smoothingTimeConstant = 0.42
      gain.connect(node)
      analyser = node
      energyData = new Uint8Array(new ArrayBuffer(node.frequencyBinCount))
      let baseline = 0
      const bandAvg = (from: number, to: number) => {
        if (!energyData) return 0
        const end = Math.min(to, energyData.length)
        if (end <= from) return 0
        let sum = 0
        for (let i = from; i < end; i++) sum += energyData[i]
        return Math.min(1, Math.pow(sum / ((end - from) * 165), 1.15))
      }
      const sample = () => {
        if (current !== item || analyser !== node || !energyData) {
          stopEnergy()
          return
        }
        node.getByteFrequencyData(energyData)
        const bass = bandAvg(1, 6)
        const mid = bandAvg(6, 22)
        const high = bandAvg(22, 52)
        const energy = bass * 0.45 + mid * 0.4 + high * 0.15
        const jump = Math.max(0, energy - baseline)
        baseline = baseline * 0.88 + energy * 0.12
        const punch = Math.min(1, jump * 4.2 + Math.max(0, energy - 0.35) * 0.65)
        previewBands.bass =
          bass > previewBands.bass ? previewBands.bass * 0.3 + bass * 0.7 : previewBands.bass * 0.84
        previewBands.mid =
          mid > previewBands.mid ? previewBands.mid * 0.3 + mid * 0.7 : previewBands.mid * 0.84
        previewBands.high =
          high > previewBands.high ? previewBands.high * 0.3 + high * 0.7 : previewBands.high * 0.82
        previewBands.beat = Math.max(punch, previewBands.beat * 0.83)
        energyFrame = requestAnimationFrame(sample)
      }
      energyFrame = requestAnimationFrame(sample)
      return true
    } catch {
      stopEnergy()
      return false
    }
  }
  function stop() {
    stopEnergy()
    restoreSession()
    const old = current
    old?.releaseOutput?.()
    if (old?.purpose === 'preview') releaseMusic()
    current = undefined
    previewing.value = ''
    blocked.value = false
    failure.value = ''
    checkFailed.value = false
    if (old?.source && old.gain) {
      const t = old.source.context.currentTime
      old.gain.gain.cancelScheduledValues(t)
      old.gain.gain.setTargetAtTime(0, t, 0.003)
      old.source.stop(t + 0.02)
    }
    park()
  }
  const level = (item: Playback) => (settings.volume / 100) * item.weight
  async function play(tone: Sound, purpose: Purpose, weight = 1, gesture = false) {
    stop()
    if (stopped || !supported || !settings.volume) return
    // KEEP: no activation history does not prove autoplay is blocked.
    // Try the real output and keep Answer available while it starts.
    const audio = unlock()
    if (!audio) {
      blocked.value = true
      armed.value = false
      if (purpose === 'check') checkFailed.value = true
      if (purpose === 'preview') failure.value = 'Audio is unavailable in this browser.'
      return
    }
    window.clearTimeout(idle)
    if (purpose === 'incoming' && !armed.value && audio.state !== 'running') blocked.value = true
    const item: Playback = { purpose, weight }
    current = item
    if (purpose === 'preview' && typeof tone !== 'string') previewing.value = tone.name
    let timeout = 0
    try {
      selectSession()
      const [data, outputReady] = await Promise.race([
        Promise.all([buffer(tone, item), destination(audio, item), resume(audio, gesture)]),
        new Promise<never>((_, reject) => {
          timeout = window.setTimeout(reject, purpose === 'preview' ? 9500 : 1800)
        }),
      ])
      if (current !== item) return
      if (!outputReady) {
        restoreSession()
        if (purpose === 'check') checkFailed.value = true
        if (purpose === 'preview')
          failure.value = 'This output cannot play sounds. Choose System default in Audio devices.'
        blocked.value = true
        armed.value = false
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
      source.connect(gain).connect(outputReady)
      if (purpose === 'preview' || purpose === 'incoming' || purpose === 'ringback') {
        if (startEnergy(audio, gain, item) && (purpose === 'incoming' || purpose === 'ringback'))
          ringingAudio.value = true
      }
      source.onended = () => {
        source.disconnect()
        gain.disconnect()
        item.releaseOutput?.()
        if (current !== item) return
        stopEnergy()
        restoreSession()
        current = undefined
        previewing.value = ''
        park()
      }
      selectSession()
      if (gesture) warmHardware(audio)
      source.start()
      armed.value = true
      blocked.value = false
      if (purpose === 'check') {
        const end = audio.currentTime + 2
        gain.gain.setTargetAtTime(0, end - 0.16, 0.03)
        source.stop(end)
      }
    } catch {
      if (current !== item) return
      item.releaseOutput?.()
      restoreSession()
      activation = undefined
      armed.value = false
      current = undefined
      previewing.value = ''
      blocked.value = true
      if (purpose === 'check') checkFailed.value = true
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
    void play(tone, 'preview', 1, true)
  }
  function choose(name: string) {
    if (!tones.some((t) => t.name === name)) return
    settings.tone = name
    if (previewing.value !== name) preview(name)
  }
  function checkRing() {
    if (line.value !== 'ready' || !settings.ring || !settings.volume) return
    if (blocked.value && speaker.value) route()
    void play(selected.value, 'check', 1, true)
  }
  function toggleRing() {
    if (!ringAction.value) return
    quiet.value = blocked.value ? false : !quiet.value
    if (quiet.value) stop()
    else {
      if (blocked.value && speaker.value) route()
      void play(selected.value, 'incoming', 1, true)
    }
  }
  function cue(sound: Exclude<Cue, 'ringback'>) {
    if (
      !settings.effects ||
      !settings.volume ||
      document.hidden ||
      stopped ||
      quiet.value ||
      line.value === 'incoming' ||
      line.value === 'ringing'
    )
      return
    if (
      !ctx &&
      (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation
        ?.hasBeenActive === false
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
      if (
        !enabled &&
        (current?.purpose === 'incoming' ||
          current?.purpose === 'preview' ||
          current?.purpose === 'check')
      )
        stop()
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
    armed.value = false
    if (ctx) {
      ctx.onstatechange = null
      void ctx.close().catch(() => {})
    }
    ctx = undefined
  }
  function show() {
    stopped = false
    visibility()
  }
  function visibility() {
    if (document.hidden) {
      if (current?.purpose === 'cue' || current?.purpose === 'preview' || current?.purpose === 'check')
        stop()
      return
    }
    // KEEP: a rejected or interrupted start clears current. Recover by
    // call state, exactly once, never after Silence or Decline (sounds.spec.ts).
    if (stopped || quiet.value || !settings.volume) return
    if (current && (!current.source || ctx?.state === 'running')) return
    if (blocked.value || current) ring()
  }
  onMounted(() => {
    window.addEventListener('touchend', prime, true)
    window.addEventListener('pointerup', prime, true)
    window.addEventListener('click', prime, true)
    window.addEventListener('keydown', prime, true)
    window.addEventListener('pagehide', dispose)
    window.addEventListener('pageshow', show)
    document.addEventListener('visibilitychange', visibility)
  })
  onUnmounted(() => {
    window.removeEventListener('touchend', prime, true)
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
    ringingAudio,
    previewBands,
    preview,
    choose,
    stopPreview,
    ringAction,
    toggleRing,
    needsTap,
    checkFailed,
    checkRing,
    test: () => void play(selected.value, 'check', 1, true),
    cue,
    failure,
  }
}
