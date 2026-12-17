import { test, expect, user, guests, button, connected, code, direct, type Page } from './fixtures'

import { decode } from '../src/invites'
async function assisted(host: Page) {
  await button(host, 'Settings').click()
  await host.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(host, 'Done').click()
  await button(host, 'Start call').click()
  const link = await code(host)
  await button(host, 'Close').click()
  return link
}
async function advance(p: Page) {
  const frames = () =>
    p.evaluate(async () => {
      let total = 0
      for (const pc of window.pcs)
        if (pc.connectionState === 'connected') {
          const stats = await pc.getStats()
          stats.forEach((r) => {
            if (r.type === 'inbound-rtp') total += r.framesDecoded ?? 0
          })
        }
      return total
    })
  await expect.poll(frames).toBeGreaterThan(0)
  const n = await frames()
  await expect.poll(frames).toBeGreaterThan(n)
}
test('a destroyed transport re-pairs existing members and resumes video', async ({ browser }) => {
  const visitors = await guests(browser)
  const a = await user(browser, 'Host')
  const b = await user(visitors, 'Guest', await assisted(a))
  try {
    await button(b, 'Join call').click()
    await connected(a, 1)
    await button(b, 'Camera').click()
    await advance(a)
    await a.evaluate(() => {
      const pc = window.pcs[0]
      pc.close()
      pc.onconnectionstatechange?.call(pc, new Event('connectionstatechange'))
      window.channels[0].dispatchEvent(new Event('close'))
    })
    await connected(a, 1)
    await connected(b, 1)
    await expect(a.locator('.tile:not(.local) .tag')).toContainText('Guest')
    await advance(a)
    await button(b, 'End call').click()
    await expect(a.locator('.tile')).toHaveCount(1)
  } finally {
    await a.close()
    await b.close()
  }
})

for (const oneOffline of [false, true])
  test(
    'one ICE restart via a known peer with ' +
      (oneOffline ? 'one endpoint' : 'both endpoints') +
      ' offline',
    async ({ browser }) => {
      const visitors = await guests(browser)
      const a = await user(browser, 'Host')
      const link = await assisted(a)
      const b = await user(visitors, 'Guest', link),
        c = await user(visitors, 'Observer', link)
      try {
        await button(b, 'Join call').click()
        await connected(a, 1)
        await button(c, 'Join call').click()
        for (const p of [a, b, c]) await connected(p, 2)
        const ids = await Promise.all([a, b].map((p) => p.evaluate(() => window.joinIds[0])))
        const offline = oneOffline ? [ids[0] > ids[1] ? a : b] : [a, b]
        await Promise.all(
          offline.map((p) =>
            p.evaluate(() => {
              // Hold just the signaling probe, leaving the two working media routes intact.
              const old = window.fetch
              window.fetch = (target, options) =>
                options?.method === 'HEAD' ? new Promise(() => {}) : old(target, options)
              window.sockets[0].close()
            }),
          ),
        )
        for (const p of offline) await expect(p.locator('.banner')).toContainText('Reconnecting')
        await Promise.all(
          [a, b].map((p) =>
            p.evaluate(() => {
              const pc = window.pcs[0]
              const observer = new MutationObserver(() => {
                if (document.querySelector('.tile .status')?.textContent?.trim() === 'Reconnecting') {
                  document.body.dataset.sawLoss = 'yes'
                  observer.disconnect()
                }
              })
              observer.observe(document.querySelector('.board')!, {
                subtree: true,
                childList: true,
                characterData: true,
              })
              const set = pc.setRemoteDescription.bind(pc)
              pc.setRemoteDescription = new Proxy(set, {
                apply: async (fn, ctx, args) => {
                  const result = await Reflect.apply(fn, ctx, args)
                  Reflect.deleteProperty(pc, 'connectionState')
                  pc.onconnectionstatechange?.call(pc, new Event('connectionstatechange'))
                  return result
                },
              })
              Object.defineProperty(pc, 'connectionState', { configurable: true, value: 'disconnected' })
              pc.onconnectionstatechange?.call(pc, new Event('connectionstatechange'))
            }),
          ),
        )
        await Promise.all(
          [a, b].map((p) => expect(p.locator('body')).toHaveAttribute('data-saw-loss', 'yes')),
        )
        await connected(a, 2)
        await connected(b, 2)
        const offers = await Promise.all(
          [a, b].map((p) => p.evaluate(() => window.offers.filter(Boolean).length)),
        )
        expect(offers[0] + offers[1]).toBe(1)
        await button(b, 'Camera').click()
        await expect(a.locator('.tile:not(.local).live .tag')).toContainText('Guest')
        await advance(a)
      } finally {
        await Promise.all([a, b, c].map((p) => p.close()))
      }
    },
  )

