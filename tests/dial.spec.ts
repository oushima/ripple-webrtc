import { test, expect, user, guests, button, connected, code, type Page } from './fixtures'
import { compact, token, decode } from '../src/invites'

async function openDial(p: Page) {
  await button(p, 'Settings').click()
  await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(p, 'Close').click()
  await expect(p.locator('dialog')).not.toBeVisible()
  await expect(p.locator('.your-number span:not(.icon)')).toHaveText(/^\d{6}$/)
  await expect(p.getByText('Start call', { exact: true })).toHaveCount(0)
  await expect(p.getByText('Join with a link', { exact: true })).toHaveCount(0)
}
test('dialer layout centers the code between the status dot and copy icon', async ({ browser }) => {
  const page = await user(browser, 'River')
  try {
    await openDial(page)
    await expect(page.getByLabel('Their six-digit code')).toHaveAttribute('inputmode', 'numeric')
    await expect(page.locator('.dial-form .field svg circle')).toHaveCount(9)
    const field = page.getByLabel('Their six-digit code')
    await expect(button(page, 'Dial')).toHaveCSS('text-shadow', 'none')
    await field.fill('001 234')
    await expect(button(page, 'Dial')).toHaveCSS('text-shadow', 'none')
    await expect(page.getByText('Their Ripple Code', { exact: true })).toBeVisible()
    await expect(field).toHaveValue('001234')
    for (const [width, height] of [
      [320, 568],
      [402, 760],
      [844, 390],
      [820, 1180],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height })
      const typography = (el: Element) => {
        const s = getComputedStyle(el)
        return [s.fontSize, s.fontWeight, s.letterSpacing, s.fontVariantNumeric]
      }
      const digits = await page.locator('.your-number span:not(.icon)').evaluate(typography)
      expect(await field.evaluate(typography)).toEqual(digits)
      expect(parseFloat(digits[2])).toBeGreaterThan(0)
      const offsets = await page.locator('.your-number').evaluate((button) => {
        const rect = (selector: string) => button.querySelector(selector)!.getBoundingClientRect()
        const digits = rect('span:not(.icon)'),
          dot = rect('i.ready'),
          copy = rect('.icon')
        const mid = (box: DOMRect) => (box.top + box.bottom) / 2
        const base = button.getBoundingClientRect()
        const style = getComputedStyle(button)
        const paint = document.createElement('canvas').getContext('2d')!
        paint.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily
        const capHeight = paint.measureText('H').actualBoundingBoxAscent
        return [
          Math.abs(digits.left + digits.right - base.left - base.right) / 2,
          Math.abs(mid(dot) - mid(digits)),
          Math.abs(mid(copy) - mid(digits)),
          Math.abs(digits.height - capHeight),
        ]
      })
      expect(Math.max(...offsets.slice(0, 3)), String(width)).toBeLessThan(1)
      expect(offsets[3], String(width)).toBeLessThan(2)
    }
  } finally {
    await page.close()
  }
})

