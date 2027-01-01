import { harvesterIds, type Harvester } from './harvesters.ts'

// Two facing ranks west of the farmyard trees. Each purchase keeps the same
// address across fields, regardless of purchase order or who's out working.
export const aisleX = -51
export const bayPitch = 9.5
export const bayOffset = 14
export const firstBayZ = 14
export const parkingRows = Math.ceil(harvesterIds.length / 2)

export function parkingBay(kind: Harvester) {
  const index = harvesterIds.indexOf(kind)
  const east = index % 2 === 1
  return {
    x: aisleX + (east ? bayOffset : -bayOffset),
    z: firstBayZ + Math.floor(index / 2) * bayPitch,
    angle: east ? Math.PI : 0,
  }
}

export function occupiedRows(owned: readonly Harvester[]) {
  return owned.reduce(
    (rows, kind) => Math.max(rows, Math.floor(harvesterIds.indexOf(kind) / 2) + 1),
    0,
  )
}

export function yardEnd(rows: number) {
  return firstBayZ + (rows - 1) * bayPitch + 11
}
