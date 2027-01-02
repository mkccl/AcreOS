import type { Snapshot, Trace } from './debug.ts'
import { cropInfo } from './crops.ts'
import type { Language } from './language.ts'
import type { PlanRequest } from './planRequest.ts'
import { canDeliver, capacity, stored } from './market.ts'
import { animationOrder, scheduleMachines } from './fleetPlayback.ts'
import {
  currentRow,
  isSectionMove,
  plan,
  replayWork,
  tractors,
  worksDuringMove,
  type Farm,
  type Program,
  type Step,
} from './farm.ts'

export type Clip = {
  step: Step
  move?: Step
  start: number
  end: number
  waitMs?: number
  waitReason?: string
}
export type Activity = { step: Step; progress: number; line: number }

// A schedule preview and a live batch must stop on the same morning.
export function scheduleStop(before: Farm, after: Farm, error: boolean) {
  if (after.missed > before.missed) return 'Order missed'
  if (error) return 'Routine needs attention'
  if (after.deliveries > before.deliveries) return 'Order delivered'
  if (canDeliver(after)) return 'Order ready to deliver'
  if (after.contract?.due === after.day) return 'Delivery due today'
  if (stored(after) >= capacity(after)) return 'Storage full'
  return ''
}

function duration(step: Step, before: Farm) {
  const field = step.vehicle?.from ?? before.fields[step.field]
  const after = step.vehicle?.to ?? step.state.fields[step.field]
  switch (step.kind) {
    case 'move': {
      if (field.activeHarvester) return isSectionMove(step) ? 300 : 1000
      if (after.distance === field.distance)
        return 1100 + Math.abs(currentRow(after) - currentRow(field)) * 550
      return before.runLimits?.shift ? 500 : (after.minutes - field.minutes) * 100
    }
    case 'work':
      return Math.max(300, (after.minutes - field.minutes) * 100)
    case 'shuttle':
      return 6000
    case 'drive':
      return 4000
    case 'park':
      if (step.yard && field.last === -1) return step.yard.uses[0] === step.yard.spot ? 40 : 2200
      return 4000
    case 'detach':
      return 700
    case 'attach':
      return field.tool === step.value ? 40 : tractors[field.tractor].attach * 250
    case 'memory':
    case 'print':
      return 40
    default:
      return 500
  }
}

function mergeClip(state: Farm, { step, move }: Clip) {
  if (move) state = plan(state, 'move', move.value, move.line, step.field).state
  // Reuse the planned rows for every pass. A faster tractor can fill the last
  // crate slot or spend the remaining cash while this pass is still underway.
  return step.kind === 'work'
    ? replayWork(state, step)
    : plan(state, step.kind, step.value, step.line, step.field).state
}

// The planner reserves shared resources in script order. Replay independent passes together,
// joining at transactions and day boundaries. Each end time is a valid save/stop point.
export function timeline(initial: Farm, steps: Step[], debug = false) {
  const clips: Clip[] = []
  let time = 0
  let state = initial
  let group: Clip[] = []
  const clocks = new Map<number, number>()
  function flush() {
    if (!group.length) return
    if (group[0].step.machineId) scheduleMachines(state, group)
    else group.sort((a, b) => a.end - b.end)
    for (const clip of group) {
      const { step } = clip
      if (clocks.size > 1) clip.step = { ...step, state: mergeClip(state, clip) }
      state = clip.step.state
      time = clip.end
      clips.push(clip)
    }
    group = []
    clocks.clear()
  }
  let before = initial
  let morning = false
  for (let i = 0; i < steps.length; i++) {
    // Animate an adjacent move/work pair together. Stopping commits both or neither.
    let step = steps[i]
    let move: Step | undefined
    const next = steps[i + 1]
    // farm.wait() runs a complete morning between two source lines. Manual
    // plans instead have breakpoints at and inside their named job calls.
    if (!step.program) morning = step.kind === 'wait'
    const inspecting = debug && !morning
    if (!inspecting && worksDuringMove(step, next)) {
      move = step
      step = steps[++i]
      if (move.vehicle && step.vehicle)
        step = { ...step, vehicle: { from: move.vehicle.from, to: step.vehicle.to } }
      const start = move.vehicle?.from ?? before.fields[move.field]
      const crossed = move.vehicle?.to ?? move.state.fields[move.field]
      if (crossed.fuel > start.fuel)
        step = { ...step, message: move.message + ' · ' + step.message }
    }
    const elapsed = duration(step, before)
    before = step.state
    // A final seed purchase can spend the $25 reserve required by an earlier
    // fertilizer or perishable pass. Keep this debit behind all those passes.
    const usesReserve =
      step.state.balance < cropInfo.wheat.seed && step.state.balance < state.balance
    // Keep debugger stops in script order, including calls to old routines.
    // A plan's messages can report the outcome of an earlier field call, so
    // they must never go down a separate legacy tractor lane either.
    const parallel = step.machineId || (step.program && !step.vehicle && !step.planName)
    if (
      parallel &&
      !inspecting &&
      !usesReserve &&
      ['work', 'move', 'drive', 'park', 'attach', 'detach', 'print', 'notice'].includes(step.kind)
    ) {
      // Old routines can borrow a harvester as a tractor attachment. Finish
      // that work before issuing a scoped job for the same physical machine.
      if (group.length && !!step.machineId !== !!group[0].step.machineId) flush()
      const start = clocks.get(step.field) ?? time
      const end = start + elapsed
      group.push({ step, move, start, end })
      if (!step.machineId) clocks.set(step.field, end)
    } else {
      flush()
      const start = time
      time += elapsed
      clips.push({ step, move, start, end: time })
      state = step.state
    }
  }
  flush()
  return clips
}

