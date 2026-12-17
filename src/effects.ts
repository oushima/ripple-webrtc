export type Effect = 'Original' | 'Blur' | 'Aura' | 'Photo'
export const supported =
  typeof OffscreenCanvas !== 'undefined' &&
  typeof createImageBitmap === 'function' &&
  'captureStream' in HTMLCanvasElement.prototype
export function processVideo(
  source: MediaStreamTrack,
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
  function next() {
    if (stopped || !playing || configured !== revision || queued) return
    queued = true
    // KEEP: one frame in flight, scheduled only after the previous composite.
    // The effects browser test checks lazy loading and release after camera off.
    const frame = async () => {
      try {
        started = performance.now()
        const bitmap =
          typeof VideoFrame === 'function'
            ? new VideoFrame(input, { timestamp: Math.round(started * 1000) })
            : await createImageBitmap(input)
        if (stopped || configured !== revision) {
          bitmap.close()
          queued = false
          return
        }
        worker.postMessage({ frame: bitmap, revision }, [bitmap])
      } catch {
        if (!stopped) failed('Camera frames are unavailable.')
      }
    }
    // KEEP: in a four-second synthetic run, scheduling from compute time
    // raised image replacement throughput from 40 to 81 frames. Leave at
    // least the previous compute time idle on slower devices.
    const elapsed = started ? performance.now() - started : 0
    const rest = Math.max(0, Math.min(elapsed, 180), 34 - elapsed)
    timer = window.setTimeout(
      () => {
        if ('requestVideoFrameCallback' in input) request = input.requestVideoFrameCallback(frame)
        else void frame()
      },
      document.hidden ? 250 : rest,
    )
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
        stream = canvas.captureStream(24)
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
    async set(effect: Effect, blur: number, file?: File) {
      const id = ++revision
      try {
        let background: ImageBitmap | undefined
        if (effect === 'Photo' && file)
          background = await createImageBitmap(file, { resizeWidth: 1280, resizeQuality: 'medium' })
        if (stopped || revision !== id) {
          background?.close()
          return
        }
        worker.postMessage(
          {
            background,
            blur,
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
      clearTimeout(timer)
      if (request) input.cancelVideoFrameCallback(request)
      input.pause()
      input.srcObject = null
      worker.terminate()
      stream?.getTracks().forEach((t) => t.stop())
    },
  }
}
