import { test, expect, user, guests, button, connected, code, type Page } from './fixtures'

async function createRoom(host: Page) {
  await button(host, 'Settings').click()
  await host.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(host, 'Done').click()
  await button(host, 'Share link').click()
  const link = await code(host)
  await button(host, 'Enter').click()
  return link
}

test('four remote tiles stay clear of the movable camera and the roster remains mounted', async ({
  browser,
}) => {
  test.setTimeout(65000)
  const host = await user(browser, 'Host')
  const guestBrowser = await guests(browser)
  const team: Page[] = []
  try {
    await host.setViewportSize({ width: 390, height: 660 })
    const link = await createRoom(host)
    for (const name of ['One', 'Two', 'Three', 'Four']) {
      const guest = await user(guestBrowser, name, link)
      team.push(guest)
      if (name === 'One') await button(guest, 'Camera').click()
      await button(guest, 'Enter').click()
      await connected(host, team.length)
    }
    const me = host.locator('.local')
    const original = await me.locator('video').elementHandle()
    await expect(me).toHaveClass(/floating/)
    const check = async () => {
      // Let the resize observer and the last joining member finish their
      // springs before comparing the actual painted edges.
      await host.locator('.board').evaluate(async (board) => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        await Promise.all(
          Array.from(board.querySelectorAll('.tile')).flatMap((el) =>
            el.getAnimations().map((anim) => anim.finished.catch(() => {})),
          ),
        )
      })
      const report = await host.locator('.board').evaluate((board) => {
        const mine = board.querySelector('.local')!.getBoundingClientRect()
        const others = Array.from(board.querySelectorAll('.tile:not(.local)'), (el) =>
          el.getBoundingClientRect(),
        )
        const cover = others.some(
          (box) =>
            box.left < mine.right &&
            box.right > mine.left &&
            box.top < mine.bottom &&
            box.bottom > mine.top,
        )
        const spread = (key: 'width' | 'height') =>
          Math.max(...others.map((el) => el[key])) - Math.min(...others.map((el) => el[key]))
        const buttons = Array.from(board.querySelectorAll<HTMLElement>('.tile:not(.local) button'))
        const blocked = buttons
          .filter((el) => {
            const r = el.getBoundingClientRect()
            return (
              r.width > 0 &&
              !el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
            )
          })
          .map((el) => el.ariaLabel)
        return {
          cover,
          widthDelta: spread('width'),
          heightDelta: spread('height'),
          blocked,
          peers: others.length,
        }
      })
      expect(report).toMatchObject({ cover: false, blocked: [], peers: 4 })
      expect(report.widthDelta).toBeLessThan(1)
      expect(report.heightDelta).toBeLessThan(1)
    }
    await check()
    await button(host, 'Enlarge self-view').click()
    await check()
    await button(host, 'Reduce self-view').press('ArrowUp')
    await check()
    await host.setViewportSize({ width: 1140, height: 760 })
    await check()
    await host
      .locator('.tile:not(.local)')
      .first()
      .click({ position: { x: 80, y: 90 } })
    await expect(host.locator('.tile.pinned')).toHaveCount(1)
    await host.locator('.tile.pinned .pin').click()
    await check()
    expect(await original!.evaluate((el) => el.isConnected)).toBe(true)
    await host.setViewportSize({ width: 390, height: 714 })
    for (const name of ['Five', 'Six']) {
      const guest = await user(guestBrowser, name, link)
      team.push(guest)
      await button(guest, 'Enter').click()
      await connected(host, team.length)
    }
    await expect(host.locator('.board')).toHaveClass(/strip/)
    await host.waitForTimeout(740)
    const shift = await host.locator('.board').evaluate(async (el) => {
      const items = Array.from(el.querySelectorAll('.tile:not(.local)'))
      const positions = () => items.map((t) => t.getBoundingClientRect().x)
      const start = positions()
      el.scrollLeft = el.scrollWidth
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return positions().map((n, i) => Math.round(n - start[i]))
    })
    expect(shift.slice(0, 4)).toEqual([0, 0, 0, 0])
    expect(shift[5]).toBeLessThan(-30)
    await Promise.all(team.slice(1).map((guest) => button(guest, 'End call').click()))
    await connected(host, 1)
    await expect(me).toHaveClass(/floating/)
    expect(await original!.evaluate((el) => el.isConnected)).toBe(true)
  } finally {
    await Promise.all([host, ...team].map((p) => p.close()))
  }
})

test('the last tile expands without exposing scrollbars on a spring overshoot', async ({ browser }) => {
  const host = await user(browser, 'Host')
  await host.setViewportSize({ width: 1366, height: 680 })
  const guest = await user(await guests(browser), 'Moon', await createRoom(host))
  try {
    await button(guest, 'Enter').click()
    await connected(host, 1)
    await host.waitForTimeout(600)
    const report = await host.evaluate(async () => {
      const board = document.querySelector<HTMLElement>('.board')!
      const tile = board.querySelector('.local')!
      const player = tile.querySelector('video')
      const frames = []
      window.channels[0].dispatchEvent(
        new MessageEvent('message', { data: JSON.stringify({ kind: 'bye' }) }),
      )
      const start = performance.now()
      do {
        await new Promise(requestAnimationFrame)
        const style = getComputedStyle(board)
        const box = tile.getBoundingClientRect()
        frames.push({
          width: box.width,
          x: style.overflowX === 'auto' && board.scrollWidth > board.clientWidth,
          y: style.overflowY === 'auto' && board.scrollHeight > board.clientHeight,
          gutter: board.offsetWidth - board.clientWidth + board.offsetHeight - board.clientHeight,
        })
      } while (performance.now() - start < 650)
      return {
        frames: frames.length,
        bars: frames.filter((f) => f.x || f.y || f.gutter > 0).length,
        widthChange: frames.at(-1)!.width - frames[0].width,
        original: tile.querySelector('video') === player,
      }
    })
    expect(report.original).toBe(true)
    expect(report.widthChange).toBeGreaterThan(100)
    expect(report.bars, JSON.stringify(report)).toBe(0)
  } finally {
    await guest.close()
    await host.close()
  }
})

test('a mid-spring departure starts at its displayed edges during a mixed batch', async ({
  browser,
}) => {
  const host = await user(browser, 'Host')
  const guest = await user(await guests(browser), 'Lake', await createRoom(host))
  try {
    await button(guest, 'Enter').click()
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
      const moving = leaving
        .getAnimations()
        .filter(
          (a) =>
            a.effect instanceof KeyframeEffect &&
            a.effect.getKeyframes().some((frame) => frame.transform),
        )
      for (const tile of [local, leaving])
        for (const a of tile.getAnimations()) {
          a.pause()
          a.currentTime = Number(a.effect?.getTiming().duration) * 0.2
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