test('dialing my own code rings locally and decodes video without audio feedback', async ({
  browser,
}) => {
  const page = await user(browser, 'River')
  try {
    await openDial(page)
    const address = await page.locator('.your-number span:not(.icon)').innerText()
    const own = page.getByLabel('Their six-digit code')
    await own.fill(address)
    await button(page, 'Dial').click()
    await expect(page.locator('.phone-screen h1')).toHaveText('River', { timeout: 3000 })
    await expect(page.locator('.phone-address')).toHaveText(address)
    await expect(page.locator('.phone-camera')).toHaveText(
      'Your camera won’t be visible to others when you connect',
    )
    await button(page, 'Decline').click()
    await expect(page.locator('.your-number span:not(.icon)')).toHaveText(address)
    await own.fill(address)
    await own.press('Enter')
    await button(page, 'Answer').click()
    await expect
      .poll(() =>
        page.evaluate(() => window.pcs.filter((p) => p.connectionState === 'connected').length),
      )
      .toBe(2)
    await expect(page.locator('.tile:not(.local)')).toHaveCount(1)
    await expect(page.locator('.tile:not(.local) .tag')).toHaveText('River')
    await expect(page.locator('.status')).toHaveCount(0)
    expect(await page.evaluate(() => [window.sources.length, window.sockets.length])).toEqual([0, 0])
    await expect(button(page, 'Invite someone')).toHaveCount(0)
    await button(page, 'Camera').click()
    await button(page, 'Microphone').click()
    await expect(page.locator('.tile:not(.local).live')).toBeVisible()
    await expect
      .poll(() =>
        page.evaluate(async () => {
          let video = false,
            audio = false
          for (const pc of window.pcs)
            (await pc.getStats()).forEach((row) => {
              if (row.type !== 'inbound-rtp') return
              if (row.framesDecoded > 0) video = true
              if ((row.kind ?? row.mediaType) === 'audio' && row.packetsReceived > 0) audio = true
            })
          return video && audio
        }),
      )
      .toBe(true)
    expect(
      await page.evaluate(() =>
        Array.from(document.querySelectorAll('audio')).every(
          (a) => a.muted || !(a.srcObject as MediaStream | null)?.getAudioTracks().length,
        ),
      ),
    ).toBe(true)
    await button(page, 'End call').click()
    await expect(page.locator('.your-number i.ready')).toBeVisible()
    await expect(own).toHaveValue(address, { timeout: 1500 })
    await expect(page.locator('.your-number span:not(.icon)')).toHaveText(address)
    expect(
      await page.evaluate(
        () =>
          window.pcs.every((p) => p.connectionState === 'closed') &&
          window.sources.every((s) => s.readyState === 'ended'),
      ),
    ).toBe(true)
    await page.reload()
    await expect(page.getByRole('dialog')).not.toBeVisible()
  } finally {
    await page.close()
  }
})

test('an interrupted test call releases the camera and mic', async ({ browser }) => {
  const page = await user(browser, 'River')
  try {
    await openDial(page)
    await page
      .getByLabel('Their six-digit code')
      .fill(await page.locator('.your-number span:not(.icon)').innerText())
    await button(page, 'Dial').click()
    await button(page, 'Answer').click()
    await expect.poll(() => page.evaluate(() => window.channels[0]?.readyState)).toBe('open')
    await button(page, 'Camera').click()
    await button(page, 'Microphone').click()
    await expect.poll(() => page.evaluate(() => window.sources.length)).toBe(2)
    await page.evaluate(() => window.channels[0].close())
    await expect(page.locator('.your-number i.ready')).toBeVisible()
    expect(await page.evaluate(() => window.sources.every((s) => s.readyState === 'ended'))).toBe(true)
  } finally {
    await page.close()
  }
})

