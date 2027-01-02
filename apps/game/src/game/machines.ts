import {
  budgetWarning,
  fieldNames,
  MAX_NAME,
  position,
  SECTIONS,
  SHIFT_MINUTES,
  STEP_LENGTH,
  TANK_LITRES,
  tools,
  tractorModels,
  tractorName,
  tractors,
  type Farm,
  type Field,
  type Hitch,
  type TractorModel,
  type TractorState,
} from './farm.ts'
import {
  harvesterIds,
  harvesterNames,
  harvesterPrices,
  isHarvester,
  machineLog,
  machineSpecs,
  type Harvester,
  type MachineLog,
} from './harvesters.ts'
import { postCash } from './cashFlow.ts'
import { isImplement, settleYards } from './yard.ts'

// Keep room for every field's original tractor and each crop specialist even
// when the player fills the yard with duplicates before unlocking new land.
export const MAX_MACHINES = 32
export const MAX_EXTRA_MACHINES = MAX_MACHINES - fieldNames.length - harvesterIds.length

export type Machine = {
  id: string
  name: string
  primary: boolean
  minutes: number
  fuel: number
  tank: number
  metres: number
  parked: boolean
} & (
  | { kind: 'tractor'; model: TractorModel; fieldId: number; tool: Hitch }
  | { kind: 'harvester'; model: Harvester; fieldId?: undefined; tool?: undefined }
)

export const tractorId = (field: Pick<Field, 'id' | 'tractorNumber'>) =>
  'tractor-' + (field.tractorNumber ?? field.id + 1)
export const harvesterId = (kind: Harvester) => 'harvester-' + kind

export const primaryName = (farm: Farm, field: Field) =>
  farm.machineNames?.[tractorId(field)] ?? tractorName(field)

// Harvesters can work anywhere, while a tractor has one assigned field.
export function visibleMachine(roster: Machine[], id: string | undefined, fieldId: number) {
  return roster.find((m) => m.id === id && (m.kind === 'harvester' || m.fieldId === fieldId))
}

// IDs are independent of labels and tractor model upgrades. Additional units
// are append-only and use numbers outside the range reserved for new fields.
function roster(farm: Farm) {
  const result: Machine[] = []
  function tractor(field: TractorState & Pick<Field, 'id' | 'tractorNumber'>, primary: boolean) {
    result.push({
      id: tractorId(field),
      name: tractorName(field),
      kind: 'tractor',
      model: field.tractor,
      fieldId: field.id,
      primary,
      minutes: field.minutes,
      fuel: field.fuel,
      tank: TANK_LITRES,
      metres: field.distance,
      tool: field.tool,
      parked: field.last === -1,
    })
  }
  const counts = new Map<Harvester, number>()
  function harvester(kind: Harvester, log: MachineLog) {
    const number = (counts.get(kind) ?? 0) + 1
    counts.set(kind, number)
    result.push({
      id: harvesterId(kind) + (number === 1 ? '' : '-' + number),
      name: harvesterNames[kind] + (number === 1 ? '' : ' ' + number),
      kind: 'harvester',
      model: kind,
      primary: number === 1,
      minutes: log.minutes,
      fuel: log.fuel,
      tank: machineSpecs[kind].tank,
      metres: log.metres,
      parked: true,
    })
  }
  for (const field of farm.fields) tractor(field, true)
  for (const kind of farm.ownedHarvesters) harvester(kind, machineLog(farm.fleet, kind))
  farm.extraTractors?.forEach((unit, index) =>
    tractor({ ...unit, id: unit.fieldId, tractorNumber: fieldNames.length + index + 1 }, false),
  )
  for (const { kind, log } of farm.extraHarvesters ?? []) harvester(kind, log)
  return result
}

export function machines(farm: Farm): Machine[] {
  const units = roster(farm)
  for (const unit of units) unit.name = farm.machineNames?.[unit.id] ?? unit.name
  return units
}

export function machineById(farm: Farm, id: string): Machine {
  const unit = machines(farm).find((m) => m.id === id)
  if (!unit) throw Error('Choose a machine in your fleet.')
  return unit
}

// Operate on a projected machine, just like work and harvest commands.
// Idle time advances the selected shift without burning fuel or moving a tool.
export function reserveStart(view: Farm, fieldId: number, machine: Machine, minutes: number): Farm {
  if (minutes <= machine.minutes || view.runLimits?.shift) return view
  if (machine.kind === 'harvester') {
    const log = { ...machineLog(view.fleet, machine.model), minutes }
    return { ...view, fleet: { ...view.fleet, [machine.model]: log } }
  }
  const fields = [...view.fields]
  fields[fieldId] = { ...fields[fieldId], minutes }
  return { ...view, fields }
}

