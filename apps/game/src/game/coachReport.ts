import { calendar, type Stock } from './crops.ts'
import { upcomingEvents } from './events.ts'
import { rowNeedsWater, type Farm, type Field, type Program } from './farm.ts'
import { capacity, siteIndex, siteName } from './logistics.ts'
import { activeOffer } from './market.ts'
import { runSummary, type RunHistory } from './runHistory.ts'
import { toolSpots } from './yard.ts'
import { activeRules, seasonNumber } from './seasons.ts'

// Keep the report valid JSON even on 12-row fields with a full production yard.
// Match the sensor rule used by scripts and the field map.
export const reportLimit = 8000
const crates = (stock: Stock) => Object.fromEntries(Object.entries(stock).filter(([, n]) => n))

type Log = { text: string; tone?: string }
export type ReportExtras = {
  run?: RunHistory
  code?: string
  // Farm plans compare every field and its assigned plan.
  plans?: Program[]
}

function fieldOverview(farm: Farm, plans: Program[]) {
  return farm.fields.map((f) => {
    const count = (state: string) => f.rows.filter((r) => r.state === state).length
    return {
      index: f.id,
      name: f.name,
      priority: f.priority ?? f.id + 1,
      plan:
        plans.find((p) => (!p.role || p.role === 'field') && p.fields.includes(f.id))?.name ?? null,
      soil: count('soil'),
      tilled: count('tilled'),
      growing: count('growing'),
      ripe: count('ripe'),
      dry: f.rows.filter((r) => rowNeedsWater(r, farm)).length,
    }
  })
}

function history(logs: Log[], { run, code = '' }: ReportExtras, detail: number) {
  const keep = (n: number) => Math.max(1, Math.round(n * detail))
  const text = (l: Log) => l.text.slice(0, 160)
  const errors = [
    ...new Set(
      logs
        .filter((l) => l.tone === 'error')
        .map(text)
        .reverse(),
    ),
  ]
    .slice(0, keep(5))
    .reverse()
  return {
    ...(run && { run: runSummary(run, code, detail) }),
    ...(errors.length > 0 && { recentErrors: errors }),
    last: logs.slice(-keep(12)).map(text),
  }
}

export function coachReport(
  farm: Farm,
  field: Field,
  error: string,
  logs: Log[],
  extras: ReportExtras = {},
) {
  const { rows, stubble, ...tractor } = field
  const depot = farm.depots[siteIndex(field.id)]
  const season = seasonNumber(farm)
  const rules = activeRules(farm)
  const report = {
    day: farm.day,
    ...(season > 1 && { season }),
    ...(rules.length > 0 && { rules }),
    weather: calendar(farm.day, farm.seed),
    events: farm.events && upcomingEvents(farm),
    ...(farm.workspace && { computer: true }),
    balance: farm.balance,
    order: farm.contract && { ...farm.contract, needs: activeOffer(farm)?.needs },
    site: siteName(field.id),
    field: tractor,
    in_garage: field.last === -1,
    ...(farm.parking && { tool_spots: toolSpots(farm, field.id) }),
    columns:
      'state,crop,readyDay,moisture,soil,fertility,weeds,previous,completedSections,paidSeed,care',
    rows: rows.map((r) => [
      r.state,
      r.crop,
      r.readyDay,
      field.sensor ? r.moisture : rowNeedsWater(r, farm) ? 'dry' : null,
      r.soil,
      r.fertility,
      r.weeds,
      r.previous,
      r.progress?.sections,
      r.progress?.seed,
      r.progress?.care,
    ]),
    capacity: capacity(farm),
    stock: crates(farm.stock),
    depot: depot && { stock: crates(depot.stock), auto: depot.auto, hauled: depot.hauled },
    plants: farm.plants,
    served: farm.served,
    ...(extras.plans && { fields: fieldOverview(farm, extras.plans) }),
  }
  // Prefer current state and the actual error over long console messages.
  const context = { ...report, error: error.slice(0, 500) }
  for (const detail of [1, 0.5, 0.25]) {
    const full = JSON.stringify({ ...context, ...history(logs, extras, detail) })
    if (full.length <= reportLimit) return full
  }
  const current = JSON.stringify(context)
  if (current.length <= reportLimit) return current
  const trimmed = JSON.stringify({
    ...report,
    plants: Object.keys(farm.plants),
    served: farm.served.length,
    error: error.slice(0, 120),
  })
  if (trimmed.length <= reportLimit) return trimmed
  return JSON.stringify({
    day: farm.day,
    ...(farm.workspace && { computer: true }),
    balance: farm.balance,
    ...(farm.parking && { tool_spots: toolSpots(farm, field.id) }),
    rows: rows.map((r) => [r.state, r.crop]),
    columns: 'state,crop',
    error: error.slice(0, 120),
  })
}
