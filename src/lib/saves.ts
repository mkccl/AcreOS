export const slots = ['sprout', 'carrot', 'wheat'] as const
export type Slot = (typeof slots)[number]

export type Farm = {
  name: string
  createdAt: number
  lastPlayedAt: number
}

export function slotLabel(slot: Slot) {
  return `Slot 0${slots.indexOf(slot) + 1}`
}

function key(slot: Slot) {
  return `acreos:save:v1:${slot}`
}

function isTimestamp(value: unknown) {
  return typeof value === 'number' && Number.isFinite(new Date(value).getTime())
}

export function readFarm(slot: Slot): Farm | null {
  const raw = localStorage.getItem(key(slot))
  if (raw === null) return null

  const farm = JSON.parse(raw)
  if (
    typeof farm?.name !== 'string' ||
    !farm.name.trim() ||
    !isTimestamp(farm.createdAt) ||
    !isTimestamp(farm.lastPlayedAt)
  ) {
    throw new Error('Invalid save')
  }
  return farm
}

// A stale tab must not overwrite a newly created farm or delete its replacement.
export function writeFarm(slot: Slot, previous: Farm | null, next: Farm | null) {
  if (JSON.stringify(readFarm(slot)) !== JSON.stringify(previous)) {
    throw new Error('Save changed')
  }

  if (next) localStorage.setItem(key(slot), JSON.stringify(next))
  else localStorage.removeItem(key(slot))
}
