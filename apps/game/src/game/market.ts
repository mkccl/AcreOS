import { DAYS_SHOWN, postCash, todayNet, type CashDay } from './cashFlow.ts'
import {
  advancePlants,
  isProduct,
  itemInfo,
  items,
  products,
  productInfo,
  type Item,
  type Plants,
} from './industry.ts'
import { calendar, cropInfo, emptyStock, yearDays } from './crops.ts'
import { hasRule, recordedSeasons, type SeasonRecord, type SeasonRule } from './seasons.ts'
import { seededOffer, seededPrice } from './seededMarket.ts'
import { beginEvents, rushOrder, type FarmEvents } from './events.ts'
import { remember, type Seed } from './seeds.ts'
import {
  assertCrop,
  assertPositiveInt,
  estates,
  startRoutes,
  takeCrop,
  type Depot,
  type Store,
} from './logistics.ts'
export { capacity, stored, storeCrop, takeCrop, type Lot } from './logistics.ts'
export { cropInfo, crops, emptyStock, type Crop, type Stock } from './crops.ts'

export interface Market extends Store {
  // Absent on farms from before seeds, the demo and practice.
  seed?: string
  // Absent on farms that play without events.
  events?: FarmEvents
  // Absent on season 1 and existing saves.
  season?: number
  rules?: SeasonRule[]
  seasons?: SeasonRecord[]
  depots: Depot[]
  warehouse: boolean
  pressure?: Partial<Record<Item, number>>
  sold: Partial<Record<Item, number>>
  net: number[]
  day: number
  balance: number
  cashFlow?: CashDay[]
  plants: Plants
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
  needs: Partial<Record<Item, number>>
  days: number
  reward: number
  unlock: number
  recurring: boolean
  farms?: number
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

  {
    id: 'baker',
    name: 'Artisan bakery',
    needs: { flour: 6 },
    days: 7,
    reward: 2400,
    unlock: 3,
    recurring: false,
  },
  {
    id: 'pantry',
    name: 'Pantry supplier',
    needs: { oil: 8, sugar: 6 },
    days: 14,
    reward: 8300,
    unlock: 4,
    recurring: false,
  },
  {
    id: 'hotel',
    name: 'Vineyard hotel',
    needs: { wine: 6, flour: 4 },
    days: 16,
    reward: 7200,
    unlock: 5,
    recurring: false,
  },
  {
    id: 'tailor',
    name: 'Tailor’s workshop',
    needs: { fabric: 10 },
    days: 14,
    reward: 8400,
    unlock: 5,
    recurring: false,
  },

  {
    id: 'port',
    name: 'Port authority',
    farms: 2,
    needs: { wheat: 120, carrot: 60, corn: 40, flour: 12 },
    days: 21,
    reward: 45500,
    unlock: 6,
    recurring: false,
  },
  {
    id: 'network',
    name: 'National retailers',
    farms: 3,
    needs: { wheat: 100, barley: 100, oats: 80, oil: 16, sugar: 12, fabric: 12 },
    days: 28,
    reward: 63000,
    unlock: 9,
    recurring: false,
  },
]

const seededOffers = remember((seed) => offers.map((offer) => seededOffer(seed, offer)))
/** The orders on this farm. Ids, deadlines and unlocks match `offers` on every farm. */
export const offersFor = ({ seed }: { seed?: Seed }) => (seed ? seededOffers(seed) : offers)

export function buyer(id: string, m: Market) {
  const offer = offersFor(m).find((o) => o.id === id)
  if (!offer) throw Error('Choose a buyer such as Buyer.Bakery.')
  return offer
}

const priceWave: Partial<Record<Item, { period: number; offset: number }>> = {
  wheat: { period: 7, offset: 0 },
  carrot: { period: 9, offset: 2 },
  corn: { period: 11, offset: 5 },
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
  if (offer.farms && m.depots.length + 1 < offer.farms)
    return 'Buy ' + estates[offer.farms - 2].name + ' first'
  if (offer.farms && !m.warehouse) return 'Build the warehouse first'
  const missing = products.find((p) => offer.needs[p] && !m.plants[p])
  if (missing) return 'Build the ' + productInfo[missing].plant.toLowerCase() + ' in Production'
  return ''
}

