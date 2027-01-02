import type { Farm, Field, Hitch, TractorState } from './farm.ts'
import type { Harvester } from './harvesters.ts'
import { fieldNames } from './logistics.ts'

// Every field has one shared yard. Any tractor, harvester or tool can use any
// free spot. Farms without `parking` (practice and challenges) keep the older
// rules, where each tractor always carries a tool.
export const yardTools = ['cultivator', 'seeder', 'sprayer'] as const
export type Implement = (typeof yardTools)[number]
export const isImplement = (tool: unknown): tool is Implement =>
  yardTools.includes(tool as Implement)

export const implementInfo: Record<Implement, string> = {
  cultivator: 'Tills bare soil so it is ready for seed. Also clears old fruit plantings.',
  seeder: 'Plants seed in tilled rows. Each new row costs the seed price.',
  sprayer: 'Waters growing crops. Also fertilizes rows and removes weeds.',
}

export const MIN_SPOTS = 8
export const MAX_SPOTS = 98

export type YardTool = {
  id: string
  tool: Implement
  // The spot holding this tool, or the one it was last taken from.
  spot: number
  // The tractor towing it.
  holder?: string
}
export type Yard = {
  size: number
  // Zero-based spot of each machine. A tractor out in the field only remembers it.
  spots: Record<string, number>
  tools: YardTool[]
}
// What one machine changed, so playback can apply it out of planning order.
export type YardChange = {
  id: string
  spot: number
  uses: number[]
  tool?: { id: string; spot: number; held: boolean }
}

const labels: Record<string, string> = {
  cultivator: 'cultivator',
  seeder: 'seeder',
  sprayer: 'sprayer',
  harvester: 'harvester',
}
export const spotLabel = (spot: number) => 'spot ' + (spot + 1)
const Spot = (spot: number) => 'Spot ' + (spot + 1)

const unitId = (field: Pick<Field, 'id' | 'tractorNumber'>) =>
  'tractor-' + (field.tractorNumber ?? field.id + 1)

type Parked = { id: string; unit: TractorState }

// The tractors assigned to a field, including one hidden by a machine view.
export function yardTractors(farm: Farm, fieldId: number): Parked[] {
  const field = farm.fields[fieldId]
  const hidden = farm.standIn
  const list: Parked[] = []
  if (hidden && hidden.fieldId === fieldId) list.push({ id: hidden.id, unit: hidden.unit })
  list.push({ id: unitId(field), unit: field })
  farm.extraTractors?.forEach((unit, i) => {
    const id = 'tractor-' + (fieldNames.length + i + 1)
    if (unit.fieldId === fieldId && !list.some((t) => t.id === id)) list.push({ id, unit })
  })
  return list
}

export function yardHarvesters(farm: Farm) {
  const counts = new Map<Harvester, number>()
  const ids: { id: string; kind: Harvester }[] = []
  for (const kind of [
    ...farm.ownedHarvesters,
    ...(farm.extraHarvesters ?? []).map((h) => h.kind),
  ]) {
    const n = (counts.get(kind) ?? 0) + 1
    counts.set(kind, n)
    ids.push({ id: 'harvester-' + kind + (n > 1 ? '-' + n : ''), kind })
  }
  return ids
}

const even = (n: number) => Math.ceil(n / 2) * 2
// Always leave room to park everything at once, plus one spare spot.
const needed = (items: number) => Math.min(MAX_SPOTS, Math.max(MIN_SPOTS, even(items + 1)))

function firstFree(taken: Set<number>) {
  let spot = 0
  while (taken.has(spot)) spot++
  return spot
}

