// The same low-resolution color field is used by the tile and the video worker.
// Smooth multi-hue lava-lamp palettes adapt cleanly to light and dark themes with zero grain.
export function hue(slot: number) {
  return (151 + slot * 137.507764) % 360
}
export const width = 100,
  height = 72

export function fillGrain(pixels: Uint8ClampedArray) {
  pixels.fill(0)
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hueUnit = (((h % 360) + 360) % 360) / 30
  const a = s * Math.min(l, 1 - l)
  const channel = (n: number) => {
    const k = (n + hueUnit) % 12
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(Math.max(0, Math.min(255, v * 255)))
  }
  return [channel(0), channel(8), channel(4)]
}

function colorRamp(slot: number, dark: boolean) {
  const table = new Uint8ClampedArray(256 * 4)
  const angle = hue(slot)
  for (let i = 0; i < 256; i++) {
    const t = i / 255
    let r: number, g: number, b: number
    if (dark) {
      // Vibrant jewel-toned Google dark lava lamp: deep nocturnal teal-obsidian base
      // flowing through rich emerald-jade into glowing seafoam-mint crests (never gloomy, never glaring).
      const eased = t * t * (3 - 2 * t)
      const h = angle + 34 * (1 - eased) - 10 * eased
      const s = 0.48 + 0.34 * Math.sin(Math.pow(t, 0.85) * Math.PI * 0.88)
      const l = 0.095 + 0.375 * Math.pow(t, 1.15)
      ;[r, g, b] = hslToRgb(h, s, l)
    } else {
      // Fresh airy light lava lamp: soft mist-mint base flowing into clean seafoam & sage-jade pools.
      const eased = t * t * (3 - 2 * t)
      const h = angle + 24 * (1 - eased) - 8 * eased
      const s = 0.28 + 0.24 * Math.sin(Math.pow(t, 0.85) * Math.PI * 0.88)
      const l = 0.905 - 0.215 * Math.pow(t, 1.05)
      ;[r, g, b] = hslToRgb(h, s, l)
    }
    table[4 * i] = r
    table[4 * i + 1] = g
    table[4 * i + 2] = b
    table[4 * i + 3] = 255
  }
  return new Uint32Array(table.buffer)
}

export interface AuraBands {
  bass: number
  mid: number
  high: number
  beat: number
}

export function field(slot: number, dark = false) {
  const palette = colorRamp(slot, dark)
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
  let lastMs: number | undefined
  let beatClock = 0
  let smoothBass = 0
  let smoothMid = 0
  let smoothHigh = 0
  let smoothBeat = 0
  return (pixels: Uint32Array, ms: number, bands?: AuraBands) => {
    const targetBass = bands ? bands.bass : 0
    const targetMid = bands ? bands.mid : 0
    const targetHigh = bands ? bands.high : 0
    const targetBeat = bands ? bands.beat : 0
    const dt = lastMs !== undefined ? Math.min(0.1, Math.max(0, (ms - lastMs) / 1000)) : 0
    lastMs = ms
    if (dt > 0) {
      // Fast attack keeps beat hits crisp while an exponential release lets muting
      // or disabling the mic glide seamlessly into the ambient lava flow.
      const rise = 1 - Math.exp(-dt / 0.025)
      const fall = 1 - Math.exp(-dt / (bands ? 0.14 : 0.32))
      smoothBass += (targetBass - smoothBass) * (targetBass > smoothBass ? rise : fall)
      smoothMid += (targetMid - smoothMid) * (targetMid > smoothMid ? rise : fall)
      smoothHigh += (targetHigh - smoothHigh) * (targetHigh > smoothHigh ? rise : fall)
      smoothBeat += (targetBeat - smoothBeat) * (targetBeat > smoothBeat ? rise : fall)
      if (targetBass === 0 && smoothBass < 1e-4) smoothBass = 0
      if (targetMid === 0 && smoothMid < 1e-4) smoothMid = 0
      if (targetHigh === 0 && smoothHigh < 1e-4) smoothHigh = 0
      if (targetBeat === 0 && smoothBeat < 1e-4) smoothBeat = 0
      // Accumulate only extra audio-driven phase and never reset it, so disabling
      // the mic or muting continues directly from the current lava state.
      beatClock += dt * (smoothBass * 2.6 + smoothBeat * 4.2 + smoothMid * 1.5)
    } else if (bands) {
      smoothBass = targetBass
      smoothMid = targetMid
      smoothHigh = targetHigh
      smoothBeat = targetBeat
    }
    const t = ms / 1000 + beatClock
    const radiusBoost = 1 + smoothBass * 0.3 + smoothBeat * 0.24
    const orbitBoost = 1 + smoothMid * 0.14 + smoothBeat * 0.12
    const warp = 1 + smoothMid * 0.75 + smoothHigh * 0.55
    const glowBoost = smoothBeat * 0.16 + smoothBass * 0.07
    for (let idx = 0; idx < pools.length; idx++) {
      const pool = pools[idx]
      const a = t * pool.speed + pool.seed,
        b = a * Math.SQRT2 + pool.seed,
        c = t * 0.17 + pool.seed
      pool.x = (0.52 * Math.cos(a) + 0.29 * Math.sin(c + 0.8 * Math.sin(b))) * orbitBoost
      pool.y = (0.58 * Math.sin(b) + 0.18 * Math.cos(a * 1.73) + 0.09 * Math.sin(c)) * orbitBoost
      const pulse =
        idx % 2 === 0 ? radiusBoost : 1 + smoothMid * 0.24 + smoothHigh * 0.18 + smoothBeat * 0.18
      const radius = (0.225 + 0.065 * Math.cos(c * Math.sqrt(3)) + 0.024 * Math.sin(b)) * pulse
      pool.weight = radius * radius
    }
    const turn = Math.sin(phase + t * 0.29) * warp,
      twist = Math.cos(phase + t * 0.37) * warp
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
          0.44 -
          0.11 * row +
          (0.6 * edge) / (0.95 + Math.abs(edge)) -
          0.34 / (1 + edge * edge * 12) +
          glowBoost * Math.max(0, 0.35 + edge * 0.45)
        pixels[i] = palette[Math.max(0, Math.min(255, Math.round(light * 255)))]
      }
    }
  }
}
export function painter(canvas: OffscreenCanvas | HTMLCanvasElement, slot: number, dark = false) {
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false }) as
    OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D
  const frame = ctx.createImageData(width, height)
  const pixels = new Uint32Array(frame.data.buffer)
  const paint = field(slot, dark)
  return (time: number, bands?: AuraBands) => {
    paint(pixels, time, bands)
    ctx.putImageData(frame, 0, 0)
  }
}
