import { DAYS_SHOWN, postCash, type CashDay } from './cashFlow.ts'
import { cropInfo, crops, emptyStock, type Crop, type Stock } from './crops.ts'
export { cropInfo, crops, emptyStock, type Crop, type Stock } from './crops.ts'

export type Lot = { crop: Crop; count: number; expires: number }

export interface Market {
  day: number
  balance: number
  cashFlow?: CashDay[]
  stock: Stock
  lots: Lot[]
  spoiled: number
  silo: boolean
  deliveries: number
  missed: number
  served: string[]
  contract: { id: string; due: number } | null
  // A buyer collects at most once per pickup window, even if a renewal is cancelled.
  availableFrom: Record<string, number>
}

export type Offer = {
  id: string
  name: string
  needs: Partial<Stock>
  days: number
  reward: number
  unlock: number
  recurring: boolean
}

export const offers: Offer[] = [
  {
    id: 'bakery',
    name: 'Local bakery',
    needs: { wheat: 6 },
    days: 3,
    reward: 800,
    unlock: 0,
    recurring: false,
  },
  {
    id: 'stand',
    name: 'Roadside stand',
    needs: { wheat: 4 },
    days: 2,
    reward: 520,
    unlock: 0,
    recurring: false,
  },
  {
    id: 'grocer',
    name: 'Village grocer',
    needs: { carrot: 10 },
    days: 5,
    reward: 1800,
    unlock: 1,
    recurring: false,
  },
  {
    id: 'bistro',
    name: 'Harvest bistro',
    needs: { wheat: 6, carrot: 4 },
    days: 5,
    reward: 1600,
    unlock: 1,
    recurring: false,
  },
  {
    id: 'grain',
    name: 'Grain supplier',
    needs: { wheat: 30 },
    days: 7,
    reward: 4000,
    unlock: 2,
    recurring: false,
  },
  {
    id: 'supermarket',
    name: 'Supermarket',
    needs: { carrot: 5, corn: 5 },
    days: 3,
    reward: 2500,
    unlock: 2,
    recurring: true,
  },
  {
    id: 'distributor',
    name: 'Regional distributor',
    needs: { wheat: 40, carrot: 30, corn: 30 },
    days: 14,
    reward: 19500,
    unlock: 4,
    recurring: false,
  },
  {
    id: 'cooperative',
    name: 'Growers’ co-op',
    needs: { soybean: 6, sunflower: 6 },
    days: 9,
    reward: 2100,
    unlock: 3,
    recurring: false,
  },
  {
    id: 'maltster',
    name: 'Malt house',
    needs: { barley: 10, oats: 8 },
    days: 12,
    reward: 2450,
    unlock: 3,
    recurring: false,
  },
  {
    id: 'kitchen',
    name: 'School kitchen',
    needs: { potato: 12, pea: 8 },
    days: 14,
    reward: 3100,
    unlock: 3,
    recurring: false,
  },
  {
    id: 'salad',
    name: 'Salad bar',
    needs: { tomato: 6, lettuce: 6, onion: 4 },
    days: 9,
    reward: 2750,
    unlock: 4,
    recurring: false,
  },
  {
    id: 'paddy',
    name: 'Rice merchant',
    needs: { rice: 24 },
    days: 9,
    reward: 5100,
    unlock: 4,
    recurring: false,
  },
  {
    id: 'orchard',
    name: 'Fruit market',
    needs: { strawberry: 6, apple: 12 },
    days: 12,
    reward: 5700,
    unlock: 6,
    recurring: false,
  },
]

const priceWave: Partial<Record<Crop, { period: number; offset: number }>> = {
  wheat: { period: 7, offset: 0 },
  carrot: { period: 9, offset: 2 },
  corn: { period: 11, offset: 5 },
}

const BASE_CAPACITY = 24
const SILO_CAPACITY = 150

function isCrop(value: unknown): value is Crop {
  return typeof value === 'string' && crops.includes(value as Crop)
}