export function initialMarket(): Market {
  return {
    day: 1,
    balance: 1250,
    stock: emptyStock(),
    warehouse: false,
    depots: [],
    sold: {},
    net: [],
    plants: {},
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

export function inventory(m: Market, item: Item) {
  return isProduct(item) ? (m.plants[item]?.stock ?? 0) : m.stock[item]
}

export function marketPrice(crop: Item, day: number, seed?: Seed): number {
  if (!isProduct(crop)) assertCrop(crop)
  assertPositiveInt(day, 'Day')
  if (seed) return seededPrice(seed, crop, day)
  const { price } = itemInfo[crop]
  const index = items.indexOf(crop)
  const { period, offset } = priceWave[crop] ?? { period: 7 + (index % 6), offset: index }
  const swing = Math.sin((2 * Math.PI * (day - 1 + offset)) / period)
  return Math.round(price * (1 + 0.1 * swing))
}

// Spot buyers pay today's full price for a limited quantity. Selling in smaller
// lots cannot reset the tier. Contracts have separate negotiated rates.
export function surplusRate(m?: { rules?: SeasonRule[] }) {
  return hasRule(m, 'market') ? 0.5 : 0.65
}
export function surplusPercent(m?: { rules?: SeasonRule[] }) {
  return hasRule(m, 'market') ? 50 : 65
}
export function demand(m: Market, item: Item) {
  const index = items.indexOf(item)
  const { seasonDay, year } = calendar(m.day, m.seed)
  const daily = (index * 5 + seasonDay * 3 + year * 7 + Math.floor((m.day - 1) / 7) * 4) % 11
  const base = isProduct(item) ? 4 + Math.floor(daily / 2) : 12 + daily
  const quota = hasRule(m, 'market') ? Math.max(1, Math.floor(base / 2)) : base
  return Math.max(0, quota - (m.sold[item] ?? 0))
}
// Sales affect tomorrow's quote. An unsold item recovers over five nights.
export function discount(m: Market, item: Item, ahead = 0) {
  const current = m.pressure?.[item] ?? 0
  if (!ahead) return current
  const sold = m.sold[item] ?? 0
  const next = sold ? Math.min(60, current + sold * (isProduct(item) ? 10 : 5)) : current - 12
  return Math.max(0, next - 12 * (ahead - 1))
}

export function spotPrice(m: Market, item: Item, ahead = 0) {
  const price = marketPrice(item, m.day + ahead, m.seed)
  return Math.round((price * (100 - discount(m, item, ahead))) / 100)
}

export function saleValue(m: Market, item: Item, count: number) {
  const price = spotPrice(m, item)
  const full = Math.min(demand(m, item), count)
  return price * full + Math.round(price * surplusRate(m)) * (count - full)
}

export function filled(m: Market, offer: Offer) {
  return items.every((item) => inventory(m, item) >= (offer.needs[item] ?? 0))
}

export function activeOffer(m: Market): Offer | undefined {
  if (!m.contract) return undefined
  return offersFor(m).find((offer) => offer.id === m.contract?.id)
}

export function canDeliver(m: Market): boolean {
  if (!m.contract) return false
  const offer = activeOffer(m)
  if (!offer) return false
  if (m.day > m.contract.due) return false
  if (m.day < m.availableFrom[offer.id]) return false
  return filled(m, offer)
}

export function canAccept(m: Market, id: string): boolean {
  const offer = offersFor(m).find((item) => item.id === id)
  return m.contract === null && !!offer && !unavailable(m, offer)
}

export function accept<T extends Market>(m: T, id: string): T {
  assertPositiveInt(m.day, 'Day')
  if (m.contract !== null) {
    throw new Error(
      `Cannot accept "${id}": finish or cancel the active contract ("${m.contract.id}") first.`,
    )
  }
  const offer = offersFor(m).find((item) => item.id === id)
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
  for (const item of items) {
    const need = offer.needs[item] ?? 0
    if (!need) continue
    const available = inventory(m, item)
    if (available < need) missing.push(`${need - available} more ${itemInfo[item].name}`)
    else result = takeItem(result, item, need)
  }
  if (missing.length > 0) {
    throw new Error(`Not enough stock for "${offer.name}": need ${missing.join(', ')}.`)
  }

  const nextContract = offer.recurring ? { id: offer.id, due: m.contract.due + offer.days } : null
  const served = m.served.includes(offer.id) ? m.served : [...m.served, offer.id]
  const next: T = beginEvents({
    ...postCash(result, 'orders', offer.reward),
    deliveries: m.deliveries + 1,
    served,
    contract: nextContract,
    availableFrom: { ...m.availableFrom, [offer.id]: m.contract.due + 1 },
  })
  if (m.served.length < offers.length && served.length === offers.length) {
    return { ...next, seasons: recordedSeasons(next, offers.length) }
  }
  return next
}

export function canDeliverRush(m: Market) {
  const rush = rushOrder(m)?.rush
  return !!rush && m.stock[rush.crop] >= rush.crates
}

// A rush order runs beside the contract and never unlocks a buyer milestone.
export function deliverRush<T extends Market>(m: T): T {
  const event = rushOrder(m)
  if (!event?.rush) throw Error('No rush order today.')
  const { crop, crates, reward } = event.rush
  const missing = crates - m.stock[crop]
  if (missing > 0) throw Error(`Rush order needs ${missing} more ${cropInfo[crop].name}.`)
  return {
    ...postCash(takeCrop(m, crop, crates), 'orders', reward),
    deliveries: m.deliveries + 1,
    events: { ...m.events!, rushed: event.day },
  }
}

// Both sales and orders take finished goods from the plant and raw crates from the store.
function takeItem<T extends Market>(m: T, item: Item, count: number): T {
  if (!isProduct(item)) return takeCrop(m, item, count)
  const plant = m.plants[item]!
  return { ...m, plants: { ...m.plants, [item]: { ...plant, stock: plant.stock - count } } }
}

export function sell<T extends Market>(m: T, item: Item, count: number): T {
  if (!isProduct(item)) assertCrop(item)
  assertPositiveInt(count, 'Sell count')
  const available = inventory(m, item)
  if (available < count) {
    throw new Error(
      `Not enough ${itemInfo[item].name} to sell: requested ${count}, have ${available}.`,
    )
  }
  const revenue = saleValue(m, item, count)
  const sold = { ...m.sold, [item]: (m.sold[item] ?? 0) + count }
  return { ...postCash(takeItem(m, item, count), 'sales', revenue), sold }
}

export function nextMarketDay<T extends Market>(m: T): T {
  assertPositiveInt(m.day, 'Day')
  const day = m.day + 1
  if (m.cashFlow?.length && m.cashFlow[0].day <= day - DAYS_SHOWN)
    m = { ...m, cashFlow: m.cashFlow.filter((item) => item.day > day - DAYS_SHOWN) }
  const pressure: Market['pressure'] = {}
  for (const item of items) {
    const cut = discount(m, item, 1)
    if (cut) pressure[item] = cut
  }
  m = {
    ...startRoutes(m, day),
    pressure,
    plants: advancePlants(m.plants),
    sold: {},
    net: [...m.net, todayNet(m)].slice(-yearDays),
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