type Playback = {
  language: Language
  code: string
  farm: Farm
  fieldId: number
  programs: Program[]
  program?: Program
  machineId?: string
  speed: () => number
  fast?: boolean
  preview?: boolean
  previewMornings?: number
  ready: (clips: Clip[]) => void
  stepped: () => void
  frame: (activities: Activity[]) => void
  commit: (step: Step) => void
  done: (steps: Step[]) => void
  fail: (message: string, snapshot?: Snapshot) => void
  manual?: boolean
  fromGarage?: boolean
  debugHelpers?: string[]
  breakpoint?: (snapshot: Snapshot) => boolean
  inspectLine?: (snapshot: Snapshot) => void
  incomplete?: () => void
}

const loadLimit = 15000
const runLimit = 2200
const timeLimit = 'Time limit reached. Check your loops and daily scripts.'
const scriptWorker = () =>
  new Worker(new URL('./script.worker.ts', import.meta.url), { type: 'module' })

// Reuse the loaded worker between jobs, with a fresh interpreter for each plan.
export function createPlayer() {
  let worker: Worker | undefined
  let sequence = 0
  function dispose() {
    worker?.terminate()
    worker = undefined
  }
  return {
    dispose,
    play(options: Playback) {
      worker ??= scriptWorker()
      return play(options, worker, ++sequence, dispose)
    },
  }
}

export type Planned = { steps: Step[]; error?: undefined } | { error: string; steps?: undefined }

// Plans runs in a worker of its own, with the same time limits as a real run.
// Nothing is played or committed. Rejects when the runtime itself is unavailable.
export function createPlanner() {
  let worker: Worker | undefined
  let sequence = 0
  let abort: (() => void) | undefined
  function dispose() {
    worker?.terminate()
    worker = undefined
  }
  return {
    dispose() {
      abort?.()
      dispose()
    },
    plan(request: PlanRequest): Promise<Planned> {
      return new Promise((resolve, reject) => {
        const id = ++sequence
        let ready = false
        let timer: ReturnType<typeof setTimeout>
        const settle = (outcome: () => void, broken = false) => {
          clearTimeout(timer)
          abort = undefined
          if (worker) worker.onmessage = worker.onerror = null
          if (broken) dispose()
          outcome()
        }
        const unavailable = () =>
          settle(() => reject(Error('The simulator could not start.')), true)
        abort = () => settle(() => reject(Error('Cancelled')), true)
        timer = setTimeout(unavailable, loadLimit)
        try {
          worker ??= scriptWorker()
          worker.onerror = unavailable
          worker.onmessage = ({ data }) => {
            if (data.id !== id) return
            if (data.ready) {
              ready = true
              clearTimeout(timer)
              timer = setTimeout(() => settle(() => resolve({ error: timeLimit }), true), runLimit)
            } else if (!ready) unavailable()
            else if (data.error !== undefined)
              settle(() => resolve({ error: data.error || 'The script failed.' }))
            else settle(() => resolve({ steps: data.steps }))
          }
          worker.postMessage({ ...request, id })
        } catch {
          unavailable()
        }
      })
    },
  }
}

