export const FILTERS = [
  ['None', 0, 0, 0],
  ['Soft', 60, 10, 5],
  ['Studio', 15, 38, 12],
  ['Golden', 10, 10, 75],
  ['Daylight', 0, 25, 0],
  ['Glow', 60, 36, 32],
  ['Sunset', 28, 18, 98],
  ['Portrait', 32, 8, 24],
] as const

export type FilterPreset = (typeof FILTERS)[number]

export function filterSettings([, Polish, Lighting, Warmth]: FilterPreset) {
  return { Polish, Lighting, Warmth }
}
