import { test, expect, user, guests, button, direct, connected, type Page } from './fixtures'

async function request(host: Page) {
  await button(host, 'Call options').click()
  await button(host, 'Record call').click()
  await button(host, 'Ask everyone to record').click()
}

test('recording waits for approval and honors denial, remote stop and discard', async ({ browser }) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(a, 1)
    await a.evaluate(() => {
      const dc = window.channels[0]
      const send = dc.send.bind(dc)
      dc.send = new Proxy(send, {
        apply(fn, ctx, args) {
          if (typeof args[0] === 'string' && JSON.parse(args[0]).event === 'stop')
            document.body.dataset.echo = 'stop'
          return Reflect.apply(fn, ctx, args)
        },
      })
      const original = MediaRecorder.prototype.start
      MediaRecorder.prototype.start = function (ms) {
        document.body.dataset.captured = 'yes'
        original.call(this, ms)
      }
    })
    await request(a)
    await button(b, 'Decline').click()
    await expect(a.getByText('Recording was declined.')).toBeVisible()
    expect(await a.locator('body').getAttribute('data-captured')).toBeNull()
    expect(await a.locator('body').getAttribute('data-echo')).toBeNull()
    await button(b, 'Close').click()
    await button(a, 'Ask everyone to record').click()
    await button(b, 'Allow recording').click()
    await expect(button(a, 'Stop recording')).toBeVisible()
    await expect(button(b, 'Stop recording')).toBeVisible()
    await expect(a.locator('body')).toHaveAttribute('data-captured', 'yes')
    await a.waitForTimeout(1700)
    await b.evaluate(() =>
      Object.defineProperty(window.channels[0], 'bufferedAmount', { configurable: true, value: 131072 }),
    )
    await button(b, 'Stop recording').click()
    const save = a.getByRole('link', { name: 'Save recording' })
    await expect(save).toBeVisible()
    const recorded = await save.evaluate(async (el: HTMLAnchorElement) => {
      const file = await (await fetch(el.href)).blob()
      const v = document.createElement('video')
      v.muted = true
      v.playsInline = true
      v.src = el.href
      await v.play()
      const data = [file.size, v.videoWidth, v.videoHeight]
      v.pause()
      v.removeAttribute('src')
      v.load()
      return data
    })
    expect(await a.locator('body').getAttribute('data-echo')).toBeNull()
    expect(recorded[0]).toBeGreaterThan(1000)
    expect(recorded.slice(1)).toEqual([960, 540])
    await button(a, 'Discard recording').click()
    await expect(save).toHaveCount(0)
    expect(await a.evaluate(() => window.sources.length)).toBe(0)
  } finally {
    await a.close()
    await b.close()
  }
})

test('the recorder stops on a change of membership', async ({ browser }) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(a, 1)
    await request(a)
    await button(b, 'Allow recording').click()
    await expect(button(a, 'Stop recording')).toBeVisible()
    await a.waitForTimeout(1200)
    await button(b, 'Close').click()
    await button(b, 'End call').click()
    await expect(a.getByRole('link', { name: 'Save recording' })).toBeVisible()
    await expect(a.locator('.recording')).toHaveCount(0)
  } finally {
    await a.close()
    await b.close()
  }
})
