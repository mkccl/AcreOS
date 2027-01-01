import { newReport, recordCommit } from '../src/game/runReport.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import {
  assignHarvester,
  withRunLimits,
  buyHarvester,
  dispatchHarvester,
  gear,
  initial,
  tomorrow,
} from '../src/game/farm.ts'
import { sown, plantingBlock, upkeep } from '../src/game/growing.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { mission } from '../src/game/scripts.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { parseFarm } from '../src/lib/saves.ts'
import { prepareRestore } from '../src/lib/backups.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
function ready() {
  const farm = buyHarvester(
    { ...initial(), contract: null, served: ['bakery', 'stand', 'grocer'], deliveries: 3 },
    'carrot',
  )
  const field = farm.fields[0]
  Object.assign(field, {
    last: 4,
    position: 2,
    tool: 'seeder',
    fuel: 0,
    minutes: 720,
    distance: 16,
  })
  for (const [i, crop] of ['carrot', 'carrot', 'wheat'].entries()) {
    Object.assign(field.rows[i], { state: 'ripe', crop, readyDay: 1, moisture: 40 })
  }
  return farm
}
function save(farm) {
  return parseFarm(
    JSON.stringify({
      name: 'Routes',
      createdAt: 1,
      lastPlayedAt: 1,
      progress: { farm, code: '', speed: 5, follow: true },
    }),
  )
}

for (const language of ['python', 'typescript']) {
  test(language + ' dispatch spends only harvester time and fuel and resumes a stopped row', () => {
    const farm = ready()
    const run = (state) =>
      compilePlan(runners, 'farm.harvest(Crop.Carrot)', state, { language, fromGarage: true })
    const steps = run(farm)
    assert.equal(steps[0].kind, 'drive')
    assert.equal(steps.at(-1).kind, 'park')
    assert.equal(steps.at(-1).vehicle.to.last, -1)
    assert.deepEqual(
      steps.filter((s) => s.kind === 'work').map((s) => s.section),
      [0, 1, 2, 3, 4, 4, 3, 2, 1, 0],
    )
    const after = timeline(farm, steps).at(-1).step.state
    assert.deepEqual(after.fleet.carrot, { fuel: 56, minutes: 36, metres: 80, cost: 8 })
    assert.equal(after.stock.carrot, 2)
    assert.equal(after.fields[0].rows[2].state, 'ripe')
    for (const key of ['last', 'minutes', 'fuel', 'distance', 'position', 'tool'])
      assert.equal(after.fields[0][key], farm.fields[0][key], key)
    const cut = save(steps.find((s) => s.section === 1).state).progress.farm
    assert.equal(cut.stock.carrot, 0)
    const resumed = run(cut).at(-1).state
    assert.equal(resumed.stock.carrot, 2)
    assert.equal(resumed.fleet.carrot.metres, 80)
    assert.equal(resumed.fleet.carrot.minutes, 52)
    assert.equal(resumed.fleet.carrot.fuel, 56)
    assert.match(mission(farm, 0, language).code, /farm.harvest/)
    assert.equal(tomorrow(after).balance, after.balance - upkeep(after))
    assert.throws(() => run(initial()), /Buy the Carrot top-lifter/)
  })
}

test('morning routes use new growth, precede tractor programs and restore independently', () => {
  let farm = ready()
  const field = farm.fields[0]
  field.rows[0] = sown(field.rows[0], 'wheat', 1, true)
  farm = assignHarvester(farm, 'grain', 0)
  farm = assignHarvester(farm, 'carrot', 0)
  const copy = save(farm)
  assert.equal(prepareRestore(copy, false).progress.farm.fleet.carrot.morning, undefined)
  assert.equal(prepareRestore(copy, true).progress.farm.fleet.carrot.morning, 0)
  const steps = compilePlan(runners, 'farm.wait()', farm, {
    programs: [
      {
        name: 'After pickup',
        fields: [0],
        code: 'print(farm.stock(Crop.Wheat), farm.stock(Crop.Carrot))',
      },
    ],
  })
  const end = timeline(farm, steps).at(-1).step
  assert.equal(end.message, '2 1')
  assert.equal(end.state.fields[0].minutes, 0)
  assert.equal(end.state.fleet.carrot.minutes, 26)
  assert.equal(end.state.fleet.grain.minutes, 26)
  assert.equal(save(end.state).progress.farm.fleet.grain.morning, 0)
  assert.equal(assignHarvester(end.state, 'grain').fleet.grain.morning, undefined)
})

