// Presenter Overlay: composites the user's live camera (corner bubble or circle)
// onto the active screen-share canvas at 30fps, zero server cost.

export type OverlayMode = 'off' | 'corner' | 'circle'

export interface PresenterCompositor {
  stream: MediaStream
  setMode: (mode: OverlayMode) => void
  setCamera: (track: MediaStreamTrack | null) => void
  stop: () => void
}

export function createPresenterOverlay(
  screenTrack: MediaStreamTrack,
  initialCamera: MediaStreamTrack | null,
  initialMode: OverlayMode = 'corner',
): PresenterCompositor {
  const canvas = document.createElement('canvas')
  canvas.width = 1280
  canvas.height = 720
  const ctx = canvas.getContext('2d', { alpha: false })!

  const screenVideo = document.createElement('video')
  screenVideo.muted = true
  screenVideo.playsInline = true
  screenVideo.srcObject = new MediaStream([screenTrack])
  void screenVideo.play().catch(() => {})

  const camVideo = document.createElement('video')
  camVideo.muted = true
  camVideo.playsInline = true
  let mode: OverlayMode = initialMode
  let hasCamera = false

  function setCamera(track: MediaStreamTrack | null) {
    if (track && track.readyState === 'live') {
      camVideo.srcObject = new MediaStream([track])
      void camVideo.play().catch(() => {})
      hasCamera = true
    } else {
      camVideo.srcObject = null
      hasCamera = false
    }
  }
  setCamera(initialCamera)

  let stopped = false
  let timer = 0

  function draw() {
    if (stopped) return
    const sw = screenVideo.videoWidth || 1280
    const sh = screenVideo.videoHeight || 720
    if (sw > 0 && sh > 0) {
      const scale = Math.min(1, 1920 / Math.max(sw, sh))
      const cw = Math.max(2, Math.round(sw * scale) & ~1)
      const ch = Math.max(2, Math.round(sh * scale) & ~1)
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw
        canvas.height = ch
      }
      ctx.drawImage(screenVideo, 0, 0, cw, ch)

      if (mode !== 'off' && hasCamera && camVideo.readyState >= 2 && camVideo.videoWidth > 0) {
        const margin = Math.round(Math.min(cw, ch) * 0.03)
        if (mode === 'circle') {
          const d = Math.round(Math.min(cw, ch) * 0.24)
          const cx = cw - margin - d / 2
          const cy = ch - margin - d / 2
          ctx.save()
          ctx.shadowColor = 'rgba(0,0,0,0.45)'
          ctx.shadowBlur = 18
          ctx.beginPath()
          ctx.arc(cx, cy, d / 2, 0, Math.PI * 2)
          ctx.closePath()
          ctx.fillStyle = '#0c0d10'
          ctx.fill()
          ctx.clip()
          const aspect = camVideo.videoWidth / camVideo.videoHeight
          const dw = aspect >= 1 ? d * aspect : d
          const dh = aspect >= 1 ? d : d / aspect
          ctx.drawImage(camVideo, cx - dw / 2, cy - dh / 2, dw, dh)
          ctx.restore()
          ctx.save()
          ctx.strokeStyle = 'rgba(255,255,255,0.85)'
          ctx.lineWidth = Math.max(2, Math.round(d * 0.02))
          ctx.beginPath()
          ctx.arc(cx, cy, d / 2 - 1, 0, Math.PI * 2)
          ctx.stroke()
          ctx.restore()
        } else {
          const pw = Math.round(cw * 0.22)
          const ph = Math.round((pw * 9) / 16)
          const px = cw - margin - pw
          const py = ch - margin - ph
          const r = Math.round(Math.min(pw, ph) * 0.14)
          ctx.save()
          ctx.shadowColor = 'rgba(0,0,0,0.45)'
          ctx.shadowBlur = 18
          ctx.beginPath()
          ctx.roundRect(px, py, pw, ph, r)
          ctx.fillStyle = '#0c0d10'
          ctx.fill()
          ctx.clip()
          const aspect = camVideo.videoWidth / camVideo.videoHeight
          const targetAspect = pw / ph
          const dw = aspect > targetAspect ? ph * aspect : pw
          const dh = aspect > targetAspect ? ph : pw / aspect
          ctx.drawImage(camVideo, px + (pw - dw) / 2, py + (ph - dh) / 2, dw, dh)
          ctx.restore()
          ctx.save()
          ctx.strokeStyle = 'rgba(255,255,255,0.75)'
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.roundRect(px, py, pw, ph, r)
          ctx.stroke()
          ctx.restore()
        }
      }
    }
    timer = window.setTimeout(draw, 33)
  }

  draw()
  const stream = canvas.captureStream(30)
  const outTrack = stream.getVideoTracks()[0]
  if (outTrack && 'contentHint' in outTrack) outTrack.contentHint = 'detail'

  return {
    stream,
    setMode(next) {
      mode = next
    },
    setCamera,
    stop() {
      stopped = true
      clearTimeout(timer)
      stream.getTracks().forEach((t) => t.stop())
      screenVideo.srcObject = null
      camVideo.srcObject = null
    },
  }
}