// Match the spelling accepted by a plan, including keyboard-friendly hyphens.
export const nameKey = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[‐-―−]/g, '-')

// A future model change or purchase must never shadow a name used by a plan.
function customName(name: string) {
  const lower = nameKey(name)
  return (
    !!name &&
    name.length <= MAX_NAME &&
    name === name.trim() &&
    !/[\u0000-\u001f\u007f]/.test(name) &&
    !/^(?:tractor-|harvester-)/.test(lower) &&
    !tractorModels.some((id) => lower.replace(/-\d+$/, '') === tractors[id].code.toLowerCase()) &&
    !harvesterIds.some(
      (kind) => lower === kind || lower.replace(/ \d+$/, '') === harvesterNames[kind].toLowerCase(),
    )
  )
}

export function renameMachine(farm: Farm, id: string, name: string): Farm {
  const defaults = roster(farm)
  const unit = defaults.find((m) => m.id === id)
  if (!unit) throw Error('Choose a machine in your fleet.')
  const title = name.trim()
  const labels = { ...farm.machineNames }
  if (title === unit.name) delete labels[id]
  else {
    if (!title || title.length > MAX_NAME)
      throw Error('Choose a name between 1 and ' + MAX_NAME + ' characters.')
    if (!customName(title)) throw Error('Choose a name other than a machine ID or model label.')
    if (
      Object.entries(labels).some(([key, text]) => key !== id && nameKey(text) === nameKey(title))
    )
      throw Error('This machine name is already in use.')
    labels[id] = title
  }
  return { ...farm, machineNames: labels }
}

export function machinePrice(model: TractorModel | Harvester): number {
  // The starter machines are free once, only when granted with the farm.
  if (isHarvester(model)) return model === 'grain' ? 1500 : harvesterPrices[model]
  if (!tractorModels.includes(model)) throw Error('Choose a machine model.')
  return model === 'a84' ? 1200 : tractors[model].price
}

function ownedField(farm: Farm, fieldId: number) {
  if (!Number.isInteger(fieldId) || !farm.fields[fieldId]) throw Error('Choose an owned field.')
  return farm.fields[fieldId]
}

export function buyMachine(farm: Farm, model: TractorModel | Harvester, fieldId: number): Farm {
  ownedField(farm, fieldId)
  const price = machinePrice(model)
  const unlocked = isHarvester(model)
    ? farm.ownedHarvesters.includes(model)
    : farm.ownedTractors.includes(model)
  if (!unlocked) throw Error('Unlock this model in the shop first.')
  if ((farm.extraTractors?.length ?? 0) + (farm.extraHarvesters?.length ?? 0) >= MAX_EXTRA_MACHINES)
    throw Error('The yard is full. You can own ' + MAX_EXTRA_MACHINES + ' additional machines.')
  const reason = budgetWarning(farm, price)
  if (reason) throw Error(reason)
  const next = postCash(farm, 'purchases', price)
  if (isHarvester(model)) {
    const unit = { kind: model, log: machineLog(undefined, model) }
    return settleYards({ ...next, extraHarvesters: [...(farm.extraHarvesters ?? []), unit] })
  }
  const unit: TractorState & { fieldId: number } = {
    fieldId,
    tractor: model,
    tool: farm.parking ? 'none' : 'cultivator',
    minutes: 0,
    fuel: TANK_LITRES,
    last: -1,
    lastPair: false,
    distance: 0,
  }
  return settleYards({ ...next, extraTractors: [...(farm.extraTractors ?? []), unit] })
}

const poseKeys = ['lastDirection', 'position', 'pendingSection', 'facesRight', 'aligned'] as const

// Copy only the movable portion of the field. Omitted pose properties (such as
// a just-cleared pending section) must not leak from one tractor to another.
function tractorState(unit: TractorState): TractorState {
  const { tractor, tool, minutes, fuel, last, lastPair, distance } = unit
  const state: TractorState = { tractor, tool, minutes, fuel, last, lastPair, distance }
  for (const key of poseKeys)
    if (Object.hasOwn(unit, key)) Object.assign(state, { [key]: unit[key] })
  return state
}

function withTractor(field: Field, unit: TractorState, number?: number): Field {
  const result = { ...field }
  for (const key of poseKeys) delete result[key]
  if (number === undefined) delete result.tractorNumber
  else result.tractorNumber = number
  return { ...result, ...tractorState(unit) }
}

