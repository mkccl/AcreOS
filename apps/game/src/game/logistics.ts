import { cropInfo, crops, emptyStock, type Crop, type Stock } from './crops.ts'
import type { Market } from './market.ts'

export const homeFields = ['North Field', 'East Field', 'South Field']
export const estates = [
  { name: 'Riverbend', fields: ['Brook Field', 'Marsh Field'], unlock: 6, price: 12000 },
  { name: 'Highmoor', fields: ['Ridge Field', 'Vale Field'], unlock: 9, price: 22000 },
] as const
export const fieldNames = [...homeFields, ...estates.flatMap((site) => site.fields)]
export const depotCapacity = 96
export const haulCapacity = 36
export const shuttleCapacity = 6
export const shuttleMinutes = 120
export const warehouseCapacity = 320
export type Lot = { crop: Crop; count: number; expires: number }
export type Store = { stock: Stock; lots: Lot[] }
export type Depot = Store & { auto: boolean; hauled: number }
export const newDepot = (): Depot => ({ stock: emptyStock(), lots: [], auto: false, hauled: 0 })

// Each expansion adds both of its fields and one shared depot in a single purchase.
export const siteIndex = (field: number) =>
  field < homeFields.length ? -1 : Math.floor((field - homeFields.length) / 2)
export const siteName = (field: number) => estates[siteIndex(field)]?.name ?? 'Home farm'
export const localStore = (m: Market, field: number): Store => m.depots[siteIndex(field)] ?? m
export const capacity = (m: Market) => (m.warehouse ? warehouseCapacity : m.silo ? 150 : 24)
export const stored = (s: Store) => crops.reduce((n, c) => n + s.stock[c], 0)
export function room(m: Market, field: number) {
  const depot = m.depots[siteIndex(field)]
  return depot ? depotCapacity - stored(depot) : capacity(m) - stored(m)
}
export function assertCrop(crop: Crop): void {
  if (!crops.includes(crop))
    throw Error(`Unknown crop "${String(crop)}". Expected one of: ${crops.join(', ')}.`)
}
export function assertPositiveInt(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value <= 0)
    throw Error(label + ' must be a positive whole number.')
}

// A transfer keeps the original expiry. Sort and coalesce because an older lot
// can reach the home store after a newer harvest of the same crop.
function put<T extends Store>(s: T, crop: Crop, count: number, expires?: number): T {
  let lots = s.lots
  if (expires) {
    const existing = lots.find((l) => l.crop === crop && l.expires === expires)
    lots = existing
      ? lots.map((l) => (l === existing ? { ...l, count: l.count + count } : l))
      : [...lots, { crop, count, expires }].sort((a, b) => a.expires - b.expires)
  }
  return { ...s, lots, stock: { ...s.stock, [crop]: s.stock[crop] + count } }
}
export function storeCrop<T extends Market>(m: T, crop: Crop, count: number, field = 0): T {
  assertCrop(crop)
  assertPositiveInt(count, 'Store count')
  const site = siteIndex(field)
  const depot = m.depots[site]
  if (site >= 0 && !depot) throw Error('Buy the farm before using its depot.')
  const free = room(m, field)
  if (count > free) {
    const hint = depot
      ? ' (haul to home storage)'
      : m.silo
        ? ''
        : ' (build a silo for 150 capacity)'
    throw Error(
      `Not enough storage space for ${count} ${cropInfo[crop].name}: ${free} of ${depot ? depotCapacity : capacity(m)} slots free${hint}.`,
    )
  }
  const life = cropInfo[crop].shelfLife
  const expires = life && m.day + life
  return depot
    ? replaceDepot(m, site, put(depot, crop, count, expires))
    : put(m, crop, count, expires)
}

export function takeCrop<T extends Store>(s: T, crop: Crop, count: number): T {
  assertCrop(crop)
  assertPositiveInt(count, 'Crate count')
  if (count > s.stock[crop]) throw Error('Not enough ' + cropInfo[crop].name + ' in storage.')
  let left = count
  const lots = cropInfo[crop].shelfLife
    ? s.lots.flatMap((lot) => {
        if (lot.crop !== crop || !left) return [lot]
        const used = Math.min(lot.count, left)
        left -= used
        return used === lot.count ? [] : [{ ...lot, count: lot.count - used }]
      })
    : s.lots
  return { ...s, lots, stock: { ...s.stock, [crop]: s.stock[crop] - count } }
}

