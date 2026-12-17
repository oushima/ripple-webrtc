import { test, expect, button, setup, code, guests, user, connected } from './fixtures'
import { decode, encode, token } from '../src/invites'

test('the public description agrees with team calling', async ({ page }) => {
  await setup(page)
  await page.goto('/?view=preview')
  const description = page.locator('meta[name=description]')
  await expect(description).toHaveAttribute('content', /team|group/i, { timeout: 1000 })
})

test('insecure-context banner leaves setup actions reachable', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() => Object.defineProperty(window, 'isSecureContext', { value: false }))
  await page.goto('/?view=preview')
  await page.locator('.banner').waitFor()
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [667, 375],
    [820, 1180],
  ]) {
    await page.setViewportSize({ width, height })
    const blocked = await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight)
      return Array.from(document.querySelectorAll('.setup button'))
        .filter((el) => {
          const rect = el.getBoundingClientRect()
          return !el.contains(
            document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
          )
        })
        .map((el) => el.textContent?.trim())
    })
    expect(blocked).toEqual([])
  }
})

test('a storage policy blocking tab messaging preserves the manual path', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() =>
    Object.defineProperty(window, 'BroadcastChannel', {
      value: class {
        constructor() {
          throw new DOMException('Unavailable', 'SecurityError')
        }
      },
    }),
  )
  await page.goto('/?view=preview')
  await button(page, 'Create invite').click()
  await expect(page.getByLabel('Share code')).toBeVisible({ timeout: 3000 })
  expect((await decode(await code(page))).type).toBe('offer')
})

test('damaged invitation checksum cannot be accepted', async () => {
  const raw = Buffer.from(await encode({ room: token(), type: 'room' }), 'base64url')
  raw[raw.length - 8] ^= 1
  await expect(decode(raw.toString('base64url'))).rejects.toThrow()
})

test('settings show actual signaling for a received link and preserve the preference', async ({
  browser,
}) => {
  const visitors = await guests(browser)
  const a = await user(browser, 'Host')
  await button(a, 'Settings').click()
  await a.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(a, 'Done').click()
  await button(a, 'Share link').click()
  const b = await user(visitors, 'Guest', await code(a))
  await button(a, 'Enter').click()
  try {
    await button(b, 'Enter').click()
    await connected(b, 1)
    await button(b, 'Settings').click()
    const toggle = b.getByRole('switch', { name: 'Self-hosted signaling' })
    await expect(toggle).toBeChecked({ timeout: 1000 })
    await expect(toggle).toBeDisabled()
    await button(b, 'Close').click()
    await button(b, 'End call').click()
    await button(b, 'Settings').click()
    await expect(toggle).not.toBeChecked()
  } finally {
    await a.close()
    await b.close()
  }
})

test('expired clipboard operations cannot leak an error into a new sheet', async ({ page }) => {
  await setup(page)
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: () =>
          new Promise((_, reject) =>
            window.addEventListener('late-denial', () => reject(Error('blocked')), { once: true }),
          ),
      },
    }),
  )
  await page.goto('/?view=preview')
  await button(page, 'Create invite').click()
  await button(page, 'Copy invite link').click()
  await button(page, 'Close').click()
  await button(page, 'Settings').click()
  await expect(page.getByRole('switch', { name: 'Self-hosted signaling' })).toBeVisible()
  await page.evaluate(async () => {
    window.dispatchEvent(new Event('late-denial'))
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  })
  await expect(page.getByRole('alert')).toHaveCount(0, { timeout: 1000 })
})
test('temporary signaling errors retry the service probe', async ({ page }) => {
  await setup(page)
  await page.goto('/?view=preview')
  await page.evaluate(() => {
    const read = window.fetch
    let first = true
    window.fetch = (arg, opts) => {
      if (opts?.method === 'HEAD' && first) {
        first = false
        return Promise.resolve(new Response(null, { status: 503 }))
      }
      return read(arg, opts)
    }
  })
  await button(page, 'Settings').click()
  await page.getByRole('switch', { name: 'Self-hosted signaling' }).click()
  await button(page, 'Done').click()
  await button(page, 'Share link').click()
  await button(page, 'Enter').click()
  await expect.poll(() => page.evaluate(() => window.sockets.length)).toBe(1)
})