export function transferTractor(farm: Farm, id: string, fieldId: number): Farm {
  const target = ownedField(farm, fieldId)
  const unit = machineById(farm, id)
  if (unit.kind !== 'tractor') throw Error('Harvesters are already shared across all fields.')
  if (unit.fieldId === fieldId) return farm
  if (!unit.parked) throw Error('Park this tractor before transferring it.')
  // Tools belong to their field's yard, so a moving tractor leaves its own behind.
  const bare = <T extends TractorState>(t: T): T =>
    farm.parking && isImplement(t.tool) ? { ...t, tool: 'none' } : t
  if (!unit.primary) {
    const extraTractors = farm.extraTractors!.map((t, i) =>
      i === tractorIndex(id) ? { ...bare(t), fieldId } : t,
    )
    return settleYards({ ...farm, extraTractors })
  }
  if (target.last !== -1) throw Error('Park both tractors before swapping fields.')
  const origin = farm.fields[unit.fieldId]
  const fields = [...farm.fields]
  fields[origin.id] = withTractor(origin, bare(target), target.tractorNumber ?? target.id + 1)
  fields[target.id] = withTractor(target, bare(origin), origin.tractorNumber ?? origin.id + 1)
  if (!farm.parking) return { ...farm, fields }
  // Each tractor takes over the other's spot.
  const parking = settleYards(farm).parking!.map((yard, i) => {
    const [from, to] =
      i === origin.id ? [id, tractorId(target)] : i === target.id ? [tractorId(target), id] : []
    if (!from || !to) return yard
    const { [from]: spot, ...spots } = yard.spots
    return { ...yard, spots: { ...spots, [to]: spot } }
  })
  return settleYards({ ...farm, fields, parking })
}

const tractorIndex = (id: string) => Number(id.slice('tractor-'.length)) - fieldNames.length - 1

// Extra harvesters are stored in purchase order but numbered within each
// model, starting at two because the original bay has the first machine.
function harvesterIndex(farm: Farm, id: string, model: Harvester) {
  let number = 1
  return farm.extraHarvesters!.findIndex(
    (unit) => unit.kind === model && harvesterId(model) + '-' + ++number === id,
  )
}

function assignedMachine(farm: Farm, id: string, fieldId: number) {
  ownedField(farm, fieldId)
  const unit = machineById(farm, id)
  if (unit.kind === 'tractor' && unit.fieldId !== fieldId)
    throw Error(
      unit.name + ' is assigned to ' + farm.fields[unit.fieldId].name + '. Transfer it first.',
    )
  return unit
}

// Project a single machine into the slots used by the original farm commands.
// The planner must commit each snapshot before saving, displaying or switching
// machines. This keeps the same fuel, service and work rules for every unit.
export function machineView(farm: Farm, id: string, fieldId: number): Farm {
  const unit = assignedMachine(farm, id, fieldId)
  if (unit.primary) return farm
  if (unit.kind === 'tractor') {
    const index = tractorIndex(id)
    const fields = [...farm.fields]
    fields[fieldId] = withTractor(
      fields[fieldId],
      farm.extraTractors![index],
      fieldNames.length + index + 1,
    )
    if (!farm.parking) return { ...farm, fields }
    const original = farm.fields[fieldId]
    return {
      ...farm,
      fields,
      standIn: { id: tractorId(original), fieldId, unit: tractorState(original) },
    }
  }
  const index = harvesterIndex(farm, id, unit.model)
  const extraHarvesters = [...farm.extraHarvesters!]
  const { kind, log } = extraHarvesters[index]
  // Keep the base log in the vacated slot so costs still sum correctly.
  extraHarvesters[index] = { kind, log: machineLog(farm.fleet, kind) }
  return { ...farm, extraHarvesters, fleet: { ...farm.fleet, [kind]: log } }
}

export function commitMachine(before: Farm, view: Farm, id: string, fieldId: number): Farm {
  const unit = assignedMachine(before, id, fieldId)
  if (unit.primary) return view
  if (unit.kind === 'tractor') {
    const fields = [...view.fields]
    const field = fields[fieldId]
    const original = before.fields[fieldId]
    fields[fieldId] = withTractor(field, original, original.tractorNumber)
    const extraTractors = [...view.extraTractors!]
    extraTractors[tractorIndex(id)] = { ...tractorState(field), fieldId }
    const state: Farm = { ...view, fields, extraTractors }
    delete state.standIn
    return state
  }
  const extraHarvesters = [...view.extraHarvesters!]
  const kind = unit.model
  extraHarvesters[harvesterIndex(before, id, kind)] = { kind, log: machineLog(view.fleet, kind) }
  const fleet = { ...view.fleet }
  if (before.fleet?.[kind]) fleet[kind] = before.fleet[kind]
  else delete fleet[kind]
  const state: Farm = { ...view, extraHarvesters, fleet }
  if (!before.fleet && !Object.keys(fleet).length) delete state.fleet
  return state
}

