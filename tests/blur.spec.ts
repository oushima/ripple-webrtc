import { test, expect, setup, button, type Page } from './fixtures'

async function openBlur(p: Page) {
  await setup(p)
  await p.goto('/?view=preview')
  await p.evaluate(() => {
    const capture = navigator.mediaDevices
    capture.getUserMedia = async () => {
      const camera = document.createElement('canvas')
      camera.width = 640
      camera.height = 360
      const brush = camera.getContext('2d')!
      const stream = camera.captureStream()
      let i = 0
      const draw = () => {
        // A step edge at x=160, plus 24-pixel-wide stripes. A centered
        // edge alone cannot detect an accidental zoom.
        brush.fillStyle = '#111'
        brush.fillRect(0, 0, 640, 360)
        brush.fillStyle = '#eee'
        brush.fillRect(160, 0, 480, 360)
        for (let x = 304; x < 640; x += 48) {
          brush.fillStyle = '#111'
          brush.fillRect(x, 0, 24, 360)
        }
        brush.fillStyle = i++ % 2 ? '#555' : '#aaa'
        brush.fillRect(0, 288, 640, 72)
      }
      draw()
      const timer = setInterval(() => (stream.active ? draw() : clearInterval(timer)), 42)
      return stream
    }
  })
  await button(p, 'Background').click()
  await button(p, 'Blur').click()
  await button(p, 'Done').click()
  await button(p, 'Camera').click()
  await expect(p.locator('.local.live')).toBeVisible()
  await button(p, 'Background').click()
  await p.getByRole('slider', { name: 'Blur strength' }).waitFor()
}
async function edge(p: Page) {
  return p.locator('.local.live video').evaluate((el) => {
    const v = el as HTMLVideoElement
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 360
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(v, 0, 0)
    const rgba = ctx.getImageData(0, 0, 640, 360).data
    const line = Array.from({ length: 640 }, (_, x) => {
      let sum = 0
      for (let y = 96; y < 166; y++) sum += rgba[(y * 640 + x) * 4]
      return sum / 70
    })
    const cross = (level: number) => line.findIndex((n) => n > level)
    const stripes = line.slice(354, 574)
    return {
      x: cross(127),
      width: cross(195) - cross(60),
      contrast: Math.round(Math.max(...stripes) - Math.min(...stripes)),
      left: Math.round(line[0]),
      right: Math.round(line[243]),
    }
  })
}
test('blur widens edges without shifting the crop or leaving a sharp background', async ({
  page: p,
}) => {
  await openBlur(p)
  const slider = p.getByRole('slider', { name: 'Blur strength' })
  const settled = () =>
    p.locator('.local.live video').evaluate(async (el) => {
      const video = el as HTMLVideoElement
      for (let i = 0; i < 3; i++)
        await new Promise<void>((resolve) => video.requestVideoFrameCallback(() => resolve()))
    })
  await slider.press('Home')
  await settled()
  await expect.poll(async () => (await edge(p)).contrast).toBeGreaterThan(150)
  const light = await edge(p)
  await slider.press('End')
  await settled()
  await expect.poll(async () => (await edge(p)).contrast).toBeLessThan(130)
  const heavy = await edge(p)
  for (const profile of [heavy, light]) {
    expect(Math.abs(profile.x - 160), JSON.stringify(profile)).toBeLessThanOrEqual(3)
    expect(profile.left).toBeLessThan(30)
    expect(profile.right).toBeGreaterThan(205)
  }
  expect(heavy.width).toBeGreaterThan(light.width + 10)
  await button(p, 'Done').click()
  await button(p, 'Camera').click()
})

