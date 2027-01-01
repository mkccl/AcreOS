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
  test(`${language} first row playback shows every tile before returning home`, () => {
    const start = initial()
    const steps = compilePlan(runners, samplesFor(language)['First row'], start, {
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
    assert.equal(end.rows[0].state, 'tilled')
    assert.deepEqual(end.rows.slice(1), start.fields[0].rows.slice(1))
  })
}
