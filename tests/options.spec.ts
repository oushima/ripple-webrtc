import {
  test,
  expect,
  setup,
  button,
  user,
  guests,
  code,
  direct,
  connected,
  type Page,
} from './fixtures'
import { decode, encode, token, iceConfig, defaultStunUrls } from '../src/invites'

async function open(page: Page) {
  await setup(page)
  await page.goto('/?view=preview')
}
test('setup alignment and page-colored lettering in both appearances', async ({ page }) => {
  await open(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    for (const width of [1440, 820, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      const data = await page.locator('.setup').evaluate((form) => {
        const rect = form.getBoundingClientRect()
        const center = rect.x + rect.width / 2
        const offsets = [
          'h1',
          'p',
          'input',
          '.primary span:not(.icon)',
          '.secondary span:not(.icon)',
        ].map((sel) => {
          const node = form.querySelector(sel)!
          const range = document.createRange()
          range.selectNodeContents(node)
          const box = node.matches('input')
            ? node.getBoundingClientRect()
            : range.getBoundingClientRect()
          return Math.abs(box.x + box.width / 2 - center)
        })
        const button = getComputedStyle(form.querySelector('.primary')!)
        return {
          offsets,
          align: getComputedStyle(form.querySelector('input')!).textAlign,
          label: button.color,
          ground: getComputedStyle(document.body).backgroundColor,
          bg: button.backgroundColor,
        }
      })
      expect(data.align).toBe('center')
      expect(Math.max(...data.offsets)).toBeLessThan(1)
      expect(data.label).toBe(data.ground)
      expect(data.bg).toBe('rgb(37, 211, 102)')
    }
  }
})
test('increased contrast raises the light call button above 4.5 to 1', async ({ page, browserName }) => {
  await open(page)
  await page.emulateMedia({ colorScheme: 'light', contrast: 'more', reducedMotion: 'reduce' })
  const supported = await page.evaluate(() => matchMedia('(prefers-contrast: more)').matches)
  if (!supported) {
    expect(browserName).not.toBe('chromium')
    return
  }
  const swatch = await button(page, 'Create invite').evaluate((el) => {
    const style = getComputedStyle(el)
    return [style.backgroundColor, style.color].map((c) => c.match(/\d+/g)!.slice(0, 3).map(Number))
  })
  const lum = (rgb: number[]) =>
    rgb.reduce(
      (s, n, i) =>
        s + [0.2126, 0.7152, 0.0722][i] * (n <= 10 ? n / 3294.6 : ((n / 255 + 0.055) / 1.055) ** 2.4),
      0,
    )
  expect((lum(swatch[1]) + 0.05) / (lum(swatch[0]) + 0.05)).toBeGreaterThan(4.5)
})
test('clipboard, manual fallback, sharing, replacement, focus and hangup', async ({ page: p }) => {
  await open(p)
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async () => {
          throw new Error('denied')
        },
      },
      configurable: true,
    })
  })
  await p.getByLabel('Your name').press('Enter')
  const first = await code(p)
  await button(p, 'Copy invite link').click()
  const box = p.getByLabel('Share code')
  expect(await box.evaluate((e) => (e as HTMLTextAreaElement).selectionEnd)).toBe(first.length)
  await expect(p.getByText('Copy the selected text and send it privately.')).toBeVisible()
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (s: string) => {
          document.body.dataset.clip = s
        },
      },
    })
  })
  await button(p, 'Copy invite link').click()
  await expect(button(p, 'Copied')).toBeVisible()
  expect(await p.evaluate(() => document.body.dataset.clip)).toBe(first)
  await expect(p.getByRole('alert')).toHaveCount(0)
  await button(p, 'Replace invite').click()
  const second = await code(p)
  expect(second).not.toEqual(first)
  await expect(button(p, 'Copy invite link')).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(button(p, 'Invite someone')).toBeFocused()
  await button(p, 'Invite someone').click()
  expect(await code(p)).toEqual(second)
  await button(p, 'Close').click()
  await button(p, 'End call').click()
  await expect(p.getByLabel('Your name')).toBeFocused()
})
test('system share receives the current link and cancellation does not cause an alert', async ({
  page: p,
}) => {
  await setup(p)
  await p.addInitScript(() =>
    Object.defineProperty(navigator, 'share', {
      value: async (data: ShareData) => {
        document.body.dataset.shared = data.text
        if (document.body.dataset.mode === 'cancel') throw new DOMException('cancelled', 'AbortError')
        if (document.body.dataset.mode === 'fail') throw Error('blocked')
      },
    }),
  )
  await p.goto('/?view=preview')
  await button(p, 'Create invite').click()
  const invite = await code(p)
  for (const mode of ['cancel', 'fail', 'success']) {
    await p.evaluate((m) => (document.body.dataset.mode = m), mode)
    await button(p, 'Share').click()
    expect(await p.evaluate(() => document.body.dataset.shared)).toBe(invite)
    await expect(p.getByRole('alert')).toHaveCount(mode === 'fail' ? 1 : 0)
  }
})
test('an invalid fragment cannot retain a previous invitation', async ({ page: p }) => {
  await open(p)
  const encoded = await encode({ type: 'room', room: token() })
  await p.evaluate((s) => (location.hash = 'ripple=' + s), encoded)
  await expect(button(p, 'Enter')).toBeVisible()
  await p.evaluate(() => (location.hash = 'ripple=broken'))
  await expect(p.getByText(/Invalid invite/)).toBeVisible()
  await expect(button(p, 'Create invite')).toBeVisible()
  expect(new URL(p.url()).hash).toBe('')
})
test('ICE syntax, credential requirements and disabled defaults', async () => {
  expect(iceConfig(false, 'garbage', 'a', 'b')).toEqual([])
  for (const entry of [
    'https://example.invalid',
    'stun:example.invalid:65536',
    'stun:bad..host',
    'turn:host:0',
    'stun:host?transport=udp',
    'turn:user@host',
    'turns:host?transport=udp',
    'stun:host:123456',
    'stun:host/secret',
  ]) {
    expect(() => iceConfig(true, entry, 'a', 'b')).toThrow()
  }
  expect(() => iceConfig(true, 'turn:example.invalid', '', '')).toThrow()
  expect(
    iceConfig(true, 'stun:example.invalid\nturns:example.invalid:5349?transport=tcp', 'test', 'example'),
  ).toHaveLength(2)
  expect(iceConfig(true, defaultStunUrls, '', '')).toEqual([
    {
      urls: [
        'stun:stun.cloudflare.com:3478',
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:3478',
        'stun:global.stun.twilio.com:3478',
      ],
    },
  ])
  await expect(decode('A'.repeat(65000))).rejects.toThrow()
})
test('TURN form validates, locks mid-call and erases credentials on hangup', async ({ page: p }) => {
  await open(p)
  await button(p, 'Settings').click()
  const ice = p.getByRole('switch', { name: 'STUN or TURN' })
  await ice.click()
  await p.getByLabel('Server addresses').fill('turn:127.0.0.1:9')
  await button(p, 'Done').click()
  await expect(p.getByRole('alert')).toContainText('username')
  const name = 'temporary-user'
  const password = token()
  await p.getByLabel('TURN username').fill(name)
  await p.getByLabel('TURN password').fill(password)
  // Inspect the actual configuration passed to each constructor. Remove the
  // test URL at the browser boundary so the suite never contacts a provider.
  await p.evaluate(
    ({ name, password }) => {
      const checked = new WeakSet<RTCPeerConnection>()
      window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
        construct(Type, [config]) {
          const peer = new Type({ ...config, iceServers: [] })
          if (
            config?.iceServers?.some(
              (server: RTCIceServer) => server.username === name && server.credential === password,
            )
          ) {
            checked.add(peer)
            peer.addEventListener('signalingstatechange', () => {
              if (checked.has(peer) && peer.signalingState === 'have-local-offer')
                document.body.dataset.turn = 'configured'
            })
          }
          return peer
        },
      })
    },
    { name, password },
  )
  await button(p, 'Done').click()
  await button(p, 'Create invite').click()
  const offer = JSON.stringify(await decode(await code(p)))
  await expect(p.locator('body')).toHaveAttribute('data-turn', 'configured')
  expect(offer.includes(name) || offer.includes(password)).toBe(false)
  await button(p, 'Close').click()
  await button(p, 'Settings').click()
  await expect(ice).toBeDisabled()
  await button(p, 'Close').click()
  await button(p, 'End call').click()
  await button(p, 'Settings').click()
  await ice.click()
  await expect(p.getByLabel('TURN username')).toHaveValue('')
  await expect(p.getByLabel('TURN password')).toHaveValue('')
})
test('an interrupted answer cannot overwrite a newer call', async ({ browser }) => {
  const visitors = await guests(browser)
  const a = await user(browser, 'Host')
  const b = await user(visitors, 'Guest')
  try {
    await button(a, 'Create invite').click()
    const invitation = await code(a)
    await b.evaluate(() => {
      RTCPeerConnection.prototype.createAnswer = new Proxy(RTCPeerConnection.prototype.createAnswer, {
        apply: () =>
          new Promise<RTCSessionDescriptionInit>((_, reject) => {
            document.body.dataset.pending = 'true'
            window.addEventListener('cancel-test', () => reject(Error('closed')), { once: true })
          }),
      })
    })
    await button(b, 'Use invite').click()
    await b.getByLabel('Invite link').fill(invitation)
    await button(b, 'Join call').click()
    await expect(b.locator('body')).toHaveAttribute('data-pending', 'true')
    await button(b, 'Close').click()
    await button(b, 'End call').click()
    await button(b, 'Create invite').click()
    const current = await code(b)
    await b.evaluate(() => window.dispatchEvent(new Event('cancel-test')))
    await expect(b.getByRole('heading', { name: 'Invite someone' })).toBeVisible()
    expect(await code(b)).toBe(current)
  } finally {
    await a.close()
    await b.close()
  }
})
test('blocked playback is resumable and actual inbound audio advances', async ({ browser }) => {
  const visitors = await guests(browser)
  const a = await user(browser, 'Lake'),
    b = await user(visitors, 'Sky')
  try {
    await a.evaluate(() => {
      const play = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function () {
        if (!this.muted && !document.body.dataset.allow)
          return Promise.reject(new DOMException('tap', 'NotAllowedError'))
        return play.call(this)
      }
    })
    await button(b, 'Microphone').click()
    await button(a, 'Create invite').click()
    await direct(a, b)
    await connected(a, 1)
    await expect(button(a, 'Play media')).toBeVisible()
    await a.evaluate(() => (document.body.dataset.allow = 'true'))
    await button(a, 'Play media').click()
    await expect(button(a, 'Play media')).not.toBeVisible()
    const rx = () =>
      a.evaluate(async () => {
        let packets = 0
        const stats = await window.pcs[0].getStats()
        stats.forEach((r) => {
          if (r.type === 'inbound-rtp' && (r.kind ?? r.mediaType) === 'audio')
            packets += r.packetsReceived
        })
        return packets
      })
    await expect.poll(rx).toBeGreaterThan(0)
    const before = await rx()
    await expect.poll(rx).toBeGreaterThan(before)
    const audioTime = () =>
      a.locator('.tile:not(.local) audio').evaluate((el) => (el as HTMLAudioElement).currentTime)
    const start = await audioTime()
    await expect.poll(audioTime).toBeGreaterThan(start)
    await button(b, 'Camera').click()
    await expect(a.locator('.tile:not(.local).live')).toBeVisible()
  } finally {
    await a.close()
    await b.close()
  }
})

test('browser CSS support covers the tile queries, sizes and motion curve', async ({ page }) => {
  await open(page)
  const results = await page.evaluate(() => {
    const rules = Array.from(document.styleSheets).flatMap((sheet) => Array.from(sheet.cssRules))
    return {
      query: rules.some((rule) => rule.cssText.startsWith('@container')),
      unit: CSS.supports('width', 'min(35cqw,42cqh,128px)'),
      sizing: CSS.supports('container-type', 'size') && CSS.supports('container-type', 'inline-size'),
      curve: CSS.supports('animation-timing-function', 'linear(0,1)'),
      tile: getComputedStyle(document.querySelector('.tile')!).containerType,
    }
  })
  expect(results).toEqual({ query: true, unit: true, sizing: true, curve: true, tile: 'size' })
})
