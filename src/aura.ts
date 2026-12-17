// The same low-resolution color field is used by the tile and the video worker.
// Only the soft shapes are enlarged. Grain is added at display resolution.
export function hue(slot: number) {
  return (151 + slot * 137.507764) % 360
}
export const width = 100,
  height = 72

// KEEP: lower the camera backdrop's grain by the same proportion as grain.svg.
// Adjacent-pixel RMS fell from 13.23 to 7.00 over gray. See aura.spec.ts.
export function fillGrain(pixels: Uint8ClampedArray) {
  let seed = 6745
  for (let i = 0; i < pixels.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    pixels[i] = pixels[i + 1] = pixels[i + 2] = seed >>> 24
    pixels[i + 3] = 17
  }
}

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
  // KEEP: no modulo clock. The old 24-second orbit repeated exactly. Each
  // blob follows several independent waves and deforms its neighbours.
  const pools = Array.from({ length: 7 }, (_, i) => ({
    seed: phase + i * 2.39996323,
    speed: (0.295 + 0.151 * Math.sin(i * 1.72 + phase)) * (1 + 0.09 * Math.cos(phase)),
    x: 0,
    y: 0,
    weight: 0,
  }))
  const flow = new Float32Array(width * height)
  for (let i = 0; i < flow.length; i++) {
    const u = (i % width) / width,
      v = Math.floor(i / width) / height
    flow[i] = Math.sin(6 * u + 3 * v + phase) * 0.065 + Math.sin(8 * v - 4 * u + phase) * 0.04
  }
  return (pixels: Uint32Array, ms: number) => {
    const t = ms / 1000
    for (const pool of pools) {
      const a = t * pool.speed + pool.seed,
        b = a * Math.SQRT2 + pool.seed,
        c = t * 0.17 + pool.seed
      pool.x = 0.52 * Math.cos(a) + 0.29 * Math.sin(c + 0.8 * Math.sin(b))
      pool.y = 0.58 * Math.sin(b) + 0.18 * Math.cos(a * 1.73) + 0.09 * Math.sin(c)
      const radius = 0.225 + 0.065 * Math.cos(c * Math.sqrt(3)) + 0.024 * Math.sin(b)
      pool.weight = radius * radius
    }
    const turn = Math.sin(phase + t * 0.29),
      twist = Math.cos(phase + t * 0.37)
    for (let y = 0, i = 0; y < height; y++) {
      const row = (y / height - 0.5) * 1.3
      for (let x = 0; x < width; x++, i++) {
        const u = (x / width - 0.5) * 1.75 + flow[i] * turn
        const v = row + flow[i] * twist
        let strength = 0
        for (let j = 0; j < pools.length; j++) {
          const p = pools[j],
            dx = u - p.x,
            dy = v - p.y
          strength += p.weight / (0.022 + dx * dx + dy * dy)
        }
        // A broad creamy band follows each changing liquid boundary.
        const edge = strength - 0.95
        const light =
          0.44 - 0.11 * row + (0.6 * edge) / (0.95 + Math.abs(edge)) - 0.34 / (1 + edge * edge * 12)
        pixels[i] = palette[Math.max(0, Math.min(255, Math.round(light * 255)))]
      }
    }
  }
}
export function painter(canvas: OffscreenCanvas | HTMLCanvasElement, slot: number) {
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false }) as
    OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D
  const frame = ctx.createImageData(width, height)
  const pixels = new Uint32Array(frame.data.buffer)
  const paint = field(slot)
  return (time: number) => {
    paint(pixels, time)
    ctx.putImageData(frame, 0, 0)
  }
}
