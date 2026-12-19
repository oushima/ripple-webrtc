import { fillGrain, painter } from './aura'
import {
  paintAnimatedBackground,
  paintStudioBackground,
  STUDIO_DEFAULT_COLOR,
  type AnimatedId,
} from './backgrounds'
import { enhance, soften } from './portraitPaint'
import { foregroundNode, putRGB, putAlpha } from './foreground'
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
function deliver(revision: number) {
  const frame = canvas.transferToImageBitmap()
  self.postMessage({ frame, revision }, { transfer: [frame] })
}
const rgb = new Float32Array(256 * 144 * 3)
let background: ImageBitmap | undefined
const auraCanvas = new OffscreenCanvas(100, 72)
let aura = false,
  studio = false,
  studioColor = STUDIO_DEFAULT_COLOR,
  animatedId: AnimatedId | undefined,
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
let pixels = alpha.createImageData(256, 144)
let grain: CanvasPattern | null = null
function grainPattern() {
  const texture = new OffscreenCanvas(128, 128)
  const paint = texture.getContext('2d')!
  const noise = paint.createImageData(128, 128)
  fillGrain(noise.data)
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
async function render(image: ImageBitmap | VideoFrame, revision: number, blur: number) {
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
    enhance(ctx, options)
    deliver(revision)
    return
  }
  if (!model) {
    if (!(await setBackend('wasm'))) throw Error('Missing WebAssembly support')
    model = await loadGraphModel(modelURL)
  }
  // KEEP: blur and mask must use the same crop. The 4:3 sensor test
  // exposed red pixels outside the blue 16:9 region in the old output.
  const soft = !background && !aura && !studio && !animatedId ? soften(canvas, blur) : undefined
  const sampleWidth = Math.min(256, Math.round((144 * w) / h))
  if (mask.width !== sampleWidth) {
    mask.width = sampleWidth
    pixels = alpha.createImageData(sampleWidth, 144)
    rgb.fill(0)
  }
  down.drawImage(canvas, 0, 0, sampleWidth, 144)
  putRGB(rgb, down.getImageData(0, 0, sampleWidth, 144).data, sampleWidth)
  const input = tensor4d(rgb, [1, 144, 256, 3])
  try {
    const output = model.execute(input, foregroundNode) as Tensor
    try {
      putAlpha(pixels.data, output.dataSync(), sampleWidth)
      alpha.putImageData(pixels, 0, 0)
    } finally {
      output.dispose()
    }
  } finally {
    input.dispose()
  }
  enhance(ctx, options)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(mask, 0, 0, w, h)
  ctx.globalCompositeOperation = 'destination-over'
  if (background) {
    cover(background)
    // KEEP: transparent user photos need an opaque backing, or camera pixels
    // from previous frames survive. See the transparent replacement test.
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, w, h)
  } else if (studio) {
    paintStudioBackground(ctx, w, h, studioColor)
  } else if (animatedId) {
    paintAnimatedBackground(
      ctx,
      animatedId,
      w,
      h,
      still ? 0 : performance.timeOrigin + performance.now(),
    )
  } else if (aura && paintAura) {
    grain ??= grainPattern()
    if (grain) {
      ctx.fillStyle = grain
      ctx.fillRect(0, 0, w, h)
    }
    if (!still || !frozen) paintAura(still ? 0 : performance.timeOrigin + performance.now())
    frozen = still
    ctx.drawImage(auraCanvas, 0, 0, w, h)
  } else if (soft) {
    // KEEP: preserve the crop across all blur strengths. Enlarging the
    // background shifted a quarter-width edge 19px (blur.spec.ts).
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
    } else if (data.studioColor !== undefined && data.original === undefined) {
      studioColor = data.studioColor
    } else if (data.shade !== undefined) {
      if (tone !== data.shade) {
        tone = data.shade
        frozen = false
        paintAura = painter(auraCanvas, tone)
      }
    } else if (data.frame) {
      try {
        await render(data.frame, data.revision, data.blur)
      } finally {
        data.frame.close()
      }
    } else {
      background?.close()
      background = data.background
      original = data.original
      aura = data.aura
      studio = !!data.studio
      if (data.studioColor) studioColor = data.studioColor
      animatedId = data.animatedId
      still = data.still
    }
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
