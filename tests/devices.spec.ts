import { test, expect, button, setup, type Page } from './fixtures'

async function open(p: Page) {
  await setup(p)
  await p.goto('/?view=preview')
}

test('permission changes while open, pause and retry', async ({ page: p }) => {
  await setup(p)
  await p.addInitScript(() => {
    const permission = new EventTarget() as EventTarget & { state: string; onchange: () => void }
    permission.state = 'granted'
    Object.defineProperty(navigator, 'permissions', {
      value: {
        query: async ({ name }: { name: string }) =>
          name === 'camera' ? permission : { state: 'granted' },
      },
    })
    window.addEventListener('simulate', (e) => {
      permission.state = (e as CustomEvent).detail
      permission.onchange()
    })
  })
  await p.goto('/?view=preview')
  await button(p, 'Camera').click()
  await expect(p.locator('.local')).toHaveClass(/live/)
  await p.evaluate(() => {
    const input = window.sources[0]
    Object.defineProperty(input, 'muted', { configurable: true, value: true })
    input.dispatchEvent(new Event('mute'))
  })
  await expect(p.getByText('Camera paused')).toBeVisible()
  await p.evaluate(() => {
    const input = window.sources[0]
    Object.defineProperty(input, 'muted', { value: false })
    input.dispatchEvent(new Event('unmute'))
  })
  await expect(p.locator('.local')).toHaveClass(/live/)
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('simulate', { detail: 'denied' })))
  await expect(p.getByText('Camera blocked')).toBeVisible()
  expect(await p.evaluate(() => window.sources[0].readyState)).toBe('ended')
  await button(p, 'Help and permissions').click()
  await expect(p.getByText('Blocked', { exact: true })).toBeVisible()
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('simulate', { detail: 'granted' })))
  await expect(p.getByText('Blocked', { exact: true })).not.toBeVisible()
  await p.locator('.rows button').first().click()
  await expect(p.locator('.local')).toHaveClass(/live/)
  await expect(p.locator('.banner')).toHaveCount(0)
})

test('camera switch actually changes between two same-facing inputs', async ({ page: p }) => {
  await open(p)
  await p.evaluate(() => {
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    const ids = ['first', 'second']
    const fake = {
      enumerateDevices: async () => ids.map((deviceId) => ({ deviceId, kind: 'videoinput' })),
      getUserMedia: async (options: MediaStreamConstraints) => {
        const video = options.video as MediaTrackConstraints
        const device = video?.deviceId as { exact?: string }
        const stream = await capture({ video: true })
        const t = stream.getVideoTracks()[0]
        const get = t.getSettings.bind(t)
        t.getSettings = () => ({ ...get(), deviceId: device?.exact ?? ids[0], facingMode: 'user' })
        return stream
      },
    }
    Object.defineProperty(navigator, 'mediaDevices', { value: fake, configurable: true })
  })
  await button(p, 'Camera').click()
  await p.getByRole('button', { name: /Switch camera|Flip camera/ }).click()
  await expect.poll(() => p.evaluate(() => window.sources[1]?.getSettings().deviceId)).toBe('second')
  expect(await p.evaluate(() => window.sources[0].readyState)).toBe('ended')
  await expect(p.locator('.local video')).toHaveClass(/mirror/)
})

async function selectPhoto(page: Page, transparent = false) {
  const file = await page.evaluate((clear) => {
    const c = document.createElement('canvas')
    c.width = 320
    c.height = 180
    if (!clear) {
      const ctx = c.getContext('2d')!
      ctx.fillStyle = 'rgb(255,0,255)'
      ctx.fillRect(0, 0, c.width, c.height)
    }
    return c.toDataURL('image/png').split(',')[1]
  }, transparent)
  const chooser = page.waitForEvent('filechooser')
  await button(page, (await button(page, 'Change photo').count()) ? 'Change photo' : 'Photo').click()
  await (
    await chooser
  ).setFiles({ name: 'image.png', mimeType: 'image/png', buffer: Buffer.from(file, 'base64') })
  await expect(page.getByAltText('Photo crop')).toBeVisible()
  await button(page, 'Use photo').click()
  await expect(button(page, 'Edit photo')).toBeVisible()
}
function corner(p: Page) {
  return p.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 1
    const ctx = c.getContext('2d')!
    const v = document.querySelector('video')!
    if (!v.videoWidth) return []
    ctx.drawImage(v, 2, 2, 1, 1, 0, 0, 1, 1)
    return Array.from(ctx.getImageData(0, 0, 1, 1).data)
  })
}
test('photo waits for decoding and transparent replacements clear old pixels', async ({ page: p }) => {
  await open(p)
  await p.evaluate(() => {
    const bitmap = window.createImageBitmap
    window.createImageBitmap = new Proxy(bitmap, {
      apply: async (fn, ctx, args) => {
        if (args[0] instanceof File && !document.body.dataset.ready)
          await new Promise<void>((resolve) => {
            window.addEventListener(
              'decode-photo',
              () => {
                document.body.dataset.ready = 'true'
                resolve()
              },
              { once: true },
            )
          })
        return Reflect.apply(fn, ctx, args)
      },
    })
  })
  await button(p, 'Background').click()
  await selectPhoto(p)
  await button(p, 'Done').click()
  await button(p, 'Camera').click()
  await expect.poll(() => p.workers().some((w) => w.url().includes('portrait.worker'))).toBe(true)
  await p.waitForTimeout(1500)
  expect(await p.evaluate(() => document.querySelector('video')!.srcObject === null)).toBeTruthy()
  await p.evaluate(() => window.dispatchEvent(new Event('decode-photo')))
  await expect
    .poll(async () => {
      const [r, g, b] = await corner(p)
      return r > 190 && g < 70 && b > 190
    })
    .toBe(true)
  await button(p, 'Background').click()
  await selectPhoto(p, true)
  await button(p, 'Done').click()
  await expect
    .poll(async () => {
      const [r, g, b] = await corner(p)
      return r < 45 && g < 45 && b < 45
    })
    .toBe(true)
  await button(p, 'Background').click()
  await button(p, 'Remove photo').click()
  await expect(button(p, 'Aura')).toHaveAttribute('aria-pressed', 'true', { timeout: 1500 })
  await button(p, 'Original').click()
  await button(p, 'Done').click()
  await expect.poll(() => p.workers().some((w) => w.url().includes('portrait.worker'))).toBe(false)
  await expect(p.locator('.local')).toHaveClass(/live/)
})