test('dragging the blur slider keeps presenting fresh frames on one track', async ({ page: p }) => {
  await openBlur(p)
  const result = await p.evaluate(async () => {
    const video = document.querySelector<HTMLVideoElement>('.tile.local video')!
    const track = (video.srcObject as MediaStream).getVideoTracks()[0]
    const slider = document.querySelector<HTMLInputElement>('input[type="range"]')!
    const times: number[] = []
    let ticket: number,
      steps = 0
    const show = (t: number) => {
      times.push(t)
      ticket = video.requestVideoFrameCallback(show)
    }
    ticket = video.requestVideoFrameCallback(show)
    const timer = setInterval(() => {
      slider.value = String(4 + (steps++ % 25))
      slider.dispatchEvent(new Event('input', { bubbles: true }))
    }, 8)
    await new Promise((resolve) => setTimeout(resolve, 1400))
    clearInterval(timer)
    video.cancelVideoFrameCallback(ticket)
    return {
      count: times.length,
      steps,
      same: (video.srcObject as MediaStream).getVideoTracks()[0] === track,
    }
  })
  expect(result.steps).toBeGreaterThan(25)
  expect(result.same).toBe(true)
  expect(result.count, JSON.stringify(result)).toBeGreaterThan(7)
  await button(p, 'Done').click()
  await button(p, 'Camera').click()
})
test('blur capture follows a lower hard limit even if the ideal resolution stays fixed', async ({
  page: p,
}) => {
  await setup(p)
  await p.goto('/?view=preview')
  await p.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 640
    c.height = 360
    const frame = c.getContext('2d')!
    navigator.mediaDevices.getUserMedia = async (options) => {
      const source = c.captureStream(12)
      const [t] = source.getVideoTracks()
      const record = (o?: MediaTrackConstraints) => {
        const width = o?.width as ConstrainULongRange
        document.body.dataset.capture = width.ideal + ' / ' + width.max
      }
      record(options?.video as MediaTrackConstraints)
      t.applyConstraints = async (o) => record(o)
      const timer = setInterval(
        () => (source.active ? frame.fillRect(0, 0, 640, 360) : clearInterval(timer)),
        80,
      )
      return source
    }
  })
  const resolution = async (label: string) => {
    await button(p, 'Settings').click()
    await button(p, 'Call quality').click()
    await p
      .getByRole('group', { name: 'Send resolution' })
      .getByRole('button', { name: label, exact: true })
      .click()
    await button(p, 'Done').click()
  }
  await resolution('1080p')
  await button(p, 'Background').click()
  await button(p, 'Blur').click()
  await button(p, 'Done').click()
  await button(p, 'Camera').click()
  await expect(p.locator('.local.live')).toBeVisible()
  await expect(p.locator('body')).toHaveAttribute('data-capture', '640 / 1920')
  await resolution('360p')
  await expect(p.locator('body')).toHaveAttribute('data-capture', '640 / 640')
  await button(p, 'Camera').click()
})

test('a muted camera sends no extra frames while hidden and recovers on the same track', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    let sent = 0
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = new Proxy(post, {
      apply(fn, worker, args) {
        if (args[0]?.frame) document.body.dataset.submitted = String(++sent)
        return Reflect.apply(fn, worker, args)
      },
    })
  })
  await openBlur(p)
  const video = p.locator('.local.live video')
  const output = await video.evaluateHandle((el) => (el as HTMLVideoElement).srcObject)
  await p.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    Object.defineProperty(MediaStreamTrack.prototype, 'muted', { get: () => true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const before = await p.locator('body').getAttribute('data-submitted')
  await p.waitForTimeout(820)
  expect(await p.locator('body').getAttribute('data-submitted')).toBe(before)
  await p.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })
    Object.defineProperty(MediaStreamTrack.prototype, 'muted', { get: () => false, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect
    .poll(async () => Number(await p.locator('body').getAttribute('data-submitted')))
    .toBeGreaterThan(Number(before))
  expect(
    await video.evaluate((el, original) => (el as HTMLVideoElement).srcObject === original, output),
  ).toBe(true)
  await button(p, 'Done').click()
  await button(p, 'Camera').click()
})

test('closing background settings detaches the outgoing preview after animation', async ({
  page: p,
}) => {
  await openBlur(p)
  const viewer = await p.getByLabel('What others see').elementHandle()
  await expect.poll(() => viewer!.evaluate((el) => (el as HTMLCanvasElement).width)).toBe(640)
  await expect(p.locator('.local video')).toHaveCount(1)
  await button(p, 'Done').click()
  await expect(p.getByRole('dialog')).not.toBeVisible()
  await expect
    .poll(
      () =>
        viewer!.evaluate(
          (el) =>
            !el.isConnected &&
            (el as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 1, 1).data[0] === 0,
        ),
      { timeout: 1500 },
    )
    .toBe(true)
  await button(p, 'Camera').click()
})
