import {
  bayTravel,
  harvesterCrops,
  harvesterFor,
  harvesterIds,
  harvesterNames,
  machineLog,
  machineSpecs,
} from './harvesters.ts'
import {
  commitMachine,
  harvesterId,
  machineById,
  machines,
  machineView,
  nameKey,
  reserveStart,
  tractorId,
  type Machine,
} from './machines.ts'
import { todayNet } from './cashFlow.ts'
import { moveMachine, spotsOf, yardOf } from './yard.ts'
import { asItem, asProduct, itemInfo, processing, space, truckLeft } from './industry.ts'
import { asEvent, eventTonight, sowRushBy, upcomingEvents } from './events.ts'
import { buildBlock, processLimit, shipLimit } from './production.ts'
import { calendar, inSeason } from './crops.ts'
import { haulCapacity, haulLimit, localStore, room, siteIndex, siteName } from './logistics.ts'
import {
  upkeep,
  affordableRows,
  cropPlan,
  frostSafe,
  pickBy,
  plantingBlock,
  rainMoisture,
  rowNeedsWater,
  rowYield,
  waterUse,
  type Care,
} from './growing.ts'
import { activeRules, asRule, codeLimit, hasRule, seasonNumber } from './seasons.ts'
import {
  asCrop,
  canDispatch,
  harvesterQuote,
  clockTime,
  dispatchHarvester,
  checkHarvester,
  driveHarvester,
  harvesterMinutes,
  harvesterPose,
  moveHarvester,
  returnHarvester,
  workHarvester,
  forecast,
  currentRow,
  tractorPosition,
  rowRoute,
  isSectionMove,
  routeMinutes,
  SECTIONS,
  worksDuringMove,
  changeMinutes,
  IneligibleRow,
  outstanding,
  sowingNeed,
  nextPassMinutes,
  hasWide,
  tractors,
  plan,
  returnHome,
  SHIFT_MINUTES,
  TANK_LITRES,
  workMinutes,
  workRows,
  type Farm,
  type Field,
  type Program,
  type Step,
} from './farm.ts'
import {
  activeOffer,
  canAccept,
  canDeliver,
  canDeliverRush,
  capacity,
  inventory,
  cropInfo,
  buyer,
  discount,
  demand,
  dueDay,
  filled,
  offersFor,
  stored,
  type Crop,
} from './market.ts'
import { allocation, OUTLOOK_DAYS, outlookPrice } from './storage.ts'
import { languages, type Language } from './language.ts'
import { legacySeed } from './legacyDaily.ts'
import { constantNames, instrument, type DebugFrame, type Trace } from './debug.ts'
import { isScriptId } from './scriptReferences.ts'
import { bundle, emptyScript, fixCalled, waitError } from './prepare.ts'

export type RunOptions = {
  language?: Language
  fieldId?: number
  programs?: Program[]
  // The role and name of a manual run. Its source may still be a draft.
  program?: Program
  // The machine a manual machine script drives.
  machineId?: string
  // Manual farm runs bring the tractor home before the script first uses it and when it ends.
  fromGarage?: boolean
  // When only saved files have breakpoints, the first possible stop is in
  // one of these files. Includes plans, machine scripts and shared helpers.
  debugHelpers?: string[]
  onBundle?: (script: ReturnType<typeof bundle>, calledFile?: string) => void
}

// Global scripts and field plans can invoke jobs written in either language.
export function runLanguages({ language = 'python', program, programs = [] }: RunOptions) {
  const role = program?.role
  const canCallJobs = !role || role === 'field' || programs.some((p) => p.fields.length > 0)
  const reached = programs.filter((p) => {
    if (role === 'machine') return false
    if (p.role === 'machine') return canCallJobs && p.machines?.length !== 0
    if (role === 'field') return false
    return p.role === 'farm' ? !role && p.enabled : p.fields.length > 0
  })
  return new Set<Language>([language, ...reached.map((p) => p.language ?? 'python')])
}

// Reads that depend on where the tractor is or how much of its shift is left.
const tractorReads = new Set([
  'position',
  'tractor_row',
  'route',
  'route_minutes',
  'work_minutes',
  'in_garage',
  'change_minutes',
  'tractor_spot',
  'parking',
  'minutes_left',
  'machine_minutes_left',
])
// A harvester script must not plan around the tractor that shares its field.
const tractorOnly = new Set([
  'position',
  'tractor_row',
  'route',
  'route_minutes',
  'in_garage',
  'change_minutes',
  'tool',
  'tractor_spot',
  'model',
  'fuel',
  'fuel_per_pass',
  'attach_minutes',
  'pass_minutes',
  'travel_minutes',
])
// Reads unlocked by the Farm computer.
const computerReads = new Set([
  'orders',
  'forecast',
  'unit_fuel',
  'unit_minutes_left',
  'field_has_ripe',
  'field_needs_water',
  'field_has_soil',
  'field_has_tilled',
])
const tractorActions = new Set<Command>(['move', 'drive', 'park', 'attach', 'detach', 'work', 'shuttle'])

// A plan or machine script passes these requests to the planner. They produce
// ordinary steps, each with the name of its script and machine.
type Request =
  | 'park_harvester'
  | 'drive_harvester'
  | 'move_harvester'
  | 'work_harvester'
  | 'dispatch'
  | 'run_machine'
  | 'run_field'
  | 'priority'
  | 'harvest_rows'
type Command = Step['kind'] | Request
export type Bridge = {
  trace?: (line: number, fn: string, values: string) => boolean
  read: (what: string, key: number | string, daysAhead?: number) => string | number | boolean | null
  canWork: (index: number, crop: string, pair: boolean) => boolean
  emit: (
    kind: Command,
    value: string,
    line: number,
    crop: string,
    pair: boolean,
    care?: Care | '',
  ) => string
}
export type Runner = (code: string, bridge: Bridge) => void
export type Runners = Partial<Record<Language, Runner>>

