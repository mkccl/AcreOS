import { hasWide, type Field, type Step } from './farm.ts'
import {
  drivePath,
  fieldMachine,
  garage,
  harvestMachine,
  tractorPose,
  type Pose,
} from './fieldWorld.ts'
import type { Harvester } from './harvesters.ts'
import { harvesterId, tractorId, type Machine } from './machines.ts'
import { equipmentYard, parkingBay, parkingSlot, tractorSlot } from './parking.ts'
import type { Yard, YardTool } from './yard.ts'
import type { Activity } from './playback.ts'

export type FleetField = Field & {
  ownedHarvesters: Harvester[]
  awayHarvesters: Harvester[]
  machines?: Machine[]
  selectedMachineId?: string
  tractorPoses?: Record<string, Field>
  yard?: Yard
}

type Unit = {
  id: string
  from: Field
  to: Field
  step?: Step
  t: number
  bay?: Pose
  arrival?: Pose
  harvester?: Harvester
  moving: boolean
}

const isMotion = (step?: Step) =>
  step?.kind === 'work' ||
  step?.kind === 'move' ||
  step?.kind === 'drive' ||
  step?.kind === 'park' ||
  step?.kind === 'shuttle'

// A field is the terrain. Each machine has a separate pose, even for two
// tractors of the same model, or a combine whose next call is on another field.
export function sceneTraffic(field: FleetField, step?: Step, t = 0, activities: Activity[] = []) {
  const local = field.machines ?? []
  const primary = tractorId(field)
  const shared = field.yard
  const slot = (id: string, spot: number) =>
    id.startsWith('harvester-') ? parkingSlot(spot) : tractorSlot(spot)
  const yard = shared
    ? {
        homes: new Map<string, Pose>(
          Object.entries(shared.spots).map(([id, spot]) => [id, slot(id, spot)]),
        ),
        rows: shared.size / 2,
      }
    : equipmentYard(field.ownedHarvesters, local, field.id, primary)
  const away = new Set(field.awayHarvesters.map(harvesterId))
  const actions = new Map<string, { step: Step; progress: number }>()
  function action(s: Step, progress: number) {
    const kind = s.vehicle?.from.activeHarvester
    const id = s.machineId ?? (kind ? harvesterId(kind) : primary)
    if (s.field === field.id) actions.set(id, { step: s, progress })
    else if (kind && (isMotion(s) || s.vehicle?.from.last !== -1)) away.add(id)
    return id
  }
  let focus = step ? action(step, t) : primary
  for (const a of activities) action(a.step, a.progress)
  const units: Unit[] = []
  const parked: { id: string; kind: Harvester; bay: Pose }[] = []
  const used = new Set<string>()
  function unit(id: string, base: Field, harvester?: Harvester): Unit {
    const active = actions.get(id)
    const s = active?.step
    return {
      id,
      from: s?.vehicle?.from ?? base,
      to: s?.vehicle?.to ?? s?.state.fields[field.id] ?? base,
      step: s,
      t: active?.progress ?? 0,
      bay: yard.homes.get(id),
      arrival: shared && s?.yard ? slot(id, s.yard.spot) : undefined,
      moving: isMotion(s),
      harvester,
    }
  }

  const main = unit(primary, field)
  const tools: { tool: YardTool; bay: Pose }[] = []
  for (const tool of shared?.tools ?? []) {
    const active = [...actions.values()].find((a) => a.step.yard?.tool?.id === tool.id)
    const change = active?.step.yard?.tool
    const held = active && change && active.progress >= 0.5 ? change.held : !!tool.holder
    if (!held) tools.push({ tool, bay: tractorSlot(change?.spot ?? tool.spot) })
  }
  if (shared && main.from.tool === 'harvester' && main.step?.kind !== 'shuttle') {
    // An older script borrows a harvester. The tractor waits in its spot.
    const kind = fieldMachine(main.from, main.step?.worked?.[0], field.ownedHarvesters)
    const id = kind && harvesterId(kind)
    const home = { ...field, last: -1 as const, tool: 'none' as const }
    const out = main.from.last !== -1 || main.to.last !== -1
    if (kind && id && out && !actions.has(id) && !away.has(id)) {
      units.push({ ...main, id, harvester: kind, bay: yard.homes.get(id), arrival: undefined })
      used.add(id)
      if (focus === primary) focus = id
    }
    units.push(
      out
        ? { id: primary, from: home, to: home, t: 0, moving: false, bay: yard.homes.get(primary) }
        : { ...main, from: { ...main.from, tool: 'none' } },
    )
  } else if (shared) units.push(main)
  // Older scripts attach a harvester. They drive its body in place of
  // the field's tractor, which stays in the workshop until the next hitch.
  const legacy =
    shared || main.step?.kind === 'shuttle' || main.step?.machineId
      ? undefined
      : fieldMachine(
          main.from,
          main.step?.worked?.[0],
          field.ownedHarvesters,
          main.moving ? undefined : field.awayHarvesters,
        )
  if (legacy) {
    const id = harvesterId(legacy)
    if (!actions.has(id) && !away.has(id)) {
      units.push({ ...main, id, harvester: legacy })
      used.add(id)
      if (focus === primary) focus = id
    }
    const home = { ...field, last: -1 as const }
    units.push({
      id: primary,
      from: home,
      to: home,
      t: 0,
      moving: false,
      bay: yard.homes.get(primary),
    })
  } else if (!shared) units.push(main)

  for (const machine of local) {
    if (machine.kind !== 'tractor' || machine.primary || machine.fieldId !== field.id) continue
    const pose = field.tractorPoses?.[machine.id]
    if (pose) units.push(unit(machine.id, pose))
  }

  function combine(id: string, kind: Harvester) {
    if (away.has(id) || used.has(id)) return
    if (actions.has(id)) units.push(unit(id, field, kind))
    else parked.push({ id, kind, bay: yard.homes.get(id) ?? parkingBay(kind) })
  }
  for (const kind of field.ownedHarvesters) combine(harvesterId(kind), kind)
  for (const machine of local) {
    if (machine.kind === 'harvester' && !machine.primary) combine(machine.id, machine.model)
  }
  return { units, parked, tools, focus, rows: yard.rows }
}

