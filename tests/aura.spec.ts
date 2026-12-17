import { test, expect } from '@playwright/test'
import { cameraBudget } from '../src/quality'
import { field, width, height, hue, period } from '../src/aura'

test('pastel tile hues and paths differ and wrap exactly without a velocity jump', () => {
  const palette = new Set<number>()
  const shapes = new Set<number>()
  for (let slot = 0; slot < 32; slot++) {
    palette.add(hue(slot))
    const render = field(slot)
    const frame = (ms: number) => {
      const pixels = new Uint32Array(width * height)
      render(pixels, ms)
      return Buffer.from(pixels.buffer)
    }
    const start = frame(0)
    expect(frame(period).equals(start)).toBe(true)
    expect(frame(period - 17).equals(frame(-17))).toBe(true)
    expect(frame(period + 17).equals(frame(17))).toBe(true)
    expect(frame(period / 3).equals(start)).toBe(false)
    const a = frame(-17),
      b = frame(17)
    let delta = 0,
      signature = 0
    for (let i = 0; i < start.length; i++) {
      delta = Math.max(delta, Math.abs(a[i] + b[i] - 2 * start[i]))
      signature = (signature * 31 + b[i] - a[i]) | 0
    }
    expect(delta).toBeLessThan(5)
    shapes.add(signature)
  }
  expect(palette.size).toBe(32)
  expect(shapes.size).toBe(32)
})

test('group capture budget bounds resolution before the encoder fan-out', () => {
  const sizes = [1, 4, 8, 12, 15].map((n) => cameraBudget(n))
  expect(sizes.map((b) => b.width)).toEqual([960, 640, 480, 320, 320])
  expect(sizes[4].fps).toBe(10)
  expect(cameraBudget(1).fps).toBe(24)
})
