import { DAYS_SHOWN } from './cashFlow.ts'
import { items, type Item } from './industry.ts'
import { discount, type Market } from './market.ts'

export const STALL_DAYS = DAYS_SHOWN - 1

/**
 * Selling one crop every day pushes its price down until it no longer covers
 * seed and upkeep. Judge finished days only. Gear and aid are not farm income.
 */
export function incomeStall(market: Market): { item: Item; cut: number; net: number } | undefined {
  if (market.served.length < 3) return
  const days = (market.cashFlow ?? []).filter((entry) => entry.day < market.day)
  // Shorter histories may only show the seed for a crop that is still growing.
  if (!days.length || days[0].day > market.day - STALL_DAYS) return
  const income = days.reduce((sum, day) => sum + day.orders + day.sales, 0)
  const costs = days.reduce((sum, day) => sum + day.seed + day.operations, 0)
  const item = items.reduce((a, b) => (discount(market, b) > discount(market, a) ? b : a))
  const cut = discount(market, item)
  // A tenth above costs is still a standstill: prices drift that much in a week.
  if (cut < 40 || income > costs * 1.1) return
  return { item, cut, net: income - costs }
}
