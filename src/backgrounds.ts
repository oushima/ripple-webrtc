export type SceneId = 'glass-office' | 'oak-study' | 'minimal-studio' | 'modern-cafe' | 'garden-loft'

export type AnimatedId = 'silk-wave' | 'sunbeams' | 'evening-bokeh' | 'calm-drift'

export interface ScenePreset {
  readonly id: SceneId
  readonly label: string
  readonly file: string
}

export interface AnimatedPreset {
  readonly id: AnimatedId
  readonly label: string
}

export interface StudioSwatch {
  readonly label: string
  readonly color: string
}

// Default matches the smooth sky-blue vertical studio wash.
export const STUDIO_DEFAULT_COLOR = '#5a89c4'

export const STUDIO_SWATCHES: readonly StudioSwatch[] = [
  { label: 'Sky', color: '#5a89c4' },
  { label: 'Sage', color: '#5b9a7d' },
  { label: 'Slate', color: '#6b7a90' },
  { label: 'Sand', color: '#c4a47c' },
  { label: 'Rose', color: '#c48394' },
  { label: 'Lavender', color: '#8b83c4' },
  { label: 'Graphite', color: '#242a34' },
]

export const SCENES: readonly ScenePreset[] = [
  { id: 'glass-office', label: 'Glass Office', file: 'bg-glass-office-6f4053db.webp' },
  { id: 'oak-study', label: 'Oak Study', file: 'bg-oak-study-db5e7adc.webp' },
  { id: 'minimal-studio', label: 'Minimal Studio', file: 'bg-minimal-studio-c16b7723.webp' },
  { id: 'modern-cafe', label: 'Modern Cafe', file: 'bg-modern-cafe-951a0105.webp' },
  { id: 'garden-loft', label: 'Garden Loft', file: 'bg-garden-loft-f02c4cec.webp' },
]

export const ANIMATED_BACKGROUNDS: readonly AnimatedPreset[] = [
  { id: 'silk-wave', label: 'Silk Wave' },
  { id: 'sunbeams', label: 'Sunlit Wall' },
  { id: 'evening-bokeh', label: 'Evening Bokeh' },
  { id: 'calm-drift', label: 'Sky Drift' },
]

export function sceneById(id: string): ScenePreset {
  return SCENES.find((s) => s.id === id) ?? SCENES[0]
}

export function animatedById(id: string): AnimatedPreset {
  return ANIMATED_BACKGROUNDS.find((a) => a.id === id) ?? ANIMATED_BACKGROUNDS[0]
}

function hexToHsl(hex: string): [number, number, number] {
  const clean = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1] ?? '5a89c4'
  const r = parseInt(clean.slice(0, 2), 16) / 255
  const g = parseInt(clean.slice(2, 4), 16) / 255
  const b = parseInt(clean.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  let h = 0
  let s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
    else if (max === g) h = ((b - r) / d + 2) / 6
    else h = ((r - g) / d + 4) / 6
  }
  return [h * 360, s * 100, l * 100]
}

function hsl(h: number, s: number, l: number, a = 1) {
  const H = ((h % 360) + 360) % 360
  const S = Math.max(0, Math.min(100, s))
  const L = Math.max(0, Math.min(100, l))
  return a >= 1
    ? `hsl(${H.toFixed(1)} ${S.toFixed(1)}% ${L.toFixed(1)}%)`
    : `hsl(${H.toFixed(1)} ${S.toFixed(1)}% ${L.toFixed(1)}% / ${a})`
}

export function studioStops(color: string): readonly [number, string][] {
  const [h, s, l] = hexToHsl(color)
  // Dark studio cyclorama (e.g. Graphite / dark custom colors)
  if (l < 28) {
    const baseS = Math.min(s, 36)
    return [
      [0, hsl(h, baseS, Math.max(6, l * 0.55))],
      [0.24, hsl(h, baseS * 0.9, Math.max(12, l * 0.95))],
      [0.62, hsl(h, baseS * 0.8, Math.min(34, l + 9))],
      [1, hsl(h, baseS * 0.7, Math.min(44, l + 16))],
    ]
  }
  // Luminous airy studio cyclorama wash (matches the Sky reference image smoothly at any hue)
  const topS = Math.min(82, Math.max(s * 0.95, 14))
  const midS = Math.min(92, Math.max(s * 1.15, 16))
  const topL = Math.max(36, Math.min(58, l * 0.95))
  return [
    [0, hsl(h, topS, topL)],
    [0.18, hsl(h, midS, 81)],
    [0.52, hsl(h, midS * 0.96, 86.5)],
    [0.84, hsl(h, midS * 0.88, 92.5)],
    [1, hsl(h, midS * 0.75, 96.5)],
  ]
}

export function studioCssGradient(color: string): string {
  const stops = studioStops(color)
    .map(([pos, c]) => `${c} ${Math.round(pos * 100)}%`)
    .join(', ')
  return `linear-gradient(180deg, ${stops})`
}

