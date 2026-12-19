import type { Adjustments } from './portraitPaint'

export interface SharedCameraFrame {
  /** Shared 256x144 raw camera frame (captured ONCE per tick for all blocks). */
  raw: HTMLCanvasElement
  /** Shared 64x36 softened frame (downscaled ONCE per tick, reused for Polish). */
  soft: HTMLCanvasElement
  /** Shared 24x14 heavily blurred background frame (computed ONCE per tick for Blur). */
  blurred: HTMLCanvasElement
  /** Shared 256x144 sharp center-portrait cutout over blurred backdrop for live Blur preview. */
  portraitBlur: HTMLCanvasElement
}

type Listener = (frame: SharedCameraFrame) => void

const W = 256
const H = 144

interface StreamSampler {
  stream: MediaStream
  video: HTMLVideoElement
  raw: HTMLCanvasElement
  rawCtx: CanvasRenderingContext2D | null
  soft: HTMLCanvasElement
  softCtx: CanvasRenderingContext2D | null
  blurred: HTMLCanvasElement
  blurCtx: CanvasRenderingContext2D | null
  portraitBlur: HTMLCanvasElement
  portraitBlurCtx: CanvasRenderingContext2D | null
  sharpSubject: HTMLCanvasElement
  sharpSubjectCtx: CanvasRenderingContext2D | null
  listeners: Set<Listener>
  timer: number
  ready: boolean
}

const samplers = new Map<MediaStream, StreamSampler>()
let portraitMask: HTMLCanvasElement | undefined

function ensurePortraitMask() {
  if (portraitMask) return portraitMask
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  if (ctx) {
    // Smooth oval head-and-shoulders focus mask so the user's face stays sharp
    // while the surrounding room blurs in the unsegmented live Blur thumbnail.
    ctx.save()
    ctx.translate(W * 0.5, H * 0.58)
    ctx.scale(W * 0.3, H * 0.52)
    const grad = ctx.createRadialGradient(0, 0, 0.54, 0, 0, 1)
    grad.addColorStop(0, 'rgba(0,0,0,1)')
    grad.addColorStop(0.76, 'rgba(0,0,0,0.92)')
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = grad
    ctx.fillRect(-1.5, -1.5, 3, 3)
    ctx.restore()
  }
  portraitMask = c
  return c
}

function makeCanvas(w: number, h: number, alpha = false) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return { canvas: c, ctx: c.getContext('2d', { alpha }) }
}

function captureOnce(s: StreamSampler) {
  if (!s.rawCtx || !s.softCtx || !s.blurCtx || !s.portraitBlurCtx || !s.sharpSubjectCtx) return
  if (document.hidden || s.video.readyState < 2 || !s.video.videoWidth || !s.video.videoHeight) return

  // Cover-crop camera frame cleanly into 16:9 256x144 ONCE for all thumbnails.
  const vw = s.video.videoWidth
  const vh = s.video.videoHeight
  const targetRatio = W / H
  const sourceRatio = vw / vh
  let sx = 0
  let sy = 0
  let sw = vw
  let sh = vh
  if (sourceRatio > targetRatio) {
    sw = vh * targetRatio
    sx = (vw - sw) / 2
  } else {
    sh = vw / targetRatio
    sy = (vh - sh) / 2
  }

  s.rawCtx.drawImage(s.video, sx, sy, sw, sh, 0, 0, W, H)
  // Compute shared softened & blurred pyramid levels ONCE per tick.
  s.softCtx.drawImage(s.raw, 0, 0, s.soft.width, s.soft.height)
  s.blurCtx.drawImage(s.soft, 0, 0, s.blurred.width, s.blurred.height)

  // Composite sharp subject over blurred room so live Blur previews never blur the user's face.
  s.sharpSubjectCtx.globalCompositeOperation = 'source-over'
  s.sharpSubjectCtx.clearRect(0, 0, W, H)
  s.sharpSubjectCtx.drawImage(s.raw, 0, 0, W, H)
  s.sharpSubjectCtx.globalCompositeOperation = 'destination-in'
  s.sharpSubjectCtx.drawImage(ensurePortraitMask(), 0, 0, W, H)
  s.sharpSubjectCtx.globalCompositeOperation = 'source-over'

  s.portraitBlurCtx.imageSmoothingEnabled = true
  s.portraitBlurCtx.imageSmoothingQuality = 'high'
  s.portraitBlurCtx.drawImage(s.blurred, 0, 0, W, H)
  s.portraitBlurCtx.drawImage(s.sharpSubject, 0, 0, W, H)

  s.ready = true
  const frame: SharedCameraFrame = {
    raw: s.raw,
    soft: s.soft,
    blurred: s.blurred,
    portraitBlur: s.portraitBlur,
  }
  for (const fn of s.listeners) fn(frame)
}

