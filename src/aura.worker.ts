import { painter, type AuraBands } from './aura'
interface Surface {
  canvas: OffscreenCanvas
  paint: (time: number, bands?: AuraBands) => void
  slot: number
  dark: boolean
  moving: boolean
  bands?: AuraBands
}
const surfaces = new Map<number, Surface>()
let timer: ReturnType<typeof setTimeout> | undefined
function draw() {
  const now = performance.timeOrigin + performance.now()
  let count = 0
  for (const tile of surfaces.values())
    if (tile.moving) {
      tile.paint(now, tile.bands)
      count++
    }
  timer = count ? setTimeout(draw, count > 6 ? 55 : count > 2 ? 33 : 20) : undefined
}
self.onmessage = ({ data }) => {
  if (data.remove) {
    surfaces.delete(data.id)
    return
  }
  let tile = surfaces.get(data.id)
  if ('bandsOnly' in data) {
    if (tile) tile.bands = data.bands
    return
  }
  const dark = Boolean(data.dark)
  if (!tile && data.canvas) {
    const canvas = data.canvas as OffscreenCanvas
    tile = {
      canvas,
      paint: painter(canvas, data.slot, dark),
      slot: data.slot,
      dark,
      moving: false,
      bands: data.bands,
    }
    surfaces.set(data.id, tile)
  }
  if (!tile) return
  if (tile.slot !== data.slot || tile.dark !== dark) {
    tile.slot = data.slot
    tile.dark = dark
    tile.paint = painter(tile.canvas, data.slot, dark)
  }
  if ('bands' in data) tile.bands = data.bands
  tile.moving = data.moving
  if (!tile.moving) tile.paint(data.reduced ? 0 : performance.timeOrigin + performance.now(), tile.bands)
  if (tile.moving && !timer) draw()
}