function assertCrop(crop: Crop): void {
  if (!isCrop(crop)) {
    throw new Error(`Unknown crop "${String(crop)}". Expected one of: ${crops.join(', ')}.`)
  }
}

function assertPositiveInt(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive whole number.`)
  }
}

export function dueDay(day: number, offer: Offer): number {
  // Allow one planting day before the first recurring period begins.
  return day + offer.days - (offer.recurring ? 0 : 1)
}

export function buyerGoal(count: number) {
  return 'Supply ' + count + (count === 1 ? ' buyer' : ' different buyers')
}

export function unavailable(m: Market, offer: Offer) {
  if (m.served.length < offer.unlock) return buyerGoal(offer.unlock) + ' to unlock'
  if (m.day < m.availableFrom[offer.id]) return 'Returns on day ' + m.availableFrom[offer.id]
  return ''
}

export function initialMarket(): Market {
  return {
    day: 1,
    balance: 1250,
    stock: emptyStock(),
    lots: [],
    spoiled: 0,
    silo: false,
    deliveries: 0,
    missed: 0,
    served: [],
    availableFrom: {},
    contract: { id: 'bakery', due: 3 },
  }
}

export function marketPrice(crop: Crop, day: number): number {
  assertCrop(crop)
  assertPositiveInt(day, 'Day')
  const { price } = cropInfo[crop]
  const index = crops.indexOf(crop)
  const { period, offset } = priceWave[crop] ?? { period: 7 + (index % 6), offset: index }
  const swing = Math.sin((2 * Math.PI * (day - 1 + offset)) / period)
  return Math.round(price * (1 + 0.1 * swing))
}

export function capacity(m: Market): number {
  return m.silo ? SILO_CAPACITY : BASE_CAPACITY
}

export function stored(m: Market): number {
  return crops.reduce((sum, crop) => sum + m.stock[crop], 0)
}

export function activeOffer(m: Market): Offer | undefined {
  if (!m.contract) return undefined
  return offers.find((offer) => offer.id === m.contract?.id)
}

export function canDeliver(m: Market): boolean {
  if (!m.contract) return false
  const offer = activeOffer(m)
  if (!offer) return false
  if (m.day > m.contract.due) return false
  if (m.day < m.availableFrom[offer.id]) return false
  return crops.every((crop) => m.stock[crop] >= (offer.needs[crop] ?? 0))
}

export function canAccept(m: Market, id: string): boolean {
  const offer = offers.find((item) => item.id === id)
  return m.contract === null && !!offer && !unavailable(m, offer)
}

export function accept<T extends Market>(m: T, id: string): T {
  assertPositiveInt(m.day, 'Day')
  if (m.contract !== null) {
    throw new Error(
      `Cannot accept "${id}": finish or cancel the active contract ("${m.contract.id}") first.`,
    )
  }
  const offer = offers.find((item) => item.id === id)
  if (!offer) {
    throw new Error(`Unknown contract "${id}".`)
  }
  const reason = unavailable(m, offer)
  if (reason) throw new Error(offer.name + ' · ' + reason + '.')
  return { ...m, contract: { id: offer.id, due: dueDay(m.day, offer) } }
}

export function cancel<T extends Market>(m: T): T {
  if (m.contract === null) {
    throw new Error('No active contract to cancel.')
  }
  const { id } = m.contract
  const opens = Math.max(m.day + 1, m.availableFrom[id] ?? 0)
  return { ...m, contract: null, availableFrom: { ...m.availableFrom, [id]: opens } }
}

export function deliver<T extends Market>(m: T): T {
  if (m.contract === null) {
    throw new Error('No active contract to deliver.')
  }
  const offer = activeOffer(m)
  if (!offer) {
    throw new Error(`Unknown active contract "${m.contract.id}".`)
  }
  if (m.day > m.contract.due) {
    throw new Error(`Contract "${offer.name}" expired after day ${m.contract.due}.`)
  }
  const nextOpenDay = m.availableFrom[offer.id]
  if (m.day < nextOpenDay) {
    throw new Error(
      `Contract "${offer.name}" was already delivered for this term. Next delivery opens on day ${nextOpenDay}.`,
    )
  }

  const missing: string[] = []
  let result = m
  for (const crop of crops) {
    const need = offer.needs[crop] ?? 0
    if (need > 0 && m.stock[crop] < need) {
      missing.push(`${need - m.stock[crop]} more ${cropInfo[crop].name}`)
    } else if (need) result = takeCrop(result, crop, need)
  }
  if (missing.length > 0) {
    throw new Error(`Not enough stock for "${offer.name}": need ${missing.join(', ')}.`)
  }

  const nextContract = offer.recurring ? { id: offer.id, due: m.contract.due + offer.days } : null

  return {
    ...postCash(result, 'orders', offer.reward),
    deliveries: m.deliveries + 1,
    served: m.served.includes(offer.id) ? m.served : [...m.served, offer.id],
    contract: nextContract,
    availableFrom: { ...m.availableFrom, [offer.id]: m.contract.due + 1 },
  }
}

export function sell<T extends Market>(m: T, crop: Crop, count: number): T {
  assertCrop(crop)
  assertPositiveInt(count, 'Sell count')
  assertPositiveInt(m.day, 'Day')
  if (m.stock[crop] < count) {
    throw new Error(
      `Not enough ${cropInfo[crop].name} to sell: requested ${count}, have ${m.stock[crop]}.`,
    )
  }
  const revenue = marketPrice(crop, m.day) * count
  return {
    ...postCash(takeCrop(m, crop, count), 'sales', revenue),
  }
}

export function storeCrop<T extends Market>(m: T, crop: Crop, count: number): T {
  assertCrop(crop)
  assertPositiveInt(count, 'Store count')
  const max = capacity(m)
  const used = stored(m)
  const free = max - used
  if (used + count > max) {
    const hint = m.silo ? '' : ' (build a silo for 150 capacity)'
    throw new Error(
      `Not enough storage space for ${count} ${cropInfo[crop].name}: ${Math.max(0, free)} of ${max} slots free${hint}.`,
    )
  }
  let lots = m.lots
  const life = cropInfo[crop].shelfLife
  if (life) {
    const expires = m.day + life
    const existing = lots.find((l) => l.crop === crop && l.expires === expires)
    lots = existing
      ? lots.map((l) => (l === existing ? { ...l, count: l.count + count } : l))
      : [...lots, { crop, count, expires }]
  }
  return { ...m, lots, stock: { ...m.stock, [crop]: m.stock[crop] + count } }
}

// Every exit from storage consumes the oldest crates of that crop first.
export function takeCrop<T extends Market>(m: T, crop: Crop, count: number): T {
  assertCrop(crop)
  assertPositiveInt(count, 'Crate count')
  if (count > m.stock[crop]) throw Error('Not enough ' + cropInfo[crop].name + ' in storage.')
  let left = count
  const lots = cropInfo[crop].shelfLife
    ? m.lots.flatMap((lot) => {
        if (lot.crop !== crop || !left) return [lot]
        const used = Math.min(lot.count, left)
        left -= used
        return used === lot.count ? [] : [{ ...lot, count: lot.count - used }]
      })
    : m.lots
  return { ...m, lots, stock: { ...m.stock, [crop]: m.stock[crop] - count } }
}

export function nextMarketDay<T extends Market>(m: T): T {
  assertPositiveInt(m.day, 'Day')
  const day = m.day + 1
  if (m.cashFlow?.length && m.cashFlow[0].day <= day - DAYS_SHOWN)
    m = { ...m, cashFlow: m.cashFlow.filter((item) => item.day > day - DAYS_SHOWN) }
  for (const lot of m.lots) {
    if (lot.expires <= day) {
      m = takeCrop(m, lot.crop, lot.count)
      m = { ...m, spoiled: m.spoiled + lot.count }
    }
  }
  if (m.contract !== null && day > m.contract.due) {
    return {
      ...m,
      day,
      missed: m.missed + 1,
      contract: null,
      availableFrom: { ...m.availableFrom, [m.contract.id]: day + 1 },
    }
  }
  return { ...m, day }
}
