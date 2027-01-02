import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { compilePlan } from '../../src/game/planner.ts'
import { pythonRunner } from '../../src/game/python.ts'
import { loadTypeScript } from '../../src/game/typescript.ts'

export const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

// Stands in for the browser's script worker and plans with the real runtimes.
export function installScriptWorker() {
  const control = { jobs: [], workers: [], hold: false, broken: false, held: [] }
  control.release = () => {
    control.hold = false
    for (const finish of control.held.splice(0)) finish()
  }
  control.reset = () =>
    Object.assign(control, { jobs: [], workers: [], hold: false, broken: false, held: [] })
  globalThis.Worker = class {
    constructor(url) {
      this.url = String(url)
      control.workers.push(this)
    }
    postMessage(message) {
      const data = structuredClone(message)
      control.jobs.push(data)
      const { id, code, farm } = data
      const send = (reply) => this.onmessage?.({ data: { id, ...reply } })
      const finish = () => {
        if (this.terminated) return
        if (control.broken) return send({ error: 'Failed to fetch' })
        send({ ready: true })
        let reply
        try {
          reply = { steps: compilePlan(runners, code, farm, data) }
        } catch (e) {
          reply = { error: e.message }
        }
        send(reply)
      }
      if (control.hold) control.held.push(finish)
      else setTimeout(finish, 0)
    }
    terminate() {
      this.terminated = true
    }
  }
  return control
}
