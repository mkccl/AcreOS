import type { Crop } from './crops.ts'
import type { Farm } from './farm.ts'
import { batchSize, type Item } from './industry.ts'
import { ship } from './production.ts'
import {
  activeOffer,
  inventory,
  marketPrice,
  spotPrice,
  saleValue,
  sell,
  type Market,
} from './market.ts'

export function allocation(market: Market, crop: Item) {
  const total = inventory(market, crop)
  const needed = activeOffer(market)?.needs[crop] ?? 0
  const reserved = Math.min(total, needed)
  return { total, needed, reserved, surplus: total - reserved }
}

export function storageSale<T extends Market>(
  market: T,
  crop: Item,
  count: number,
  confirmed = false,
): T {
  if (count > allocation(market, crop).surplus && !confirmed) {
    throw new Error('Confirm the sale of reserved stock first.')
  }
  return sell(market, crop, count)
}

export function storageShipment(farm: Farm, crop: Crop, batches: number, confirmed = false) {
  if (batches * batchSize > allocation(farm, crop).surplus && !confirmed) {
    throw new Error('Confirm the shipment of reserved stock first.')
  }
  return ship(farm, crop, batches)
}

export const OUTLOOK_DAYS = 7

// Assume no more sales through the forecast.
export function outlookPrice(crop: Item, day: number, market?: Market) {
  if (!market || day < market.day) return marketPrice(crop, day, market?.seed)
  return market.day === day ? saleValue(market, crop, 1) : spotPrice(market, crop, day - market.day)
}

export function priceOutlook(crop: Item, today: number, market?: Market) {
  const days = Array.from({ length: OUTLOOK_DAYS }, (_, offset) => ({
    day: today + offset,
    price: outlookPrice(crop, today + offset, market),
  }))
  const best = days.reduce((a, b) => (b.price > a.price ? b : a))
  return { days, best }
}