function schedule(s: StreamSampler) {
  clearTimeout(s.timer)
  if (!s.listeners.size) return
  captureOnce(s)
  s.timer = window.setTimeout(() => schedule(s), 120)
}

function getSampler(stream: MediaStream): StreamSampler {
  const existing = samplers.get(stream)
  if (existing) return existing

  const raw = makeCanvas(W, H, false)
  const soft = makeCanvas(64, 36, false)
  const blurred = makeCanvas(24, 14, false)
  const portraitBlur = makeCanvas(W, H, false)
  const sharpSubject = makeCanvas(W, H, true)

  const el = document.createElement('video')
  el.muted = true
  el.defaultMuted = true
  el.autoplay = true
  el.playsInline = true
  el.srcObject = stream

  const sampler: StreamSampler = {
    stream,
    video: el,
    raw: raw.canvas,
    rawCtx: raw.ctx,
    soft: soft.canvas,
    softCtx: soft.ctx,
    blurred: blurred.canvas,
    blurCtx: blurred.ctx,
    portraitBlur: portraitBlur.canvas,
    portraitBlurCtx: portraitBlur.ctx,
    sharpSubject: sharpSubject.canvas,
    sharpSubjectCtx: sharpSubject.ctx,
    listeners: new Set(),
    timer: 0,
    ready: false,
  }
  samplers.set(stream, sampler)
  el.addEventListener('loadeddata', () => captureOnce(sampler), { once: true })
  void el.play().catch(() => {})
  return sampler
}

function releaseSampler(sampler: StreamSampler) {
  clearTimeout(sampler.timer)
  sampler.timer = 0
  sampler.ready = false
  sampler.video.pause()
  sampler.video.srcObject = null
  samplers.delete(sampler.stream)
}

export function subscribeCameraFrames(stream: MediaStream, listener: Listener): () => void {
  const sampler = getSampler(stream)
  const wasEmpty = sampler.listeners.size === 0
  sampler.listeners.add(listener)
  if (sampler.ready) {
    listener({
      raw: sampler.raw,
      soft: sampler.soft,
      blurred: sampler.blurred,
      portraitBlur: sampler.portraitBlur,
    })
  }
  if (wasEmpty) schedule(sampler)
  return () => {
    sampler.listeners.delete(listener)
    if (!sampler.listeners.size) releaseSampler(sampler)
  }
}

/** Fast per-block blit using the ALREADY-computed shared raw/soft/portraitBlur canvases. */
export function blitThumbnail(
  ctx: CanvasRenderingContext2D,
  frame: SharedCameraFrame,
  options: { blur?: boolean; settings?: Adjustments; mirror?: boolean },
) {
  const { width: w, height: h } = ctx.canvas
  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = 1
  if (options.mirror) {
    ctx.translate(w, 0)
    ctx.scale(-1, 1)
  }
  if (options.blur) {
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(frame.portraitBlur, 0, 0, w, h)
  } else {
    ctx.drawImage(frame.raw, 0, 0, w, h)
  }
  const s = options.settings
  if (s) {
    if (s.Polish) {
      ctx.globalAlpha = (0.46 * s.Polish) / 100
      ctx.drawImage(frame.soft, 0, 0, w, h)
    }
    if (s.Lighting) {
      ctx.globalCompositeOperation = 'screen'
      ctx.globalAlpha = (s.Lighting / 100) * 0.36
      ctx.fillStyle = '#efeef9'
      ctx.fillRect(0, 0, w, h)
    }
    if (s.Warmth) {
      ctx.globalCompositeOperation = 'soft-light'
      ctx.globalAlpha = (s.Warmth / 100) * 0.55
      ctx.fillStyle = '#ffac62'
      ctx.fillRect(0, 0, w, h)
    }
  }
  ctx.restore()
}