// Fill in whatever the stored yard lacks: new machines, new tools, new fields.
// Existing assignments never move unless they collide.
export function yardOf(farm: Farm, fieldId: number): Yard {
  const stored = farm.parking?.[fieldId]
  const tractors = yardTractors(farm, fieldId)
  const harvesters = yardHarvesters(farm)
  const taken = new Set<number>()
  const spots: Record<string, number> = {}
  const tools: YardTool[] = []
  const inside = (id: string) => {
    const t = tractors.find((t) => t.id === id)
    return !t || t.unit.last === -1
  }
  const ids = [...tractors.map((t) => t.id), ...harvesters.map((h) => h.id)]

  // Stored tools first, then machines standing in the yard.
  for (const kind of yardTools) {
    const kept = (stored?.tools ?? []).filter((t) => t.tool === kind).slice(0, tractors.length)
    for (const t of kept) {
      const holder = tractors.find((u) => u.id === t.holder && u.unit.tool === kind)
      if (holder && !tools.some((o) => o.holder === holder.id)) tools.push({ ...t })
      else if (t.holder === undefined && !taken.has(t.spot)) {
        taken.add(t.spot)
        tools.push({ id: t.id, tool: kind, spot: t.spot })
      } else tools.push({ id: t.id, tool: kind, spot: -1 })
    }
    for (let n = kept.length; n < tractors.length; n++) {
      let k = n + 1
      while (tools.some((t) => t.id === `tool-${kind}-${k}`)) k++
      tools.push({ id: `tool-${kind}-${k}`, tool: kind, spot: -1 })
    }
  }
  for (const { id, unit } of tractors) {
    if (!isImplement(unit.tool) || tools.some((t) => t.holder === id)) continue
    const free =
      tools.find((t) => t.tool === unit.tool && t.spot === -1) ??
      [...tools].reverse().find((t) => t.tool === unit.tool && !t.holder)
    if (!free) continue
    if (free.spot >= 0) taken.delete(free.spot)
    free.holder = id
  }
  for (const id of ids) {
    const spot = stored?.spots[id]
    if (spot === undefined) continue
    if (!inside(id)) {
      spots[id] = spot
      continue
    }
    const unit = tractors.find((t) => t.id === id)?.unit
    const shared =
      unit && !isImplement(unit.tool) && tools.some((t) => !t.holder && t.spot === spot)
    if (
      taken.has(spot) &&
      !(shared && !Object.entries(spots).some(([o, s]) => s === spot && inside(o)))
    )
      continue
    taken.add(spot)
    spots[id] = spot
  }
  const claim = () => {
    const spot = firstFree(taken)
    taken.add(spot)
    return spot
  }
  const place = (id: string) => {
    if (spots[id] === undefined) spots[id] = claim()
  }
  // A fresh yard opens with the tractor facing the combine, then the tools.
  place(tractors[0].id)
  if (harvesters[0]) place(harvesters[0].id)
  const settle = (list: YardTool[]) => {
    for (const t of list) if (t.spot < 0) t.spot = claim()
  }
  settle(tools.filter((t) => tools.find((o) => o.tool === t.tool) === t))
  for (const id of ids) place(id)
  settle(tools)
  const top = Math.max(-1, ...taken, ...Object.values(spots)) + 1
  const size = Math.max(stored?.size ?? 0, needed(ids.length + tools.length), even(top))
  return { size, spots, tools }
}

function store(farm: Farm, fieldId: number, yard: Yard): Farm {
  const parking = farm.fields.map((_, i) =>
    i === fieldId ? yard : (farm.parking?.[i] ?? yardOf(farm, i)),
  )
  return { ...farm, parking }
}

// Give a farm its yards. New tractors start bare. Older farms keep what they tow.
export function withParking(farm: Farm, bare = false): Farm {
  if (farm.parking) return farm
  // Tractors cannot harvest here, so an old harvester attachment is released.
  const strip = <T extends TractorState>(t: T): T =>
    bare || t.tool === 'harvester' ? { ...t, tool: 'none' } : t
  const next: Farm = {
    ...farm,
    fields: farm.fields.map(strip),
    ...(farm.extraTractors && { extraTractors: farm.extraTractors.map(strip) }),
    parking: [],
  }
  return settleYards(next)
}

export function settleYards(farm: Farm): Farm {
  if (!farm.parking) return farm
  return { ...farm, parking: farm.fields.map((_, i) => yardOf(farm, i)) }
}

export type SpotInfo = { index: number; machine?: string; tool?: YardTool; free: boolean }

export function spotsOf(farm: Farm, fieldId: number, yard = yardOf(farm, fieldId)): SpotInfo[] {
  const list: SpotInfo[] = Array.from({ length: yard.size }, (_, index) => ({ index, free: true }))
  const tractors = yardTractors(farm, fieldId)
  for (const [id, spot] of Object.entries(yard.spots)) {
    const t = tractors.find((t) => t.id === id)
    if (t && t.unit.last !== -1) continue
    list[spot].machine = id
    list[spot].free = false
  }
  for (const tool of yard.tools) {
    if (tool.holder) continue
    list[tool.spot].tool = tool
    list[tool.spot].free = false
  }
  return list
}