export function paintStudioBackground(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  color: string,
) {
  const grad = ctx.createLinearGradient(0, 0, 0, height)
  for (const [stop, c] of studioStops(color)) grad.addColorStop(stop, c)
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, width, height)
}

function softOrb(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  inner: string,
  outer: string,
) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, inner)
  g.addColorStop(1, outer)
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

let animatedScratch: OffscreenCanvas | HTMLCanvasElement | undefined

function getAnimatedScratch(w: number, h: number) {
  const width = Math.max(1, Math.round(w))
  const height = Math.max(1, Math.round(h))
  if (!animatedScratch || animatedScratch.width !== width || animatedScratch.height !== height) {
    if (typeof OffscreenCanvas !== 'undefined') {
      animatedScratch = new OffscreenCanvas(width, height)
    } else if (typeof document !== 'undefined') {
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      animatedScratch = c
    } else {
      return undefined
    }
  }
  return animatedScratch
}

export function paintAnimatedBackground(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  id: AnimatedId,
  w: number,
  h: number,
  timeMs: number,
) {
  // KEEP: animated backgrounds switch globalCompositeOperation (e.g. 'screen')
  // internally to layer glows, ribbons, sunbeams, bokeh, and clouds. When called
  // under 'destination-over' behind a masked foreground subject (sample.worker.ts
  // and portrait.worker.ts), switching to 'screen' on the destination context
  // paints those layers ON TOP OF the person's face. Render to a scratch canvas
  // in 'source-over' first, then composite the finished background once.
  if (ctx.globalCompositeOperation !== 'source-over') {
    const scratch = getAnimatedScratch(w, h)
    const bgCtx = scratch?.getContext('2d') as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
    if (scratch && bgCtx) {
      bgCtx.globalCompositeOperation = 'source-over'
      paintAnimatedBackground(bgCtx, id, w, h, timeMs)
      ctx.drawImage(scratch, 0, 0, w, h)
      return
    }
  }

  const t = timeMs / 1000
  ctx.save()

  if (id === 'silk-wave') {
    const base = ctx.createLinearGradient(0, 0, w, h)
    base.addColorStop(0, '#071411')
    base.addColorStop(0.5, '#0b1c22')
    base.addColorStop(1, '#0c1220')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)

    const blobs: [number, number, number, string][] = [
      [
        0.24 + 0.14 * Math.sin(t * 0.32),
        0.34 + 0.14 * Math.cos(t * 0.27),
        0.56,
        'rgb(34 197 94 / 0.34)',
      ],
      [
        0.74 + 0.15 * Math.cos(t * 0.25),
        0.28 + 0.16 * Math.sin(t * 0.31),
        0.54,
        'rgb(20 184 166 / 0.3)',
      ],
      [
        0.52 + 0.18 * Math.sin(t * 0.21 + 1.4),
        0.76 + 0.12 * Math.cos(t * 0.29),
        0.62,
        'rgb(59 130 246 / 0.26)',
      ],
      [
        0.18 + 0.12 * Math.cos(t * 0.23 + 2.2),
        0.8 + 0.1 * Math.sin(t * 0.26),
        0.44,
        'rgb(16 185 129 / 0.22)',
      ],
    ]
    ctx.globalCompositeOperation = 'screen'
    for (const [bx, by, br, col] of blobs) {
      softOrb(ctx, bx * w, by * h, br * Math.max(w, h), col, 'rgb(0 0 0 / 0)')
    }

    // Subtle flowing silk horizon ribbons
    ctx.lineWidth = Math.max(2, h * 0.08)
    for (let i = 0; i < 3; i++) {
      const yBase = h * (0.36 + i * 0.18)
      const g = ctx.createLinearGradient(0, yBase - h * 0.1, w, yBase + h * 0.1)
      g.addColorStop(0, 'rgb(52 211 153 / 0)')
      g.addColorStop(0.5, i === 1 ? 'rgb(96 165 250 / 0.13)' : 'rgb(74 222 128 / 0.14)')
      g.addColorStop(1, 'rgb(45 212 191 / 0)')
      ctx.strokeStyle = g
      ctx.beginPath()
      for (let x = 0; x <= w; x += Math.max(12, w / 28)) {
        const u = x / w
        const y =
          yBase +
          Math.sin(u * Math.PI * 2.1 + t * (0.45 + i * 0.12) + i * 1.5) * h * 0.09 +
          Math.cos(u * Math.PI * 1.3 - t * 0.3 + i) * h * 0.04
        if (x === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
  } else if (id === 'sunbeams') {
    // Warm sunlit architectural plaster wall with soft feathered window light & swaying leaf shadow
    const wall = ctx.createLinearGradient(0, 0, w, h)
    wall.addColorStop(0, '#efe7dc')
    wall.addColorStop(0.55, '#e2d7c8')
    wall.addColorStop(1, '#cfc2b2')
    ctx.fillStyle = wall
    ctx.fillRect(0, 0, w, h)

    // Soft feathered sunlight washes drifting gently across the plaster wall
    ctx.save()
    ctx.globalCompositeOperation = 'screen'
    for (let i = 0; i < 3; i++) {
      const drift = Math.sin(t * 0.28 + i * 1.4) * w * 0.04
      const cx = w * (0.22 + i * 0.28) + drift
      const cy = h * (0.26 + (i % 2) * 0.24)
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(-0.42)
      ctx.scale(0.42, 1.35)
      softOrb(ctx, 0, 0, w * 0.34, 'rgb(255 247 228 / 0.42)', 'rgb(255 247 228 / 0)')
      ctx.restore()
    }
    ctx.restore()

    // Gentle soft foliage shadow sway in the upper-right corner
    const swayX = Math.sin(t * 0.42) * w * 0.025
    const swayY = Math.cos(t * 0.35) * h * 0.02
    softOrb(
      ctx,
      w * 0.84 + swayX,
      h * 0.24 + swayY,
      w * 0.34,
      'rgb(112 96 80 / 0.16)',
      'rgb(112 96 80 / 0)',
    )
    softOrb(
      ctx,
      w * 0.68 - swayX * 0.8,
      h * 0.14 + swayY * 1.1,
      w * 0.26,
      'rgb(112 96 80 / 0.11)',
      'rgb(112 96 80 / 0)',
    )
    softOrb(
      ctx,
      w * 0.18 + swayX * 0.5,
      h * 0.28 + swayY * 0.5,
      w * 0.44,
      'rgb(255 250 236 / 0.32)',
      'rgb(255 250 236 / 0)',
    )
  } else if (id === 'evening-bokeh') {
    const dusk = ctx.createLinearGradient(0, 0, w, h)
    dusk.addColorStop(0, '#101526')
    dusk.addColorStop(0.55, '#191e34')
    dusk.addColorStop(1, '#261d2e')
    ctx.fillStyle = dusk
    ctx.fillRect(0, 0, w, h)

    ctx.globalCompositeOperation = 'screen'
    const orbs: [number, number, number, number, string][] = [
      [0.14, 0.26, 0.11, 0.24, 'rgb(251 191 36 / 0.34)'],
      [0.28, 0.62, 0.16, 0.19, 'rgb(245 158 11 / 0.24)'],
      [0.44, 0.22, 0.09, 0.28, 'rgb(147 197 253 / 0.24)'],
      [0.62, 0.72, 0.19, 0.17, 'rgb(251 146 60 / 0.22)'],
      [0.78, 0.34, 0.13, 0.22, 'rgb(253 224 71 / 0.28)'],
      [0.86, 0.68, 0.11, 0.25, 'rgb(192 132 252 / 0.22)'],
      [0.52, 0.48, 0.24, 0.14, 'rgb(96 165 250 / 0.14)'],
      [0.18, 0.82, 0.12, 0.21, 'rgb(244 114 182 / 0.18)'],
    ]
    for (let i = 0; i < orbs.length; i++) {
      const [ox, oy, or, speed, col] = orbs[i]
      const x = (ox + 0.045 * Math.sin(t * speed + i * 1.7)) * w
      const y = (oy + 0.055 * Math.cos(t * (speed * 0.85) + i * 2.1)) * h
      const pulse = 0.92 + 0.1 * Math.sin(t * 0.6 + i)
      softOrb(ctx, x, y, or * Math.max(w, h) * pulse, col, 'rgb(0 0 0 / 0)')
    }
  } else {
    // calm-drift: animated airy sky & pearl clouds
    paintStudioBackground(ctx, w, h, STUDIO_DEFAULT_COLOR)
    ctx.globalCompositeOperation = 'screen'
    const clouds: [number, number, number, string][] = [
      [
        0.25 + 0.16 * Math.sin(t * 0.22),
        0.38 + 0.08 * Math.cos(t * 0.25),
        0.52,
        'rgb(255 255 255 / 0.48)',
      ],
      [
        0.72 + 0.18 * Math.cos(t * 0.19),
        0.56 + 0.1 * Math.sin(t * 0.23),
        0.58,
        'rgb(224 242 254 / 0.55)',
      ],
      [
        0.48 + 0.14 * Math.sin(t * 0.16 + 2.1),
        0.22 + 0.07 * Math.cos(t * 0.2),
        0.46,
        'rgb(191 219 254 / 0.42)',
      ],
      [
        0.82 + 0.1 * Math.cos(t * 0.24 + 1.1),
        0.28 + 0.09 * Math.sin(t * 0.18),
        0.4,
        'rgb(255 251 235 / 0.36)',
      ],
    ]
    for (const [cx, cy, cr, col] of clouds) {
      softOrb(ctx, cx * w, cy * h, cr * Math.max(w, h), col, 'rgb(255 255 255 / 0)')
    }
  }

  ctx.restore()
}