test('the same code and invitation survive entering and leaving a room', async ({ browser }) => {
  const page = await user(browser, '')
  const guest = await user(await guests(browser), 'Moon')
  try {
    await Promise.all([page, guest].map(openDial))
    const number = page.locator('.your-number span:not(.icon)')
    const mine = await number.innerText()
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 })
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async ({ url }: { url: string }) => (document.body.dataset.shared = url),
      })
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (value: string) => {
            document.body.dataset.copied = value
          },
        },
      })
    })
    await button(page, 'Share link').click()
    const url = await code(page)
    await button(page, 'Close').click()
    await expect(page.getByRole('dialog')).not.toBeVisible()
    await button(page, 'Share link').click()
    expect(await code(page)).toBe(url)
    const dialog = page.getByRole('dialog', { name: 'Share link' })
    await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeVisible()
    expect(await page.evaluate(() => document.body.dataset.shared)).toBeUndefined()
    for (const [width, height] of [
      [320, 568],
      [402, 632],
      [844, 390],
      [820, 1180],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height })
      const geometry = await dialog.evaluate((panel) => {
        const find = (text: string) =>
          Array.from(panel.querySelectorAll('button')).find((b) => b.textContent?.trim() === text)!
        const a = find('Share'),
          b = find('Enter'),
          link = panel.querySelector('[aria-label="Share code"]')!,
          copy = panel.querySelector('[aria-label="Copy link"]')!
        const rect = (el: Element) => el.getBoundingClientRect()
        const centered = [a, b].every((el) => {
          const r = rect(el),
            t = rect(el.querySelector('span:not(.icon)')!)
          return Math.abs(t.left + t.right - r.left - r.right) < 2
        })
        return {
          centered,
          pair:
            a.offsetTop === b.offsetTop &&
            a.offsetLeft + a.offsetWidth < b.offsetLeft &&
            Math.abs(a.offsetWidth - b.offsetWidth) <= 1,
          copy: rect(link).right <= rect(copy).left + 1 && rect(copy).top < rect(link).bottom,
          unclipped:
            getComputedStyle(link).borderRadius === '0px' &&
            link.scrollHeight <= link.clientHeight + 1 &&
            link.scrollWidth <= link.clientWidth + 1,
        }
      })
      expect(geometry, String(width)).toEqual({
        centered: true,
        pair: true,
        copy: true,
        unclipped: true,
      })
    }
    await button(page, 'Share').click()
    await expect(page.locator('body')).toHaveAttribute('data-shared', url)
    const height = await dialog.evaluate((el) => (el as HTMLElement).offsetHeight)
    await button(page, 'Copy link').click()
    await expect(page.locator('body')).toHaveAttribute('data-copied', url)
    const copiedHeight = await dialog.evaluate((el) => (el as HTMLElement).offsetHeight)
    await page.evaluate(() => {
      document.querySelector('dialog')!.addEventListener('animationstart', (e) => {
        if ((e as AnimationEvent).animationName !== 'sheet-dismiss') return
        const panel = document.querySelector('dialog')!
        document.body.dataset.dismiss = [
          panel.offsetHeight,
          panel.querySelector('.primary')?.textContent?.trim(),
          panel.querySelectorAll('.call-code').length,
        ].join('-')
      })
    })
    await button(page, 'Enter').click()
    await expect(page.locator('dialog')).not.toBeVisible()
    expect([copiedHeight, await page.locator('body').getAttribute('data-dismiss')]).toEqual([
      height,
      height + '-Enter-0',
    ])
    const bar = page.locator('.call-access')
    await expect(bar).toContainText(mine)
    await expect(page.locator('.tile.local .avatar svg')).toBeVisible()
    for (const [width, height] of [
      [320, 568],
      [402, 632],
      [568, 320],
      [844, 390],
      [820, 1180],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height })
      const fit = await bar.evaluate((el) => {
        const b = el.getBoundingClientRect(),
          board = document.querySelector('.board')!.getBoundingClientRect()
        const end = document.querySelector('.controls .end')!.getBoundingClientRect()
        return (
          b.left >= 0 &&
          b.right <= innerWidth &&
          b.top >= 0 &&
          b.bottom <= board.top + 1 &&
          end.bottom <= innerHeight + 1 &&
          el.scrollWidth <= el.clientWidth + 1
        )
      })
      expect(fit, String(width)).toBe(true)
    }
    await bar.getByRole('button', { name: 'Copy your code' }).click()
    await expect(page.locator('body')).toHaveAttribute('data-copied', mine)
    await bar.getByRole('button', { name: 'Share link' }).click()
    expect(await code(page)).toBe(url)
    await button(page, 'Close').click()
    await guest.getByLabel('Their six-digit code').fill(mine)
    await button(guest, 'Dial').click()
    await expect(guest.getByText('That code is offline or busy.')).toBeVisible()
    await expect(button(page, 'Answer')).toHaveCount(0)
    await button(page, 'End call').click()
    await expect(number).toHaveText(mine)
    await button(guest, 'Dial').click()
    await expect(button(page, 'Answer')).toBeVisible()
    await button(page, 'Decline').click()
    await expect(guest.getByText('Call declined.')).toBeVisible()
    expect(await page.evaluate(() => window.lines.length)).toBe(1)
    await button(page, 'Share link').click()
    expect(await code(page)).not.toBe(url)
  } finally {
    await page.close()
    await guest.close()
  }
})

