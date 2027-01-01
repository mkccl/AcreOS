import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { initial } from '../src/game/farm.ts'
import { legacyDaily, previousDaily, legacySeed } from '../src/game/legacyDaily.ts'
import { dailyReplacement } from '../src/game/programLibrary.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { samplesFor } from '../src/game/scripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
for (const [language, template] of Object.entries(legacyDaily)) {
  for (const crop of ['Wheat', 'Carrot', 'Corn']) {
    test(language + ' legacy ' + crop + ' blocks waits until reviewed and plants six rows', () => {
      const code = template.replace('Crop.Wheat', 'Crop.' + crop)
      const program = { name: 'Morning shift', language, code, fields: [0] }
      const farm = {
        ...initial(),
        ownedHarvesters: ['grain', 'carrot', 'corn'],
        served: ['bakery', 'grocer'],
        deliveries: 2,
        balance: 20000,
      }
      const run = (p, source = 'farm.wait(1)') =>
        compilePlan(runners, source, farm, { language, programs: [p] })
      assert.throws(() => run(program), /Schedules.*Morning shift.*Manual/)
      assert.throws(() => run(program, 'farm.wait(3)'), /Schedules/)
      assert.equal(run({ ...program, fields: [] }).at(-1).state.day, farm.day + 1)
      const updated = dailyReplacement(program)
      assert.deepEqual(updated, {
        ...program,
        code: samplesFor(language)['Daily routine'].replace('Crop.Wheat', 'Crop.' + crop),
      })
      assert.equal(program.code, code)
      assert.equal(dailyReplacement(updated), undefined)
      const next = run(updated).at(-1).state
      assert.equal(next.day, farm.day + 1)
      assert.deepEqual(
        next.fields[0].rows.map((r) => r.crop),
        Array(6).fill(crop.toLowerCase()),
      )
    })
  }
  test(language + ' leaves custom scripts and mismatched languages alone', () => {
    const program = {
      name: 'Daily routine',
      language,
      fields: [0],
      code: template,
    }
    for (const code of [template + '\n', template.replace('Wheat', 'Peas'), template.slice(1)]) {
      assert.equal(dailyReplacement({ ...program, code }), undefined)
    }
    assert.equal(
      dailyReplacement({
        ...program,
        language: language === 'python' ? 'typescript' : 'python',
      }),
      undefined,
    )
    if (language === 'python')
      assert.equal(dailyReplacement({ ...program, language: undefined }).language, undefined)
    const steps = compilePlan(runners, 'farm.wait(1)', initial(), {
      programs: [{ ...program, code: template + '\n' }],
    })
    assert.equal(steps.at(-1).state.day, initial().day + 1)
  })
}

test('pre-garage and pre-enum daily examples keep their crop choice and match exactly', () => {
  for (const [language, templates] of Object.entries(previousDaily)) {
    assert.equal(new Set(templates).size, language === 'python' ? 4 : 2)
    for (const template of templates) {
      const code = template.replace('Crop.Wheat', 'Crop.Carrot').replace('"wheat"', '"carrot"')
      const program = { name: 'Carrot field', language, fields: [0], code }
      assert.equal(legacySeed(program), 'Crop.Carrot')
      const update = dailyReplacement(program)
      assert.match(update.code, /Crop.Carrot/)
      assert.match(update.code, /tractor.move\(direction\)/)
      assert.deepEqual(update.fields, [0])
      assert.equal(legacySeed({ ...program, code: code + '\nprint(7)' }), undefined)
    }
  }
})
