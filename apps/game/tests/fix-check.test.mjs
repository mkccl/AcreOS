import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coachDemoProgress, harvestExample, harvestGoal, starters } from '../src/game/coachDemo.ts'
import { initial, newField, newGame } from '../src/game/farm.ts'
import { createFixCheck, progressChange } from '../src/game/fixCheck.ts'
import { sown } from '../src/game/growing.ts'
import { compilePlan } from '../src/game/planner.ts'
import { lessons } from '../src/game/practice/lessons.ts'
import { freshScripts } from '../src/game/starterScripts.ts'
import { withParking } from '../src/game/yard.ts'
import { runners } from './fixtures/scriptWorker.mjs'

let jobs = []
async function plan({ code, farm, ...options }) {
  jobs.push({ code, farm, ...options })
  try {
    return { steps: compilePlan(runners, code, farm, options) }
  } catch (e) {
    return { error: e.message }
  }
}
const checker = (setup, goal) => {
  jobs = []
  return createFixCheck({ fieldId: 0, language: 'python', ...setup }, plan, goal)
}
const after = (farm, code, language = 'python') =>
  compilePlan(runners, code, farm, { language, fromGarage: true }).at(-1).state

function ripen(farm, id = 0) {
  const field = farm.fields[id]
  field.rows = field.rows.map((row) => ({ ...sown(row, 'wheat', 1, false), state: 'ripe' }))
  return farm
}

for (const language of ['python', 'typescript']) {
  test(`${language}: the saved /debug fix finishes the harvest on a copy`, async () => {
    const code = starters[language]
    const farm = after(coachDemoProgress().farm, code, language)
    const snapshot = structuredClone(farm)
    const check = checker({ farm, code, language }, harvestGoal)
    const good = await check(harvestExample(farm, language, code))
    assert.equal(good.passed, true)
    assert.equal(good.progress, '3 of 6 crates → 6 of 6')
    assert.deepEqual(good.added, [])
    assert.equal(jobs[0].language, language)
    assert.notEqual(jobs[0].farm, farm)
    assert.deepEqual(farm, snapshot)

    const short = await check({ code })
    assert.equal(short.passed, false)
    assert.equal(short.error, undefined)
    assert.match(short.failure, /3 of 6 crates/)
    const broken = await check({ code: 'missing()' })
    assert.equal(broken.passed, false)
    assert.match(broken.error, /missing/)
  })
}

test('/debug compares with the crates already in storage', async () => {
  const fix = starters.python.replace('[::2]', '')
  const code = fix + '\n        break'
  const farm = after(coachDemoProgress().farm, code)
  assert.equal(farm.stock.wheat, 1)
  const check = checker({ farm, code }, harvestGoal)
  assert.equal((await check({ code })).passed, false)
  assert.equal((await check({ code: fix })).progress, '1 of 6 crates → 6 of 6')
  assert.equal(jobs.length, 2)
})

test('a farm fix reports its effect beside the player’s script', async () => {
  const { farm } = coachDemoProgress()
  const check = checker({ farm, code: starters.python })
  const result = await check({ code: starters.python.replace('[::2]', '') })
  assert.equal(result.passed, true)
  assert.deepEqual(result.totals, { rows: 6, crates: 6, cash: 0, days: 0, errors: [] })
  assert.deepEqual(result.own, { rows: 3, crates: 3, cash: 0, days: 0, errors: [] })

  const waited = await check({ code: 'farm.wait(2)' })
  assert.equal(waited.totals.days, 2)
  assert.equal(jobs.length, 3, 'the player’s script runs once')
})

test('comparisons that would mislead are left out', async () => {
  const { farm } = coachDemoProgress()
  const fix = { code: starters.python.replace('[::2]', '') }
  const failed = await checker({ farm, code: 'missing()' })(fix)
  assert.match(failed.own.error, /missing/)

  const steps = compilePlan(runners, starters.python, farm, { fromGarage: true })
  const now = steps.at(-1).state
  const lastRun = {
    code: starters.python,
    fieldId: 0,
    scheduled: false,
    outcome: 'finished',
    before: farm,
    after: now,
    steps,
  }
  const applied = await checker({ farm: now, code: starters.python, lastRun })(fix)
  assert.equal(applied.own, undefined)
  assert.match(applied.note, /already ran/)
  assert.equal(applied.totals.crates, 3)
})

test('test runs use the field, role, machine and limits of the real run', async () => {
  const base = initial()
  const farm = ripen(withParking({ ...base, fields: [base.fields[0], newField(1)] }, true), 1)
  const job = {
    name: 'Pick',
    code: 'missing()',
    role: 'machine',
    machines: ['harvester-grain'],
    fields: [],
  }
  const limits = { fuel: true, shift: true }
  const result = await checker({
    farm,
    fieldId: 1,
    code: job.code,
    programs: [job, { name: 'Unused', code: 'print(1)', fields: [] }],
    file: 'Pick',
    machineId: 'harvester-grain',
    limits,
  })({ code: 'harvester.harvest([row for row in field.rows if harvester.can_harvest(row)])' })
  assert.equal(result.passed, true, result.failure)
  assert.equal(result.totals.rows, farm.fields[1].rows.length)
  const [sent] = jobs
  assert.equal(sent.fieldId, 1)
  assert.equal(sent.program.name, 'Pick')
  assert.equal(sent.machineId, 'harvester-grain')
  assert.equal(sent.fromGarage, false)
  assert.deepEqual(
    sent.programs.map((p) => p.name),
    ['Pick'],
  )
  assert.ok(sent.farm.runLimits)
})

