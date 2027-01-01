import type { Purchase, TractorModel } from './farm'

export type ShopItem = TractorModel | Purchase

export function outdoors(item: ShopItem) {
  return ['field', 'expand', 'silo', 'greenhouse', 'warehouse', 'farm'].includes(item)
}
