// Original short scores in sixteenth notes. Pitches are MIDI note numbers.
type Note = [step: number, pitch: number, length?: number, accent?: number]
type Voice =
  'pulse' | 'strings' | 'marimba' | 'keys' | 'bell' | 'drop' | 'flute' | 'chip' | 'bass' | 'tick'
type Score = {
  bpm: number
  beats: number
  swing?: number
  parts: Partial<Record<Voice, Note[]>>
}
type Ringtone = Score & { name: string; description: string }
export const tones: Ringtone[] = [
  {
    name: 'Ripple',
    description: 'Pizzicato strings',
    // Short, offline arrangement of the first four bars. The full eight-bar
    // recording is loaded from this build when the line becomes available.
    bpm: 110,
    beats: 16,
    swing: 0.1,
    parts: {
      strings: [
        [0, 74],
        [3, 69, 2, 0.8],
        [6, 78, 2],
        [7, 76, 2, 0.8],
        [10, 73],
        [14, 69, 2, 0.7],
        [16, 72],
        [19, 67, 2, 0.75],
        [22, 76, 2],
        [24, 75],
        [32, 76],
        [35, 71, 2, 0.8],
        [38, 79, 2],
        [39, 78, 2, 0.8],
        [42, 76],
        [46, 73, 2, 0.7],
        [48, 74],
        [51, 69, 2, 0.77],
        [54, 66],
      ],
      bass: [
        [0, 38, 5],
        [6, 45, 3, 0.8],
        [12, 42, 3, 0.7],
        [16, 36, 5],
        [22, 43, 3, 0.8],
        [24, 35, 3],
        [32, 40, 5],
        [38, 47, 3, 0.8],
        [40, 45, 5],
        [46, 43, 3, 0.7],
        [48, 42, 5],
        [54, 45, 3, 0.8],
        [58, 38, 4],
      ],
      keys: [
        [2, 54],
        [2, 61],
        [2, 64],
        [6, 69],
        [11, 61],
        [11, 66],
        [18, 52],
        [18, 59],
        [18, 62],
        [24, 51],
        [24, 57],
        [24, 66],
        [34, 59],
        [34, 62],
        [34, 67],
        [43, 55],
        [43, 61],
        [43, 66],
        [50, 54],
        [50, 61],
        [50, 69],
        [54, 62],
      ],
      flute: [
        [27.5, 66, 1.3, 0.55],
        [29, 69, 1.3, 0.6],
        [30.75, 71, 1.3, 0.75],
        [58, 62, 1.5, 0.7],
        [60, 66, 1, 0.62],
        [61, 69, 1, 0.5],
        [62, 74, 1.4, 0.74],
      ],
    },
  },
  {
    name: 'Soda Pop',
    description: 'Bubbling synth',
    bpm: 132,
    beats: 8,
    parts: {
      drop: [
        [0, 72, 3],
        [2, 79, 2, 0.8],
        [5, 84, 2],
        [6, 86, 3, 0.75],
        [10, 81, 3],
        [12, 79, 3],
        [16, 74, 3],
        [18, 77, 2],
        [21, 81, 2],
        [22, 79, 3],
        [25, 84, 4],
      ],
      bass: [
        [0, 48, 4],
        [6, 55, 2],
        [10, 53, 4],
        [16, 50, 4],
        [22, 43, 3],
        [25, 48, 4],
      ],
      keys: [
        [2, 64, 5],
        [2, 71, 5],
        [12, 60, 4],
        [12, 65, 4],
        [18, 60, 4],
        [18, 67, 4],
        [25, 64, 4],
        [25, 72, 4],
      ],
      tick: [
        [3, 96],
        [8, 89],
        [15, 96],
        [20, 89],
      ],
    },
  },
  {
    name: 'Sunroom',
    description: 'Warm electric piano',
    bpm: 98,
    beats: 8,
    swing: 0.24,
    parts: {
      keys: [
        [0, 57, 8],
        [0, 64, 7],
        [0, 67, 6],
        [0, 72, 6, 2],
        [3, 76, 4, 1.8],
        [6, 79, 6, 2],
        [9, 55, 6],
        [9, 62, 5],
        [9, 65, 6],
        [10, 77, 4, 2],
        [12, 74, 6, 1.8],
        [16, 52, 7],
        [16, 59, 7],
        [16, 62, 7],
        [16, 72, 5, 2],
        [19, 71, 4, 2],
        [22, 67, 6, 2],
        [23, 55, 6],
        [23, 60, 6],
        [23, 64, 6],
      ],
      bell: [
        [6, 79, 4, 0.5],
        [12, 74, 4, 0.48],
        [22, 79, 6, 0.47],
      ],
      bass: [
        [0, 41, 6],
        [6, 48, 2],
        [9, 43, 6],
        [15, 47, 2],
        [16, 48, 7],
        [23, 48, 5],
      ],
      tick: [
        [4, 86],
        [12, 89],
        [20, 86],
      ],
    },
  },
  {
    name: 'Paper Plane',
    description: 'Light flutes',
    bpm: 119,
    beats: 9,
    parts: {
      flute: [
        [0, 76, 4],
        [4, 83, 2],
        [6, 81, 4],
        [10, 78, 2],
        [12, 76, 5],
        [18, 73, 3],
        [21, 76, 3],
        [24, 78, 2],
        [26, 81, 5],
      ],
      marimba: [
        [2, 64],
        [5, 68],
        [8, 71],
        [14, 64],
        [17, 68],
        [20, 69],
        [23, 73],
        [27, 76],
        [29, 81, 2, 0.46],
      ],
      bass: [
        [0, 52, 6],
        [6, 47, 6],
        [12, 49, 6],
        [18, 45, 6],
        [24, 45, 7],
      ],
    },
  },
  {
    name: 'Pocket Arcade',
    description: 'Soft arcade pulses',
    bpm: 142,
    beats: 8,
    parts: {
      chip: [
        [0, 72, 2],
        [2, 75, 2],
        [4, 79, 2],
        [7, 82, 2],
        [9, 79, 2],
        [12, 84, 3],
        [16, 77, 2],
        [18, 80, 2],
        [20, 84, 2],
        [22, 87, 2],
        [25, 86, 2],
        [27, 84, 2],
      ],
      marimba: [
        [0, 60],
        [4, 67],
        [7, 70],
        [12, 72],
        [16, 65],
        [20, 72],
        [24, 67],
        [27, 72],
      ],
      bass: [
        [0, 48, 3],
        [4, 43, 3],
        [8, 46, 3],
        [12, 48, 3],
        [16, 41, 3],
        [20, 44, 3],
        [24, 43, 3],
        [27, 48, 3],
      ],
      tick: [
        [6, 85],
        [14, 85],
        [22, 85],
      ],
    },
  },
  {
    name: 'Bamboo',
    description: 'Hollow wood blocks',
    bpm: 107,
    beats: 8,
    swing: 0.13,
    parts: {
      marimba: [
        [0, 69, 3],
        [3, 76, 2],
        [4, 78, 3],
        [8, 81, 3],
        [11, 76, 3],
        [14, 73, 3],
        [16, 71, 3],
        [19, 73, 2],
        [20, 76, 3],
        [24, 69, 5],
      ],
      flute: [
        [4, 66, 5, 0.58],
        [11, 64, 4, 0.6],
        [20, 64, 5, 0.55],
        [24, 61, 5, 0.6],
      ],
      tick: [
        [2, 81],
        [6, 88],
        [10, 85],
        [13, 86],
        [18, 81],
        [22, 88],
      ],
      bass: [
        [0, 45, 6],
        [8, 42, 5],
        [14, 47, 6],
        [20, 52, 3],
        [24, 45, 4],
      ],
    },
  },
  {
    name: 'Cloud Nine',
    description: 'Floating chimes',
    bpm: 88,
    beats: 7,
    parts: {
      bell: [
        [0, 75, 8],
        [2, 82, 7, 0.65],
        [5, 86, 7],
        [9, 84, 6, 0.75],
        [12, 79, 7],
        [14, 77, 6, 0.7],
        [17, 74, 6],
        [20, 75, 7],
      ],
      keys: [
        [0, 51, 10],
        [0, 58, 9],
        [0, 62, 8],
        [0, 67, 8],
        [9, 44, 10],
        [9, 55, 8],
        [9, 60, 7],
        [9, 63, 8],
        [17, 46, 5],
        [17, 56, 4],
        [20, 51, 7],
        [20, 58, 7],
        [20, 67, 6],
      ],
    },
  },
  {
    name: 'Orbit',
    description: 'Gliding synth bells',
    bpm: 124,
    beats: 8,
    parts: {
      drop: [
        [0, 71, 4],
        [4, 78, 4],
        [7, 83, 3],
        [10, 81, 4],
        [16, 76, 4],
        [20, 79, 4],
        [23, 78, 3],
        [26, 71, 4],
      ],
      bell: [
        [2, 78, 4, 0.55],
        [6, 83, 6, 0.55],
        [12, 86, 5, 0.6],
        [18, 83, 4, 0.6],
        [22, 86, 4, 0.55],
        [26, 83, 5, 0.55],
      ],
      bass: [
        [0, 47, 6],
        [8, 43, 6],
        [16, 40, 6],
        [24, 47, 5],
      ],
      keys: [
        [3, 59, 5],
        [3, 66, 5],
        [11, 55, 5],
        [11, 62, 5],
        [19, 55, 5],
        [19, 64, 5],
        [26, 59, 4],
        [26, 66, 4],
      ],
    },
  },
  {
    name: 'Night Train',
    description: 'Swing and brushed keys',
    bpm: 126,
    beats: 9,
    swing: 0.32,
    parts: {
      keys: [
        [0, 62, 5],
        [0, 65, 6],
        [0, 69, 5],
        [6, 60, 6],
        [6, 63, 6],
        [6, 67, 6],
        [12, 57, 5],
        [12, 60, 5],
        [12, 64, 5],
        [18, 59, 7],
        [18, 62, 7],
        [18, 65, 7],
        [24, 58, 7],
        [24, 62, 7],
        [24, 69, 7],
      ],
      marimba: [
        [0, 77, 3],
        [2, 81, 2],
        [5, 82, 3],
        [8, 79, 4],
        [12, 76, 2],
        [13, 77, 2],
        [16, 72, 4],
        [21, 75, 2],
        [22, 74, 2],
        [24, 70, 6],
      ],
      bass: [
        [0, 46, 5],
        [6, 48, 4],
        [10, 49, 2],
        [12, 50, 6],
        [18, 43, 6],
        [24, 46, 6],
      ],
      tick: [
        [2, 95],
        [6, 89],
        [10, 95],
        [14, 89],
        [18, 95],
        [22, 89],
        [26, 95],
      ],
    },
  },
]
export const defaultTone = tones[0]
const cues = {
  ringback: {
    bpm: 120,
    beats: 8,
    parts: {
      keys: [
        [0, 69, 4],
        [0, 76, 4],
        [5, 71, 4],
        [5, 78, 4],
      ],
      drop: [
        [0, 81, 3, 0.48],
        [5, 83, 3, 0.48],
      ],
    },
  },
  connect: {
    bpm: 160,
    beats: 2,
    parts: {
      marimba: [
        [0, 69],
        [1, 76],
        [2, 80],
        [3, 83, 4],
      ],
      keys: [
        [2, 64, 4],
        [2, 71, 4],
      ],
    },
  },
  end: {
    bpm: 146,
    beats: 2,
    parts: {
      keys: [
        [0, 76, 3, 1.6],
        [1, 71, 3, 1.7],
        [3, 64, 4, 1.6],
      ],
      drop: [[3, 64, 3, 0.5]],
    },
  },
  noAnswer: {
    bpm: 125,
    beats: 1.5,
    parts: {
      pulse: [
        [0, 75, 1],
        [1.5, 75, 1],
        [3, 71, 1.35],
      ],
    },
  },
  unavailable: {
    bpm: 150,
    beats: 2,
    parts: {
      marimba: [
        [0, 71, 2],
        [2, 67, 2],
        [4, 66, 2, 0.65],
      ],
    },
  },
  join: {
    bpm: 168,
    beats: 1.5,
    parts: {
      drop: [
        [0, 74, 2],
        [1, 81, 3],
      ],
    },
  },
  leave: {
    bpm: 168,
    beats: 1.5,
    parts: {
      marimba: [
        [0, 76, 2],
        [2, 69, 3],
      ],
    },
  },
  receive: {
    bpm: 164,
    beats: 1.5,
    parts: {
      drop: [
        [0, 78, 2, 0.85],
        [1, 85, 3, 0.7],
      ],
    },
  },
  sent: {
    bpm: 180,
    beats: 1,
    parts: {
      drop: [
        [0, 74, 2, 0.7],
        [0.75, 78, 2, 0.56],
      ],
    },
  },
  copy: {
    bpm: 180,
    beats: 1,
    parts: {
      marimba: [
        [0, 81, 1.4, 0.75],
        [0.8, 88, 2, 0.52],
      ],
    },
  },
} satisfies Record<string, Score>
export type Cue = keyof typeof cues
export type Sound = Ringtone | Cue
// Frequency ratio, amplitude and decay relative to the fundamental.
const partials: Record<Voice, number[][]> = {
  pulse: [
    [1, 0.17, 1],
    [2, 0.018, 0.82],
  ],
  strings: [
    [1, 0.14, 1],
    [2, 0.095, 0.85],
    [3, 0.072, 0.63],
    [4, 0.048, 0.5],
    [5, 0.025, 0.32],
    [7, 0.028, 0.29],
    [1.006, 0.055, 0.9],
  ],
  marimba: [
    [1, 0.23, 1],
    [2, 0.075, 0.65],
    [4.02, 0.054, 0.26],
    [6.76, 0.025, 0.13],
  ],
  keys: [
    [1, 0.098, 1],
    [2, 0.026, 0.55],
    [3, 0.013, 0.26],
    [1.004, 0.028, 0.73],
  ],
  bell: [
    [1, 0.14, 1],
    [2.012, 0.045, 0.58],
    [3.02, 0.017, 0.32],
    [4.18, 0.013, 0.18],
  ],
  drop: [
    [1, 0.2, 1],
    [2, 0.045, 0.58],
    [3, 0.021, 0.28],
  ],
  flute: [
    [1, 0.15, 1],
    [2, 0.033, 0.65],
    [3, 0.02, 0.72],
    [0.997, 0.035, 1],
  ],
  chip: [
    [1, 0.15, 1],
    [3, 0.046, 0.78],
    [5, 0.025, 0.6],
    [7, 0.011, 0.4],
  ],
  bass: [
    [1, 0.17, 1],
    [2, 0.09, 0.83],
    [3, 0.035, 0.61],
  ],
  tick: [
    [1, 0.047, 1],
    [1.42, 0.027, 0.8],
    [2.6, 0.02, 0.44],
  ],
}

