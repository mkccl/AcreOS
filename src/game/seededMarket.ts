import { itemInfo, items, type Item } from './industry.ts'
import type { Offer } from './market.ts'
import { dice, remember } from './seeds.ts'

const starters: Item[] = ['wheat', 'carrot', 'corn']
const pricePatterns = remember((seed) => {
  const patterns = {} as Record<
    Item,
    { level: number; swing: number; period: number; offset: number }
  >
  for (const item of items) {
    const roll = dice(seed, 'price/' + item)
    // Starter crops stay close to their usual value to keep the first weeks gentle.
    const range = starters.includes(item) ? 4 : 12
    const period = 6 + roll(7)
    patterns[item] = {
      level: (100 - range + roll(2 * range + 1)) / 100,
      swing: (6 + roll(5)) / 100,
      period,
      offset: roll(period),
    }
  }
  return patterns
})
export function seededPrice(seed: string, item: Item, day: number) {
  const { level, swing, period, offset } = pricePatterns(seed)[item]
  // Two parabolas shaped like a sine wave.
  const t = ((day - 1 + offset) % period) / period
  const wave = t < 0.5 ? 16 * t * (0.5 - t) : -16 * (t - 0.5) * (1 - t)
  return Math.round(itemInfo[item].price * level * (1 + swing * wave))
}

/**
 * Vary what a buyer asks for and pays. The bakery order never changes. Orders open to new farms
 * never grow or pay less. Recurring and multi-farm orders never grow, so they still fit their
 * deadlines and the warehouse. Every reward stays above the market value.
 */
export function seededOffer(seed: string, offer: Offer): Offer {
  if (offer.id === 'bakery') return offer
  const roll = dice(seed, 'order/' + offer.id)
  const early = offer.unlock < 2
  const most = early || offer.recurring || offer.farms ? 100 : 120
  const needs: Offer['needs'] = {}
  let usual = 0
  let value = 0
  for (const item of items) {
    const count = offer.needs[item]
    if (!count) continue
    const need = Math.round((count * (80 + roll(most - 79))) / 100)
    needs[item] = need
    usual += count * itemInfo[item].price
    value += need * itemInfo[item].price * pricePatterns(seed)[item].level
  }
  const reward = early
    ? Math.ceil((offer.reward * (100 + roll(11))) / 1000) * 10
    : Math.ceil((offer.reward * (value / usual) * (97 + roll(16))) / 5000) * 50
  return { ...offer, needs, reward }
}