function replaceDepot<T extends Market>(m: T, site: number, depot: Depot): T {
  const depots = [...m.depots]
  depots[site] = depot
  return { ...m, depots }
}
function owned(m: Market, site: number) {
  const depot = m.depots[site]
  if (!depot) throw Error('Choose a field on an outlying farm. Home crops already reach storage.')
  return depot
}
export function setRoute<T extends Market>(m: T, site: number, auto: boolean): T {
  return replaceDepot(m, site, { ...owned(m, site), auto })
}
export function haulLimit(m: Market, site: number, crop: Crop) {
  const depot = m.depots[site]
  return depot
    ? Math.min(depot.stock[crop], haulCapacity - depot.hauled, capacity(m) - stored(m))
    : 0
}

export function haul<T extends Market>(m: T, site: number, crop: Crop, count: number): T {
  const depot = owned(m, site)
  assertCrop(crop)
  assertPositiveInt(count, 'Crate count')
  const max = haulLimit(m, site, crop)
  if (count > max)
    throw Error(
      'Can haul ' + max + ' crates. Check depot stock, daily haul limit and home storage.',
    )
  return transfer(m, site, crop, count, depot.hauled + count)
}

export function shuttle<T extends Market>(m: T, site: number, crop: Crop, count: number): T {
  const depot = owned(m, site)
  assertCrop(crop)
  assertPositiveInt(count, 'Crate count')
  const max = Math.min(shuttleCapacity, depot.stock[crop], capacity(m) - stored(m))
  if (count > max)
    throw Error(
      `Can shuttle ${max} ${cropInfo[crop].name.toLowerCase()} now. Check depot stock, home storage and the ${shuttleCapacity}-crate carrier.`,
    )
  return transfer(m, site, crop, count, depot.hauled)
}

// Both carriers take the oldest crates first and preserve their expiry.
function transfer<T extends Market>(
  m: T,
  site: number,
  crop: Crop,
  count: number,
  hauled: number,
): T {
  const depot = m.depots[site]
  let next = m
  if (cropInfo[crop].shelfLife) {
    let left = count
    for (const lot of depot.lots) {
      if (lot.crop !== crop || !left) continue
      const moved = Math.min(left, lot.count)
      next = put(next, crop, moved, lot.expires)
      left -= moved
    }
  } else next = put(next, crop, count)
  return replaceDepot(next, site, { ...takeCrop(depot, crop, count), hauled })
}

export function collect<T extends Market>(m: T, site: number): T {
  return collectFrom(m, [site])
}

// Sort across all enabled sites before using scarce space at home. Manual
// collection uses the same loading policy, restricted to the selected site.
function collectFrom<T extends Market>(m: T, sites: number[]): T {
  const cargo = sites.flatMap((site) => owned(m, site).lots.map((lot) => ({ site, ...lot })))
  for (const { site, crop, count: available } of cargo.sort((a, b) => a.expires - b.expires)) {
    const count = Math.min(available, haulLimit(m, site, crop))
    if (count) m = haul(m, site, crop, count)
  }
  for (const site of sites) {
    for (const crop of crops) {
      if (cropInfo[crop].shelfLife) continue
      const count = haulLimit(m, site, crop)
      if (count) m = haul(m, site, crop, count)
    }
  }
  return m
}

export function startRoutes<T extends Market>(m: T, day: number): T {
  let spoiled = m.spoiled
  function removeExpired<S extends Store>(s: S) {
    for (const lot of s.lots) {
      if (lot.expires > day) continue
      s = takeCrop(s, lot.crop, lot.count)
      spoiled += lot.count
    }
    return s
  }
  const depots = m.depots.map((d) => ({ ...removeExpired(d), hauled: 0 }))
  const home = removeExpired(m)
  const routes = depots.flatMap((depot, site) => (depot.auto ? [site] : []))
  return collectFrom({ ...home, depots, spoiled }, routes)
}
