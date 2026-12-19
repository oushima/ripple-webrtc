import { test, expect } from '@playwright/test'
import { cameraBudget } from '../src/quality'
import { field, fillGrain, width, height, hue } from '../src/aura'

test('lava flows continuously in different directions without a 24-second replay', () => {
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
    expect(frame(24000).equals(start)).toBe(false)
    expect(frame(24000 + 17).equals(frame(17))).toBe(false)
    const stamps = new Set<number>()
    for (let n = 0; n < 12; n++) {
      const v = frame(n * 24000)
      stamps.add(v.reduce((h, c) => (Math.imul(h, 31) + c) | 0, 0))
    }
    expect(stamps.size).toBe(12)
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

test('camera backdrop keeps faint grain over uniform gray', () => {
  const pixels = new Uint8ClampedArray(128 * 128 * 4)
  fillGrain(pixels)
  const gray = (i: number) => 128 + ((pixels[i] - 128) * pixels[i + 3]) / 255
  let variance = 0
  for (let i = 4; i < pixels.length; i += 4) variance += (gray(i) - gray(i - 4)) ** 2
  expect(Math.sqrt(variance / (128 * 128 - 1))).toBeCloseTo(7, 1)
})

test('mint backgrounds keep a faint, visible grain', async ({ page }) => {
  await page.goto('/?view=preview')
  const texture = await page
    .locator('.tile .grain')
    .first()
    .evaluate(async (layer) => {
      const image = new Image()
      image.src = getComputedStyle(layer).backgroundImage.split('"')[1]
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 128
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#808080'
      ctx.fillRect(0, 0, 128, 128)
      ctx.drawImage(image, 0, 0, 128, 128)
      const data = ctx.getImageData(0, 0, 128, 128).data
      let variance = 0
      for (let i = 4; i < data.length; i += 4) variance += (data[i] - data[i - 4]) ** 2
      return Math.sqrt(variance / (128 * 128 - 1))
    })
  expect(texture).toBeGreaterThan(3)
  expect(texture).toBeLessThan(12)
})

test('disabling the mic or muting mid-speech continues the lava flow without flashing', () => {
  const rmsDiff = (a: Buffer, b: Buffer) => {
    let sum = 0
    for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2
    return Math.sqrt(sum / a.length)
  }
  for (const dark of [false, true]) {
    const render = field(0, dark)
    const frame = (ms: number, bands?: { bass: number; mid: number; high: number; beat: number }) => {
      const pixels = new Uint32Array(width * height)
      render(pixels, ms, bands)
      return Buffer.from(pixels.buffer)
    }
    let ms = 10000
    let prev = frame(ms)
    // Ambient idle frames before enabling the mic.
    for (let i = 0; i < 10; i++) {
      ms += 20
      prev = frame(ms)
    }
    // Enable mic (silent first): zero jump on enable.
    ms += 20
    const onEnable = frame(ms, { bass: 0, mid: 0, high: 0, beat: 0 })
    expect(rmsDiff(prev, onEnable)).toBeLessThan(1.5)
    prev = onEnable

    // React to speech / beat for ~2 seconds so beatClock accumulates well ahead of ms/1000.
    const activeBands = { bass: 0.72, mid: 0.8, high: 0.55, beat: 0.85 }
    let prevActive = prev
    for (let i = 0; i < 100; i++) {
      ms += 20
      prevActive = prev
      prev = frame(ms, activeBands)
    }
    const beforeMute = prev
    const talkingStep = rmsDiff(prevActive, beforeMute)

    // Disable mic / mute mid-sentence (bands becomes undefined): must continue smoothly, never flash.
    ms += 20
    const rightAfterMute = frame(ms)
    const muteStep = rmsDiff(beforeMute, rightAfterMute)
    expect(muteStep).toBeLessThan(talkingStep * 1.5)

    // Subsequent ambient frames must ease smoothly into the steady ambient flow.
    prev = rightAfterMute
    for (let i = 0; i < 120; i++) {
      ms += 20
      const next = frame(ms)
      expect(rmsDiff(prev, next)).toBeLessThan(talkingStep * 1.5)
      prev = next
    }
    // Ambient motion must remain continuous and alive after settling.
    const settled = prev
    const settledNext = frame(ms + 20)
    expect(rmsDiff(settled, settledNext)).toBeLessThan(1.5)
    let later = settledNext
    for (let i = 0; i < 50; i++) {
      ms += 20
      later = frame(ms + 20)
    }
    expect(rmsDiff(settled, later)).toBeGreaterThan(3)
  }
})

test('group capture budget bounds resolution before the encoder fan-out', () => {
  const sizes = [1, 4, 8, 12, 15].map((n) => cameraBudget(n))
  expect(sizes.map((b) => b.width)).toEqual([960, 640, 480, 320, 320])
  expect(sizes[4].fps).toBe(10)
  expect(cameraBudget(1).fps).toBe(24)
})
