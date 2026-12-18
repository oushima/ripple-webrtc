// Each worker reuses its own buffers for the lifetime of the panel or camera.
export type Adjustments = { Polish: number; Lighting: number; Warmth: number }

const softened = new OffscreenCanvas(2, 2)
const smooth = softened.getContext('2d')!
export function enhance(ctx: OffscreenCanvasRenderingContext2D, options: Adjustments) {
  const { canvas } = ctx
  const { width: w, height: h } = canvas
  const { Polish, Lighting, Warmth } = options
  if (!(Polish || Lighting || Warmth)) return
  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  if (Polish) {
    const sw = Math.ceil(w / 4),
      sh = Math.ceil(h / 4)
    if (softened.width !== sw || softened.height !== sh) {
      softened.width = sw
      softened.height = sh
    }
    smooth.drawImage(canvas, 0, 0, sw, sh)
    ctx.globalAlpha = (0.46 * Polish) / 100
    ctx.drawImage(softened, 0, 0, w, h)
  }
  if (Lighting) {
    ctx.globalCompositeOperation = 'screen'
    ctx.globalAlpha = (Lighting / 100) * 0.36
    ctx.fillStyle = '#efeef9'
    ctx.fillRect(0, 0, w, h)
  }
  if (Warmth) {
    ctx.globalCompositeOperation = 'soft-light'
    ctx.globalAlpha = (Warmth / 100) * 0.55
    ctx.fillStyle = '#ffac62'
    ctx.fillRect(0, 0, w, h)
  }
  ctx.restore()
}

// Power-of-two reductions keep the sampling grid stationary as the slider
// moves. All levels together contain about a third of the original pixels.
const levels: OffscreenCanvasRenderingContext2D[] = []
export function soften(source: OffscreenCanvas, radius: number) {
  const strength = Math.max(4, Math.min(28, radius)) * 1.3
  const depth = Math.floor(Math.log2(strength))
  const scale = strength / 2 ** depth
  let prev = source
  for (let i = 0; i <= depth; i++) {
    const w = Math.ceil(prev.width / 2),
      h = Math.ceil(prev.height / 2)
    const level = (levels[i] ??= new OffscreenCanvas(w, h).getContext('2d', { alpha: false })!)
    if (level.canvas.width !== w || level.canvas.height !== h) {
      level.canvas.width = w
      level.canvas.height = h
    }
    level.drawImage(prev, 0, 0, w, h)
    prev = level.canvas
  }
  const fine = levels[depth - 1]
  // Blend in variance space. Doubling a filter width quadruples its variance.
  fine.globalAlpha = (scale * scale - 1) / 3
  fine.drawImage(prev, 0, 0, fine.canvas.width, fine.canvas.height)
  fine.globalAlpha = 1
  const up = levels[depth - 2]
  up.drawImage(fine.canvas, 0, 0, up.canvas.width, up.canvas.height)
  return up.canvas
}
