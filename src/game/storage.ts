import { activeOffer, marketPrice, sell, type Crop, type Market } from './market.ts'

export function allocation(market: Market, crop: Crop) {
  const total = market.stock[crop]
  const needed = activeOffer(market)?.needs[crop] ?? 0
  const reserved = Math.min(total, needed)
  return { total, needed, reserved, surplus: total - reserved }
}

export function storageSale<T extends Market>(
  market: T,
  crop: Crop,
  count: number,
  confirmed = false,
): T {
  if (count > allocation(market, crop).surplus && !confirmed) {
    throw new Error('Confirm the sale of reserved stock first.')
  }
  return sell(market, crop, count)
}

export const OUTLOOK_DAYS = 7

export function priceOutlook(crop: Crop, today: number) {
  const days = Array.from({ length: OUTLOOK_DAYS }, (_, offset) => ({
    day: today + offset,
    price: marketPrice(crop, today + offset),
  }))
  const best = days.reduce((a, b) => (b.price > a.price ? b : a))
  return { days, best }
}
