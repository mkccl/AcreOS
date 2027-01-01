import type { Snapshot, Trace } from './debug.ts'
import { cropInfo } from './crops.ts'
import type { Language } from './language.ts'
import { canDeliver, capacity, stored } from './market.ts'
import {
  currentRow,
  plan,
  replayWork,
  tractors,
  worksDuringMove,
  type Farm,
  type Program,
  type Step,
} from './farm.ts'

export type Clip = { step: Step; move?: Step; start: number; end: number }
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
  if (step.vehicle && step.kind !== 'notice')
    return step.kind === 'work'
      ? Math.max(300, (step.vehicle.to.minutes - step.vehicle.from.minutes) * 100)
      : step.kind === 'move'
        ? 1000
        : 4000
  const field = before.fields[step.field]
  switch (step.kind) {
    case 'move': {
      const after = step.state.fields[step.field]
      if (after.distance === field.distance)
        return 1100 + Math.abs(currentRow(after) - currentRow(field)) * 550
      return before.runLimits?.shift ? 500 : (after.minutes - field.minutes) * 100
    }
    case 'work':
      return Math.max(300, (step.state.fields[step.field].minutes - field.minutes) * 100)
    case 'shuttle':
      return 6000
    case 'drive':
    case 'park':
      return 4000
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

// The planner reserves shared resources in tractor order. Replay independent passes together,
// joining at transactions and day boundaries. Each end time is a valid save/stop point.
export function timeline(initial: Farm, steps: Step[], debug = false) {
  const clips: Clip[] = []
  let time = 0
  let state = initial
  let group: Clip[] = []
  const clocks = new Map<number, number>()
  function flush() {
    if (!group.length) return
    group.sort((a, b) => a.end - b.end)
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
  for (let i = 0; i < steps.length; i++) {
    // Animate an adjacent move/work pair together. Stopping commits both or neither.
    let step = steps[i]
    let move: Step | undefined
    const next = steps[i + 1]
    if ((!debug || step.program) && worksDuringMove(step, next)) {
      move = step
      step = steps[++i]
      if (move.state.fields[move.field].fuel > before.fields[move.field].fuel)
        step = { ...step, message: move.message + ' · ' + step.message }
    }
    const elapsed = duration(step, before)
    before = step.state
    // A final seed purchase can spend the $25 reserve required by an earlier
    // fertilizer or perishable pass. Keep this debit behind all those passes.
    const usesReserve =
      step.state.balance < cropInfo.wheat.seed && step.state.balance < state.balance
    if (
      step.program &&
      !step.vehicle &&
      !usesReserve &&
      ['work', 'move', 'drive', 'park', 'attach', 'print', 'notice'].includes(step.kind)
    ) {
      const start = clocks.get(step.field) ?? time
      const end = start + elapsed
      group.push({ step, move, start, end })
      clocks.set(step.field, end)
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
      worker ??= new Worker(new URL('./script.worker.ts', import.meta.url), { type: 'module' })
      return play(options, worker, ++sequence, dispose)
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
    timer = window.setTimeout(() => fail('Script runtime failed to load. Try again.'), 15000)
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
      timer = window.setTimeout(
        () => fail('Time limit reached. Check your loops and daily scripts.'),
        2200,
      )
      return
    }
    if (data.tracing) {
      planned = data
      timer = window.setTimeout(abandonTrace, 2200)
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
    let clips: Clip[]
    try {
      // Long schedules commit one complete morning at a time. Stop/pause can
      // never leave a depot transaction or a daily program half applied.
      clips =
        options.fast && steps.length
          ? [{ step: steps.at(-1)!, start: 0, end: 320 }]
          : timeline(farm, steps, snapshots.length > 0)
    } catch (e) {
      return fail((e as Error).message)
    }
    let cursor = 0
    let actions = 0
    let i = 0
    let time = 0
    let previous: number
    resume = () => {
      previous = performance.now()
      frame = requestAnimationFrame(tick)
    }
    function tick(now: number) {
      if (stopped || paused) return
      const delta = Math.min(110, Math.max(0, now - previous))
      previous = now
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
      const activities: Activity[] = []
      for (let j = i; !options.fast && j < clips.length; j++) {
        const { start, end, step, move } = clips[j]
        if (start <= time) {
          const progress = (time - start) / (end - start)
          const line = move && progress < 0.5 ? move.line : step.line
          activities.push({ step, progress, line })
        }
        if (!step.program || activities.length === farm.fields.length) break
      }
      options.frame(activities)
      if (reached) {
        paused = true
        singleStep = false
        options.stepped()
        return
      }
      frame = requestAnimationFrame(tick)
    }
    options.ready(clips)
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
