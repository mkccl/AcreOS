import runtimeUrl from '@micropython/micropython-webassembly-pyscript/micropython.mjs?url'
import wasm from '@micropython/micropython-webassembly-pyscript/micropython.wasm?url'
import { compilePlan, type Runner, type Runners, type RunOptions } from './planner'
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
  const { id, code, farm, language = 'python', programs = [] } = data
  const required = new Set([
    language,
    ...programs.filter((p) => p.fields.length).map((p) => p.language ?? 'python'),
  ])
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
    let steps, error
    try {
      steps = compilePlan(runners, code, farm, data)
    } catch (e) {
      error = (e as Error).message
    }
    const tracing = data.debug || (data.manual && error?.includes('Line '))
    self.postMessage({ id, steps, error, tracing })
    if (!tracing) return

    // The first plan alone controls commits and scores. The host can terminate
    // this optional pass on timeout without losing that plan.
    const trace: Trace = { frames: [], failure: error }
    try {
      const replay = compilePlan(runners, code, farm, data, trace)
      if (
        !steps ||
        replay.length !== steps.length ||
        steps.some((s, i) => {
          const r = replay[i]
          return (
            s.kind !== r.kind ||
            s.value !== r.value ||
            s.field !== r.field ||
            s.line !== r.line ||
            s.message !== r.message ||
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
      const match = label && error?.startsWith(label) && error === (e as Error).message
      self.postMessage({
        id,
        trace: { frames: match ? [last] : [], truncated: !match },
      })
    }
  } catch (e) {
    self.postMessage({ id, error: (e as Error).message })
  }
}