const smooth = (t: number) => t * t * (3 - 2 * t)

// Keep one curve and wheel odometer per physical vehicle. Selecting a
// different machine mid-pass must not restart any wheel or tool animation.
export function machineMotion() {
  let previous: Unit | undefined
  let odometer = 0
  let path: ReturnType<typeof drivePath> | undefined
  return (unit: Unit, owned: Harvester[]) => {
    const { from, to, step, t, harvester, moving, bay, arrival } = unit
    if (!previous || previous.step !== step || previous.from.id !== from.id) {
      if (
        path &&
        previous?.from.id === from.id &&
        previous.to.last === from.last &&
        previous.to.distance === from.distance
      ) {
        odometer += path.rotationDistance
      } else odometer = from.distance
      path = moving ? drivePath(from, to, step?.kind === 'shuttle', bay, arrival ?? bay) : undefined
      previous = unit
    }
    const motion = path?.at(t)
    const pose =
      motion?.pose ??
      (from.last === -1
        ? (bay ?? (harvester ? parkingBay(harvester) : garage))
        : tractorPose(from, harvester))
    const work = step?.worked
    const stationary = to.distance === from.distance
    const pass = work ? (stationary ? t : (motion?.pass ?? 0)) : 0
    const alignment = motion?.alignment ?? 0
    const liftProgress = work ? alignment : t
    const lift = motion ? smooth(Math.min(1, Math.min(liftProgress, 1 - liftProgress) * 6)) : 0
    const opened = Number(from.lastPair && hasWide(from))
    const open = opened + (Number(to.lastPair && hasWide(to)) - opened) * smooth(alignment)
    const index = work?.[0] ?? from.last
    const paired = work
      ? work.length === 2
      : from.lastPair && (!moving || (step?.kind === 'move' && to.lastPair))
    const aligned = !motion || alignment === 1 || (stationary && !!work)
    const secondary =
      harvester && !from.activeHarvester && paired && aligned && typeof index === 'number'
        ? harvestMachine(from, index + 1, owned)
        : undefined
    return {
      ...unit,
      pose,
      pass,
      lift,
      open,
      secondary,
      travel: odometer + (motion?.driven ?? 0),
      curvature: motion?.curvature ?? 0,
    }
  }
}

export type Motion = ReturnType<ReturnType<typeof machineMotion>>
