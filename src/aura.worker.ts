import { painter } from './aura'
interface Surface {
  canvas: OffscreenCanvas
  paint: (time: number) => void
  slot: number
  moving: boolean
}
const surfaces = new Map<number, Surface>()
let timer: ReturnType<typeof setTimeout> | undefined
function draw() {
  const now = performance.timeOrigin + performance.now()
  let count = 0
  for (const tile of surfaces.values())
    if (tile.moving) {
      tile.paint(now)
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
  if (!tile && data.canvas) {
    const canvas = data.canvas as OffscreenCanvas
    tile = { canvas, paint: painter(canvas, data.slot), slot: data.slot, moving: false }
    surfaces.set(data.id, tile)
  }
  if (!tile) return
  if (tile.slot !== data.slot) {
    tile.slot = data.slot
    tile.paint = painter(tile.canvas, data.slot)
  }
  tile.moving = data.moving
  if (!tile.moving) tile.paint(data.reduced ? 0 : performance.timeOrigin + performance.now())
  if (tile.moving && !timer) draw()
}