test('invalid file recovery and a failed background do not fall back to raw video', async ({
  page: p,
}) => {
  await open(p)
  await button(p, 'Background').click()
  const file = p.locator('input[type=file]')
  await file.setInputFiles({ name: 'unsupported.txt', mimeType: 'text/plain', buffer: Buffer.from('x') })
  await expect(p.getByRole('alert')).toContainText('12 MB')
  await selectPhoto(p)
  await expect(p.getByRole('alert')).toHaveCount(0)
  await file.setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('invalid') })
  await expect(p.getByRole('alert')).toContainText('could not open')
  await button(p, 'Cancel').click()
  await expect(button(p, 'Photo')).toHaveAttribute('aria-pressed', 'true')
  await p.evaluate(() => {
    const bitmap = window.createImageBitmap
    window.createImageBitmap = new Proxy(bitmap, {
      apply(fn, ctx, args) {
        if (args[0] instanceof File) return Promise.reject(Error('Decode failed'))
        return Reflect.apply(fn, ctx, args)
      },
    })
  })
  await button(p, 'Done').click()
  await button(p, 'Camera').click()
  await expect(p.locator('.banner')).toContainText('Background unavailable')
  await expect.poll(() => p.evaluate(() => window.sources[0].readyState)).toBe('ended')
  expect(await p.evaluate(() => document.querySelector('video')!.srcObject === null)).toBe(true)
})
test('both blur endpoints, original, reduced motion and animated backgrounds', async ({ page: p }) => {
  await open(p)
  await button(p, 'Background').click()
  await button(p, 'Black').click()
  await button(p, 'Animated').click()
  await button(p, 'Blur').click()
  const slider = p.getByRole('slider', { name: 'Blur strength' })
  await slider.press('Home')
  await expect(slider).toHaveValue('4')
  await button(p, 'Done').click()
  await button(p, 'Camera').click()
  await expect(p.locator('.tile.local')).toHaveClass(/live/)
  await button(p, 'Background').click()
  await slider.press('End')
  await expect(slider).toHaveValue('28')
  await button(p, 'Aura').click()
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await button(p, 'Original').click()
  await button(p, 'Done').click()
  await expect(p.locator('.tile.local')).toHaveClass(/live/)
  await expect.poll(() => p.workers().filter((w) => w.url().includes('portrait.worker')).length).toBe(0)
})

test('blur excludes the sensor margins outside a centered widescreen crop', async ({ page: p }) => {
  await open(p)
  await p.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const source = document.createElement('canvas')
      source.width = 640
      source.height = 480
      const ctx = source.getContext('2d')!
      const stream = source.captureStream(12)
      const timer = setInterval(() => {
        if (!stream.active) {
          clearInterval(timer)
          return
        }
        ctx.fillStyle = 'red'
        ctx.fillRect(0, 0, 640, 480)
        ctx.fillStyle = 'blue'
        ctx.fillRect(0, 60, 640, 360)
      }, 85)
      return stream
    }
  })
  await button(p, 'Background').click()
  await button(p, 'Blur').click()
  await button(p, 'Done').click()
  await button(p, 'Camera').click()
  await expect(p.locator('.local')).toHaveClass(/live/)
  const colors = await p.evaluate(() => {
    const video = document.querySelector('video')!
    const sample = document.createElement('canvas')
    sample.width = video.videoWidth
    sample.height = video.videoHeight
    const ctx = sample.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(video, 0, 0)
    return [10, sample.height / 2, sample.height - 10].map((y) =>
      Array.from(ctx.getImageData(sample.width / 2, y, 1, 1).data),
    )
  })
  for (const [red, , blue] of colors) {
    expect(red).toBeLessThan(30)
    expect(blue).toBeGreaterThan(220)
  }
  await button(p, 'Camera').click()
})
test('unavailable canvas capture stops the worker and the source', async ({ page: p }) => {
  await open(p)
  await button(p, 'Camera').click()
  await expect(p.locator('.local')).toHaveClass(/live/)
  await p.evaluate(() => {
    HTMLCanvasElement.prototype.captureStream = () => {
      throw new DOMException('unavailable', 'NotSupportedError')
    }
  })
  await button(p, 'Background').click()
  await button(p, 'Aura').click()
  await button(p, 'Done').click()
  await expect(p.locator('.banner')).toContainText('Background unavailable', { timeout: 6000 })
  await expect.poll(() => p.workers().some((w) => w.url().includes('portrait.worker'))).toBe(false)
  expect(await p.evaluate(() => window.sources[0].readyState)).toBe('ended')
})
