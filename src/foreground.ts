// KEEP: this pinned MediaPipe node is channel 1 before the graph creates
// its complement and concatenates both planes. The foreground test compares
// every value with the final graph output before a model update can ship.
export const foregroundNode = 'StatefulPartitionedCall/model/segment_back/Sigmoid'

// Keep the 256-column model input centered. Portrait video uses only
// 81 columns, so leave the zero padding alone between size changes.
export function putRGB(rgb: Float32Array, pixels: Uint8ClampedArray, width: number) {
  const left = (256 - width) >> 1
  for (let y = 0, i = 0; y < 144; y++) {
    let k = (y * 256 + left) * 3
    for (const end = i + width * 4; i < end; i += 4) {
      rgb[k++] = pixels[i] / 255
      rgb[k++] = pixels[i + 1] / 255
      rgb[k++] = pixels[i + 2] / 255
    }
  }
}
export function putAlpha(mask: Uint8ClampedArray, confidence: ArrayLike<number>, width: number) {
  const left = (256 - width) >> 1
  for (let y = 0, k = 3; y < 144; y++) {
    const start = y * 256 + left
    for (let i = start; i < start + width; i++, k += 4) mask[k] = (confidence[i] - 0.24) * 490
  }
}