const isCount = (value: number) => Number.isSafeInteger(value) && value >= 0
function validMeters(unit: { fuel: number; minutes: number }, tank: number) {
  return (
    typeof unit.fuel === 'number' &&
    isCount(unit.fuel * 10) &&
    unit.fuel <= tank &&
    isCount(unit.minutes) &&
    unit.minutes <= SHIFT_MINUTES
  )
}

export function validMachineLog(log: MachineLog, kind: Harvester) {
  return (
    !!log &&
    validMeters(log, machineSpecs[kind].tank) &&
    isCount(log.metres) &&
    log.metres % STEP_LENGTH === 0 &&
    isCount(log.cost)
  )
}

export function validTractorState(t: TractorState, field: Field) {
  return (
    !!t &&
    tractorModels.includes(t.tractor) &&
    (t.tool === 'none' || tools.includes(t.tool)) &&
    typeof t.lastPair === 'boolean' &&
    (!t.lastPair ||
      (field.wide &&
        typeof t.last === 'number' &&
        t.last >= 0 &&
        t.last + 1 < field.rows.length)) &&
    (t.lastDirection === undefined || t.lastDirection === 1 || t.lastDirection === -1) &&
    (t.last === 'entrance' ||
      (Number.isInteger(t.last) && t.last >= -1 && t.last < field.rows.length)) &&
    (t.aligned === undefined || typeof t.aligned === 'boolean') &&
    (t.position === undefined || (isCount(t.position) && t.position <= SECTIONS)) &&
    (t.facesRight === undefined || typeof t.facesRight === 'boolean') &&
    (t.pendingSection === undefined ||
      (isCount(t.pendingSection) &&
        t.pendingSection < SECTIONS &&
        [position(t) - 1, position(t)].includes(t.pendingSection))) &&
    validMeters(t, TANK_LITRES) &&
    isCount(t.distance)
  )
}

// Called after the original fields, tractor ownership and fleet are validated.
export function validMachines(farm: Farm): boolean {
  const { extraTractors, extraHarvesters, machineNames } = farm
  if (
    (extraTractors !== undefined && !Array.isArray(extraTractors)) ||
    (extraHarvesters !== undefined && !Array.isArray(extraHarvesters)) ||
    (extraTractors?.length ?? 0) + (extraHarvesters?.length ?? 0) > MAX_EXTRA_MACHINES
  )
    return false
  const numbers = new Set<number>()
  for (const field of farm.fields) {
    const number = field.tractorNumber ?? field.id + 1
    if (
      field.tractorNumber === null ||
      !isCount(number) ||
      number < 1 ||
      number > farm.fields.length ||
      numbers.has(number) ||
      (field.priority !== undefined &&
        (!isCount(field.priority) || field.priority < 1 || field.priority > 99))
    )
      return false
    numbers.add(number)
  }
  for (const unit of extraTractors ?? []) {
    if (
      !unit ||
      !isCount(unit.fieldId) ||
      !farm.fields[unit.fieldId] ||
      unit.tool === 'harvester' ||
      unit.distance % STEP_LENGTH !== 0 ||
      !validTractorState(unit, farm.fields[unit.fieldId]) ||
      !farm.ownedTractors.includes(unit.tractor)
    )
      return false
  }
  for (const unit of extraHarvesters ?? []) {
    if (
      !unit ||
      !farm.ownedHarvesters.includes(unit.kind) ||
      !validMachineLog(unit.log, unit.kind) ||
      unit.log.morning !== undefined
    )
      return false
  }
  if (machineNames === undefined) return true
  if (!machineNames || typeof machineNames !== 'object' || Array.isArray(machineNames)) return false
  const ids = new Set(roster(farm).map((m) => m.id))
  const names = new Set<string>()
  for (const [id, name] of Object.entries(machineNames)) {
    if (!ids.has(id) || typeof name !== 'string' || !customName(name) || names.has(nameKey(name)))
      return false
    names.add(nameKey(name))
  }
  return true
}