test('reconnecting the line restores its code and busy state without replacing the room', async ({
  browser,
}) => {
  const page = await user(browser, 'River')
  try {
    await openDial(page)
    const digits = page.locator('.your-number span:not(.icon)')
    const original = await digits.innerText()
    await button(page, 'Share link').click()
    const url = await code(page)
    await button(page, 'Enter').click()
    await expect(page.getByRole('dialog')).not.toBeVisible()
    await page.evaluate(() => window.lines[0].close())
    await expect.poll(() => page.evaluate(() => window.lines.length)).toBe(2)
    await expect(page.locator('.call-access')).toContainText(original)
    await button(page, 'Share link').click()
    expect(await code(page)).toBe(url)
    await button(page, 'Done').click()
    await button(page, 'End call').click()
    await expect(digits).toHaveText(original)
  } finally {
    await page.close()
  }
})

test('a short invite preserves all 128 bits and both participants can enter with no typing', async ({
  browser,
}) => {
  for (let i = 0; i < 32; i++) {
    const room = token()
    const value = compact(room)
    expect(value).toHaveLength(22)
    expect(await decode('#' + value)).toEqual({ room, type: 'room' })
  }
  const a = await user(browser, 'Host')
  await openDial(a)
  await button(a, 'Share link').click()
  const link = await code(a)
  expect(new URL(link).hash).toHaveLength(23)
  const b = await user(await guests(browser), '', link)
  try {
    await button(a, 'Enter').click()
    await button(b, 'Enter').click()
    await connected(a, 1)
    await connected(b, 1)
    expect(await b.evaluate(() => location.hash)).toBe('')
  } finally {
    await a.close()
    await b.close()
  }
})

test('number dialing supports decline, cancel, background return and slide to answer', async ({
  browser,
}) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await Promise.all([a, b].map(openDial))
    const address = await b.locator('.your-number span:not(.icon)').innerText()
    const mine = await a.locator('.your-number span:not(.icon)').innerText()
    expect(mine).not.toBe(address)
    async function ring() {
      await a.getByLabel('Their six-digit code').fill(address.replaceAll(' ', '-'))
      await a.getByLabel('Their six-digit code').press('Enter')
      await expect(b.locator('.phone-screen h1')).toHaveText('River')
      await expect(b.locator('.phone-address')).toHaveText(mine)
      await expect(b.getByText('Your camera won’t be visible to others when you connect')).toBeVisible()
      await expect(b.locator('.dial-form input')).toHaveValue(mine, { timeout: 1200 })
    }
    await ring()
    await button(b, 'Decline').click()
    await expect(a.getByText('Call declined.')).toBeVisible()
    await expect(b.getByLabel('Their six-digit code')).toHaveValue(mine)
    await ring()
    await button(a, 'Cancel').click()
    await expect(b.getByText('Call cancelled.')).toBeVisible()
    await expect(b.getByLabel('Their six-digit code')).toHaveValue(mine)
    await ring()
    for (const p of [a, b])
      expect(await p.evaluate(() => [window.sources.length, window.pcs.length])).toEqual([0, 0])
    await b.evaluate(() => {
      for (const flag of [true, false]) {
        Object.defineProperty(document, 'hidden', { value: flag, configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
      }
    })
    await expect(button(b, 'Answer')).toBeVisible()
    await expect(button(b, 'Answer')).toHaveClass(/answer-phone/)
    await button(b, 'Audio devices').click()
    await expect(b.getByRole('heading', { name: 'Microphone' })).toBeVisible()
    await button(b, 'Done').click()
    await expect(b.locator('dialog')).not.toBeVisible()
    await b.setViewportSize({ width: 390, height: 844 })
    await expect(button(b, 'Answer')).toHaveClass(/answer-slider/)
    const slider = await button(b, 'Answer').boundingBox()
    const x = slider!.x + 32,
      y = slider!.y + slider!.height / 2
    await b.mouse.move(x, y)
    await b.mouse.down()
    await b.mouse.move(x + 55, y, { steps: 4 })
    await b.mouse.up()
    await expect(button(b, 'Answer')).toBeVisible()
    await b.mouse.move(x, y)
    await b.mouse.down()
    await b.mouse.move(slider!.x + slider!.width - 25, y, { steps: 11 })
    await b.mouse.up()
    for (const p of [a, b]) {
      await connected(p, 1)
      await expect(p.locator('.phone-state')).toHaveText(/^\d+:\d\d$/)
      await expect(p.locator('.phone-camera')).toHaveText('Your camera isn’t visible to others')
      expect(await p.evaluate(() => window.sources.length)).toBe(0)
      expect(
        await p.evaluate(() =>
          [...window.sockets, ...window.lines].every((s) => !new URL(s.url).search),
        ),
      ).toBe(true)
    }
    await button(b, 'End call').click()
    await expect(b.locator('.your-number span:not(.icon)')).toHaveText(address)
    await expect(a.locator('.your-number span:not(.icon)')).toHaveText(mine)
    await expect(b.getByLabel('Their six-digit code')).toHaveValue(mine)
    await expect(a.getByLabel('Their six-digit code')).toHaveValue(address)
    await button(b, 'Dial').click()
    await expect(button(a, 'Answer')).toBeVisible()
    await button(a, 'Decline').click()
  } finally {
    await a.close()
    await b.close()
  }
})

