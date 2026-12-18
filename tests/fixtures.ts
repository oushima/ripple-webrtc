import { test as base, expect, chromium, type Page, type Browser } from '@playwright/test'

declare global {
  interface Window {
    pcs: RTCPeerConnection[]
    sources: MediaStreamTrack[]
    offers: boolean[]
    sockets: WebSocket[]
    lines: WebSocket[]
    joinIds: string[]
    channels: RTCDataChannel[]
  }
}

// WebKit's isolated test processes cannot resolve each other's mDNS-only
// candidates on this host. Exercise interoperability with two Chromium peers.
let companion: Browser | undefined
async function guests(browser: Browser) {
  if (browser.browserType().name() !== 'webkit') return browser
  companion = await chromium.launch({
    args: ['--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
  return companion
}
const errors: string[] = []
export const test = base.extend<{ checkBrowser: void }>({
  checkBrowser: [
    async ({ browser }, use) => {
      errors.length = 0
      if (!browser.isConnected()) throw Error('Browser disconnected')
      await use()
      await companion?.close()
      companion = undefined
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
})
async function setup(p: Page) {
  p.on('pageerror', (e) => errors.push(e.message + ' ' + (e.stack ?? '')))
  p.on('console', (e) => {
    if (['warning', 'error'].includes(e.type()))
      errors.push(e.text() + ' ' + JSON.stringify(e.location()))
  })
  await p.addInitScript(() => {
    window.pcs = []
    window.sources = []
    window.offers = []
    window.sockets = []
    window.lines = []
    window.joinIds = []
    window.channels = []
    const pc = window.RTCPeerConnection
    if (pc)
      window.RTCPeerConnection = class extends pc {
        constructor(config?: RTCConfiguration) {
          super(config)
          window.pcs.push(this)
          this.addEventListener('datachannel', (e) => {
            if (e.channel.label === 'ripple') window.channels.push(e.channel)
          })
          this.createDataChannel = new Proxy(this.createDataChannel, {
            apply(fn, ctx, args) {
              const dc = Reflect.apply(fn, ctx, args)
              if (dc.label === 'ripple') window.channels.push(dc)
              return dc
            },
          })
          this.createOffer = new Proxy(this.createOffer, {
            apply(target, ctx, args) {
              window.offers.push(!!args[0]?.iceRestart)
              return Reflect.apply(target, ctx, args)
            },
          })
        }
      } as typeof RTCPeerConnection
    window.WebSocket = class extends WebSocket {
      send(data: Parameters<WebSocket['send']>[0]) {
        if (typeof data === 'string') {
          const msg = JSON.parse(data)
          if (msg.type === 'join') {
            window.joinIds.push(msg.id)
            window.sockets.push(this)
          }
          if (msg.type === 'listen') window.lines.push(this)
        }
        super.send(data)
      }
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
      }
    }
    // Keep browser automation silent, including WebKit. The synthetic mic
    // uses a MediaStream destination and must still deliver its test tone.
    const connect = AudioNode.prototype.connect
    AudioNode.prototype.connect = new Proxy(connect, {
      apply(fn, self, args) {
        if (args[0] instanceof AudioDestinationNode && self.context instanceof AudioContext) {
          const silent = self.context.createGain()
          silent.gain.value = 0
          Reflect.apply(fn, silent, [args[0]])
          Reflect.apply(fn, self, [silent])
          return args[0]
        }
        return Reflect.apply(fn, self, args)
      },
    })
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function () {
      this.volume = 0
      return play.call(this)
    }
    if (navigator.mediaDevices) {
      if (/AppleWebKit/.test(navigator.userAgent) && !/Chrom/.test(navigator.userAgent)) {
        Object.defineProperty(navigator, 'mediaDevices', {
          configurable: true,
          value: {
            enumerateDevices: async () => [],
            getUserMedia: async (c?: MediaStreamConstraints) => {
              if (c?.audio) {
                // A disconnected destination can emit no RTP at all in WebKit.
                // The oscillator feeds the synthetic stream only, never the speakers.
                const audio = new AudioContext()
                const output = audio.createMediaStreamDestination()
                const tone = audio.createOscillator()
                tone.connect(output)
                tone.start()
                await audio.resume()
                const timer = setInterval(() => {
                  if (output.stream.active) return
                  clearInterval(timer)
                  tone.stop()
                  void audio.close()
                }, 200)
                return output.stream
              }
              const canvas = document.createElement('canvas')
              canvas.width = 960
              canvas.height = 540
              const ctx = canvas.getContext('2d')!
              const stream = canvas.captureStream(12)
              const timer = setInterval(() => {
                if (!stream.active) {
                  clearInterval(timer)
                  return
                }
                ctx.fillStyle = 'rgb(10,100,150)'
                ctx.fillRect(0, 0, 960, 540)
                ctx.fillText(String(performance.now()), 90, 50)
              }, 85)
              return stream
            },
          },
        })
      }
      const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async (c) => {
        const stream = await capture(c)
        window.sources.push(...stream.getTracks())
        return stream
      }
    }
  })
}
const button = (p: Page, name: string) => {
  const key: Record<string, RegExp> = {
    'Call layout': /^Call layout/,
    Microphone: /^(Microphone|Mute|Unmute)$/,
    Camera: /^(Camera|Start video|Stop video)$/,
    'Remove disconnected participant': /^Remove disconnected participant/,
  }
  return p.getByRole('button', { name: key[name] ?? name, exact: true })
}
async function user(browser: Browser, name: string, link = '/?view=preview') {
  const p = await browser.newPage(
    browser === companion
      ? { baseURL: 'http://127.0.0.1:4297', permissions: ['camera', 'microphone'] }
      : undefined,
  )
  await setup(p)
  await p.goto(link)
  await p.getByLabel('Your name').fill(name)
  return p
}
async function code(p: Page) {
  const box = p.getByLabel('Share code')
  await expect(box).toBeVisible()
  return box.inputValue()
}
async function direct(a: Page, b: Page) {
  const link = await code(a)
  await button(b, 'Use invite').click()
  await b.getByLabel('Invite link').fill(link)
  await button(b, 'Join call').click()
  const reply = await code(b)
  await button(a, 'Use a manual reply').click()
  await a.getByLabel('Their reply').fill(reply)
  await button(a, 'Connect').click()
  await expect(a.locator('dialog')).not.toBeVisible()
  await expect(b.locator('dialog')).not.toBeVisible()
}
async function connected(p: Page, count: number) {
  await expect
    .poll(() => p.evaluate(() => window.pcs.filter((pc) => pc.connectionState === 'connected').length))
    .toBe(count)
  await expect(p.locator('.tile:not(.local)')).toHaveCount(count)
  await expect(p.locator('.status')).toHaveCount(0)
}

export { expect, guests, button, user, code, direct, connected, setup, type Page }
