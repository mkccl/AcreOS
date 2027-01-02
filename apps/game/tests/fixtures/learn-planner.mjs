import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { compilePlan } from '../../src/game/planner.ts'
import { pythonRunner } from '../../src/game/python.ts'
import { loadTypeScript } from '../../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
export async function plan(request) {
  try {
    return { steps: compilePlan(runners, request.code, request.farm, request) }
  } catch (error) {
    return { error: error.message }
  }
}