test('fixes for called jobs, helpers and morning routines run through the caller', async () => {
  const farm = newGame()
  const { editor, programs } = freshScripts(farm, 'python')
  const [job] = programs
  const library = [{ ...job, code: 'missing()', draft: 'missing(' }]
  const check = checker({ farm, code: editor.code, programs: library })
  const result = await check({ code: job.code, file: job.name })
  assert.equal(result.passed, true, result.failure)
  assert.ok(result.totals.rows > 0)
  assert.equal(jobs[0].code, editor.code)
  assert.equal(library[0].code, 'missing()')
  assert.equal(library[0].draft, 'missing(')

  const helper = { name: 'Help', code: 'def go():\n    missing()', helper: true, fields: [] }
  const helped = await checker({ farm, code: 'use("Help")\ngo()', programs: [helper] })({
    code: 'def go():\n    farm.wait(1)',
    file: 'Help',
  })
  assert.equal(helped.passed, true, helped.failure)
  assert.deepEqual(helped.added, ['time advances'])

  const daily = { name: 'Daily', code: 'missing()', fields: [0] }
  const morning = checker({ farm, code: 'farm.wait(1)', programs: [daily] })
  const still = await morning({ code: 'other()', file: 'Daily' })
  assert.equal(still.passed, false)
  assert.match(still.error, /Daily · .*other/)
  assert.equal((await morning({ code: 'print(1)', file: 'Daily' })).passed, true)

  // An unrelated broken routine is reported without failing the fix.
  const root = await morning({ code: 'farm.wait(1)\nprint(1)' })
  assert.equal(root.passed, true)
  assert.match(root.totals.errors[0], /Daily · .*missing/)
})

test('added purchases, sales, contract changes and time advances are flagged', async () => {
  const farm = { ...newGame(), balance: 50000 }
  const added = async (code, fix, extra = {}) => {
    const result = await checker({ farm, code, ...extra })({ code: fix })
    assert.equal(result.passed, true, result.failure)
    return result.added
  }
  assert.deepEqual(await added('print(1)', 'farm.buy(Gear.Sensor)'), ['purchases'])
  assert.deepEqual(await added('print(1)', 'farm.wait(1)\nfarm.cancel()'), [
    'time advances',
    'contract changes',
  ])
  assert.deepEqual(await added('farm.wait()', 'farm.sleep()'), [])
  assert.deepEqual(await added('print(1)', 'if farm.day > 99:\n    farm.sleep()'), ['time advances'])
  // Commands in a branch this run skipped count too.
  assert.deepEqual(
    await added('print(1)', 'if farm.day > 99:\n    farm.sell(Crop.Wheat, 1)\n    farm.deliver()'),
    ['sales', 'deliveries'],
  )
  assert.deepEqual(
    await added('print(1);', 'if (farm.day > 99) { farm.buyHarvester(Crop.Carrot); }', {
      language: 'typescript',
    }),
    ['purchases'],
  )
  assert.deepEqual(await added('print(1);', 'farm["wa" + "it"](1);', { language: 'typescript' }), [
    'time advances',
  ])
  // What the original already had, even when it failed early, is expected.
  assert.deepEqual(await added('missing()\nfarm.wait(1)', 'farm.wait(1)'), [])
  assert.deepEqual(await added('print(1)', '# farm.wait(1)\nprint("farm.sell(1)")'), [])

  const helper = {
    name: 'Shop',
    code: 'def go():\n    farm.buy(Gear.Sensor)',
    helper: true,
    fields: [],
  }
  assert.deepEqual(await added('print(1)', 'use("Shop")\ngo()', { programs: [helper] }), [
    'purchases',
  ])
  const daily = { name: 'Daily', code: 'farm.buy(Gear.Sensor)', fields: [0] }
  assert.deepEqual(await added('farm.wait(1)', 'farm.wait(1)\nprint(1)', { programs: [daily] }), [])
})

test('an exercise can plug in its own start and pass/fail check', async () => {
  const lesson = lessons.find((l) => l.id === 'quota')
  const code = lesson.starter.python
  const goal = { start: lesson.start, check: lesson.check }
  const check = checker({ farm: newGame(), fieldId: 3, code }, goal)
  const good = await check({ code: code + '\n        planted += 1' })
  assert.equal(good.passed, true, good.failure)
  assert.match(good.progress, /4\/3.* → /)
  assert.equal(jobs[0].fieldId, 0)
  assert.equal(jobs[0].fromGarage, false)
  assert.equal(jobs[0].farm.tractorHarvest, true)
  const bad = await check({ code })
  assert.equal(bad.passed, false)
  assert.equal(bad.error, undefined)
  assert.equal(progressChange('2/6 rows', '6/6 rows'), '2/6 rows → 6/6')
  assert.equal(progressChange('Order missed', 'Order delivered'), 'Order missed → Order delivered')
})