export async function renderSound(sound: Sound) {
  const song: Score = typeof sound === 'string' ? cues[sound] : sound
  const beat = 60 / song.bpm
  const duration = song.beats * beat
  const rate = 32000
  const audio = new OfflineAudioContext(2, Math.ceil(duration * rate), rate)
  const dry = audio.createGain()
  const echo = audio.createDelay(0.4)
  const wet = audio.createGain()
  echo.delayTime.value = beat * 0.375
  wet.gain.value = 0.14
  dry.connect(audio.destination)
  if (sound !== 'noAnswer') dry.connect(echo).connect(wet).connect(audio.destination)
  const stereo: Record<Voice, number> = {
    strings: -0.12,
    pulse: 0,
    marimba: -0.1,
    keys: 0.16,
    drop: 0.12,
    bell: 0.22,
    flute: -0.12,
    chip: -0.16,
    bass: 0,
    tick: -0.29,
  }
  for (const [instrument, notes] of Object.entries(song.parts)) {
    const voice = instrument as Voice
    const pan = audio.createStereoPanner()
    pan.pan.value = stereo[voice]
    pan.connect(dry)
    for (const [step, pitch, length = 3, accent = 1] of notes) {
      const start = ((step + (step % 2 === 1 ? (song.swing ?? 0) : 0)) * beat) / 4
      const hz = 440 * 2 ** ((pitch - 69) / 12)
      for (const [ratio, amp, decay] of partials[voice]) {
        const end = Math.min(duration - 0.012, start + ((length * beat) / 4) * decay)
        const attack = Math.min(
          (end - start) / 4,
          voice === 'flute' ? 0.039 : voice === 'keys' ? 0.012 : 0.004,
        )
        const oscillator = audio.createOscillator()
        const envelope = audio.createGain()
        const frequency = hz * ratio
        const bend = voice === 'drop' ? 0.64 : voice === 'tick' ? 1.31 : voice === 'bass' ? 1.05 : 1
        oscillator.frequency.setValueAtTime(frequency * bend, start)
        if (bend !== 1)
          oscillator.frequency.exponentialRampToValueAtTime(
            frequency,
            start + Math.min(0.046, (end - start) * 0.4),
          )
        const peak = amp * accent
        envelope.gain.setValueAtTime(0, start)
        envelope.gain.linearRampToValueAtTime(peak, start + attack)
        if (voice === 'pulse')
          envelope.gain.linearRampToValueAtTime(peak * 0.75, start + (end - start) * 0.68)
        if (voice === 'chip' || voice === 'flute')
          envelope.gain.linearRampToValueAtTime(peak * 0.73, start + (end - start) * 0.58)
        envelope.gain.exponentialRampToValueAtTime(0.00005, end)
        envelope.gain.linearRampToValueAtTime(0, end + 0.002)
        oscillator.connect(envelope).connect(pan)
        oscillator.start(start)
        oscillator.stop(end + 0.004)
      }
    }
  }
  wet.gain.setValueAtTime(0.14, duration - 0.055)
  wet.gain.linearRampToValueAtTime(0, duration - 0.005)
  return audio.startRendering()
}