function play(options: Playback, worker: Worker, id: number, dispose: () => void) {
  const { code, farm, fieldId, programs, fail } = options
  let compiling = true
  let timer: number
  const steps: Step[] = []
  let remaining = options.preview ? (options.previewMornings ?? 0) : 0
  function planFrom(state: Farm) {
    timer = window.setTimeout(() => fail('Script runtime failed to load. Try again.'), loadLimit)
    worker.postMessage({
      id,
      manual: options.manual,
      fromGarage: options.fromGarage,
      debug: !!options.breakpoint,
      debugHelpers: options.debugHelpers,
      language: options.language,
      code,
      farm: state,
      fieldId,
      programs,
      program: options.program,
      machineId: options.machineId,
    })
  }
  let frame = 0
  let stopped = false
  let paused = !!options.preview
  let singleStep = false
  let nextLine = false
  let inspecting = false
  let planned: { steps: Step[]; error?: string } | undefined
  let resume: () => void
  function abandonTrace() {
    clearTimeout(timer)
    dispose()
    accept(planned!, { frames: [], truncated: true })
  }
  worker.onerror = () => {
    if (stopped || !compiling) return
    if (planned) return abandonTrace()
    fail('Script runtime could not start. Reload the page and try again.')
  }
  worker.onmessage = ({ data }) => {
    if (stopped || !compiling || data.id !== id) return
    clearTimeout(timer)
    if (data.ready) {
      timer = window.setTimeout(() => fail(timeLimit), runLimit)
      return
    }
    if (data.tracing) {
      planned = data
      timer = window.setTimeout(abandonTrace, runLimit)
      return
    }
    accept(planned ?? data, data.trace)
  }
  function accept(data: { steps: Step[]; error?: string }, trace?: Trace) {
    if (data.error) return fail(data.error, trace?.frames.at(-1))
    if (trace?.truncated) options.incomplete?.()
    const snapshots = trace?.frames ?? []
    const batch: Step[] = data.steps
    steps.push(...batch)
    // Give each morning the same time and command budget as Run schedule. Keep the
    // exact replies so playing the preview never executes a routine a second time.
    const after = batch.at(-1)?.state
    if (
      remaining > 1 &&
      after &&
      !scheduleStop(
        farm,
        after,
        batch.some((s) => s.error),
      )
    ) {
      remaining--
      planFrom(after)
      return
    }
    compiling = false
    let schedule: Clip[]
    try {
      schedule = timeline(farm, steps, snapshots.length > 0)
    } catch (e) {
      return fail((e as Error).message)
    }
    // Operations always shows the full plan. Long schedules still commit
    // one whole morning at a time, never leaving a transaction half applied.
    const clips: Clip[] =
      options.fast && steps.length ? [{ step: steps.at(-1)!, start: 0, end: 320 }] : schedule
    let cursor = 0
    let actions = 0
    let i = 0
    let time = 0
    // Completion order and start order differ when units share a field.
    // Walk the starts once, so a long clip can stay visible behind hundreds
    // of shorter clips without rescanning the entire plan on each frame.
    const starts = options.fast ? [] : animationOrder(clips)
    let started = 0
    let visible: Clip[] = []
    let previous: number
    resume = () => {
      previous = performance.now()
      frame = requestAnimationFrame(tick)
    }
    function tick(now: number) {
      if (stopped || paused) return
      const delta = Math.min(110, Math.max(0, now - previous))
      previous = now
      // When all machines are waiting for an explicit start time, jump to
      // the next action without committing any of its work early.
      if (!visible.length && started < starts.length && starts[started].start > time)
        time = starts[started].start
      time += delta * (options.fast ? 1 : options.speed())
      // Stop at the next save point, even when a fast frame covers many clips.
      // Simultaneous tractors complete together at the same instant.
      const reached = singleStep && i < clips.length && time >= clips[i].end
      if (reached) time = clips[i].end
      // Each snapshot precedes a statement. Stop before crossing its
      // action boundary, including zero-action lines and the final tail.
      for (;;) {
        while (cursor < snapshots.length && snapshots[cursor].actions <= actions) {
          const snapshot = snapshots[cursor++]
          if (!nextLine && !options.breakpoint?.(snapshot)) continue
          time = i ? clips[i - 1].end : 0
          paused = inspecting = true
          singleStep = nextLine = false
          options.frame([])
          options.inspectLine?.(snapshot)
          return
        }
        if (i === clips.length || clips[i].end > time) break
        const clip = clips[i++]
        actions += clip.move ? 2 : 1
        options.commit(clip.step)
      }
      if (i === clips.length) {
        options.done(steps)
        return
      }
      while (started < starts.length && starts[started].start <= time)
        visible.push(starts[started++])
      visible = visible.filter((clip) => clip.end > time)
      const activities = visible.map(({ start, end, step, move }) => {
        const progress = (time - start) / (end - start)
        const line = move && progress < 0.5 ? move.line : step.line
        return { step, progress, line }
      })
      options.frame(activities)
      if (reached) {
        paused = true
        singleStep = false
        options.stepped()
        return
      }
      frame = requestAnimationFrame(tick)
    }
    options.ready(schedule)
    if (!stopped && !paused && !frame) resume()
  }
  planFrom(farm)
  return {
    pause() {
      if (compiling || stopped) return paused
      inspecting = nextLine = false
      paused = !paused
      singleStep = false
      if (paused) cancelAnimationFrame(frame)
      else resume()
      return paused
    },
    step() {
      if (compiling || stopped || !paused) return
      nextLine = inspecting
      singleStep = !nextLine
      inspecting = false
      paused = false
      resume()
    },
    stop() {
      stopped = true
      worker.onmessage = worker.onerror = null
      if (compiling) dispose()
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
    },
  }
}
