import type { Language } from './language.ts'
import { currentRow, plan, tractors, type Farm, type Program, type Step } from './farm.ts'

export type Clip = { step: Step; move?: Step; start: number; end: number }
export type Activity = { step: Step; progress: number; line: number }
function duration(step: Step, before: Farm) {
  const field = before.fields[step.field]
  switch (step.kind) {
    case 'move': {
      const after = step.state.fields[step.field]
      if (after.distance === field.distance)
        return 1100 + Math.abs(currentRow(after) - currentRow(field)) * 550
      return (after.minutes - field.minutes) * 100
    }
    case 'work':
      return Math.max(300, (step.state.fields[step.field].minutes - field.minutes) * 100)
    case 'drive':
    case 'park':
      return 4000
    case 'attach':
      return field.tool === step.value ? 40 : tractors[field.tractor].attach * 250
    case 'print':
      return 40
    default:
      return 500
  }
}

// The planner reserves shared resources in tractor order. Replay independent passes together,
// joining at transactions and day boundaries. Each end time is a valid save/stop point.
export function timeline(initial: Farm, steps: Step[]) {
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
      if (clocks.size > 1) {
        if (clip.move)
          state = plan(state, 'move', clip.move.value, clip.move.line, step.field).state
        const merged = plan(
          state,
          step.kind,
          step.value,
          step.line,
          step.field,
          step.crop,
          step.worked?.length === 2,
        )
        clip.step = { ...step, state: merged.state }
      }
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
    if (
      step.kind === 'move' &&
      ['left', 'right'].includes(step.value) &&
      next?.kind === 'work' &&
      next.field === step.field &&
      next.program === step.program
    ) {
      move = step
      step = steps[++i]
      if (move.state.fields[move.field].fuel > before.fields[move.field].fuel)
        step = { ...step, message: move.message + ' · ' + step.message }
    }
    const elapsed = duration(step, before)
    before = step.state
    if (step.program && !['buy', 'sell', 'accept', 'deliver'].includes(step.kind)) {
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
  preview?: boolean
  ready: (clips: Clip[]) => void
  stepped: () => void
  frame: (activities: Activity[]) => void
  commit: (step: Step) => void
  done: (steps: Step[]) => void
  fail: (message: string) => void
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
  let timer = window.setTimeout(() => fail('Script runtime failed to load. Try again.'), 15000)
  let frame = 0
  let stopped = false
  let paused = !!options.preview
  let singleStep = false
  let resume: () => void
  worker.onerror = () => {
    if (!stopped) fail('Script runtime could not start. Reload the page and try again.')
  }
  worker.onmessage = ({ data }) => {
    if (stopped || data.id !== id) return
    clearTimeout(timer)
    if (data.ready) {
      timer = window.setTimeout(
        () => fail('Time limit reached. Check your loops and daily scripts.'),
        2200,
      )
      return
    }
    if (data.error) return fail(data.error)
    compiling = false
    let clips: Clip[]
    try {
      clips = timeline(farm, data.steps)
    } catch (e) {
      return fail((e as Error).message)
    }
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
      time += delta * options.speed()
      // Stop at the next save point, even when a fast frame covers many clips.
      // Simultaneous tractors complete together at the same instant.
      const reached = singleStep && i < clips.length && time >= clips[i].end
      if (reached) time = clips[i].end
      while (i < clips.length && clips[i].end <= time) options.commit(clips[i++].step)
      if (i === clips.length) {
        options.done(data.steps)
        return
      }
      const activities: Activity[] = []
      for (let j = i; j < clips.length; j++) {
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
  worker.postMessage({ id, language: options.language, code, farm, fieldId, programs })
  return {
    pause() {
      if (compiling || stopped) return paused
      paused = !paused
      singleStep = false
      if (paused) cancelAnimationFrame(frame)
      else resume()
      return paused
    },
    step() {
      if (compiling || stopped || !paused) return
      singleStep = true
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
