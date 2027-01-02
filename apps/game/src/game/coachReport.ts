import { calendar, type Stock } from './crops.ts'
import { upcomingEvents } from './events.ts'
import { rowNeedsWater, type Farm, type Field } from './farm.ts'
import { capacity, siteIndex, siteName } from './logistics.ts'
import { activeOffer } from './market.ts'
import { toolSpots } from './yard.ts'
import { activeRules, seasonNumber } from './seasons.ts'

// Keep the report valid JSON even on 12-row fields with a full production yard.
// Match the sensor rule used by scripts and the field map.
export const reportLimit = 3000
const crates = (stock: Stock) => Object.fromEntries(Object.entries(stock).filter(([, n]) => n))

export function coachReport(farm: Farm, field: Field, error: string, logs: { text: string }[]) {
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
  }
  // Prefer current state and the actual error over long console messages.
  const context = { ...report, error: error.slice(0, 300) }
  const full = JSON.stringify({ ...context, last: logs.slice(-3).map((l) => l.text.slice(0, 160)) })
  if (full.length <= reportLimit) return full
  const current = JSON.stringify(context)
  if (current.length <= reportLimit) return current
  return JSON.stringify({
    ...report,
    plants: Object.keys(farm.plants),
    served: farm.served.length,
    error: error.slice(0, 120),
  })
}
