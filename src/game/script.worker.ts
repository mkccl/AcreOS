import runtimeUrl from '@micropython/micropython-webassembly-pyscript/micropython.mjs?url'
import wasm from '@micropython/micropython-webassembly-pyscript/micropython.wasm?url'
import { compilePlan, type Runner, type Runners, type RunOptions } from './planner'
import { pythonRunner } from './python'
import type { Farm } from './farm'

let python: Promise<typeof import('@micropython/micropython-webassembly-pyscript')> | undefined
let typescript: Promise<Runner> | undefined
const wasmHref = new URL(wasm, self.location.href).href

type Job = RunOptions & { id: number; code: string; farm: Farm }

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
    const steps = compilePlan(runners, code, farm, data)
    self.postMessage({ id, steps })
  } catch (e) {
    self.postMessage({ id, error: (e as Error).message })
  }
}
