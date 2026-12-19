import type { Effect } from './effects'
import { painter, width, height } from './aura'
import {
  paintAnimatedBackground,
  paintStudioBackground,
  STUDIO_DEFAULT_COLOR,
  type AnimatedId,
} from './backgrounds'
import { enhance, soften, type Adjustments } from './portraitPaint'

export type Sample = {
  id: number
  base: string
  large: boolean
  effect: Effect
  blur: number
  shade: number
  studioColor?: string
  animatedId?: AnimatedId
  settings: Adjustments
  /** Animation clock in ms for Aura / Animated backgrounds; still without it. */
  time?: number
  /** Optional shared cache key echoed back to deduplicate identical renders. */
  key?: string
}

async function image(base: string, file: string) {
  const response = await fetch(new URL(file, base))
  if (!response.ok) throw Error('Sample unavailable')
  return createImageBitmap(await response.blob())
}

// KEEP: the mask is the 256 × 144 result of putAlpha for this exact WebP.
// A fixed subject needs no camera or model download (portrait-sample.spec.ts).
function load(base: string) {
  return Promise.all([image(base, 'portrait-34f631a9.webp'), image(base, 'portrait-matte-2ca9fa97.png')])
}
let assets: ReturnType<typeof load> | undefined
const canvas = new OffscreenCanvas(640, 360)
const ctx = canvas.getContext('2d')!
const thumb = new OffscreenCanvas(256, 144)
const small = thumb.getContext('2d')!
const aura = new OffscreenCanvas(width, height)
let tone = -1
let paintAura: ((time: number) => void) | undefined

function render(job: Sample, photo: ImageBitmap, mask: ImageBitmap) {
  const { width: w, height: h } = canvas
  ctx.globalCompositeOperation = 'copy'
  ctx.drawImage(photo, 0, 0)
  const room = job.effect === 'Blur' ? soften(canvas, job.blur) : undefined
  enhance(ctx, job.settings)
  if (job.effect !== 'Original') {
    ctx.globalCompositeOperation = 'destination-in'
    ctx.drawImage(mask, 0, 0, w, h)
    ctx.globalCompositeOperation = 'destination-over'
    if (room) ctx.drawImage(room, 0, 0, w, h)
    if (job.effect === 'Studio') {
      paintStudioBackground(ctx, w, h, job.studioColor ?? STUDIO_DEFAULT_COLOR)
    } else if (job.effect === 'Animated' && job.animatedId) {
      paintAnimatedBackground(ctx, job.animatedId, w, h, job.time ?? 0)
    } else if (job.effect === 'Aura') {
      // The large sample moves like the real Aura: each request carries the clock.
      if (tone !== job.shade || !paintAura) {
        paintAura = painter(aura, job.shade)
        tone = job.shade
      }
      paintAura(job.time ?? 0)
      ctx.drawImage(aura, 0, 0, w, h)
    }
    // A selected personal photo or curated scene stays behind the transparent canvas in the UI.
  }
  if (job.large) return canvas.transferToImageBitmap()
  small.drawImage(canvas, 0, 0, thumb.width, thumb.height)
  return thumb.transferToImageBitmap()
}

self.onmessage = async ({ data }: MessageEvent<Sample>) => {
  const { id, key } = data
  try {
    const [photo, mask] = await (assets ??= load(data.base))
    const frame = render(data, photo, mask)
    self.postMessage({ id, key, frame }, { transfer: [frame] })
  } catch {
    self.postMessage({ id, key })
  }
}
