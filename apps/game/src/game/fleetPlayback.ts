import { currentRow, replayWork, type Farm, type Field, type Step } from './farm.ts'
import { commitMachine, machineById, machineView, reserveStart } from './machines.ts'
import type { Clip } from './playback.ts'
import { applyYardChange } from './yard.ts'

// Different bays and garages meet on the approach to a field. A departure
// uses the gate at the end of its drive, a return at the beginning. Look for
// gaps so booking a machine's way home doesn't block a second unit all day.
type Crossing = { start: number; end: number; machine: string }

function reserveGate(crossings: Crossing[], clip: Clip, start: number) {
  const crossing = 1500
  const offset = clip.step.kind === 'drive' ? clip.end - clip.start - crossing : 0
  let gate = start + offset
  let i = 0
  for (const prior of crossings) {
    if (gate + crossing <= prior.start) break
    if (gate < prior.end) {
      gate = prior.end
      clip.waitReason = 'Field entrance · ' + prior.machine
    }
    i++
  }
  crossings.splice(i, 0, {
    start: gate,
    end: gate + crossing,
    machine: clip.step.machineName ?? clip.step.machineId!,
  })
  return gate - offset
}

function rowsUsed(step: Step) {
  if (step.worked) return step.worked
  const rows = new Set<number>()
  if (step.kind === 'move' || step.kind === 'park') {
    const from = step.vehicle?.from
    if (from && typeof from.last === 'number' && from.last >= 0) {
      rows.add(from.last)
      if (from.lastPair) rows.add(from.last + 1)
    }
    if (step.kind === 'move')
      rows.add(currentRow(step.vehicle?.to ?? step.state.fields[step.field]))
  }
  return rows
}

function withRows(pose: Field, field: Field): Field {
  return { ...pose, rows: field.rows, stubble: field.stubble }
}

// A clip may complete ahead of a different job that was planned first. Keep
// only its own machine's movement and replay the validated work on the live
// rows. No future seed, crates, wear or in-progress passes may reach Stop.
function complete(state: Farm, step: Step): Farm {
  const next = advance(state, step)
  return step.yard ? applyYardChange(next, step.field, step.yard) : next
}

function advance(state: Farm, step: Step): Farm {
  const id = step.machineId!
  const index = step.field
  if (step.startAt !== undefined) {
    const ready = reserveStart(
      machineView(state, id, index),
      index,
      machineById(state, id),
      step.startAt,
    )
    return commitMachine(state, ready, id, index)
  }
  if (step.kind === 'notice' || step.kind === 'print') return state
  const pose = step.vehicle?.to ?? step.state.fields[index]
  const kind = pose.activeHarvester
  if (kind && step.kind !== 'work' && step.kind !== 'drive') return state
  let view = machineView(state, id, index)
  if (kind && step.kind === 'drive') {
    // Both legs of the trip are already reserved when leaving the bay.
    const log = machineView(step.state, id, index).fleet![kind]
    return commitMachine(state, { ...view, fleet: { ...view.fleet, [kind]: log } }, id, index)
  }
  const tractor = view.fields[index]
  const fields = [...view.fields]
  fields[index] = withRows(pose, tractor)
  view = { ...view, fields }
  if (step.kind === 'work') {
    fields[index].pendingSection = step.section
    view = replayWork(view, step)
    // A harvester pose is temporary. Keep the actual tractor wherever it
    // last stopped, even if it is following behind on this very field.
    if (kind) view.fields[index] = withRows(tractor, view.fields[index])
  }
  return commitMachine(state, view, id, index)
}

