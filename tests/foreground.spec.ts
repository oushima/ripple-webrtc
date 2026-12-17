import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { tensor4d, setBackend, memory, type Tensor } from '@tensorflow/tfjs-core'
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm'
import { loadGraphModel } from '@tensorflow/tfjs-converter'
import { foregroundNode, putRGB, putAlpha } from '../src/foreground'

test('portrait processing skips padding without moving the mask or reversing the channels', () => {
  const rgb = new Float32Array(256 * 144 * 3)
  const expected = new Float32Array(rgb.length)
  const confidence = Float32Array.from({ length: 256 * 144 }, (_, i) => (i % 237) / 236)
  for (const width of [256, 81, 256]) {
    const left = (256 - width) >> 1
    const pixels = Uint8ClampedArray.from({ length: width * 144 * 4 }, (_, i) => i % 251)
    const mask = new Uint8ClampedArray(pixels.length)
    const reference = new Uint8ClampedArray(pixels.length)
    rgb.fill(0)
    expected.fill(0)
    for (let p = 0; p < width * 144; p++) {
      const n = Math.floor(p / width) * 256 + left + (p % width)
      for (let c = 0; c < 3; c++) expected[3 * n + c] = pixels[p * 4 + c] / 255
      reference[4 * p + 3] = (confidence[n] - 0.24) * 490
    }
    putRGB(rgb, pixels, width)
    putAlpha(mask, confidence, width)
    expect(rgb.every((x, i) => x === expected[i])).toBe(true)
    expect(mask.every((x, i) => x === reference[i])).toBe(true)
  }
})
test('foreground-only inference matches every pixel of the two-channel model and releases tensors', async () => {
  const graph = JSON.parse(await readFile('public/model.json', 'utf8'))
  const weights = await readFile('public/' + graph.weightsManifest[0].paths[0])
  setWasmPaths(resolve('node_modules/@tensorflow/tfjs-backend-wasm/dist') + '/')
  await setBackend('wasm')
  const base = memory().numTensors
  const model = await loadGraphModel({
    load: async () => ({
      modelTopology: graph.modelTopology,
      signature: graph.signature,
      weightSpecs: graph.weightsManifest[0].weights,
      weightData: weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength),
    }),
  })
  try {
    const values = new Float32Array(144 * 256 * 3)
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < values.length; j++) values[j] = ((j * 73 + i * 23) % 256) / 255
      const frame = tensor4d(values, [1, 144, 256, 3])
      const both = model.execute(frame) as Tensor
      const one = model.execute(frame, foregroundNode) as Tensor
      try {
        expect(one.shape).toEqual([1, 144, 256, 1])
        const a = both.dataSync(),
          b = one.dataSync()
        expect(a.length).toBe(2 * b.length)
        let diff = 0
        for (let n = 0; n < b.length; n++) diff = Math.max(diff, Math.abs(a[2 * n + 1] - b[n]))
        expect(diff).toBe(0)
      } finally {
        one.dispose()
        both.dispose()
        frame.dispose()
      }
    }
  } finally {
    model.dispose()
  }
  expect(memory().numTensors).toBe(base)
})