test('a late direct introduction cannot resurrect a participant who left', async ({ browser }) => {
  const visitors = await guests(browser)
  const a = await user(browser, 'Host'),
    b = await user(visitors, 'Meadow'),
    c = await user(visitors, 'River')
  try {
    await button(a, 'Start call').click()
    const first = await decode(await code(a))
    if (first.type !== 'offer') throw Error('Missing first invitation')
    await direct(a, b)
    await connected(a, 1)
    await button(a, 'Invite someone').click()
    await direct(a, c)
    for (const p of [a, b, c]) await connected(p, 2)
    const delayed = await a.evaluate(() => {
      const id = window.channels[0]
      const msg = window.channels[1]
      if (!id || !msg) throw Error('Missing data channel')
      id.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ kind: 'bye' }) }))
      return window.pcs.length
    })
    await expect(a.locator('.tile')).toHaveCount(2)
    expect(delayed).toBe(2)
    await a.evaluate((departed) => {
      if (!departed) throw Error('Missing former member')
      const channel = window.channels[1]
      channel.dispatchEvent(
        new MessageEvent('message', { data: JSON.stringify({ kind: 'meet', ids: [departed] }) }),
      )
    }, first.to)
    expect(await a.evaluate(() => window.pcs.length)).toBe(delayed)
  } finally {
    await Promise.all([a, b, c].map((p) => p.close()))
  }
})

test('a direct group repairs an unexpected channel closure without losing the member', async ({
  browser,
}) => {
  const visitors = await guests(browser)
  const a = await user(browser, 'Host'),
    b = await user(visitors, 'Guest'),
    c = await user(visitors, 'Bridge')
  try {
    await button(a, 'Start call').click()
    await direct(a, b)
    await connected(a, 1)
    await button(a, 'Invite someone').click()
    await direct(a, c)
    for (const p of [a, b, c]) await connected(p, 2)
    await Promise.all(
      [a, b].map((p) =>
        p.evaluate(() => {
          const pc = window.pcs[0]
          pc.close()
          window.channels[0].dispatchEvent(new Event('close'))
        }),
      ),
    )
    await connected(a, 2)
    await connected(b, 2)
    await button(b, 'Camera').click()
    await expect(a.locator('.tile:not(.local).live .tag')).toContainText('Guest')
    await advance(a)
  } finally {
    await Promise.all([a, b, c].map((p) => p.close()))
  }
})
test('congestion flushes the latest microphone state when the channel drains', async ({ browser }) => {
  const visitors = await guests(browser)
  const a = await user(browser, 'Host'),
    b = await user(visitors, 'Guest')
  try {
    await button(a, 'Start call').click()
    await direct(a, b)
    await connected(a, 1)
    await connected(b, 1)
    await a.evaluate(
      () =>
        Object.defineProperty(window.channels[0], 'bufferedAmount', {
          configurable: true,
          value: 131072,
        }) && true,
    )
    await button(a, 'Microphone').click()
    await expect
      .poll(() => a.evaluate(() => window.pcs[0].getSenders().some((s) => s.track?.kind === 'audio')))
      .toBe(true)
    await a.evaluate(() => {
      const dc = window.channels[0]
      Reflect.deleteProperty(dc, 'bufferedAmount')
      dc.dispatchEvent(new Event('bufferedamountlow'))
    })
    await expect(b.locator('.tile:not(.local) .tag .icon')).toHaveCount(0, { timeout: 3500 })
  } finally {
    await a.close()
    await b.close()
  }
})