// The planner has already chosen the rows and allocated fuel, shift time,
// storage and cash in priority order. Book each machine once across all
// fields. A following job may start a row as soon as its predecessor clears
// it, without waiting for the rest of the field.
export function scheduleMachines(initial: Farm, clips: Clip[]) {
  const lanes = new Map<string, Clip>()
  const rows = new Map<string, Clip>()
  const gates = new Map<number, Crossing[]>()
  // Changes to the same spot or tool must play in planning order.
  const yard = new Map<string, Clip>()
  for (const [i, clip] of clips.entries()) {
    const { step } = clip
    const machine = step.machineId!
    const previous = lanes.get(machine)
    const ready = previous?.end ?? clip.start
    let start = ready
    // Shift minutes are independent. Delay only this machine while jobs
    // already booked on other lanes continue to play.
    if (step.startAt !== undefined && step.vehicle) {
      start += (step.startAt - step.vehicle.from.minutes) * 100
      clip.waitReason = step.message
    }
    // Leave the entrance clear while waiting for a row. A machine can
    // approach as its predecessor finishes the pass, arriving just in time.
    const next = clips[i + 1]?.step
    const entering = step.kind === 'drive' && next?.machineId === machine
    const approach = entering ? clip.end - clip.start : 0
    for (const row of rowsUsed(entering ? next : step)) {
      const key = step.field + '/' + row
      const last = rows.get(key)
      if (last && last.end > start + approach) {
        start = last.end - approach
        clip.waitReason =
          'Row ' + (row + 1) + ' · ' + (last.step.machineName ?? last.step.machineId)
      }
      if (!entering) rows.set(key, clip)
    }
    const claims = step.yard
      ? [
          ...step.yard.uses.map((spot) => step.field + '/spot/' + spot),
          ...(step.yard.tool ? [step.field + '/' + step.yard.tool.id] : []),
        ]
      : []
    for (const key of claims) {
      const last = yard.get(key)
      if (last && last.step.machineId !== machine && last.end > start) {
        start = last.end
        clip.waitReason = 'Parking yard · ' + (last.step.machineName ?? last.step.machineId)
      }
      yard.set(key, clip)
    }
    const inYard = !!step.yard && step.vehicle?.from.last === -1 && step.kind === 'park'
    if ((step.kind === 'drive' || step.kind === 'park') && !inYard) {
      const crossings = gates.get(step.field) ?? []
      start = reserveGate(crossings, clip, start)
      gates.set(step.field, crossings)
    }
    if (previous && previous.step.jobId !== step.jobId) {
      const prior =
        (previous.step.machineName ?? machine) + ' · ' + initial.fields[previous.step.field].name
      clip.waitMs = start - clip.start
      clip.waitReason = clip.waitReason ? prior + ', ' + clip.waitReason : prior
    } else if (start > ready) clip.waitMs = start - ready
    clip.end += start - clip.start
    clip.start = start
    lanes.set(machine, clip)
  }
  if (lanes.size < 2) return
  const final = clips.at(-1)!.step.state
  clips.sort((a, b) => a.end - b.end)
  let state = initial
  for (const clip of clips) {
    const { step } = clip
    // At a join use the planner's canonical ordering of stubble and lots.
    const after = clip === clips.at(-1) ? final : complete(state, step)
    clip.step = { ...step, state: after }
    if (step.vehicle) {
      clip.step.vehicle = {
        from: withRows(step.vehicle.from, state.fields[step.field]),
        to: withRows(step.vehicle.to, after.fields[step.field]),
      }
    }
    state = after
  }
}

// Tractor positions live in the save. Harvesters only have a pose while
// travelling, so keep them visible between movements if the gate or a row
// is occupied. These holds never become commands, saves or report entries.
export function animationOrder(clips: Clip[]) {
  const starts = [...clips]
  for (const { step, start, waitMs } of clips) {
    const from = step.vehicle?.from
    if (!waitMs || !from?.activeHarvester || from.last === -1) continue
    starts.push({
      start: start - waitMs,
      end: start,
      step: { ...step, kind: 'notice', worked: undefined, vehicle: { from, to: from } },
    })
  }
  return starts.sort((a, b) => a.start - b.start)
}