function parseSpot(yard: Yard, value: string) {
  const n = Number(value)
  if (!value.trim() || !Number.isInteger(n) || n < 1 || n > yard.size)
    throw Error(`Choose a parking spot from 1 to ${yard.size}.`)
  return n - 1
}

const occupied = (info: SpotInfo) =>
  Error(
    `${Spot(info.index)} is taken by ${info.machine ? 'another machine' : 'the ' + info.tool!.tool}. Choose a free spot.`,
  )

function context(farm: Farm, fieldId: number) {
  const field = farm.fields[fieldId]
  const id = unitId(field)
  const yard = yardOf(farm, fieldId)
  const list = spotsOf(farm, fieldId, yard)
  const here = field.last === -1 ? yard.spots[id] : undefined
  const held = yard.tools.find((t) => t.holder === id)
  return { field, id, yard, list, here, held }
}

function openSpot(list: SpotInfo[], ...preferred: (number | undefined)[]) {
  for (const spot of preferred) if (spot !== undefined && list[spot]?.free) return spot
  const free = list.find((s) => s.free)
  if (!free) throw Error('The parking yard is full.')
  return free.index
}

// One fixed spot per kind of tool, numbered from 1, for writing example
// scripts. Players choose these numbers themselves.
export type ToolSpots = Record<Implement, number>
export function toolSpots(farm: Farm, fieldId: number, id = unitId(farm.fields[fieldId])) {
  const yard = yardOf(farm, fieldId)
  const list = spotsOf(farm, fieldId, yard)
  const used = new Set<number>()
  const usable = (spot: number) =>
    !used.has(spot) &&
    !!list[spot] &&
    !list[spot].tool &&
    (!list[spot].machine || list[spot].machine === id)
  const result = {} as ToolSpots
  for (const kind of yardTools) {
    const all = yard.tools.filter((t) => t.tool === kind)
    const tool =
      all.find((t) => t.holder === id) ??
      all.find((t) => !t.holder && (!list[t.spot].machine || list[t.spot].machine === id)) ??
      all[0]
    let spot = tool.spot
    if (tool.holder && !usable(spot))
      spot = list.find((s) => s.free && !used.has(s.index))?.index ?? spot
    used.add(spot)
    result[kind] = spot + 1
  }
  return result
}
type Result = { farm: Farm; tool: Hitch; change: YardChange; message: string }

// Drive into a spot. Without a target, return to the last one if it is free.
export function enterSpot(farm: Farm, fieldId: number, value = ''): Result {
  const { field, id, yard, list, here } = context(farm, fieldId)
  let spot: number
  if (value === '') spot = here ?? openSpot(list, yard.spots[id])
  else {
    spot = parseSpot(yard, value)
    const info = list[spot]
    if (spot !== here) {
      if (info.machine) throw occupied(info)
      if (info.tool && isImplement(field.tool))
        throw Error(
          `${Spot(spot)} holds the ${info.tool.tool}. Detach your ${field.tool} in a free spot first.`,
        )
    }
  }
  yard.spots[id] = spot
  return {
    farm: store(farm, fieldId, yard),
    tool: field.tool,
    change: { id, spot, uses: here === undefined ? [spot] : [here, spot] },
    message: 'Parked in ' + spotLabel(spot),
  }
}

export function leaveSpot(farm: Farm, fieldId: number): Result {
  const { field, id, yard } = context(farm, fieldId)
  const spot = yard.spots[id]
  return {
    farm: store(farm, fieldId, yard),
    tool: field.tool,
    change: { id, spot, uses: [spot] },
    message: '',
  }
}

function requireYard(here: number | undefined): asserts here is number {
  if (here === undefined)
    throw Error('Drive to a parking spot with tractor.park(spot) before changing tools.')
}