for (const refuse of [false, true]) {
  const scenario = refuse ? 'failed renewal clears its timer' : 'renewal preserves its deadline'
  test(`a crashed assisted member expires correctly when ${scenario}`, async ({ browser }) => {
    const visitors = await guests(browser)
    const host = await user(browser, 'Host')
    const link = await assisted(host)
    const guest = await user(visitors, 'Guest', link),
      bridge = await user(visitors, 'Bridge', link)
    try {
      await button(guest, 'Join call').click()
      await connected(host, 1)
      await button(bridge, 'Join call').click()
      for (const p of [host, guest, bridge]) await connected(p, 2)
      const id = (p: Page) => p.evaluate(() => window.joinIds[0])
      const [survivor, crashed] = (await id(host)) < (await id(guest)) ? [host, guest] : [guest, host]
      await survivor.clock.install()
      const pending = await survivor.evaluateHandle((refuse) => {
        const timers = new Set<number>()
        if (refuse) {
          window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
            construct() {
              throw new DOMException('No free connections', 'OperationError')
            },
          })
          window.setTimeout = new Proxy(window.setTimeout, {
            apply(target, self, args) {
              const id = Reflect.apply(target, self, args)
              if (args[1] === 30000) timers.add(id)
              return id
            },
          })
          window.clearTimeout = new Proxy(window.clearTimeout, {
            apply(target, self, args) {
              timers.delete(args[0])
              return Reflect.apply(target, self, args)
            },
          })
        }
        window.sockets[0].addEventListener('message', (e) => {
          if (JSON.parse(e.data).type === 'left') document.body.dataset.left = 'true'
        })
        return timers
      }, refuse)
      // Losing a browser process gives the broker a disconnect, but no goodbye.
      await crashed.evaluate(() => {
        for (const channel of window.channels) channel.send = () => {}
      })
      await crashed.close()
      await expect(survivor.locator('body')).toHaveAttribute('data-left', 'true')
      await survivor.evaluate(() => {
        window.pcs[0].close()
        window.channels[0].dispatchEvent(new Event('close'))
      })
      if (refuse) expect(await pending.evaluate((timers) => timers.size)).toBe(1)
      await survivor.clock.fastForward(3400)
      if (refuse) {
        await expect(survivor.getByText(/could not open another connection/)).toBeVisible()
        expect(await pending.evaluate((timers) => timers.size)).toBe(0)
        return
      }
      await expect.poll(() => survivor.evaluate(() => window.pcs.length)).toBeGreaterThan(2)
      await survivor.clock.fastForward(30000)
      await expect(survivor.locator('.tile')).toHaveCount(2, { timeout: 2000 })
    } finally {
      await Promise.all([host, guest, bridge].map((p) => p.close()))
    }
  })
}

test('a direct invitation announced during congestion is delivered on drain', async ({ browser }) => {
  const visitors = await guests(browser)
  const host = await user(browser, 'Host'),
    a = await user(visitors, 'One'),
    b = await user(visitors, 'Two')
  try {
    await button(host, 'Start call').click()
    await direct(host, a)
    await connected(host, 1)
    const restore = await host.evaluateHandle(() => {
      const dc = window.channels[0]
      const messages: string[] = []
      const send = dc.send.bind(dc)
      Object.defineProperty(dc, 'bufferedAmount', { configurable: true, value: 131072 })
      Object.defineProperty(dc, 'send', {
        value: (data: string) => {
          messages.push(JSON.parse(data).kind)
          send(data)
        },
      })
      return () => {
        Reflect.deleteProperty(dc, 'bufferedAmount')
        dc.dispatchEvent(new Event('bufferedamountlow'))
        return messages
      }
    })
    await button(host, 'Invite someone').click()
    await direct(host, b)
    await connected(host, 2)
    expect(await restore.evaluate((resume) => resume())).toContain('meet')
    await connected(a, 2)
    await connected(b, 2)
  } finally {
    await Promise.all([host, a, b].map((p) => p.close()))
  }
})
