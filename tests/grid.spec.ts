import { test, expect, user, guests, button, connected, code, type Page } from './fixtures'

async function createRoom(host: Page) {
  await button(host, 'Settings').click()
  await host.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(host, 'Done').click()
  await button(host, 'Start call').click()
  const link = await code(host)
  await button(host, 'Close').click()
  return link
}

test('a mid-spring departure starts at its displayed edges during a mixed batch', async ({
  browser,
}) => {
  const host = await user(browser, 'Host')
  const guest = await user(await guests(browser), 'Lake', await createRoom(host))
  try {
    await button(guest, 'Join call').click()
    await connected(host, 1)
    const result = await host.evaluate(async () => {
      const tiles = () => Array.from(document.querySelectorAll<HTMLElement>('.board .tile'))
      const [local, leaving] = tiles()
      const video = local.querySelector('video')
      const frame = () => new Promise(requestAnimationFrame)
      await Promise.all(tiles().flatMap((t) => t.getAnimations().map((a) => a.finished.catch(() => {}))))
      const join = (c: string) =>
        window.sockets[0].dispatchEvent(
          new MessageEvent('message', {
            data: JSON.stringify({ type: 'joined', id: c.repeat(32) }),
          }),
        )
      const edges = (t: HTMLElement) => {
        const { left, top, right, bottom } = t.getBoundingClientRect()
        return [left, top, right, bottom]
      }
      join('1')
      await frame()
      await frame()
      const moving = leaving.getAnimations().filter((a) => a.effect?.getTiming().duration === 500)
      for (const tile of [local, leaving])
        for (const a of tile.getAnimations()) {
          a.pause()
          a.currentTime = 100
        }
      const before = [leaving, local].map(edges)
      window.channels[0].dispatchEvent(
        new MessageEvent('message', { data: JSON.stringify({ kind: 'bye' }) }),
      )
      join('2')
      join('3')
      // Compare on the very same animation clock tick, after Vue patches the board.
      // A timer can cross a paint under load. Flush the render and nextTick
      // microtasks without giving the replacement spring a new animation frame.
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
      const after = [leaving, local].map(edges)
      const delta = after.map((v, i) => Math.max(...v.map((n, j) => Math.abs(n - before[i][j]))))
      return {
        moving: moving.length,
        delta,
        before,
        after,
        exiting: leaving.classList.contains('pop-leave-active'),
        same: video === local.querySelector('video') && !!video?.isConnected,
      }
    })
    expect(result.moving).toBe(1)
    expect(result.exiting).toBe(true)
    expect(result.same).toBe(true)
    expect(Math.max(...result.delta), JSON.stringify(result)).toBeLessThan(2)
    await expect(host.locator('.tile')).toHaveCount(4)
    await expect
      .poll(() =>
        host
          .locator('.board .tile')
          .evaluateAll((elements) => elements.flatMap((t) => t.getAnimations()).length),
      )
      .toBe(0)
  } finally {
    await host.close()
    await guest.close()
  }
})
