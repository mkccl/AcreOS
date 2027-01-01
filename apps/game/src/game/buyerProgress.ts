import { DRILL_BUYERS, WAREHOUSE_BUYERS, WORKSPACE_BUYERS, fieldBuyers, gear } from './farm.ts'
import { estates, homeFields } from './logistics.ts'
import { productInfo, products } from './industry.ts'
import {
  activeOffer,
  cropInfo,
  crops,
  offers,
  offersFor,
  unavailable,
  type Crop,
  type Market,
  type Offer,
} from './market.ts'

export type Unlock = {
  name: string
  kind: 'crop' | 'land' | 'equipment' | 'plant' | 'order'
  crop?: Crop
}
type Milestone = { buyers: number; unlocks: Unlock[] }

// Built from the same numbers that gate seeds, shop purchases and orders.
const gates: (Unlock & { buyers: number })[] = [
  ...crops.map((crop) => ({
    buyers: cropInfo[crop].unlock,
    kind: 'crop' as const,
    name: cropInfo[crop].name,
    crop,
  })),
  ...homeFields.map((name, owned) => ({ buyers: fieldBuyers(owned), kind: 'land' as const, name })),
  { buyers: DRILL_BUYERS, kind: 'equipment', name: gear.drill.name },
  { buyers: WORKSPACE_BUYERS, kind: 'equipment', name: gear.workspace.name },
  { buyers: WAREHOUSE_BUYERS, kind: 'equipment', name: gear.warehouse.name },
  ...estates.map(({ unlock, name }) => ({
    buyers: unlock,
    kind: 'land' as const,
    name: name + ' farm',
  })),
  ...products.map((p) => ({
    buyers: productInfo[p].unlock,
    kind: 'plant' as const,
    name: productInfo[p].plant,
  })),
  ...offers.map(({ unlock, name }) => ({ buyers: unlock, kind: 'order' as const, name })),
]

export const milestones: Milestone[] = [...new Set([...gates.map((g) => g.buyers), offers.length])]
  .filter((buyers) => buyers > 0)
  .sort((a, b) => a - b)
  .map((buyers) => ({
    buyers,
    unlocks: gates.filter((g) => g.buyers === buyers).map(({ buyers: _, ...unlock }) => unlock),
  }))

const list = new Intl.ListFormat('en-GB')

function headline(unlocks: Unlock[]) {
  const orders = unlocks.filter((u) => u.kind === 'order')
  const seeds = unlocks.filter((u) => u.kind === 'crop')
  const names = seeds.length > 1 ? [seeds.length + ' crops'] : seeds.map((u) => u.name)
  for (const u of unlocks) if (u.kind !== 'crop' && u.kind !== 'order') names.push(u.name)
  if (orders.length === 1) names.push(orders[0].name)
  else if (orders.length) names.push(orders.length + ' new orders')
  return list.format(names)
}

function status(farm: Market, offer: Offer) {
  return activeOffer(farm) === offer ? 'Current order' : unavailable(farm, offer) || 'Available'
}

export function buyerProgress(farm: Market) {
  const count = farm.served.length
  const left = offersFor(farm)
    .filter((o) => !farm.served.includes(o.id))
    .map((offer) => ({ offer, status: status(farm, offer) }))
  const next = milestones.find((m) => m.buyers > count)
  let hint = 'Every crop, field and order is unlocked. Keep growing and supplying buyers.'
  if (next) {
    const more = next.buyers - count
    const buyers = count ? more + ' more ' + (more === 1 ? 'buyer' : 'buyers') : 'Your first buyer'
    hint = next.unlocks.length
      ? buyers + (more === 1 ? ' unlocks ' : ' unlock ') + headline(next.unlocks)
      : left.length > 3
        ? left.length + ' buyers left. Expand to see who needs a delivery.'
        : 'Supply ' + list.format(left.map((l) => l.offer.name)) + ' to finish.'
  }
  return { count, total: offers.length, left, next, hint, complete: count === offers.length }
}

// Only the delivery that adds the last buyer counts. Saves that load complete and
// repeat orders never cross this line.
export const justCompleted = (before: number, after: number) =>
  before < offers.length && after === offers.length
