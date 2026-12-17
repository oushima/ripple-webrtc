import { painter } from './aura'
import { setBackend, tensor4d, type Tensor } from '@tensorflow/tfjs-core'
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm'
import { loadGraphModel, type GraphModel } from '@tensorflow/tfjs-converter'
import scalar from '@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm?url'
import simd from '@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-simd.wasm?url'
import threaded from '@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-threaded-simd.wasm?url'
let model: GraphModel
let modelURL = '',
  original = false
let options = { Polish: 0, Lighting: 0, Warmth: 0 }
const softened = new OffscreenCanvas(2, 2)
const smooth = softened.getContext('2d')!
function enhance(w: number, h: number) {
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
function deliver(revision: number) {
  const frame = canvas.transferToImageBitmap()
  self.postMessage({ frame, revision }, { transfer: [frame] })
}
const rgb = new Float32Array(256 * 144 * 3)
let background: ImageBitmap | undefined
let blur = 12
const auraCanvas = new OffscreenCanvas(100, 72)
let aura = false,
  still = false,
  paintAura: ReturnType<typeof painter> | undefined
let tone = -1,
  frozen = false
const canvas = new OffscreenCanvas(640, 360)
const ctx = canvas.getContext('2d')!
const small = new OffscreenCanvas(256, 144)
const down = small.getContext('2d', { willReadFrequently: true })!
const mask = new OffscreenCanvas(256, 144)
const alpha = mask.getContext('2d')!
const pixels = alpha.createImageData(256, 144)
const soft = new OffscreenCanvas(48, 27)
const low = soft.getContext('2d')!
let grain: CanvasPattern | null = null
function grainPattern() {
  const texture = new OffscreenCanvas(128, 128)
  const paint = texture.getContext('2d')!
  const noise = paint.createImageData(128, 128)
  let seed = 6745
  for (let i = 0; i < noise.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    noise.data[i] = noise.data[i + 1] = noise.data[i + 2] = seed >>> 24
    noise.data[i + 3] = 32
  }
  paint.putImageData(noise, 0, 0)
  return ctx.createPattern(texture, 'repeat')
}
function cover(image: ImageBitmap | VideoFrame) {
  const width = 'displayWidth' in image ? image.displayWidth : image.width
  const height = 'displayHeight' in image ? image.displayHeight : image.height
  const scale = Math.max(canvas.width / width, canvas.height / height)
  const w = width * scale,
    h = height * scale
  // KEEP: WebKit ignored the source rectangle for VideoFrame. Clipping at the
  // canvas edges keeps both red sensor margins out of the 4:3 blur test.
  ctx.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
}
async function render(image: ImageBitmap | VideoFrame, revision: number) {
  const inputWidth = 'displayWidth' in image ? image.displayWidth : image.width
  const inputHeight = 'displayHeight' in image ? image.displayHeight : image.height
  const portrait = inputHeight > inputWidth
  const long = Math.min(640, Math.max(inputHeight, inputWidth))
  const short = Math.max(
    1,
    Math.round(
      long * (original ? Math.min(inputWidth, inputHeight) / Math.max(inputWidth, inputHeight) : 9 / 16),
    ),
  )
  if (canvas.width !== (portrait ? short : long) || canvas.height !== (portrait ? long : short)) {
    canvas.width = portrait ? short : long
    canvas.height = portrait ? long : short
  }
  const w = canvas.width,
    h = canvas.height
  ctx.globalCompositeOperation = 'copy'
  cover(image)
  if (original) {
    enhance(w, h)
    deliver(revision)
    return
  }
  if (!model) {
    if (!(await setBackend('wasm'))) throw Error('Missing WebAssembly support')
    model = await loadGraphModel(modelURL)
  }
  // KEEP: blur and mask must use the same crop. The 4:3 sensor test
  // exposed red pixels outside the blue 16:9 region in the old output.
  if (!background && !aura) {
    const sw = Math.round(w / Math.max(3, blur)),
      sh = Math.round(h / Math.max(3, blur))
    if (soft.width !== sw || soft.height !== sh) {
      soft.width = sw
      soft.height = sh
    }
    low.drawImage(canvas, 0, 0, sw, sh)
  }
  const sampleWidth = Math.min(256, Math.round((144 * w) / h)),
    left = (256 - sampleWidth) >> 1
  if (left) {
    down.fillStyle = 'black'
    down.fillRect(0, 0, 256, 144)
  }
  down.drawImage(canvas, left, 0, sampleWidth, 144)
  const rgba = down.getImageData(0, 0, 256, 144).data
  for (let i = 0, k = 0; i < rgba.length; i += 4) {
    rgb[k++] = rgba[i] / 255
    rgb[k++] = rgba[i + 1] / 255
    rgb[k++] = rgba[i + 2] / 255
  }
  const input = tensor4d(rgb, [1, 144, 256, 3])
  try {
    const output = model.execute(input) as Tensor
    try {
      const confidence = await output.data()
      for (let i = 0; i < 256 * 144; i++) pixels.data[4 * i + 3] = (confidence[2 * i + 1] - 0.24) * 490
      alpha.putImageData(pixels, 0, 0)
    } finally {
      output.dispose()
    }
  } finally {
    input.dispose()
  }
  enhance(w, h)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(mask, left, 0, sampleWidth, 144, 0, 0, w, h)
  ctx.globalCompositeOperation = 'destination-over'
  if (background) {
    cover(background)
    // KEEP: transparent user photos need an opaque backing, or camera pixels
    // from previous frames survive. See the transparent replacement test.
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, w, h)
  } else if (aura && paintAura) {
    grain ??= grainPattern()
    if (grain) {
      ctx.fillStyle = grain
      ctx.fillRect(0, 0, w, h)
    }
    if (!still || !frozen) paintAura(still ? 0 : performance.timeOrigin + performance.now())
    frozen = still
    ctx.drawImage(auraCanvas, 0, 0, w, h)
  } else {
    const scale = Math.max(3, blur)
    if ('filter' in ctx) ctx.filter = 'blur(' + Math.round(scale * 0.55) + 'px)'
    ctx.drawImage(soft, -scale * 2, -scale * 2, w + scale * 4, h + scale * 4)
    if ('filter' in ctx) ctx.filter = 'none'
    ctx.drawImage(soft, 0, 0, w, h)
  }
  deliver(revision)
}
self.onmessage = async ({ data }) => {
  try {
    if (data.model) {
      setWasmPaths({
        'tfjs-backend-wasm.wasm': scalar,
        'tfjs-backend-wasm-simd.wasm': simd,
        'tfjs-backend-wasm-threaded-simd.wasm': threaded,
      })
      modelURL = data.model
      self.postMessage({ ready: true })
    } else if (data.settings) {
      options = data.settings
    } else if (data.reduced !== undefined) {
      still = data.reduced
    } else if (data.shade !== undefined) {
      if (tone !== data.shade) {
        tone = data.shade
        frozen = false
        paintAura = painter(auraCanvas, tone)
      }
    } else if (data.frame) {
      try {
        await render(data.frame, data.revision)
      } finally {
        data.frame.close()
      }
    } else {
      background?.close()
      background = data.background
      blur = data.blur
      original = data.original
      aura = data.aura
      still = data.still
    }
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
