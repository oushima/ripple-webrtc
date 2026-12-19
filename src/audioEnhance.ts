// Local Studio Noise Suppression via Web Audio AudioWorklet (runs 100% on-device,
// $0 operating cost, inline module Blob so zero external asset fetches are needed).

const WORKLET_CODE = `
class RippleDenoiserProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.noiseFloor = 0.004;
    this.gain = 1.0;
    this.hpPrevX = 0;
    this.hpPrevY = 0;
    this.enabled = true;
    this.port.onmessage = (e) => {
      if (typeof e.data?.enabled === 'boolean') this.enabled = e.data.enabled;
    };
  }
  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || !input.length || !output || !output.length) return true;
    const chIn = input[0];
    const chOut = output[0];
    if (!this.enabled) {
      for (let ch = 0; ch < output.length; ch++) {
        output[ch].set(input[Math.min(ch, input.length - 1)]);
      }
      return true;
    }
    // 1. Compute frame RMS after 85Hz high-pass de-rumble filter.
    let energy = 0;
    const alpha = 0.985;
    for (let i = 0; i < chIn.length; i++) {
      const x = chIn[i];
      const y = alpha * (this.hpPrevY + x - this.hpPrevX);
      this.hpPrevX = x;
      this.hpPrevY = y;
      chOut[i] = y;
      energy += y * y;
    }
    const rms = Math.sqrt(energy / Math.max(1, chIn.length));
    // 2. Adaptive noise floor tracker (tracks quiet intervals rapidly, resists voice spikes).
    if (rms < this.noiseFloor * 1.6) {
      this.noiseFloor = this.noiseFloor * 0.96 + rms * 0.04;
    } else {
      this.noiseFloor = this.noiseFloor * 0.9992 + rms * 0.0008;
    }
    this.noiseFloor = Math.max(0.0006, Math.min(0.04, this.noiseFloor));

    // 3. Smooth spectral expander / gate (attenuates stationary fan/AC noise without clipping speech).
    const snr = rms / (this.noiseFloor + 1e-6);
    const targetGain = snr > 2.4 ? 1.0 : snr < 1.15 ? 0.06 : 0.06 + ((snr - 1.15) / 1.25) * 0.94;
    const attack = targetGain > this.gain ? 0.35 : 0.045;
    for (let i = 0; i < chOut.length; i++) {
      this.gain += (targetGain - this.gain) * attack;
      chOut[i] *= this.gain;
    }
    for (let ch = 1; ch < output.length; ch++) {
      output[ch].set(chOut);
    }
    return true;
  }
}
registerProcessor('ripple-denoiser', RippleDenoiserProcessor);
`

export interface StudioAudioPipeline {
  track: MediaStreamTrack
  setEnabled: (on: boolean) => void
  stop: () => void
}

export async function createStudioDenoiser(
  rawTrack: MediaStreamTrack,
  initialEnabled = true,
): Promise<StudioAudioPipeline | null> {
  if (typeof AudioContext === 'undefined' || !AudioWorkletNode) return null
  const ctx = new AudioContext({ latencyHint: 'interactive' })
  const blobUrl = URL.createObjectURL(new Blob([WORKLET_CODE], { type: 'application/javascript' }))
  try {
    await ctx.audioWorklet.addModule(blobUrl)
    const src = ctx.createMediaStreamSource(new MediaStream([rawTrack]))
    const node = new AudioWorkletNode(ctx, 'ripple-denoiser')
    node.port.postMessage({ enabled: initialEnabled })
    const dest = ctx.createMediaStreamDestination()
    src.connect(node)
    node.connect(dest)
    const outTrack = dest.stream.getAudioTracks()[0]
    if (!outTrack) {
      void ctx.close()
      return null
    }
    return {
      track: outTrack,
      setEnabled(on: boolean) {
        node.port.postMessage({ enabled: on })
      },
      stop() {
        try {
          src.disconnect()
          node.disconnect()
          outTrack.stop()
        } catch {
          /* ignore */
        }
        void ctx.close().catch(() => {})
      },
    }
  } catch {
    void ctx.close().catch(() => {})
    return null
  } finally {
    URL.revokeObjectURL(blobUrl)
  }
}
