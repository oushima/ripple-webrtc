// The same low-resolution color field is used by the tile and the video worker.
// Only the soft shapes are enlarged. Grain is added at display resolution.
export const period = 24000
export function hue(slot: number) {
  return (151 + slot * 137.507764) % 360
}
const tau = 2 * Math.PI
export const width = 100,
  height = 72

function colorRamp(slot: number) {
  const table = new Uint8ClampedArray(256 * 4)
  const angle = hue(slot)
  for (let i = 0; i < 256; i++) {
    const t = i / 255
    const h = (angle + 16 * (1 - t)) / 30
    const light = 0.967 - 0.315 * t
    const strength = 0.78 * (1 - light)
    for (let c = 0; c < 3; c++) {
      const k = (h + 12 - 4 * c) % 12
      table[4 * i + c] = 255 * (light - strength * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
    }
    table[i * 4 + 3] = 255
  }
  return new Uint32Array(table.buffer)
}

export function field(slot: number) {
  const palette = colorRamp(slot)
  const phase = slot * 2.39996323
  const direction = slot % 2 === 0 ? 1 : -1
  const a = new Float32Array(width * height),
    b = new Float32Array(width * height)
  const drift = new Float32Array(width * height),
    base = new Float32Array(width * height)
  for (let y = 0, i = 0; y < height; y++)
    for (let x = 0; x < width; x++, i++) {
      const u = (x / width - 0.5) * 2.65,
        v = (y / height - 0.5) * 2
      const radius = u * u * 0.77 + v * v
      const angle = direction * 4.85 * Math.exp(-radius * 1.52) + phase * 0.37
      a[i] = Math.cos(angle) * u - Math.sin(angle) * v
      b[i] = Math.sin(angle) * u + Math.cos(angle) * v
      drift[i] = Math.sin(2.5 * u - 1.6 * v + phase)
      base[i] = 0.43 - 0.23 * v + 0.11 * Math.cos(3 * u + v + phase)
    }
  return (pixels: Uint32Array, ms: number) => {
    // KEEP: integral harmonics return both position and velocity to the same
    // point when the loop wraps. The seam test checks both sides.
    const t = ((ms % period) / period) * tau * direction + phase
    const rotation = 0.9 * Math.sin(t) + 0.36 * Math.cos(2 * t + phase)
    const cos = Math.cos(rotation),
      sin = Math.sin(rotation)
    const bend = 0.4 * Math.cos(t + phase) + 0.17 * Math.sin(3 * t)
    const ripple = 0.58 * Math.sin(2 * t + 0.45)
    for (let i = 0; i < pixels.length; i++) {
      const x = a[i] * cos - b[i] * sin,
        y = a[i] * sin + b[i] * cos
      const wave = Math.sin(4.6 * y + 1.6 * x + bend * 3 + drift[i] * ripple)
      const light = base[i] + 0.3 * wave + 0.105 * Math.cos(6 * x - 3 * y + 2 * bend)
      pixels[i] = palette[Math.max(0, Math.min(255, Math.round(light * 255)))]
    }
  }
}
export function painter(canvas: OffscreenCanvas, slot: number) {
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false })!
  const frame = ctx.createImageData(width, height)
  const pixels = new Uint32Array(frame.data.buffer)
  const paint = field(slot)
  return (time: number) => {
    paint(pixels, time)
    ctx.putImageData(frame, 0, 0)
  }
}
