import { DEFAULT_EVENTS, EVENT_BUYERS, MAX_EVENTS, type FarmEvents } from './events.ts'
import type { Language } from './language.ts'

export const seasonRuleIds = ['dry', 'upkeep', 'market', 'compact', 'events'] as const
export type SeasonRule = (typeof seasonRuleIds)[number]

export const COMPACT_LIMIT: Record<Language, number> = {
  python: 400,
  typescript: 500,
}

export type SeasonRuleInfo = {
  id: SeasonRule
  name: string
  short: string
  effect: string
  tip: string
}

export const seasonRuleInfo: Record<SeasonRule, SeasonRuleInfo> = {
  dry: {
    id: 'dry',
    name: 'Dry climate',
    short: 'Less water',
    effect:
      'Crops use 50% more water each night (38% for starter crops, up to 68% for rice). Rain adds +25 moisture instead of +50.',
    tip: 'Check row.needs_water, weather.rain_moisture and farm.water_use(crop), or invest in irrigation.',
  },
  upkeep: {
    id: 'upkeep',
    name: 'High upkeep',
    short: '2× upkeep from day 1',
    effect:
      'Nightly upkeep starts on day 1 and doubles: $32/row, +$70/row for greenhouses and +$16/row for irrigation.',
    tip: 'Compare farm.margin(crop), keep rows productive and expand only when land pays for itself.',
  },
  market: {
    id: 'market',
    name: 'Tight market',
    short: 'Half demand · 50% surplus',
    effect:
      'Daily full-price market demand is halved (6–11 raw crates, 2–4 finished goods). Extra crates sell at 50% instead of 65%.',
    tip: 'Check farm.demand(item), farm.discount(item) and farm.price(item, days) to spread sales across crops.',
  },
  compact: {
    id: 'compact',
    name: 'Compact code',
    short: `${COMPACT_LIMIT.python} Py / ${COMPACT_LIMIT.typescript} TS tokens`,
    effect: `Every script you run or schedule (including helpers loaded with use()) must fit within ${COMPACT_LIMIT.python} tokens in Python or ${COMPACT_LIMIT.typescript} in TypeScript. Comments and spacing are free.`,
    tip: 'Share tight loops, split roles cleanly across tractors and inspect farm.code_limit.',
  },
  events: {
    id: 'events',
    name: 'More events',
    short: `${MAX_EVENTS} events / week`,
    effect: `Farm events run at ${MAX_EVENTS} per 7-day season (up from ${DEFAULT_EVENTS}): frosts, gales and rush orders arrive every week after buyer ${EVENT_BUYERS}.`,
    tip: 'Watch farm.events and farm.event_tonight(): water to 70% before frost, harvest and park before a gale, and deliver rush orders.',
  },
}

export type SeasonRecord = {
  season: number
  rules: SeasonRule[]
  days: number
  deliveries: number
  missed: number
}

export type SeasonState = {
  season?: number
  rules?: SeasonRule[]
  seasons?: SeasonRecord[]
}

export function isSeasonRule(value: unknown): value is SeasonRule {
  return typeof value === 'string' && (seasonRuleIds as readonly string[]).includes(value)
}

export function asRule(value: string): SeasonRule {
  if (!isSeasonRule(value)) throw Error('Choose a season rule such as Rule.Dry.')
  return value
}

export function normalizeRules(rules?: readonly SeasonRule[]): SeasonRule[] {
  if (!rules?.length) return []
  return seasonRuleIds.filter((id) => rules.includes(id))
}

export const seasonNumber = (farm?: SeasonState) => farm?.season ?? 1

export const activeRules = (farm?: SeasonState): SeasonRule[] =>
  farm?.rules?.length ? normalizeRules(farm.rules) : []

export const hasRule = (farm: SeasonState | undefined, rule: SeasonRule) =>
  !!farm?.rules?.includes(rule)

export const codeLimit = (farm: SeasonState | undefined, language: Language) =>
  hasRule(farm, 'compact') ? COMPACT_LIMIT[language] : null

export function seasonStars(count: number) {
  return count > 0 ? '★'.repeat(count) : ''
}

export function formatRuleList(rules: readonly SeasonRule[]) {
  if (!rules.length) return 'Standard rules'
  return normalizeRules(rules)
    .map((id) => seasonRuleInfo[id].name)
    .join(', ')
}

export function recordedSeasons(
  farm: SeasonState & { served: string[]; day: number; deliveries: number; missed: number },
  totalBuyers: number,
): SeasonRecord[] {
  const existing = farm.seasons ?? []
  const current = seasonNumber(farm)
  if (farm.served.length === totalBuyers && !existing.some((r) => r.season === current)) {
    return [
      ...existing,
      {
        season: current,
        rules: activeRules(farm),
        days: farm.day,
        deliveries: farm.deliveries,
        missed: farm.missed,
      },
    ]
  }
  return existing
}

export function seasonMastery(records: readonly SeasonRecord[]) {
  const cleared = new Set<SeasonRule>()
  let bestRuleCount = 0
  let fastestDays: number | undefined
  for (const record of records) {
    for (const rule of record.rules) cleared.add(rule)
    if (record.rules.length > bestRuleCount) bestRuleCount = record.rules.length
    if (fastestDays === undefined || record.days < fastestDays) fastestDays = record.days
  }
  const clearedRules = seasonRuleIds.filter((id) => cleared.has(id))
  return {
    completed: records.length,
    clearedRules,
    bestRuleCount,
    mastered: bestRuleCount === seasonRuleIds.length,
    fastestDays,
  }
}

function isCount(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
}

function validRuleArray(rules: unknown): rules is SeasonRule[] {
  return (
    Array.isArray(rules) &&
    rules.every(isSeasonRule) &&
    new Set(rules).size === rules.length
  )
}

export function validSeasonState(
  farm: SeasonState & {
    served: string[]
    day: number
    deliveries: number
    missed: number
    events?: FarmEvents
  },
  totalBuyers: number,
) {
  if (farm.season !== undefined && (!isCount(farm.season) || farm.season < 1)) return false
  const current = seasonNumber(farm)
  if (farm.rules !== undefined) {
    if (!validRuleArray(farm.rules)) return false
    if (current === 1 && farm.rules.length > 0) return false
  }
  if (current > 1 && (!farm.rules || farm.rules.length === 0)) return false
  if (hasRule(farm, 'events') && farm.events?.perSeason !== MAX_EVENTS) return false
  if (farm.seasons !== undefined) {
    if (!Array.isArray(farm.seasons)) return false
    let previous = 0
    for (const record of farm.seasons) {
      if (
        !record ||
        typeof record !== 'object' ||
        !isCount(record.season) ||
        record.season <= previous ||
        !validRuleArray(record.rules) ||
        (record.season === 1 && record.rules.length > 0) ||
        (record.season > 1 && record.rules.length === 0) ||
        !isCount(record.days) ||
        record.days < 1 ||
        !isCount(record.deliveries) ||
        record.deliveries < totalBuyers ||
        !isCount(record.missed)
      )
        return false
      previous = record.season
    }
    const last = farm.seasons.at(-1)
    if (last) {
      if (last.season > current) return false
      if (last.season === current) {
        if (
          farm.served.length < totalBuyers ||
          last.days > farm.day ||
          last.deliveries > farm.deliveries ||
          last.missed > farm.missed ||
          normalizeRules(last.rules).join(',') !== activeRules(farm).join(',')
        )
          return false
      }
    }
  }
  return true
}
