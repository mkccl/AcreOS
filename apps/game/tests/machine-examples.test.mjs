import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { initial } from '../src/game/farm.ts'
import { createFleetFile, wheatRotation } from '../src/game/fleetPrograms.ts'
import { sown } from '../src/game/growing.ts'
import { fleetExamples } from '../src/game/machineExamples.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

function play(farm, language, morning = false) {
  const { name, programs } = wheatRotation(farm, [], 0, language, true)
  const program = programs.find((p) => p.name === name)
  const manager = fleetExamples('farm', language)[0]
  const saved = createFleetFile(
    farm,
    programs,
    { role: 'farm', fieldId: 0 },
    language,
    manager.name,
    manager.code,
    true,
  )
  const steps = compilePlan(runners, morning ? 'farm.wait(1)' : program.code, farm, {
    language,
    program: morning ? undefined : program,
    programs: saved,
    fromGarage: !morning,
  })
  assert.deepEqual(
    steps.filter((s) => s.error).map((s) => s.message),
    [],
  )
  const played = timeline(farm, steps).at(-1)?.step.state ?? farm
  assert.deepEqual(played, steps.at(-1)?.state ?? farm)
  return played
}

for (const language of ['python', 'typescript']) {
  test(language + ' starter jobs seed, deliver the bakery order and keep replanting', () => {
    const first = play(initial(), language)
    assert.ok(first.fields[0].rows.every((r) => r.state === 'growing' && r.crop === 'wheat'))
    const second = play(first, language, true)
    assert.equal(second.deliveries, 1)
    assert.equal(second.stock.wheat, 0)
    assert.equal(second.fleet.grain.minutes, 46)
    const third = play(second, language, true)
    assert.equal(third.harvests, 12)
    assert.equal(third.stock.wheat, 6)
    assert.equal(third.fields[0].last, -1)
    assert.ok(third.fields[0].rows.every((r) => r.state === 'growing'))
  })

  test(language + ' handles mixed crops, partial drilling and tonight’s rain', () => {
    for (const [day, expected] of [
      [1, 100],
      [6, 0],
    ]) {
      const farm = initial()
      farm.day = day
      farm.contract = null
      farm.ownedHarvesters.push('carrot')
      const field = farm.fields[0]
      field.drill = true
      const rows = field.rows
      rows[0] = { ...sown(rows[0], 'wheat', 1, false), state: 'ripe' }
      rows[1] = { ...sown(rows[1], 'carrot', 1, false), state: 'ripe' }
      rows[2] = { ...sown(rows[2], 'carrot', day, false), moisture: 0 }
      rows[3].progress = { sections: [0, 1] }
      rows[4].progress = { sections: [0, 1], seed: 'carrot' }
      rows[5].state = 'tilled'
      const after = play(farm, language)
      const result = after.fields[0].rows
      assert.equal(after.balance, farm.balance - 3 * 25)
      assert.deepEqual(result[1], rows[1])
      assert.equal(result[2].moisture, expected)
      assert.equal(result[4].crop, 'carrot')
      assert.ok([0, 3, 5].every((i) => result[i].crop === 'wheat'))
      assert.ok(result.every((r) => !r.progress))
    }
  })

  test(language + ' leaves uncollected rows ripe and avoids a trip past the tractor shift', () => {
    const farm = initial()
    farm.contract = null
    farm.stock.wheat = 22
    const field = farm.fields[0]
    field.minutes = 706
    field.rows = field.rows.map((r) => ({ ...sown(r, 'wheat', 1, false), state: 'ripe' }))
    const after = play(farm, language)
    assert.equal(after.stock.wheat, 24)
    assert.equal(after.fields[0].minutes, field.minutes)
    assert.equal(after.fields[0].rows.filter((r) => r.state === 'ripe').length, 4)
  })
}

for (const language of Object.keys(runners)) {
  test(
    language + ' starting a rotation on a second field never calls a same-named player file',
    () => {
      const farm = initial()
      farm.fields.push({ ...initial().fields[0], id: 1, name: 'East Field' })
      const existing = [{ name: 'Plant', code: 'print("wrong")', fields: [0] }]
      const { programs, name } = wheatRotation(farm, existing, 1, language, true)
      assert.equal(name, 'East rotation')
      assert.deepEqual(existing[0], programs[0])
      const plan = programs.at(-1)
      assert.deepEqual(plan.fields, [1])
      const steps = compilePlan(runners, plan.code, farm, {
        programs,
        program: plan,
        fieldId: 1,
        language,
      })
      assert.ok(steps.every((s) => s.machineId === 'tractor-2'))
      assert.ok(steps.at(-1).state.fields[1].rows.every((row) => row.state === 'growing'))
      assert.deepEqual(steps.at(-1).state.fields[0], farm.fields[0])
    },
  )
}