test('dialed video fills the phone background and leaves controls clear at every size', async ({
  browser,
}) => {
  const a = await user(await guests(browser), 'River')
  const b = await user(browser, 'Moon')
  try {
    await Promise.all([a, b].map(openDial))
    await b.evaluate(() => {
      const devices = ['Front camera', 'Back camera']
      navigator.mediaDevices.enumerateDevices = async () =>
        devices.map(
          (label, i) => ({ kind: 'videoinput', deviceId: String(i), label }) as MediaDeviceInfo,
        )
      navigator.mediaDevices.getUserMedia = async (c) => {
        const options = c?.video as MediaTrackConstraints
        const rear =
          (options.deviceId as { exact?: string })?.exact === '1' ||
          (options.facingMode as { exact?: string })?.exact === 'environment'
        const canvas = document.createElement('canvas')
        canvas.width = 640
        canvas.height = 360
        const stream = canvas.captureStream(20)
        const [track] = stream.getVideoTracks()
        track.getSettings = () => ({
          deviceId: rear ? '1' : '0',
          facingMode: rear ? 'environment' : 'user',
        })
        const ctx = canvas.getContext('2d')!
        let frame = 0
        const timer = setInterval(() => {
          if (!stream.active) {
            clearInterval(timer)
            return
          }
          ctx.fillStyle = rear ? '#132842' : '#ffffff'
          ctx.fillRect(0, 0, 640, 360)
          ctx.fillStyle = '#57a47d'
          ctx.fillRect(frame++ % 640, 120, 125, 110)
        }, 50)
        window.sources.push(track)
        return stream
      }
    })
    await a
      .getByLabel('Their six-digit code')
      .fill(await b.locator('.your-number span:not(.icon)').innerText())
    await button(a, 'Dial').click()
    await expect(button(b, 'Answer')).toBeVisible()
    await button(b, 'Camera').click()
    await expect(b.locator('.telephone .local.live')).toBeVisible()
    await expect(button(b, 'Camera options')).toBeVisible()
    await expect(b.locator('.phone-lens-switch')).toHaveCount(0)
    for (const [width, height] of [
      [402, 714],
      [1366, 680],
      [1440, 900],
      [390, 664],
      [320, 568],
      [568, 320],
      [844, 390],
      [820, 1180],
    ]) {
      await b.setViewportSize({ width, height })
      await b.waitForTimeout(540)
      const result = await b.evaluate(() => {
        const video = document.querySelector('.local.live video')!
        const { x, y, width, height } = video.getBoundingClientRect()
        const controls = Array.from(
          document.querySelectorAll<HTMLElement>('.phone-screen button,.phone-screen .identity'),
        )
        const blocked = controls.filter((el) => {
          const r = el.getBoundingClientRect()
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          return (
            r.top < 0 ||
            r.bottom > innerHeight + 1 ||
            r.left < 0 ||
            r.right > innerWidth + 1 ||
            !el.contains(hit)
          )
        })
        const rows = controls.map((el) => el.getBoundingClientRect())
        const overlap = rows.some((r, i) =>
          rows
            .slice(i + 1)
            .some(
              (s) =>
                s.top < r.bottom - 1 &&
                s.left < r.right - 1 &&
                s.right > r.left + 1 &&
                s.bottom > r.top + 1,
            ),
        )
        return {
          bounds: [x, y, width, height].map((n) => Math.round(n) || 0),
          fit: getComputedStyle(video).objectFit,
          blocked: blocked.map((e) => e.className),
          overlap,
        }
      })
      expect(result, String(width)).toEqual({
        bounds: [0, 0, width, height],
        fit: 'cover',
        blocked: [],
        overlap: false,
      })
      expect(await b.evaluate(() => [window.sources.length, window.pcs.length])).toEqual([1, 0])
    }
    await button(b, 'Camera options').click()
    await button(b, 'Back camera').click()
    await expect(b.locator('.phone-camera')).toHaveText('Back camera')
    await b.keyboard.press('Escape')
    await button(b, 'Camera').click()
    await expect(b.getByText('Your camera won’t be visible to others when you connect')).toBeVisible()
    await expect(b.locator('.phone-wash')).toHaveCSS('opacity', '1')
    await button(b, 'Decline').click()
    expect(await b.evaluate(() => window.sources.every((t) => t.readyState === 'ended'))).toBe(true)
  } finally {
    await a.close()
    await b.close()
  }
})

