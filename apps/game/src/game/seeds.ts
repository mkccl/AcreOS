import { seasonDays, seasons, soils, type Soil } from './crops.ts'

// A farm without a seed keeps the original fixed weather, soil, prices and orders.
export type Seed = string | undefined
export const MAX_SEED = 16

/** The canonical spelling of a typed or pasted seed, or '' when it is not one. */
export function parseSeed(text: string) {
  const seed = text.trim().toUpperCase().replace(/\s+/g, '-')
  return /^[A-Z0-9-]+$/.test(seed) && seed.length <= MAX_SEED ? seed : ''
}

// 32 characters without the easily confused 0, 1, I and O.
const letters = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const randomSeed = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => letters[n % 32]).join('')

// Every topic has its own sequence, so a new roll for one never shifts another.
// Integer math keeps the results identical in every browser. Math.sin need not be.
export function dice(seed: string, topic: string) {
  let state = 2166136261
  for (const char of seed + '/' + topic) state = Math.imul(state ^ char.charCodeAt(0), 16777619)
  return (sides: number) => {
    state = (state + 0x6d2b79f5) | 0
    let n = Math.imul(state ^ (state >>> 15), 1 | state)
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n
    return Math.floor((((n ^ (n >>> 14)) >>> 0) / 2 ** 32) * sides)
  }
}

export function shuffle<T>(list: readonly T[], roll: (sides: number) => number) {
  const result = [...list]
  for (let i = result.length - 1; i > 0; i--) {
    const j = roll(i + 1)
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

// Everything below is a pure function of its key. The cache only saves time.
export function remember<T>(build: (key: string) => T) {
  const cache = new Map<string, T>()
  return (key: string) => {
    let value = cache.get(key)
    if (value === undefined) {
      if (cache.size >= 200) cache.clear()
      cache.set(key, (value = build(key)))
    }
    return value
  }
}

const rainNights = remember((key) => {
  const roll = dice(key, 'rain')
  const firstYear = key.endsWith('/1')
  return new Set(
    seasons.flatMap((_, season) => {
      // Like the fixed calendar, the first five nights of a new farm stay dry.
      const dry = firstYear && season === 0 ? 5 : 0
      const days = Array.from({ length: seasonDays - dry }, (_, i) => season * seasonDays + dry + i)
      return shuffle(days, roll).slice(0, 1 + roll(3))
    }),
  )
})
/** One to three rainy nights per season. `offset` counts days from the start of the year. */
export const rains = (seed: string, year: number, offset: number) =>
  rainNights(seed + '/' + year).has(offset)

const fieldSoil = remember((key) => {
  const [seed, group, place] = key.split('/')
  // Each group of three fields has one field that is mostly loam, sand or clay.
  const main = shuffle(soils, dice(seed, 'fields' + group))[Number(place)]
  const roll = dice(seed, 'soil' + group + place)
  const [second, third] = shuffle(
    soils.filter((soil) => soil !== main),
    roll,
  )
  // Both halves of a full field contain every soil, so any crop has a suitable row.
  const half = [main, main, main, second, second, third]
  return [...shuffle(half, roll), ...shuffle(half, roll)]
})
export const seededSoil = (seed: string, field: number, row: number): Soil =>
  fieldSoil([seed, Math.floor(field / 3), field % 3].join('/'))[row]
