import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'

import { initial, position, SECTIONS } from '../src/game/farm.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { samplesFor } from '../src/game/scripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

for (const language of ['python', 'typescript']) {
  test(`${language} starter playback shows every tile of the field before returning home`, () => {
    const start = initial()
    const steps = compilePlan(runners, samplesFor(language)['Whole field'], start, {
      language,
      fromGarage: true,
    })
    const fields = timeline(start, steps).map(({ step }) => step.state.fields[0])
    assert.equal(fields[0].last, 'entrance')
    for (let tile = 1; tile <= SECTIONS; tile++) {
      const field = fields[tile]
      assert.equal(position(field), tile)
      const row = field.rows[0]
      assert.equal(row.state === 'tilled' ? SECTIONS : row.progress.sections.length, tile)
    }
    const end = fields.at(-1)
    assert.equal(end.last, -1)
    const passes = timeline(start, steps).filter(({ step }) => step.kind === 'work')
    assert.deepEqual(
      passes.map(({ step }) => step.worked),
      start.fields[0].rows.flatMap((_, row) => Array(SECTIONS).fill([row])),
    )
    assert.ok(end.rows.every((row) => row.state === 'tilled'))
  })
}
