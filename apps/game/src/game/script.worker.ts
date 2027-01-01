import runtimeUrl from '@micropython/micropython-webassembly-pyscript/micropython.mjs?url'
import wasm from '@micropython/micropython-webassembly-pyscript/micropython.wasm?url'
import { compilePlan, runLanguages, type Runner, type Runners, type RunOptions } from './planner'
import { pythonRunner } from './python'
import type { Trace } from './debug'
import type { Farm } from './farm'

let python: Promise<typeof import('@micropython/micropython-webassembly-pyscript')> | undefined
let typescript: Promise<Runner> | undefined
const wasmHref = new URL(wasm, self.location.href).href

type Job = RunOptions & {
  id: number
  code: string
  farm: Farm
  debug?: boolean
  manual?: boolean
}

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  const { id, code, farm, language = 'python' } = data
  const required = runLanguages(data)
  try {
    const runners: Runners = {}
    if (required.has('python')) {
      python ??= import(/* @vite-ignore */ new URL(runtimeUrl, self.location.href).href)
      const { loadMicroPython } = await python
      runners.python = pythonRunner(await loadMicroPython({ url: wasmHref }))
    }
    if (required.has('typescript')) {
      typescript ??= import('./typescript').then((module) => module.loadTypeScript())
      runners.typescript = await typescript
    }
    self.postMessage({ id, ready: true })
    const watched = data.debugHelpers
    // A nonempty list means the open file has no stops of its own. Match
    // the files actually called, even if a later job has no breakpoints.
    let debug = data.debug && !watched?.length
    if (data.manual && watched?.length)
      data.onBundle = (script, file) => {
        debug ||= watched.some((name) => name === file || script.uses(name))
      }
    let steps, error
    try {
      steps = compilePlan(runners, code, farm, data)
    } catch (e) {
      error = (e as Error).message
    }
    const tracing = data.manual && (debug || error?.includes('Line '))
    self.postMessage({ id, steps, error, tracing })
    if (!tracing) return

    // The first plan alone controls commits and scores. The host can terminate
    // this optional pass on timeout without losing that plan.
    const trace: Trace = { frames: [], failure: error }
    try {
      const replay = compilePlan(runners, code, farm, data, trace)
      const languages = new Map(data.programs?.map((p) => [p.name, p.language ?? 'python']))
      if (
        !steps ||
        replay.length !== steps.length ||
        steps.some((s, i) => {
          const r = replay[i]
          // MicroPython includes heap addresses in default object displays.
          // Compare printed text without those volatile addresses.
          const stable = (text: string) =>
            s.kind === 'print' && (languages.get(s.program ?? '') ?? language) === 'python'
              ? text.replace(/ object at (?:0x)?[0-9a-f]+>/gi, ' object>')
              : text
          return (
            s.kind !== r.kind ||
            stable(s.value) !== stable(r.value) ||
            s.field !== r.field ||
            s.line !== r.line ||
            s.program !== r.program ||
            s.planName !== r.planName ||
            s.machineId !== r.machineId ||
            s.jobId !== r.jobId ||
            s.planLine !== r.planLine ||
            stable(s.message) !== stable(r.message) ||
            s.crop !== r.crop ||
            s.care !== r.care
          )
        })
      )
        throw Error('Trace diverged')
      self.postMessage({ id, trace })
    } catch (e) {
      const last = trace.frames.at(-1)
      const label = last && (last.script ? last.script + ' · ' : '') + 'Line ' + last.line + ' · '
      const match =
        label &&
        error === (e as Error).message &&
        (last.fieldId === undefined ? error.startsWith(label) : error.includes(label))
      self.postMessage({
        id,
        trace: { frames: match ? [last] : [], truncated: !match },
      })
    }
  } catch (e) {
    self.postMessage({ id, error: (e as Error).message })
  }
}