test('the answer thumb remains concentric at both ends and springs back inside the rail', async ({
  browser,
}) => {
  const p = await user(browser, 'Sky')
  try {
    await openDial(p)
    await p
      .getByLabel('Their six-digit code')
      .fill(await p.locator('.your-number span:not(.icon)').innerText())
    await button(p, 'Dial').click()
    const slider = button(p, 'Answer')
    await expect(slider).toHaveClass(/answer-phone/)
    const gaps = () =>
      slider.evaluate((el) => {
        const a = el.getBoundingClientRect(),
          k = el.querySelector('i')!.getBoundingClientRect()
        return [k.left - a.left, k.top - a.top, a.right - k.right, a.bottom - k.bottom].map(Math.round)
      })
    for (const [width, height] of [
      [768, 1024],
      [390, 664],
      [568, 320],
      [320, 568],
    ]) {
      await p.setViewportSize({ width, height })
      await p.waitForTimeout(650)
      const [left, top, , bottom] = await gaps()
      expect(left).toBeGreaterThan(3)
      expect([left, bottom]).toEqual([top, top])
      const r = (await slider.boundingBox())!
      await p.mouse.move(r.x + r.height / 2, r.y + r.height / 2)
      await p.mouse.down()
      await p.mouse.move(r.x + r.width - 1, r.y + r.height / 2, { steps: 5 })
      await p.waitForTimeout(100)
      const [, t, right, b] = await gaps()
      expect([right, b]).toEqual([t, t])
      await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
      await p.mouse.up()
      const closest = await slider.evaluate(async (el) => {
        const end = performance.now() + 520
        let min = Infinity
        do {
          await new Promise(requestAnimationFrame)
          min = Math.min(
            min,
            el.querySelector('i')!.getBoundingClientRect().left - el.getBoundingClientRect().left,
          )
        } while (performance.now() < end)
        return min
      })
      expect(closest).toBeGreaterThanOrEqual(top - 1)
    }
    await button(p, 'Decline').click()
  } finally {
    await p.close()
  }
})

