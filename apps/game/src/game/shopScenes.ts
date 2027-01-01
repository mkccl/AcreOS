import type { Harvester } from './harvesters'
import type { Purchase, TractorModel } from './farm'

export type ShopItem = TractorModel | Purchase | Harvester

export function outdoors(item: ShopItem) {
  return ['field', 'expand', 'silo', 'greenhouse', 'warehouse', 'farm'].includes(item)
}
