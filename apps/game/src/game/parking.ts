import { harvesterIds, type Harvester } from './harvesters.ts'
import type { Machine } from './machines.ts'

// Two facing ranks west of the farmyard trees. Each purchase keeps the same
// address across fields, regardless of purchase order or who's out working.
export const aisleX = -51
export const bayPitch = 9.5
export const bayOffset = 14
export const firstBayZ = 14
export const parkingRows = Math.ceil(harvesterIds.length / 2)

export function parkingBay(kind: Harvester) {
  return parkingSlot(harvesterIds.indexOf(kind))
}

export function parkingSlot(index: number) {
  const east = index % 2 === 1
  return {
    x: aisleX + (east ? bayOffset : -bayOffset),
    z: firstBayZ + Math.floor(index / 2) * bayPitch,
    angle: east ? Math.PI : 0,
  }
}

// Tractors stand a little forward so a towed tool clears the buffers.
export function tractorSlot(index: number) {
  const slot = parkingSlot(index)
  return { ...slot, x: slot.x + 1.2 * Math.cos(slot.angle) }
}

// Keep the numbered bays for original machines stable. Extra combines can serve
// every field, so give them first choice of the vacant bays. Tractors assigned
// to the current field fill the remaining spaces, extending the yard if needed.
export function equipmentYard(
  owned: Harvester[],
  machines: Machine[],
  fieldId: number,
  primary?: string,
) {
  const taken = new Set(owned.map((kind) => harvesterIds.indexOf(kind)))
  const homes = new Map<string, ReturnType<typeof parkingSlot>>()
  let slot = 0
  for (const kind of ['harvester', 'tractor']) {
    for (const machine of machines) {
      if (machine.primary || machine.kind !== kind) continue
      if (kind === 'tractor' && fieldId !== machine.fieldId) continue
      while (taken.has(slot)) slot++
      homes.set(machine.id, parkingSlot(slot++))
    }
  }
  if (primary) {
    while (taken.has(slot)) slot++
    homes.set(primary, parkingSlot(slot++))
  }
  return { homes, rows: Math.max(occupiedRows(owned), Math.ceil(slot / 2)) }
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
