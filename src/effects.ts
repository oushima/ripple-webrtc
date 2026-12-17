export type Effect = 'Original' | 'Blur' | 'Aura' | 'Photo'
export const supported =
  typeof OffscreenCanvas !== 'undefined' &&
  typeof createImageBitmap === 'function' &&
  'captureStream' in HTMLCanvasElement.prototype
export function processVideo(
  source: MediaStreamTrack,
  strength: () => number,
  fps: () => number,
  ready: (track: MediaStreamTrack) => void,
  failed: (message: string) => void,
) {
  const worker = new Worker(new URL('./portrait.worker.ts', import.meta.url), { type: 'module' })
  const input = document.createElement('video')
  input.muted = true
  input.playsInline = true
  input.srcObject = new MediaStream([source])
  const canvas = document.createElement('canvas')
  const bitmap = canvas.getContext('bitmaprenderer')
  const ctx = bitmap ? null : canvas.getContext('2d')
  if (ctx) ctx.globalCompositeOperation = 'copy'
  let stream: MediaStream | undefined
  let stopped = false,
    request = 0,
    timer = 0,
    revision = 0,
    started = 0,
    configured = 0,
    playing = false,
    queued = false
  const watchdog = window.setTimeout(() => failed('Background loading timed out.'), 25000)
  // Bound latency to one job. Pace the camera against an absolute deadline
  // and leave time for encoding when measured worker time goes up.
  let due = 0,
    work = 0
  let lastTime = -1
  function next() {
    if (stopped || !playing || configured !== revision || request || timer) return
    if (document.hidden || !input.requestVideoFrameCallback) {
      if (queued) return
      const delay = document.hidden ? 250 : Math.max(0, due - performance.now())
      timer = window.setTimeout(frame, delay)
    } else request = input.requestVideoFrameCallback(frame)
  }
  function unschedule() {
    if (request) input.cancelVideoFrameCallback(request)
    clearTimeout(timer)
    timer = request = 0
    due = 0
  }
  function visibility() {
    unschedule()
    next()
  }
  document.addEventListener('visibilitychange', visibility)
  async function frame() {
    timer = request = 0
    if (stopped || configured !== revision) return
    if (queued) {
      next()
      return
    }
    const now = performance.now()
    const interval = 1000 / fps()
    // KEEP: an interrupted camera submitted three stale frames in 820 ms
    // while hidden (blur.spec.ts). Timer fallbacks need a fresh frame too.
    if (
      source.muted ||
      input.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      ((document.hidden || !input.requestVideoFrameCallback) && input.currentTime === lastTime)
    ) {
      due = now + interval
      next()
      return
    }
    const period = Math.max(interval, work * 1.6)
    if (!document.hidden && now + interval / 3 < due) {
      next()
      return
    }
    due = Math.max(now - period / 2, Math.min(now + period / 2, due || now)) + period
    lastTime = input.currentTime
    started = now
    queued = true
    // KEEP: subscribe before dispatch. Waiting for the reply cut 60 fps to
    // 30 on Chromium (measure:blur --peer). Skip ticks while busy.
    next()
    const id = revision
    try {
      const bitmap =
        typeof VideoFrame === 'function'
          ? new VideoFrame(input, { timestamp: Math.round(started * 1000) })
          : await createImageBitmap(input)
      if (stopped || id !== revision) {
        bitmap.close()
        queued = false
        next()
        return
      }
      worker.postMessage({ frame: bitmap, revision: id, blur: strength() }, [bitmap])
    } catch {
      if (!stopped) failed('Camera frames are unavailable.')
    }
  }
  worker.onmessage = ({ data }) => {
    if (stopped) {
      data.frame?.close()
      return
    }
    if (data.error) {
      failed(data.error)
      return
    }
    if (data.ready) {
      void input.play().then(
        () => {
          playing = true
          next()
        },
        () => {
          if (!stopped) failed('Could not start the preview.')
        },
      )
      return
    }
    queued = false
    const cost = performance.now() - started
    if (stream) {
      const sample = Math.min(cost, 180)
      work = work === 0 ? sample : work * 0.8 + sample * 0.2
    }
    const frame: ImageBitmap = data.frame
    if (data.revision !== revision) {
      frame.close()
      next()
      return
    }
    try {
      if (canvas.width !== frame.width || canvas.height !== frame.height) {
        canvas.width = frame.width
        canvas.height = frame.height
      }
      if (bitmap) bitmap.transferFromImageBitmap(frame)
      else if (ctx) {
        ctx.globalCompositeOperation = 'copy'
        ctx.drawImage(frame, 0, 0)
        frame.close()
      } else {
        frame.close()
        failed('Preview unavailable')
        return
      }
      if (!stream) {
        // KEEP: only pace the input. A second 24 Hz clock dropped finished
        // frames in Firefox (15 vs 24 fps in measure:blur).
        stream = canvas.captureStream()
        const output = stream.getVideoTracks()[0]
        if (!output || output.readyState !== 'live') throw Error('No output track')
        output.onended = () => {
          if (!stopped) failed('Camera output stopped.')
        }
        ready(output)
        clearTimeout(watchdog)
      }
      next()
    } catch {
      frame.close()
      if (!stopped) failed('Could not present the filtered camera.')
    }
  }
  worker.onerror = (e) => {
    if (!stopped) failed(e.message)
  }
  const asset = (name: string) => new URL(name, document.baseURI).href
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const syncMotion = () => worker.postMessage({ reduced: motion.matches })
  motion.addEventListener('change', syncMotion)
  worker.postMessage({ model: asset('model.json') })
  return {
    adjust(settings: { Polish: number; Lighting: number; Warmth: number }) {
      worker.postMessage({ settings })
    },
    setShade(shade: number) {
      worker.postMessage({ shade })
    },
    async set(effect: Effect, file?: File) {
      const id = ++revision
      try {
        let background: ImageBitmap | undefined
        if (effect === 'Photo' && file) background = await createImageBitmap(file)
        if (stopped || revision !== id) {
          background?.close()
          return
        }
        worker.postMessage(
          {
            background,
            aura: effect === 'Aura',
            original: effect === 'Original',
            still: motion.matches,
          },
          background ? [background] : [],
        )
        configured = id
        next()
      } catch {
        if (!stopped && revision === id) failed('Could not open the background.')
      }
    },
    stop() {
      stopped = true
      motion.removeEventListener('change', syncMotion)
      clearTimeout(watchdog)
      unschedule()
      document.removeEventListener('visibilitychange', visibility)
      input.pause()
      input.srcObject = null
      worker.terminate()
      stream?.getTracks().forEach((t) => t.stop())
    },
  }
}
