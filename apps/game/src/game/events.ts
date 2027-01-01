import { calendar, cropInfo, crops, inSeason, seasonDays, type Crop } from './crops.ts'
import { dice, remember, shuffle } from './seeds.ts'

// Events are a pure function of the seed, the frequency and the day, like the rain.
// The farm only records when they began and which rush order it has already filled.
export const eventKinds = ['frost', 'gale', 'rush'] as const
export type EventKind = (typeof eventKinds)[number]
export const eventNames = { frost: 'Frost', gale: 'Gale', rush: 'Rush order' }

/** Events per seven-day season. A harder mode can raise this up to three. */
export const DEFAULT_EVENTS = 2
export const MAX_EVENTS = 3
/** Events begin once a farm has supplied this many buyers. */
export const EVENT_BUYERS = 3
/** Days of warning before the night of a frost or gale, or the last day of a rush order. */
export const notice: Record<EventKind, number> = { frost: 3, gale: 3, rush: 5 }
export const FROST_MOISTURE = 70
export const FROST_DELAY = 2
export const GALE_REPAIR = 3 * 60

export type FarmEvents = {
  perSeason: number
  // The day events were first allowed. Every later one still gets its full notice.
  from?: number
  // The last day of the latest rush order this farm delivered.
  rushed?: number
}
export type Rush = { crop: Crop; crates: number; reward: number }
export type FarmEvent = { kind: EventKind; day: number; rush?: Rush }
type Source = { day: number; seed?: string; events?: FarmEvents }

// Preserve the seeded rush rotation from before specialty upgrades were retired.
// A full notice period always leaves time to grow the crop from seed.
const rushCrops = crops.filter((crop) => {
  const { unlock, days } = cropInfo[crop]
  return unlock <= EVENT_BUYERS && crop !== 'potato' && days < notice.rush
})

const seasonEvents = remember((key) => {
  const [seed, frequency, number] = key.split('/')
  const perSeason = Number(frequency)
  const season = Number(number)
  const roll = dice(seed, 'events/' + season)
  const start = season * seasonDays + 1
  const summer = calendar(start, seed || undefined).season === 'summer'
  // Summer has no frost. Only the highest frequency needs a third event, a second gale.
  const kinds = summer
    ? [...shuffle<EventKind>(['gale', 'rush'], roll), 'gale' as const]
    : shuffle<EventKind>(['frost', 'gale', 'rush'], roll)
  // Equal slots that never use their first day keep a free night between two events.
  const slot = Math.floor(seasonDays / perSeason)
  const picked = kinds.slice(0, perSeason)
  // A rush order comes last and ends on the sixth day or the fifth, so two are never open at once.
  const last = (kind: EventKind) => Number(kind === 'rush')
  return picked
    .sort((a, b) => last(a) - last(b))
    .map((drawn, i): FarmEvent => {
      const first = start + i * slot + 1
      const rolled = roll(slot - 1)
      const nights = Array.from({ length: slot - 1 }, (_, n) => first + ((rolled + n) % (slot - 1)))
      // Frost needs a clear night. A slot without one brings a gale.
      const clear = nights.find((night) => !calendar(night, seed || undefined).rain)
      const kind = drawn === 'frost' && !clear ? 'gale' : drawn
      if (kind === 'frost') return { kind, day: clear! }
      if (kind === 'gale') return { kind, day: nights[0] }
      const day = nights.find((night) => night === start + 4 || night === start + 5)!
      const sown = Math.max(1, day - notice.rush)
      const pool = rushCrops.filter((crop) => inSeason(crop, sown) && inSeason(crop, sown + 1))
      const crop = pool[roll(pool.length)]
      // One planting of four to six rows fills it. It pays twice the usual price.
      const crates = (4 + roll(3)) * cropInfo[crop].crates
      return { kind, day, rush: { crop, crates, reward: crates * cropInfo[crop].price * 2 } }
    })
})

/** Announced events that have not passed, soonest first. Empty on farms without events. */
export function upcomingEvents({ day, seed, events }: Source): FarmEvent[] {
  const from = events?.from
  if (!events || from === undefined) return []
  const season = Math.floor((day - 1) / seasonDays)
  // No notice is longer than a season.
  return [season, season + 1]
    .flatMap((n) => seasonEvents([seed ?? '', events.perSeason, n].join('/')))
    .filter((event) => {
      const announced = event.day - notice[event.kind]
      return (
        event.day >= day &&
        announced <= day &&
        announced >= from &&
        !(event.kind === 'rush' && event.day <= (events.rushed ?? 0))
      )
    })
}

/** A frost or gale that strikes tonight, or a rush order that ends today. */
export const eventTonight = (farm: Source, kind: EventKind) =>
  upcomingEvents(farm).some((event) => event.kind === kind && event.day === farm.day)

export const rushOrder = (farm: Source) => upcomingEvents(farm).find((event) => event.rush)
export const sowRushBy = ({ day, rush }: FarmEvent) => (rush ? day - cropInfo[rush.crop].days : 0)

export function asEvent(name: string) {
  const kind = name as EventKind
  if (!eventKinds.includes(kind)) throw Error('Choose an event such as FarmEvent.Frost.')
  return kind
}

/** Let events begin once enough buyers are supplied. Changes nothing on farms without them. */
export function beginEvents<T extends Source & { served: string[] }>(farm: T): T {
  const { events } = farm
  if (!events || events.from !== undefined || farm.served.length < EVENT_BUYERS) return farm
  return { ...farm, events: { ...events, from: farm.day } }
}
/** Add events to an existing farm. */
export const addEvents = <T extends Source & { served: string[] }>(farm: T): T =>
  farm.events ? farm : beginEvents({ ...farm, events: { perSeason: DEFAULT_EVENTS } })

const isInteger = (n: unknown, min: number, max: number) =>
  Number.isInteger(n) && (n as number) >= min && (n as number) <= max
export const validFrequency = (n: unknown) => n === undefined || isInteger(n, 1, MAX_EVENTS)
export function validEvents({ day, events, served }: Source & { served: string[] }) {
  if (events === undefined) return true
  if (!events || !isInteger(events.perSeason, 1, MAX_EVENTS)) return false
  const { from, rushed } = events
  if (from === undefined) return served.length < EVENT_BUYERS && rushed === undefined
  return (
    served.length >= EVENT_BUYERS &&
    isInteger(from, 1, day) &&
    (rushed === undefined || isInteger(rushed, from, day + notice.rush))
  )
}