export function detachTool(farm: Farm, fieldId: number, value = ''): Result {
  const { field, id, yard, here, held } = context(farm, fieldId)
  if (field.tool === 'none') throw Error('This tractor has no tool to detach.')
  if (value && value !== field.tool)
    throw Error(
      `This tractor has the ${labels[field.tool]} attached, not the ${labels[value] ?? value}.`,
    )
  requireYard(here)
  const change: YardChange = { id, spot: here, uses: [here] }
  if (held) {
    delete held.holder
    held.spot = here
    change.tool = { id: held.id, spot: here, held: false }
  }
  return {
    farm: store(farm, fieldId, yard),
    tool: 'none',
    change,
    message: held
      ? labels[held.tool][0].toUpperCase() +
        labels[held.tool].slice(1) +
        ' left in ' +
        spotLabel(here)
      : 'Harvester released',
  }
}

// The tractor takes whatever tool stands in its spot. Nothing else attaches.
export function attachTool(farm: Farm, fieldId: number, value = ''): Result {
  if (value === 'harvester')
    throw Error(
      'A tractor cannot attach a harvester. Use farm.harvest(crop) or a harvester script.',
    )
  if (value)
    throw Error(
      'tractor.attach() takes no tool. Drive to the spot holding it, such as tractor.move(parking.get(3)), then call tractor.attach().',
    )
  const { field, id, yard, list, here } = context(farm, fieldId)
  requireYard(here)
  if (field.tool !== 'none')
    throw Error(`The ${field.tool} is already attached. Call tractor.detach() first.`)
  const target = list[here].tool
  if (!target) throw Error(`${Spot(here)} has nothing to attach.`)
  target.holder = id
  const name = target.tool[0].toUpperCase() + target.tool.slice(1)
  return {
    farm: store(farm, fieldId, yard),
    tool: target.tool,
    change: { id, spot: here, uses: [here], tool: { id: target.id, spot: here, held: true } },
    message: name + ' attached in ' + spotLabel(here),
  }
}

// Move a parked harvester, or any parked machine from the yard controls.
export function moveMachine(farm: Farm, fieldId: number, id: string, value: string) {
  const yard = yardOf(farm, fieldId)
  const list = spotsOf(farm, fieldId, yard)
  const from = yard.spots[id]
  if (from === undefined) throw Error('Choose a machine in this parking yard.')
  const spot = parseSpot(yard, value)
  if (spot !== from && !list[spot].free) throw occupied(list[spot])
  yard.spots[id] = spot
  const change: YardChange = { id, spot, uses: [from, spot] }
  return { farm: store(farm, fieldId, yard), change, message: 'Parked in ' + spotLabel(spot) }
}

export function applyYardChange(farm: Farm, fieldId: number, change: YardChange): Farm {
  const stored = farm.parking?.[fieldId] ?? yardOf(farm, fieldId)
  const yard: Yard = {
    ...stored,
    spots: { ...stored.spots },
    tools: stored.tools.map((t) => ({ ...t })),
  }
  yard.spots[change.id] = change.spot
  const find = (id: string) => yard.tools.find((t) => t.id === id)
  if (change.tool) {
    const t = find(change.tool.id)
    if (t) {
      t.spot = change.tool.spot
      if (change.tool.held) t.holder = change.id
      else delete t.holder
    }
  }
  const next = store(farm, fieldId, yard)
  return store(next, fieldId, yardOf(next, fieldId))
}

export function validParking(farm: Farm) {
  const { parking } = farm
  if (farm.standIn !== undefined) return false
  if (parking === undefined)
    return [...farm.fields, ...(farm.extraTractors ?? [])].every((t) => t.tool !== 'none')
  const spot = (n: number) => Number.isInteger(n) && n >= 0 && n < MAX_SPOTS
  return (
    Array.isArray(parking) &&
    parking.length <= farm.fields.length &&
    parking.every(
      (yard) =>
        !!yard &&
        Number.isInteger(yard.size) &&
        yard.size >= MIN_SPOTS &&
        yard.size <= MAX_SPOTS &&
        !!yard.spots &&
        typeof yard.spots === 'object' &&
        !Array.isArray(yard.spots) &&
        Object.values(yard.spots).every(spot) &&
        Array.isArray(yard.tools) &&
        yard.tools.length <= MAX_SPOTS &&
        new Set(yard.tools.map((t) => t?.id)).size === yard.tools.length &&
        yard.tools.every(
          (t) =>
            !!t &&
            isImplement(t.tool) &&
            typeof t.id === 'string' &&
            /^tool-[a-z]+-\d{1,2}$/.test(t.id) &&
            spot(t.spot) &&
            (t.holder === undefined || typeof t.holder === 'string'),
        ),
    )
  )
}