test('service and refuelling must fit before leaving the bay, as must storage', () => {
  const farm = ready()
  farm.fleet = { carrot: { metres: 1000, minutes: 653, fuel: 0, cost: 0 } }
  const run = () => dispatchHarvester(farm, 0, 'carrot')
  assert.match(run()[0].message, /Shift full/)
  farm.fleet.carrot.minutes = 652
  farm.stock.wheat = 24
  assert.match(run()[0].message, /storage/)
  farm.stock.wheat = 0
  const after = run().at(-1).state
  assert.equal(after.stock.carrot, 1)
  assert.deepEqual(after.fleet.carrot, { metres: 1040, minutes: 720, fuel: 60, cost: 29 })
  assert.deepEqual(tomorrow(after).fleet.carrot, { metres: 1040, minutes: 0, fuel: 64, cost: 0 })
  assert.throws(
    () => save({ ...farm, fleet: { ...farm.fleet, apple: farm.fleet.carrot } }),
    /Invalid save/,
  )
  assert.throws(
    () => save({ ...farm, fleet: { carrot: { ...farm.fleet.carrot, morning: 10 } } }),
    /Invalid save/,
  )
})

test('retired upgrades migrate to farm-wide ownership without extra cost', () => {
  const farm = initial()
  Object.assign(farm.fields[0], { lifter: true, picker: true, cutter: true, greenhouse: true })
  const after = save(farm).progress.farm
  assert.deepEqual(after.ownedHarvesters, ['grain', 'sieve', 'beet', 'cotton', 'cane'])
  assert.equal(after.balance, farm.balance)
  for (const key of ['lifter', 'picker', 'cutter']) {
    assert.ok(!(key in gear))
    assert.ok(!(key in after.fields[0]))
  }
  after.served = ['bakery', 'stand', 'grocer', 'bistro', 'grain']
  for (const c of ['potato', 'sugar_beet', 'cotton', 'sugarcane'])
    assert.equal(plantingBlock(after, after.fields[0], c), '')
})

test('a later partial row can finish when the first row exceeds the remaining shift', () => {
  const farm = ready()
  farm.fields[0].rows[1].progress = { sections: [0, 1, 2, 3] }
  farm.fleet = { carrot: { metres: 32, fuel: 60.8, minutes: 702, cost: 0 } }
  const route = dispatchHarvester(farm, 0, 'carrot')
  const after = route.at(-1).state
  assert.equal(after.stock.carrot, 1)
  assert.equal(after.fleet.carrot.minutes, 720)
  assert.equal(after.fields[0].rows[0].state, 'ripe')
  assert.equal(after.fields[0].rows[1].state, 'soil')
  assert.match(route.at(-1).message, /Shift full/)
})

test('the morning report keeps a storage warning with the harvester that filled the store', () => {
  const farm = assignHarvester(ready(), 'carrot', 0)
  farm.stock.wheat = 23
  const report = newReport()
  const steps = compilePlan(runners, 'farm.wait()', farm)
  let before = farm
  for (const { step } of timeline(farm, steps)) {
    recordCommit(report, before, step)
    before = step.state
  }
  const entries = report.days[0].tractors
  assert.equal(entries.length, 1)
  assert.equal(entries[0].model, 'Carrot top-lifter')
  assert.equal(entries[0].work[0].crates, 1)
  assert.match(entries[0].errors[0], /storage/)
})

test('developer overrides replenish existing machines without resetting wear or assignments', () => {
  const farm = assignHarvester(ready(), 'carrot', 0)
  Object.assign(farm.fleet.carrot, { fuel: 0, minutes: 700, metres: 640, cost: 12 })
  const unlimited = withRunLimits(farm, { fuel: true, shift: true })
  assert.deepEqual(unlimited.fleet.carrot, {
    fuel: 64,
    minutes: 0,
    metres: 640,
    cost: 12,
    morning: 0,
  })
  assert.equal(farm.fleet.carrot.fuel, 0)
  const steps = dispatchHarvester(unlimited, 0, 'carrot')
  assert.ok(steps.every((s) => !s.message.includes('Refueled') && s.vehicle.to.minutes === 0))
})
