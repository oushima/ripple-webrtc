import type { AnimatedId } from './backgrounds'
export const appleMobile =
  /iP(hone|ad|od)/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
export type Effect = 'Original' | 'Blur' | 'Aura' | 'Photo' | 'Studio' | 'Scene' | 'Animated'
export type EffectConfig = {
  file?: File
  sceneFile?: string
  studioColor?: string
  animatedId?: AnimatedId
}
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
  // Keep the iPhone canvas stream on a 2D surface, including when its
  // dimensions change. The input and output both follow the decoded frame.
  const bitmap = appleMobile ? null : canvas.getContext('bitmaprenderer')
  const sensor = appleMobile ? new OffscreenCanvas(1, 1).getContext('2d', { alpha: false }) : null
  const cropCanvas = new OffscreenCanvas(1, 1).getContext('2d', { alpha: false })
  let autoFrameEnabled = false
  let focusX = 0.5
  let focusY = 0.46
  let bgVideo: HTMLVideoElement | undefined
  let bgVideoUrl = ''
  let lastBgTick = 0
  function stopBgVideo() {
    if (bgVideo) {
      bgVideo.pause()
      bgVideo.src = ''
      bgVideo = undefined
    }
    if (bgVideoUrl) {
      URL.revokeObjectURL(bgVideoUrl)
      bgVideoUrl = ''
    }
  }
  function cameraFrame() {
    const width = input.videoWidth
    const height = input.videoHeight
    if (autoFrameEnabled && cropCanvas && width > 64 && height > 64) {
      // Smooth Center-Stage digital framing (gentle 1.24x crop with smooth lerp tracking).
      const targetW = Math.round(width / 1.24)
      const targetH = Math.round(height / 1.24)
      const sx = Math.max(0, Math.min(width - targetW, Math.round(width * focusX - targetW / 2)))
      const sy = Math.max(0, Math.min(height - targetH, Math.round(height * focusY - targetH / 2)))
      const scale = Math.min(1, 1280 / Math.max(targetW, targetH))
      const dw = Math.max(2, Math.round(targetW * scale))
      const dh = Math.max(2, Math.round(targetH * scale))
      if (cropCanvas.canvas.width !== dw || cropCanvas.canvas.height !== dh) {
        cropCanvas.canvas.width = dw
        cropCanvas.canvas.height = dh
      }
      cropCanvas.drawImage(input, sx, sy, targetW, targetH, 0, 0, dw, dh)
      // Gentle bias toward center-upper third where a speaker's head/shoulders sit.
      focusX += (0.5 - focusX) * 0.05
      focusY += (0.44 - focusY) * 0.05
      return cropCanvas.canvas.transferToImageBitmap()
    }
    if (sensor) {
      // KEEP: the sensor storage orientation can differ from presentation.
      // Use the video's upright pixels before segmentation (phone-video.spec.ts).
      const scale = Math.min(1, 640 / Math.max(width, height))
      const w = Math.round(width * scale),
        h = Math.round(height * scale)
      if (sensor.canvas.width !== w || sensor.canvas.height !== h) {
        sensor.canvas.width = w
        sensor.canvas.height = h
      }
      sensor.drawImage(input, 0, 0, w, h)
      return sensor.canvas.transferToImageBitmap()
    }
    return typeof VideoFrame === 'function'
      ? new VideoFrame(input, { timestamp: Math.round(started * 1000) })
      : createImageBitmap(input)
  }
  const ctx = bitmap ? null : canvas.getContext('2d')
  if (ctx) ctx.globalCompositeOperation = 'copy'
  let stream: MediaStream | undefined
  let stopped = false,
    request = 0,
    timer = 0,
    revision = 0,
    started = 0,
    configured = 0,
    workerReady = false,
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
  function startInput() {
    if (stopped || !workerReady || playing) return
    void input.play().then(
      () => {
        if (stopped) return
        playing = true
        next()
      },
      () => {
        if (!stopped && !document.hidden) failed('Could not start the preview.')
      },
    )
  }
  function visibility() {
    unschedule()
    if (!document.hidden) {
      if (!playing) startInput()
      else if (input.paused) void input.play().catch(() => {})
    }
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
      if (bgVideo && bgVideo.readyState >= 2 && now - lastBgTick >= 66) {
        lastBgTick = now
        const bgBmp = await createImageBitmap(bgVideo).catch(() => undefined)
        if (bgBmp && !stopped && id === revision) {
          worker.postMessage({ background: bgBmp }, [bgBmp])
        } else {
          bgBmp?.close()
        }
      }
      const frame = cameraFrame()
      const bitmap = frame instanceof Promise ? await frame : frame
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
      workerReady = true
      startInput()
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
    setStudioColor(studioColor: string) {
      worker.postMessage({ studioColor })
    },
    setAutoFrame(on: boolean) {
      autoFrameEnabled = on
    },
    async set(effect: Effect, config: EffectConfig = {}) {
      const id = ++revision
      stopBgVideo()
      try {
        let background: ImageBitmap | undefined
        if (effect === 'Photo' && config.file) {
          if (config.file.type.startsWith('video/')) {
            bgVideoUrl = URL.createObjectURL(config.file)
            const v = document.createElement('video')
            v.src = bgVideoUrl
            v.muted = true
            v.loop = true
            v.playsInline = true
            await new Promise<void>((resolve, reject) => {
              v.onloadeddata = () => resolve()
              v.onerror = () => reject(Error('Video background failed'))
            })
            void v.play().catch(() => {})
            bgVideo = v
            background = await createImageBitmap(v)
          } else {
            background = await createImageBitmap(config.file)
          }
        } else if (effect === 'Scene' && config.sceneFile) {
          const response = await fetch(asset(config.sceneFile))
          if (!response.ok) throw Error('Scene unavailable')
          background = await createImageBitmap(await response.blob())
        }
        if (stopped || revision !== id) {
          background?.close()
          return
        }
        worker.postMessage(
          {
            background,
            aura: effect === 'Aura',
            studio: effect === 'Studio',
            studioColor: config.studioColor,
            animatedId: effect === 'Animated' ? config.animatedId : undefined,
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
      stopBgVideo()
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