test('signaling reconnects promptly and shows both sides a status without dropping audio', async ({
  browser,
}) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await Promise.all([a, b].map(openDial))
    await a
      .getByLabel('Their six-digit code')
      .fill(await b.locator('.your-number span:not(.icon)').innerText())
    await button(a, 'Dial').click()
    await button(b, 'Answer').click()
    for (const p of [a, b]) await connected(p, 1)
    await button(a, 'Unmute').click()
    const heard = () =>
      b.locator('.tile:not(.local) audio').evaluate((el) => (el as HTMLAudioElement).currentTime)
    await expect.poll(heard).toBeGreaterThan(0)
    const [lower, higher] =
      (await a.evaluate(() => window.joinIds[0])) < (await b.evaluate(() => window.joinIds[0]))
        ? [a, b]
        : [b, a]
    const from = await lower.evaluate(() => window.joinIds[0])
    await higher.evaluate((id) => {
      const pc = window.pcs[0]
      const original = pc.setRemoteDescription.bind(pc)
      pc.setRemoteDescription = async () => {
        pc.setRemoteDescription = original
        document.body.dataset.refused = 'yes'
        throw Error('Rejected stale offer')
      }
      window.sockets[0].dispatchEvent(
        new MessageEvent('message', {
          data: JSON.stringify({
            type: 'signal',
            id,
            signal: { type: 'offer', request: 'b'.repeat(32), sdp: 'stale' },
          }),
        }),
      )
    }, from)
    await expect(higher.locator('body')).toHaveAttribute('data-refused', 'yes')
    await expect(higher.locator('.phone-warning')).toHaveCount(0, { timeout: 1300 })
    const before = await heard()
    await a.evaluate(() => {
      const read = window.fetch
      let hold = true
      window.fetch = (url, options) =>
        options?.method === 'HEAD' && hold
          ? new Promise<Response>((resolve) => {
              window.addEventListener('release', () => resolve(read(url, options)), { once: true })
            })
          : read(url, options)
      window.addEventListener('release', () => {
        hold = false
      })
      window.sockets[0].close()
    })
    for (const p of [a, b]) {
      await expect(p.locator('.phone-warning')).toContainText('Reconnecting', { timeout: 2000 })
      await expect(p.locator('.phone-warning')).toHaveAttribute('role', 'status')
      await expect(button(p, 'End call')).toBeInViewport()
    }
    await expect.poll(heard).toBeGreaterThan(before)
    await a.evaluate(() => window.dispatchEvent(new Event('release')))
    for (const p of [a, b]) {
      await expect(p.locator('.phone-warning')).toHaveCount(0, { timeout: 3500 })
      expect(await p.evaluate(() => [window.pcs.length, window.offers.filter(Boolean).length])).toEqual([
        1, 0,
      ])
    }
    await button(a, 'End call').click()
  } finally {
    await a.close()
    await b.close()
  }
})

test('an incoming call offers retry for a stalled preview without sending the camera', async ({
  browser,
}) => {
  const page = await user(browser, 'River')
  try {
    await openDial(page)
    await page.evaluate(() => {
      let stalled = true
      const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async (c) => {
        const video = document.querySelector('.local video')!
        if (!stalled) {
          Reflect.deleteProperty(video, 'readyState')
          return capture(c)
        }
        stalled = false
        Object.defineProperty(video, 'readyState', { configurable: true, value: 0 })
        return document.createElement('canvas').captureStream(0)
      }
    })
    await page
      .getByLabel('Their six-digit code')
      .fill(await page.locator('.your-number span:not(.icon)').innerText())
    await button(page, 'Dial').click()
    await expect(button(page, 'Answer')).toBeVisible()
    await button(page, 'Camera').click()
    await button(page, 'Retry camera').click({ timeout: 5600 })
    await expect(page.locator('.local.live')).toBeVisible()
    expect(await page.evaluate(() => window.pcs.length)).toBe(0)
    await button(page, 'Decline').click()
  } finally {
    await page.close()
  }
})

test('incoming call supports local device setup without sending media until answer', async ({
  browser,
}) => {
  const a = await user(browser, 'River'),
    b = await user(await guests(browser), 'Moon')
  try {
    await Promise.all([a, b].map(openDial))
    const address = await b.locator('.your-number span:not(.icon)').innerText()
    await a.getByLabel('Their six-digit code').fill(address)
    await button(a, 'Dial').click()
    await expect(button(b, 'Answer')).toBeVisible()
    await button(b, 'Camera').click()
    await expect(b.locator('.local.live')).toBeVisible()
    await button(b, 'Unmute').click()
    await expect(button(b, 'Mute')).toBeVisible()
    for (const p of [a, b]) expect(await p.evaluate(() => window.pcs.length)).toBe(0)
    await button(b, 'Answer').click()
    await connected(a, 1)
    await expect(a.locator('.tile:not(.local).live')).toBeVisible()
    await button(b, 'End call').click()
  } finally {
    await a.close()
    await b.close()
  }
})

