import type { Market } from './market.ts'

export const DAYS_SHOWN = 7
const categories = [
  'orders',
  'sales',
  'seed',
  'purchases',
  'operations',
  'aid',
  'devFunds',
] as const
type Category = (typeof categories)[number]
export type CashDay = { day: number } & Record<Exclude<Category, 'aid' | 'devFunds'>, number> & {
    aid?: number
    devFunds?: number
  }

const empty = (day: number): CashDay => ({
  day,
  orders: 0,
  sales: 0,
  seed: 0,
  purchases: 0,
  operations: 0,
  aid: 0,
})

// Keep the balance and its breakdown in the same immutable snapshot. A cancelled
// preview or a rolled-back routine then discards both, including partial sowing.
export function postCash<T extends Market>(market: T, category: Category, amount: number): T {
  if (!amount) return market
  const { day, balance, cashFlow = [] } = market
  const today = cashFlow.at(-1)
  const history = today?.day === day ? cashFlow.slice(0, -1) : cashFlow
  const entry = today?.day === day ? today : empty(day)
  const income =
    category === 'aid' || category === 'orders' || category === 'sales' || category === 'devFunds'
  return {
    ...market,
    balance: balance + (income ? amount : -amount),
    cashFlow: [...history, { ...entry, [category]: (entry[category] ?? 0) + amount }],
  }
}

export function validCashFlow(market: Market) {
  const { cashFlow, day } = market
  if (cashFlow === undefined) return true
  if (!Array.isArray(cashFlow) || cashFlow.length > DAYS_SHOWN) return false
  let previous = Math.max(0, day - DAYS_SHOWN)
  for (const entry of cashFlow) {
    if (!Number.isSafeInteger(entry?.day) || entry.day <= previous || entry.day > day) return false
    if (
      !categories.every(
        (key) =>
          ((key === 'aid' || key === 'devFunds') && entry[key] === undefined) ||
          (Number.isSafeInteger(entry[key]) && (key === 'devFunds' || entry[key]! >= 0)),
      )
    )
      return false
    previous = entry.day
  }
  return true
}

// The year chart keeps one number per completed day. Derive it from
// the same postings as the detailed seven-day statement.
function dailyAmounts(entry: CashDay) {
  const income = entry.orders + entry.sales + (entry.aid ?? 0) + Math.max(0, entry.devFunds ?? 0)
  const costs = entry.seed + entry.purchases + entry.operations - Math.min(0, entry.devFunds ?? 0)
  return { income, costs, net: income - costs }
}

export function todayNet(market: Market) {
  const entry = market.cashFlow?.at(-1)
  return entry?.day === market.day ? dailyAmounts(entry).net : 0
}

export function cashStatement(market: Market) {
  const days = []
  const totals = empty(market.day)
  let closing = market.balance
  const { cashFlow = [] } = market
  // Earlier versions stored only the balance. Do not invent a history before
  // the first recorded transaction on an existing farm.
  const first = Math.max(market.day - DAYS_SHOWN + 1, cashFlow[0]?.day ?? market.day)
  for (let day = market.day; day >= first; day--) {
    const entry = cashFlow.find((item) => item.day === day) ?? empty(day)
    for (const key of categories) totals[key] = (totals[key] ?? 0) + (entry[key] ?? 0)
    const { income, costs, net } = dailyAmounts(entry)
    days.push({ ...entry, income, costs, net, closing })
    closing -= net
  }
  return { days: days.reverse(), totals, net: market.balance - closing }
}
