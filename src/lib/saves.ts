import { stages, tools, type Farm as Field } from '../game/farm.ts'

export type Progress = {
  farm: Field
  code: string
  speed: number
  follow: boolean
}

function validProgress(data: Progress) {
  const f = data?.farm
  return (
    Array.isArray(f?.rows) &&
    [6, 8, 10, 12].includes(f.rows.length) &&
    f.rows.every((row) => stages.includes(row)) &&
    (f.stubble === undefined ||
      (Array.isArray(f.stubble) &&
        f.stubble.every((i) => Number.isInteger(i) && f.rows[i] === 'soil'))) &&
    tools.includes(f.tool) &&
    typeof f.turbo === 'boolean' &&
    Number.isInteger(f.last) &&
    f.last >= -1 &&
    f.last < f.rows.length &&
    [f.day, f.balance, f.harvests, f.distance].every((n) => Number.isSafeInteger(n) && n >= 0) &&
    f.day > 0 &&
    typeof data.code === 'string' &&
    [1, 2, 5, 10].includes(data.speed) &&
    typeof data.follow === 'boolean'
  )
}

export const slots = ['sprout', 'carrot', 'wheat'] as const
export type Slot = (typeof slots)[number]

export type Farm = {
  name: string
  createdAt: number
  lastPlayedAt: number
  progress?: Progress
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
    !isTimestamp(farm.lastPlayedAt) ||
    (farm.progress !== undefined && !validProgress(farm.progress))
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