test('six-digit codes dial across browsers and show editable names', async ({ browser }) => {
  const visitors = await guests(browser)
  const a = await user(browser, ''),
    b = await user(visitors, '')
  async function rename(p: Page, name: string, active = false) {
    if (active) {
      await button(p, 'Call options').click()
      await button(p, 'Display name').click()
    } else await button(p, 'Edit display name').click()
    await p.getByLabel('Display name', { exact: true }).fill(name)
    await button(p, 'Done').click()
    await expect(p.locator('dialog')).not.toBeVisible()
  }
  try {
    await Promise.all([a, b].map(openDial))
    const mine = a.locator('.your-number span:not(.icon)'),
      target = b.locator('.your-number span:not(.icon)')
    const address = await mine.innerText()
    await rename(a, 'Sky')
    await rename(b, '月')
    await expect(mine).toHaveText(address)
    await a.getByLabel('Their six-digit code').fill((await target.innerText()).replace(' ', ''))
    await button(a, 'Dial').click()
    await expect(b.locator('.phone-screen h1')).toHaveText('Sky')
    await expect(b.locator('.phone-address')).toHaveText(address)
    await button(b, 'Answer').click()
    await connected(a, 1)
    await expect(a.locator('.phone-screen h1')).toHaveText('月')
    await rename(a, 'Guest', true)
    await expect(b.locator('.phone-screen h1')).toHaveText('Guest')
    await rename(a, 'River', true)
    await expect(b.locator('.phone-screen h1')).toHaveText('River')
    await button(a, 'Start video').click()
    await expect(b.locator('.tile:not(.local) .tag')).toContainText('River')
    await button(b, 'End call').click()
    await expect(a.locator('.your-number i.ready')).toBeVisible()
    await expect(mine).toHaveText(address)
  } finally {
    await a.close()
    await b.close()
  }
})

test('pre-enabled cameras connect via trickle ICE while gathering stays open', async ({
  browser,
  browserName,
}) => {
  const visitors = await guests(browser)
  const a = await user(browser, 'Netherlands'),
    b = await user(visitors, 'Japan')
  try {
    if (browserName === 'chromium') {
      await a.context().grantPermissions(['camera', 'microphone'])
      await b.context().grantPermissions(['camera', 'microphone'])
    }
    for (const p of [a, b]) {
      await button(p, 'Settings').click()
      await p.getByRole('switch', { name: 'Self-hosted signaling' }).click()
      await button(p, 'Close').click()
      await expect(p.locator('dialog')).not.toBeVisible()
      await expect(p.locator('.your-number span:not(.icon)')).toHaveText(/^\d{6}$/)
      await button(p, 'Camera').click()
      await expect(p.locator('.local.live')).toBeVisible()
      await p.evaluate(() => {
        const Base = window.RTCPeerConnection
        window.RTCPeerConnection = class extends Base {
          get iceGatheringState(): RTCIceGatheringState {
            return 'gathering'
          }
          get localDescription(): RTCSessionDescription | null {
            const desc = super.localDescription
            if (!desc) return null
            return {
              type: desc.type,
              sdp: desc.sdp
                .split('\r\n')
                .filter((line) => !line.startsWith('a=candidate:') && line !== 'a=end-of-candidates')
                .join('\r\n'),
              toJSON() {
                return { type: this.type, sdp: this.sdp }
              },
            } as RTCSessionDescription
          }
        } as typeof RTCPeerConnection
      })
    }
    const target = await b.locator('.your-number span:not(.icon)').innerText()
    await a.getByLabel('Their six-digit code').fill(target)
    await button(a, 'Dial').click()
    await expect(button(b, 'Answer')).toBeVisible()
    await button(b, 'Answer').click()
    for (const p of [a, b]) {
      await connected(p, 1)
      await expect(p.locator('.local.live')).toBeVisible()
      await expect(p.locator('.tile:not(.local).live')).toBeVisible()
      await expect
        .poll(() =>
          p.evaluate(async () => {
            let decoded = 0
            for (const pc of window.pcs)
              (await pc.getStats()).forEach((row) => {
                if (row.type === 'inbound-rtp') decoded += row.framesDecoded ?? 0
              })
            return decoded
          }),
        )
        .toBeGreaterThan(0)
    }
    await button(a, 'End call').click()
  } finally {
    await a.close()
    await b.close()
  }
})