// One visit by one machine. Commands see the farm through that machine's own
// tank, tool and shift, while `farm` keeps the true state for every step.
// A harvester's place in the field lasts for one job. `pose` is unset while parked.
type Job = { id: number; machine: Machine; crop: Crop; farm: Farm; pose?: Field }
type Scope = {
  // Credited on each step. A free script leaves its steps unnamed.
  name?: string
  role?: Program['role']
  // Runs at 06:00 rather than from the editor.
  morning: boolean
  // The plan that gave this script its work, and the line that did.
  plan?: { name: string; line?: number }
  job?: Job
  refusal: string
}
const worked = (steps: Step[]) => steps.some((s) => s.kind === 'work')
export const fieldPriority = (field: Field) => field.priority ?? field.id + 1

function requireLink(program: Program, machine: Machine) {
  if (program.machines && !program.machines.includes(machine.id))
    throw Error(`Link “${program.name}” to ${machine.name} in Machines before running it.`)
}

// Both languages plan against the same snapshot. A failed morning routine rolls
// back only its own commands, leaving other tractors and the day change intact.
export function compilePlan(
  runners: Runners,
  source: string,
  state: Farm,
  options: RunOptions = {},
  trace?: Trace,
) {
  const steps: Step[] = []
  const role = options.program?.role
  let manualMachine: Machine | undefined
  if (role === 'machine') {
    if (!options.machineId) throw Error('Choose a machine for this script.')
    manualMachine = machineById(state, options.machineId)
    requireLink(options.program!, manualMachine)
  }
  const primary = options.fieldId ?? manualMachine?.fieldId ?? 0
  if (!state.fields[primary]) throw Error('Choose an owned field.')
  let fieldId = primary
  let readError = ''
  const commandLimit = 'Script exceeds 300 commands. Shorten the script or its scheduled routines.'
  let exceeded = false
  // One budget per tractor for the entire plan, including all scheduled mornings.
  // A scoped machine has its own on each field it visits.
  const limit = 300 * SECTIONS
  let remaining = new Map<string, number>()
  const root: Scope = {
    name: role && options.program!.name,
    role,
    morning: false,
    plan: role && role !== 'machine' ? { name: options.program!.name } : undefined,
    refusal: '',
  }
  let scope = root
  // Where each step came from, for the trips home after a manual run.
  const origin = new WeakMap<Step, Scope>()
  let didWork = false
  // Fields a farm plan already ran. Each field runs once per morning or manual plan.
  let finished = new Set<number>()
  const prepared = new Map<Program, ReturnType<typeof bundle>>()
  const instrumented = new Map<ReturnType<typeof bundle>, string>()
  const watched =
    trace && !trace.failure && options.debugHelpers?.length
      ? new Set(options.debugHelpers)
      : undefined
  // Suspended statements keep the values they had before entering a call.
  // Nested plans have their own interpreter and start at relative depth zero.
  const stack: DebugFrame[] = []
  let base = 0
  let recording = !watched
  let bytes = 0
  let active: ReturnType<typeof bundle> | undefined
  let activeLanguage: Language = options.language ?? 'python'

  // Credit a step to its script and machine, then store the true farm in it.
  function stamp(step: Step): Step {
    const { name, plan, job } = scope
    if (name) step.program = name
    if (plan) {
      step.planName = plan.name
      step.planLine = plan.line ?? step.line
    }
    if (!job) return step
    const { machine } = job
    return {
      ...step,
      machineId: machine.id,
      machineName: machine.name,
      jobId: job.id,
      vehicle: step.vehicle ?? { from: pose(state, job), to: pose(step.state, job) },
      state: commitMachine(job.farm, step.state, machine.id, fieldId),
    }
  }
  function push(step: Step) {
    steps.push(step)
    origin.set(step, scope)
    state = step.state
    if (scope.job) {
      scope.job.farm = state
      state = machineView(state, scope.job.machine.id, fieldId)
    }
  }
  function spend(unit: string, cost: number) {
    const key = unit + '@' + fieldId
    const budget = (remaining.get(key) ?? limit) - cost
    remaining.set(key, budget)
    if (budget < 0) exceeded = true
  }
  function add(action: Step) {
    const step = stamp(action)
    // Five sections cost one command whether driving alone or working as we go.
    if (!worksDuringMove(steps.at(-1), step))
      spend(step.machineId ?? '', step.kind === 'work' || isSectionMove(step) ? 1 : SECTIONS)
    if (!exceeded) push(step)
  }
  // A harvester has no saved place in the field, so read its pose from its job and log.
  function pose(farm: Farm, { machine, pose }: Job): Field {
    if (machine.kind === 'tractor') return farm.fields[fieldId]
    return harvesterPose(farm, fieldId, machine.model, pose)
  }
  function notice(text: string, error = false) {
    add({ ...plan(state, 'notice', text, 0, fieldId), error })
  }

  // Wait for the first use. A script that only sells or advances the day must not
  // spend shift time or bring a tractor in from a gale.
  let home = new Set<string>()
  function bringHome() {
    const { job } = scope
    if (!options.fromGarage || scope.morning) return
    // Plans and harvesters leave the field's tractor where it is.
    if (job ? job.machine.kind !== 'tractor' : scope.role) return
    const id = tractorId(state.fields[fieldId])
    if (home.has(id)) return
    home.add(id)
    if (state.fields[fieldId].last !== -1) push(stamp(returnHome(state, fieldId)))
  }

  // Undo everything a failed script did, including the machines it moved.
  function checkpoint() {
    const saved = { state, count: steps.length, budgets: new Map(remaining), home: new Set(home) }
    const before = new Set(finished)
    const frameCount = trace?.frames.length ?? 0
    const beforeBytes = bytes
    const wasRecording = recording
    return () => {
      steps.length = saved.count
      // Discard stops in a caught job whose actions were rolled back. An
      // uncaught error replay keeps its innermost matching frame instead.
      if (trace && !trace.failure) {
        trace.frames.length = frameCount
        bytes = beforeBytes
        recording = wasRecording
      }
      state = saved.state
      remaining = saved.budgets
      home = saved.home
      finished = before
    }
  }
  function within(next: Scope, id: number, run: () => void) {
    const caller = scope
    const field = fieldId
    scope = next
    fieldId = id
    try {
      run()
    } finally {
      scope = caller
      fieldId = field
    }
  }
  // Show this machine's own tank, tool and shift until the job ends.
  function operate(job: Job, run: () => void) {
    scope.job = job
    state = machineView(job.farm, job.machine.id, fieldId)
    try {
      run()
      // Harvesters serve every field, so none stays behind when its job ends.
      if (job.pose) {
        push(stamp(returnHarvester(state, pose(state, job), 0)))
        job.pose = undefined
      }
    } finally {
      state = job.farm
    }
  }
  // Debug playback keeps every explicit manual call in script order,
  // including an existing tractor routine called by a farm plan.
  function inspectable() {
    return !scope.morning
  }
  function execute(script: ReturnType<typeof bundle>, language: Language = 'python') {
    const run = runners[language]
    if (!run) throw Error('Script runtime unavailable.')
    const maxTokens = codeLimit(state, language)
    if (maxTokens !== null && script.tokens > maxTokens) {
      throw Error(
        `Compact code limit: ${script.tokens}/${maxTokens} tokens (including helpers). Comments and spacing are free.`,
      )
    }
    const previous = active
    const previousLanguage = activeLanguage
    const previousBase = base
    base = stack.length
    active = script
    activeLanguage = language
    try {
      let code = script.code
      if (inspectable()) {
        const file = scope === root ? undefined : scope.name
        if (!trace) options.onBundle?.(script, file)
        else if (!trace.truncated) {
          if (!instrumented.has(script)) instrumented.set(script, instrument(code, language))
          code = instrumented.get(script)!
        }
      }
      run(code, bridge)
    } catch (error) {
      throw Error(
        (error as Error).message.replace(/^Line (\d+)/, (_, n) => script.location(Number(n)).label),
      )
    } finally {
      active = previous
      activeLanguage = previousLanguage
      stack.length = base
      base = previousBase
    }
  }
  function runSaved(program: Program) {
    if (!prepared.has(program)) {
      if (!program.code.trim())
        throw Error(
          emptyScript +
            ' Open it and add some code, or ' +
            (program.role === 'machine' ? 'remove the call to it.' : 'turn off its schedule.'),
        )
      try {
        prepared.set(program, bundle(program.code, true, program.language, options.programs))
      } catch (error) {
        const message = (error as Error).message
        // Only problems in this file's own text start this way.
        const own = /^(?:Line \d+ · (?!Helper “|Circular helper)|Keep your script)/.test(message)
        throw Error(own ? message + ' ' + fixCalled : message)
      }
    }
    execute(prepared.get(program)!, program.language)
  }
  // The caller reports its own line first, then the saved script and line that failed.
  function named(program: Program, error: unknown) {
    const text = (error as Error).message.replace(/^((?:.* · )?Line \d+ · )ValueError: /, '$1')
    return Error(program.name + ' · ' + text)
  }

  const fieldProgram = (id: number) =>
    options.programs?.find((p) => (!p.role || p.role === 'field') && p.fields.includes(id))
  const fieldScope = (program: Program, morning: boolean): Scope => ({
    name: program.name,
    role: program.role,
    morning,
    plan: program.role ? { name: program.name } : undefined,
    refusal: '',
  })

  function chooseMachine(kind: Machine['kind'], ref: string) {
    const wanted = nameKey(ref)
    if (!wanted) {
      if (kind === 'tractor') return machineById(state, tractorId(state.fields[fieldId]))
      throw Error('Name a harvester, such as machines.harvester("grain").')
    }
    const fleet = machines(state)
    // The base harvester also answers to its model, even under a custom name.
    const model =
      kind === 'harvester' &&
      harvesterIds.find((k) => k === wanted || nameKey(harvesterNames[k]) === wanted)
    const machine =
      fleet.find((m) => m.id === wanted || m.name === ref) ??
      fleet.find((m) => nameKey(m.name) === wanted) ??
      fleet.find((m) => model && m.id === harvesterId(model))
    if (!machine) {
      if (model) throw Error('Buy the ' + harvesterNames[model] + ' first.')
      throw Error('No ' + kind + ' named “' + ref + '”. Check its name in Machines.')
    }
    if (machine.kind !== kind)
      throw Error(`${machine.name} is a ${machine.kind}. Use machines.${machine.kind}().`)
    return machine
  }

  // The interpreters receive a snapshot of the roster, never the saved source.
  // Running a job still checks the live machine, its field and its links.
  function describeMachine(unit: Machine) {
    const linked = (options.programs ?? []).filter((p) => p.machines?.includes(unit.id))
    return {
      id: unit.id,
      name: unit.name,
      kind: unit.kind,
      model: unit.model,
      field: unit.kind === 'tractor' ? state.fields[unit.fieldId].name : null,
      scripts: linked.map((p) => p.name),
      scriptIds: Object.fromEntries(
        linked.filter((p) => p.scriptId).map((p) => [p.name, p.scriptId]),
      ),
    }
  }

  let lastJob = 0
  // Cleans up after itself on failure, so a plan that catches the error can go on.
  function runMachine(value: string, line: number) {
    if (scope.job)
      throw Error('A machine script cannot run another machine. Call both from a plan.')
    if (scope.role === 'farm')
      throw Error('A farm plan runs field plans. Run machines from a field plan.')
    didWork = false
    const [kind, ref, name, argument = 'wheat', at] = JSON.parse(value) as [
      Machine['kind'],
      string,
      string,
      string?,
      string?,
    ]
    const machine = chooseMachine(kind, ref)
    // Another field's tractor has to be transferred first.
    machineView(state, machine.id, fieldId)
    const program = options.programs?.find((p) => p.scriptId === name || p.name === name)
    if (!program && isScriptId(name))
      throw Error('No machine script with ID ' + name + ' on this farm.')
    if (!program) throw Error('No saved script named “' + name + '”.')
    if (program.role !== 'machine') throw Error('“' + name + '” is not a machine script.')
    requireLink(program, machine)
    const crop = asCrop(argument)
    if (at !== undefined && !/^(?:0[6-9]|1[0-7]):[0-5]\d$/.test(at))
      throw Error('Choose a start time from 06:00 to 17:59, such as 09:30.')
    const caller = scope
    // Even a job without work uses a command, so a loop of them still ends.
    spend('jobs', SECTIONS)
    if (exceeded) return
    const restore = checkpoint()
    const start = steps.length
    const next: Scope = {
      name: program.name,
      role: 'machine',
      morning: caller.morning,
      plan: { name: caller.name ?? options.program?.name ?? languages[activeLanguage].file, line },
      refusal: '',
    }
    try {
      within(next, fieldId, () =>
        operate({ id: ++lastJob, machine, crop, farm: state }, () => {
          if (at !== undefined) {
            const startAt = (Number(at.slice(0, 2)) - 6) * 60 + Number(at.slice(3))
            const ready = reserveStart(state, fieldId, machine, startAt)
            if (ready !== state) {
              const label = 'Waiting until ' + clockTime(startAt)
              add({ ...plan(state, 'notice', label, 0, fieldId), state: ready, startAt })
            }
          }
          runSaved(program)
          // Explain an idle machine without failing the rest of the plan.
          if (next.refusal && !worked(steps.slice(start))) notice('No passes · ' + next.refusal)
        }),
      )
    } catch (error) {
      restore()
      throw named(program, error)
    }
    caller.refusal ||= next.refusal
    didWork = worked(steps.slice(start))
  }

  // A scheduled routine fails alone. Its field keeps the state it had before.
  function runMorningProgram(program: Program, id: number) {
    const restore = checkpoint()
    const start = steps.length
    const next = fieldScope(program, true)
    within(next, id, () => {
      let issue = ''
      try {
        runSaved(program)
      } catch (error) {
        issue = (error as Error).message
        restore()
      }
      const blocked = next.refusal && !worked(steps.slice(start))
      const idle = steps.length === start && program.role !== 'farm'
      if (issue || blocked || idle)
        notice(
          issue || (blocked ? 'No passes · ' + next.refusal : 'No work this morning'),
          Boolean(issue || blocked),
        )
    })
    return worked(steps.slice(start))
  }
  function runField(value: string) {
    if (scope.role !== 'farm') throw Error('Run field plans from a farm plan.')
    didWork = false
    const id = Number(value)
    const field = state.fields[id]
    if (!field) throw Error('Choose an owned field.')
    if (finished.has(id)) return
    const program = fieldProgram(id)
    if (!program) {
      notice(field.name + ' · No plan assigned')
      return
    }
    finished.add(id)
    if (scope.morning) {
      didWork = runMorningProgram(program, id)
      return
    }
    const restore = checkpoint()
    const start = steps.length
    const next = fieldScope(program, false)
    try {
      within(next, id, () => {
        runSaved(program)
        if (next.refusal && !worked(steps.slice(start))) notice('No passes · ' + next.refusal, true)
      })
    } catch (error) {
      restore()
      throw named(program, error)
    }
    didWork = worked(steps.slice(start))
  }
  function setPriority(value: string, line: number) {
    if (scope.role !== 'farm') throw Error('Set field priorities from a farm plan.')
    const [id, priority] = JSON.parse(value) as number[]
    const field = state.fields[id]
    if (!field) throw Error('Choose an owned field.')
    if (!Number.isInteger(priority) || priority < 1 || priority > 99)
      throw Error('Choose a whole number from 1 to 99 for priority.')
    if (fieldPriority(field) === priority) return
    // Shared state must land before the jobs it orders, like farm memory does.
    add({
      kind: 'memory',
      field: id,
      value: '',
      line,
      message: field.name + ' · Priority ' + priority,
      state: { ...state, fields: state.fields.map((f) => (f.id === id ? { ...f, priority } : f)) },
    })
  }
  function harvesterJob() {
    const { job } = scope
    if (job?.machine.kind !== 'harvester')
      throw Error('Use harvester commands in a harvester script.')
    return { job, kind: job.machine.model, here: pose(state, job) }
  }
  function harvestRows(value: string, line: number) {
    const { job, kind, here } = harvesterJob()
    didWork = false
    const rows = JSON.parse(value) as number[]
    // A filter that matches nothing is an ordinary quiet day.
    if (!rows.length) return
    const from = job.pose && here
    const route = dispatchHarvester(state, fieldId, kind, line, undefined, rows, from)
    for (const step of route) {
      add(step)
      if (from && step.vehicle) job.pose = step.vehicle.to
    }
    didWork = worked(route)
  }
  function steerHarvester(kind: Request, value: string, line: number) {
    const { job, here } = harvesterJob()
    if (kind === 'drive_harvester' && job.pose) return
    const step =
      kind === 'drive_harvester'
        ? driveHarvester(state, here, line)
        : kind === 'move_harvester'
          ? moveHarvester(state, here, value, line)
          : workHarvester(
              state,
              here,
              value === 'current' ? currentRow(here) : Number(value),
              line,
            )
    add(step)
    job.pose = step.vehicle!.to
  }

  function parkHarvester(value: string, line: number) {
    const { job, kind, here } = harvesterJob()
    if (job.pose) {
      const home = returnHarvester(state, here, line)
      if (value !== '') {
        requireParking()
        if (Number(value) !== spotNumber(job.machine.id)) {
          const moved = moveMachine(state, fieldId, job.machine.id, value)
          home.state = moved.farm
          home.yard = moved.change
          home.value = value
          home.message = harvesterNames[kind] + ' · ' + moved.message
        }
      }
      add(home)
      job.pose = undefined
      return
    }
    if (value === '') return
    requireParking()
    if (Number(value) === spotNumber(job.machine.id)) return
    const moved = moveMachine(state, fieldId, job.machine.id, value)
    add({
      ...plan(
        moved.farm,
        'notice',
        harvesterNames[kind] + ' · ' + moved.message,
        line,
        fieldId,
      ),
      kind: 'park',
      value,
      yard: moved.change,
    })
  }
  function requireParking() {
    if (!state.parking) throw Error('Parking spots are only available on your own farm.')
  }
  function spotNumber(id: string) {
    return yardOf(state, fieldId).spots[id] + 1
  }

  function runMorning() {
    // Book machine time first. Empty routes cost nothing and don't keep
    // unrelated tractor programs from starting. A field plan calls its own.
    for (const kind of state.ownedHarvesters) {
      const id = state.fleet?.[kind]?.morning
      if (id === undefined || fieldProgram(id)?.role === 'field') continue
      const route = dispatchHarvester(state, id, kind)
      if (!route.some((s) => s.vehicle || s.error)) continue
      for (const step of route) {
        step.program = harvesterNames[kind]
        steps.push(step)
        state = step.state
      }
    }
    finished = new Set()
    const farmPlan = options.programs?.find((p) => p.role === 'farm' && p.enabled)
    if (farmPlan && !exceeded) runMorningProgram(farmPlan, 0)
    const waiting = state.fields
      .filter((f) => !finished.has(f.id))
      .sort((a, b) => fieldPriority(a) - fieldPriority(b) || a.id - b.id)
    for (const { id } of waiting) {
      if (exceeded) break
      const program = fieldProgram(id)
      if (program) runMorningProgram(program, id)
    }
  }
  const harvesterOnly = (machine: Machine) =>
    machine.name + ' is a harvester. Use harvester commands, such as harvester.harvest(row).'
  // Explain why this script cannot drive a tractor. Free scripts always can.
  function driverBlock(kind?: Command, value?: string) {
    const { role, job } = scope
    if (!role) return ''
    if (!job) return 'A plan cannot drive. Use machines.tractor().run("Script name").'
    if (job.machine.kind === 'harvester') return harvesterOnly(job.machine)
    const harvesting =
      kind === 'attach'
        ? value === 'harvester'
        : (!kind || kind === 'work') && state.fields[fieldId].tool === 'harvester'
    return harvesting
      ? 'A tractor cannot harvest. Run a compatible harvester script from a field plan.'
      : ''
  }
  // The same test as the dispatch itself. Like can_work, it remembers why a
  // ripe row has to wait, so an idle machine can explain itself.
  function canHarvest(index: number) {
    const { job } = scope
    if (job?.machine.kind !== 'harvester')
      throw Error('Use harvester commands in a harvester script.')
    const field = state.fields[fieldId]
    const row = field.rows[index]
    if (!row) throw Error('Choose a row in field.rows.')
    const { model, name } = job.machine
    if (row.state !== 'ripe' || !row.crop || row.progress?.care || harvesterFor[row.crop] !== model)
      return false
    if (rowYield(row, field) > room(state, fieldId))
      scope.refusal ||= 'Not enough storage on ' + field.name + '. Sell or haul crates.'
    else if (!canDispatch(state, row, !job.pose))
      scope.refusal ||= name + ' is out of shift time. Try again tomorrow.'
    else return true
    return false
  }
  // The same test as harvester.work, for the whole route ahead.
  function canWorkHarvester(index: number) {
    const { here } = harvesterJob()
    if (!here.rows[index]) throw Error('Choose a row in field.rows.')
    try {
      checkHarvester(state, { ...here, pendingSection: undefined }, index)
      return true
    } catch (e) {
      if (!(e instanceof IneligibleRow)) scope.refusal ||= (e as Error).message
      return false
    }
  }
  const bridge: Bridge = {
    read(what, key, daysAhead = 0) {
      if (tractorReads.has(what)) bringHome()
      const field = state.fields[fieldId]
      const row = field.rows[Number(key)]
      const site = siteIndex(fieldId)
      const depot = state.depots[site]
      const { job } = scope
      const log = job?.machine.kind === 'harvester' && machineLog(state.fleet, job.machine.model)
      try {
        if (log && tractorOnly.has(what)) throw Error(harvesterOnly(job!.machine))
        if (computerReads.has(what) && !state.workspace)
          throw Error('Buy the Farm computer in Shop → Farm or with Gear.Computer to use this.')
        switch (what) {
          case 'has_computer':
            return !!state.workspace
          case 'orders':
            // Keep this order in both languages, like events.
            return JSON.stringify(
              offersFor(state)
                .filter((offer) => state.served.length >= offer.unlock)
                .map((offer) => [
                  offer.id,
                  offer.needs,
                  offer.reward,
                  state.contract?.id === offer.id ? state.contract.due : dueDay(state.day, offer),
                  canAccept(state, offer.id),
                  offer.recurring,
                ]),
            )
          case 'forecast':
            if (!Number.isInteger(daysAhead) || daysAhead < 0 || daysAhead >= OUTLOOK_DAYS)
              throw Error(`Days ahead must be a whole number from 0 to ${OUTLOOK_DAYS - 1}.`)
            return calendar(state.day + daysAhead, state.seed).rain
          case 'unit_fuel':
          case 'unit_minutes_left': {
            const unit = machineById(job?.farm ?? state, String(key))
            return what === 'unit_fuel' ? unit.fuel : SHIFT_MINUTES - unit.minutes
          }
          case 'field_has_ripe':
          case 'field_needs_water':
          case 'field_has_soil':
          case 'field_has_tilled': {
            if (scope.role !== 'farm') throw Error('Check other fields from a farm plan.')
            const [id, crop] =
              what === 'field_has_ripe'
                ? (JSON.parse(String(key)) as [number, string | null])
                : [Number(key), null]
            const target = state.fields[id]
            if (!target) throw Error('Choose an owned field.')
            if (what === 'field_needs_water')
              return target.rows.some((r) => rowNeedsWater(r, state))
            if (what === 'field_has_soil') return target.rows.some((r) => r.state === 'soil')
            if (what === 'field_has_tilled') return target.rows.some((r) => r.state === 'tilled')
            const wanted = crop === null ? null : asCrop(crop)
            return target.rows.some((r) => r.state === 'ripe' && (!wanted || r.crop === wanted))
          }
          case 'role':
            return scope.role ?? ''
          case 'job_crop':
            return job?.crop ?? 'wheat'
          case 'job_result':
            return didWork
          case 'machines':
            return JSON.stringify(machines(job?.farm ?? state).map(describeMachine))
          case 'tractor_info':
          case 'harvester_info':
            return JSON.stringify(
              describeMachine(
                chooseMachine(what === 'tractor_info' ? 'tractor' : 'harvester', String(key)),
              ),
            )
          case 'machine_id':
            return job?.machine.id ?? ''
          case 'machine_name':
            return job?.machine.name ?? ''
          case 'machine_kind':
            return job?.machine.kind ?? ''
          case 'machine_crops':
            return JSON.stringify(
              job?.machine.kind === 'harvester' ? harvesterCrops(job.machine.model) : [],
            )
          case 'machine_fuel':
          case 'machine_minutes_left':
          case 'machine_metres':
          case 'machine_tank':
            if (!job) throw Error('Read machine details in a machine script.')
            if (what === 'machine_fuel') return (log || field).fuel
            if (what === 'machine_minutes_left') return SHIFT_MINUTES - (log || field).minutes
            if (what === 'machine_metres') return log ? log.metres : field.distance
            return job.machine.kind === 'harvester'
              ? machineSpecs[job.machine.model].tank
              : TANK_LITRES
          case 'parking': {
            requireParking()
            return JSON.stringify(
              spotsOf(state, fieldId).map((s) => [
                s.index + 1,
                s.tool?.tool ?? null,
                s.machine ?? null,
              ]),
            )
          }
          case 'wrong_tool': {
            if (!state.parking) return false
            if (key === 'harvester')
              throw Error('A tractor cannot harvest. Use farm.harvest(crop) or a harvester script.')
            const drive = activeLanguage === 'python' ? 'drive_to_field' : 'driveToField'
            throw Error(
              (field.tool === 'none'
                ? 'No tool attached. '
                : `The ${field.tool} is attached. Put it back with tractor.detach() first. `) +
                `Drive to the parking spot with the ${key}, call tractor.attach() and then tractor.${drive}().`,
            )
          }
          case 'tractor_spot':
            requireParking()
            return field.last === -1 ? spotNumber(tractorId(field)) : 0
          case 'harvester_spot': {
            const { job } = harvesterJob()
            requireParking()
            return job.pose ? 0 : spotNumber(job.machine.id)
          }
          case 'can_harvest':
            return canHarvest(Number(key))
          case 'harvester_can_work':
            return canWorkHarvester(Number(key))
          case 'harvester_in_garage':
            return !harvesterJob().job.pose
          case 'harvester_position':
            return JSON.stringify(tractorPosition(harvesterJob().here))
          case 'harvester_row':
            return currentRow(harvesterJob().here)
          case 'harvester_route':
            return rowRoute(harvesterJob().here).join(',')
          case 'harvester_route_minutes': {
            const { kind, here } = harvesterJob()
            return harvesterMinutes(state, kind, field.rows[currentRow(here)])
          }
          case 'harvester_model':
            return harvesterJob().kind
          case 'harvester_travel_minutes':
            harvesterJob()
            return bayTravel
          case 'harvester_fuel_per_pass':
            return machineSpecs[harvesterJob().kind].fuel
          case 'harvester_pass_minutes': {
            const fresh = { ...field.rows[0], progress: undefined }
            return harvesterMinutes(state, harvesterJob().kind, fresh)
          }
          case 'field_count':
            return state.fields.length
          case 'field_name':
          case 'field_priority':
          case 'field_scheduled': {
            const target = state.fields[Number(key)]
            if (!target) throw Error('Choose an owned field.')
            if (what === 'field_name') return target.name
            return what === 'field_priority' ? fieldPriority(target) : !!fieldProgram(target.id)
          }
          case 'memory':
            return state.memory && Object.hasOwn(state.memory, key)
              ? JSON.stringify(state.memory[key])
              : ''
          case 'error':
            return readError
          case 'position':
            return JSON.stringify(tractorPosition(field))
          case 'field_size':
            return JSON.stringify({
              rows: field.rows.length,
              columns: SECTIONS,
              tiles: field.rows.length * SECTIONS,
            })
          case 'sections':
            return SECTIONS
          case 'work_minutes': {
            if (!log) return workMinutes(field, Number(key))
            const { kind, here } = harvesterJob()
            return harvesterMinutes(state, kind, row) + (here.last === -1 ? bayTravel : 0)
          }
          case 'route_minutes':
            return routeMinutes(field)
          case 'route':
            return rowRoute(field).join(',')
          case 'care':
            return row.progress?.care ?? ''
          case 'completed':
            return row.progress?.sections.length ?? 0
          case 'tractor_row':
            return currentRow(field)
          case 'index':
            return field.id
          case 'crates_per_row':
            return field.greenhouse ? 2 : 1
          case 'site':
            return siteName(fieldId)
          case 'remote':
            return !!depot
          case 'count':
            return field.rows.length
          case 'tool':
            return field.tool === 'none' ? '' : field.tool
          case 'name':
          case 'fuel':
          case 'sensor':
          case 'drill':
          case 'irrigation':
          case 'greenhouse':
            return field[what]
          case 'season':
          case 'rain':
          case 'year':
            return calendar(state.day, state.seed)[what]
          case 'events':
            // The bridge only carries primitives. Keep this order in both languages.
            return JSON.stringify(
              upcomingEvents(state).map((event) => [
                event.kind,
                event.day,
                event.day - state.day,
                event.rush?.crop ?? null,
                event.rush?.crates ?? null,
                event.rush?.reward ?? null,
                event.rush ? sowRushBy(event) : null,
              ]),
            )
          case 'event_tonight':
            return eventTonight(state, asEvent(String(key)))
          case 'can_deliver_rush':
            return canDeliverRush(state)
          case 'frost_safe':
            return frostSafe(row, field)
          case 'season_day':
            return calendar(state.day, state.seed).seasonDay
          case 'rain_moisture':
            return rainMoisture(state)
          case 'water_use':
            return waterUse(asCrop(String(key)), state)
          case 'season_number':
            return seasonNumber(state)
          case 'rules':
            return activeRules(state).join(',')
          case 'has_rule':
            return hasRule(state, asRule(String(key)))
          case 'code_limit':
            return codeLimit(state, activeLanguage) ?? 0
          case 'in_season':
            return inSeason(asCrop(String(key)), state.day)
          case 'affordable_rows':
            return affordableRows(state, asCrop(String(key)))
          case 'can_plant':
            return !plantingBlock(state, field, asCrop(String(key)))
          case 'expiring_tonight': {
            const item = asItem(String(key))
            return state.lots.reduce(
              (sum, lot) =>
                sum + (lot.crop === item && lot.expires === state.day + 1 ? lot.count : 0),
              0,
            )
          }
          case 'expires': {
            const crop = asCrop(String(key))
            return state.lots.find((l) => l.crop === crop)?.expires ?? 0
          }
          case 'previous':
            return row.previous ?? ''
          case 'crates':
            return rowYield(row, field)
          case 'perennial':
            return !!row.crop && !!cropInfo[row.crop].regrow
          case 'state':
          case 'soil':
          case 'weeds':
          case 'fertility':
          case 'moisture':
            return row[what]
          case 'seed':
            return row.progress?.seed ?? ''
          case 'crop':
            return row.crop ?? ''
          case 'pick_by':
            return pickBy(row)
          case 'ready_day':
            return row.readyDay
          case 'dry':
            return rowNeedsWater(row, state)
          case 'minutes_left':
            return SHIFT_MINUTES - (log || field).minutes
          case 'in_garage':
            return field.last === -1
          case 'travel_minutes':
            return tractors[field.tractor].travel
          case 'change_minutes':
            return changeMinutes(field)
          case 'pass_minutes':
            return nextPassMinutes(field)
          case 'model':
            return tractors[field.tractor].code
          case 'wide':
            return hasWide(field)
          case 'fuel_per_pass':
            return tractors[field.tractor].fuel
          case 'attach_minutes':
            return tractors[field.tractor].attach
          case 'day':
          case 'balance':
            return state[what]
          case 'upkeep':
            return upkeep(state)
          case 'discount':
            return discount(state, asItem(String(key)))
          case 'net_today':
            return todayNet(state)
          case 'farm_count':
            return 1 + state.depots.length
          case 'local_stock':
            return localStore(state, fieldId).stock[asCrop(String(key))]
          case 'local_left':
            return room(state, fieldId)
          case 'haul_left':
            return depot ? haulCapacity - depot.hauled : 0
          case 'haul_limit':
            return haulLimit(state, site, asCrop(String(key)))
          case 'auto_haul':
            return !!depot?.auto
          case 'margin':
            return cropPlan(state, field, asCrop(String(key))).margin
          case 'demand':
            return demand(state, asItem(String(key)))
          case 'sowing_need':
            return sowingNeed(state, asCrop(String(key)))
          case 'ready_for':
            return filled(state, buyer(String(key), state))
          case 'storage_left':
            return capacity(state) - stored(state)
          case 'storage_percent':
            return Math.floor((100 * stored(state)) / capacity(state))
          case 'buyer':
            return state.contract?.id ?? ''
          case 'supplied':
            return state.served.includes(buyer(String(key), state).id)
          case 'can_accept':
            return canAccept(state, String(key))
          case 'can_deliver':
            return canDeliver(state)
          case 'due':
            return state.contract?.due ?? 0
          case 'stock':
            return inventory(state, asItem(String(key)))
          case 'surplus':
            return allocation(state, asItem(String(key))).surplus
          case 'price':
            if (!Number.isInteger(daysAhead) || daysAhead < 0 || daysAhead >= OUTLOOK_DAYS) {
              throw Error(`Days ahead must be a whole number from 0 to ${OUTLOOK_DAYS - 1}.`)
            }
            return outlookPrice(asItem(String(key)), state.day + daysAhead, state)
          case 'need':
            return outstanding(state, asItem(String(key)))
          case 'shortage':
          case 'sow_by': {
            const projection = forecast(state, asCrop(String(key)))
            if (what === 'shortage') return projection.shortage
            // null signals a bridge error. Keep day zero distinct from no order.
            return projection.needed ? projection.sowBy : ''
          }
          case 'unlocked':
            return state.served.length >= itemInfo[asItem(String(key))].unlock
          case 'target':
            return activeOffer(state)?.needs[asItem(String(key))] ?? 0
          case 'has_harvester':
            return harvesterQuote(state, harvesterFor[asCrop(String(key))]).owned
          case 'can_buy_harvester':
            return !harvesterQuote(state, harvesterFor[asCrop(String(key))]).reason
          case 'can_build':
            return !buildBlock(state, asProduct(String(key)))
          case 'truck_left':
            return truckLeft(state.plants)
          case 'ship_limit':
            return shipLimit(state, asCrop(String(key)))
          case 'process_limit':
            return processLimit(state, asProduct(String(key)))
          case 'has_plant':
          case 'in_transit':
          case 'inputs':
          case 'processing':
          case 'space': {
            const plant = state.plants[asProduct(String(key))]
            if (what === 'has_plant') return !!plant
            if (!plant) return 0
            if (what === 'space') return space(plant)
            if (what === 'processing') return processing(plant)
            return what === 'in_transit' ? plant.incoming : plant.inputs
          }
          default:
            throw Error('Unknown farm property.')
        }
      } catch (e) {
        // Interpreters turn this into a catchable script error.
        readError = (e as Error).message
        return null
      }
    },
    canWork(i, crop, pair) {
      bringHome()
      try {
        const reason = driverBlock()
        if (reason) throw Error(reason)
        // can_work checks the route ahead. An already crossed section can
        // still be worked immediately without spending another shift minute.
        const field = state.fields[fieldId]
        const start =
          field.pendingSection === undefined ? field : { ...field, pendingSection: undefined }
        workRows(state, start, i, asCrop(crop), pair, undefined, false)
        return true
      } catch (e) {
        if (e instanceof IneligibleRow) return false
        scope.refusal ||= (e as Error).message
        return false
      }
    },
    emit(kind, value, line, crop, pair, care) {
      if (exceeded) return commandLimit
      try {
        const { editorLine } = active!.location(line)
        switch (kind) {
          case 'run_machine':
            runMachine(value, editorLine)
            break
          case 'run_field':
            runField(value)
            break
          case 'priority':
            setPriority(value, editorLine)
            break
          case 'park_harvester':
            parkHarvester(value, editorLine)
            break
          case 'harvest_rows':
            harvestRows(value, editorLine)
            break
          case 'drive_harvester':
          case 'move_harvester':
          case 'work_harvester':
            steerHarvester(kind, value, editorLine)
            break
          case 'dispatch': {
            if (state.tractorHarvest && !state.parking)
              throw Error(
                'farm.harvest() is off in practice and challenges. Harvest with the tractor in this mode, using Attachment.Harvester.',
              )
            if (scope.role)
              throw Error(
                'Run a harvester script from a field plan, such as machines.harvester("grain").run("Harvest").',
              )
            const selected = asCrop(value)
            const route = dispatchHarvester(
              state,
              fieldId,
              harvesterFor[selected],
              editorLine,
              selected,
            )
            for (const step of route) add(step)
            if (!route.length)
              add(
                plan(
                  state,
                  'notice',
                  'No ripe ' + cropInfo[selected].name.toLowerCase(),
                  editorLine,
                  fieldId,
                ),
              )
            break
          }
          default: {
            if (tractorActions.has(kind)) {
              const reason = driverBlock(kind, value)
              if (reason) throw Error(reason)
              bringHome()
            }
            if (kind === 'wait') {
              if (scope !== root || scope.role) throw Error(waitError)
              const outdated = options.programs?.find(
                (p) => !p.role && p.fields.length && legacySeed(p),
              )
              if (outdated)
                throw Error(`Open Schedules to update “${outdated.name}” or switch to Manual.`)
            }
            add(plan(state, kind, value, editorLine, fieldId, crop, pair, care || undefined))
            if (kind === 'wait' && !exceeded) runMorning()
          }
        }
      } catch (e) {
        return (e as Error).message
      }
      return exceeded ? commandLimit : ''
    },
  }
  if (trace) {
    bridge.trace = (n, fn, values) => {
      if (!inspectable() || trace.truncated) return false
      const { script: helper, line } = active!.location(n)
      const script = helper ?? (scope === root ? undefined : scope.name)
      if (values.length > 1000000) return false
      const payload: unknown = JSON.parse(values)
      if (!Array.isArray(payload)) return false
      const [depth, variables] = payload
      if (!Number.isSafeInteger(depth) || depth < 0 || depth > 128) return false
      if (
        !Array.isArray(variables) ||
        variables.length > 20 ||
        !variables.every(
          (pair) =>
            Array.isArray(pair) && pair.length === 2 && pair.every((v) => typeof v === 'string'),
        )
      )
        return false
      const frame: DebugFrame = {
        language: activeLanguage,
        script,
        ...(scope !== root && { fieldId }),
        line,
        fn,
        variables,
      }
      // Keep row details tied to this point in the plan. Reading the field
      // during playback would show a different row state for suspended callers.
      const field = state.fields[fieldId]
      let memberBytes = 0
      for (const [name, value] of variables) {
        const match = /^Row\((\d+)\)$/.exec(value)
        if (!match) continue
        const row = field.rows[Number(match[1])]
        if (!row) continue
        const details: Record<string, string> = {
          index: match[1],
          state: constantNames[row.state],
          crop: row.crop ? constantNames[row.crop] : activeLanguage === 'python' ? 'None' : 'null',
          fertility: String(row.fertility),
          completed: String(row.progress?.sections.length ?? 0),
          crates: String(rowYield(row, field)),
        }
        if (field.sensor) details.moisture = String(row.moisture)
        frame.members ??= {}
        for (const [key, display] of Object.entries(details)) {
          frame.members[name + '.' + key] = display
          memberBytes += name.length + key.length + display.length + 6
        }
      }
      stack.length = Math.min(stack.length, base + depth)
      const callers = stack.slice(-32).reverse()
      stack.push(frame)
      if (!recording) {
        if (!script || !watched?.has(script)) return true
        recording = true
      }
      if (trace.failure) {
        const label = active!.location(n).label + ' · '
        if (
          scope === root
            ? !trace.failure.startsWith(label)
            : !trace.failure.includes(scope.name + ' · ' + label)
        )
          return true
        trace.frames.length = 0
      }
      bytes =
        (trace.failure ? 0 : bytes) +
        values.length +
        memberBytes +
        fn.length +
        64 +
        callers.length * 8
      if (trace.frames.length >= 2000 || bytes > 1000000) {
        trace.truncated = true
        return false
      }
      trace.frames.push({ ...frame, actions: steps.length, ...(callers.length && { callers }) })
      return true
    }
  }
  try {
    const script = bundle(source, !!role, options.language, options.programs)
    const run = () => {
      execute(script, options.language)
      if (scope.refusal && !worked(steps.filter((s) => origin.get(s)?.morning === false)))
        notice('No passes · ' + scope.refusal, true)
    }
    if (manualMachine)
      operate({ id: ++lastJob, machine: manualMachine, crop: 'wheat', farm: state }, run)
    else run()
  } catch (error) {
    if (exceeded) throw Error(commandLimit)
    throw error
  }
  if (exceeded) throw Error(commandLimit)
  if (!options.fromGarage) return steps
  // Park every tractor this script drove. One last used by a morning routine stays put.
  const drives = new Map<string, Step>()
  for (const step of steps) {
    const field = step.vehicle?.to ?? step.state.fields[step.field]
    if (!field.activeHarvester && tractorActions.has(step.kind)) drives.set(tractorId(field), step)
  }
  for (const last of drives.values()) {
    const driver = origin.get(last)!
    if (driver.morning) continue
    within(driver, last.field, () => {
      const park = () => {
        if (state.fields[fieldId].last !== -1)
          push(stamp(returnHome(state, fieldId, 'Returned to the garage')))
      }
      if (driver.job) operate({ ...driver.job, farm: state }, park)
      else park()
    })
  }
  return steps
}
