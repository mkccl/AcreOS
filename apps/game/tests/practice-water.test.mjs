import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { needsWater } from '../src/game/farm.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { lessons } from '../src/game/practice/lessons.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

// The registered lesson carries the practice rules the game runs with.
const water = lessons.find((l) => l.id === 'water')

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

test('water starts with independent farms and alternating dry corn', () => {
  const farm = water.start()
  const other = water.start()
  assert.deepEqual(farm, other)
  assert.equal(farm.fields.length, 1)
  const [field] = farm.fields
  assert.equal(field.id, 0)
  assert.equal(field.sensor, true)
  assert.equal(field.tool, 'sprayer')
  assert.ok(field.rows.every((row) => row.crop === 'corn' && row.state === 'growing'))
  assert.deepEqual(field.rows.map(needsWater), [true, false, true, false, true, false])
  assert.equal(water.check(farm).done, false)
  field.rows[0].moisture = 100
  assert.ok(needsWater(other.fields[0].rows[0]))
})

for (const language of Object.keys(runners)) {
  const starter = water.starter[language]
  const condition = language === 'python' ? 'row.needs_water' : 'row.needsWater'
  const solution = starter.replace(/ and row.index == 0| && row.index === 0/, '')

  function run(code) {
    const farm = water.start()
    const steps = compilePlan(runners, code, farm, { language })
    assert.deepEqual(
      steps.filter((step) => step.error),
      [],
    )
    const result = timeline(farm, steps).at(-1).step.state
    assert.deepEqual(farm, water.start())
    const snapshot = structuredClone(result)
    const outcome = water.check(result)
    assert.deepEqual(result, snapshot)
    return { ...outcome, rows: result.fields[0].rows }
  }

  test(language + ' starter waters one row and the sensor alone solves it', () => {
    const partial = run(starter)
    assert.equal(partial.done, false)
    assert.equal(partial.progress, '1/3 dry rows watered')
    const solved = run(solution)
    assert.equal(solved.done, true)
    assert.deepEqual(
      solved.rows.map((row) => row.moisture),
      [100, 75, 100, 75, 100, 75],
    )
  })

  test(language + ' accepts alternate conditions and rejects blanket watering or waiting', () => {
    const alternate = language === 'python' ? 'row.index % 2 == 0' : 'row.index % 2 === 0'
    assert.ok(run(solution.replace(condition, alternate)).done)
    assert.equal(run(solution.replace(condition, 'row.index >= 0')).done, false)
    const interrupted = solution.replace(
      'tractor.work(row)',
      language === 'python'
        ? 'tractor.work(row)\n            if row.index == 1: break'
        : 'tractor.work(row); if (row.index === 1) break',
    )
    const touched = run(interrupted.replace(condition, 'row.index >= 0'))
    assert.equal(touched.done, false)
    assert.ok(touched.rows[1].progress)
    assert.equal(run(solution + '\nfarm.wait(1)').done, false)
  })
}
