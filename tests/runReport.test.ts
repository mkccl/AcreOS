import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initial, plan, purchase, type Farm, type Step } from '../src/game/farm.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { newReport, recordCommit } from '../src/game/runReport.ts'

function twoFields() {
  return purchase({ ...initial(), served: ['bakery', 'stand'], balance: 5000 }, 0, 'field')
}

function replay(farm: Farm, steps: Step[], limit = Infinity) {
  const report = newReport()
  for (const { step } of timeline(farm, steps).slice(0, limit)) {
    recordCommit(report, farm, step)
    farm = step.state
  }
  return report
}

test('stop after the faster tractor sows counts only its committed seed and section', () => {
  const farm = twoFields()
  farm.fields[1].tractor = 'heavy'
  for (const field of farm.fields) {
    field.tool = 'seeder'
    field.rows[0].state = 'tilled'
  }
  const steps = [plan(farm, 'wait', '1', 1)]
  for (const id of [0, 1]) {
    for (const [kind, value] of [
      ['drive', ''],
      ['move', 'right'],
      ['work', '0'],
    ] as const)
      steps.push({
        ...plan(steps.at(-1)!.state, kind, value, 2, id, id ? 'carrot' : 'wheat'),
        program: 'Plant',
      })
  }
  steps.push(plan(steps.at(-1)!.state, 'wait', '1', 3))
  const report = replay(farm, steps, 4)
  assert.equal(report.days.length, 1)
  assert.deepEqual(
    report.days[0].tractors.map((t) => [t.field, t.spent, t.work[0]?.sections]),
    [
      ['North Field', 0, undefined],
      ['East Field', 40, 1],
    ],
  )
})

test('planner rollback retains the failure line and other field only', () => {
  const farm = twoFields()
  const steps = compilePlan(
    {
      python(code, bridge) {
        if (code.includes('wait')) bridge.emit('wait', '1', 1, '', false)
        else {
          bridge.emit('drive', '', 1, '', false)
          bridge.emit('move', 'right', 2, '', false)
          bridge.emit('work', '0', 3, 'wheat', false)
          if (bridge.read('index', 0) === 0) throw Error('Line 4 · Failed')
        }
      },
    },
    'farm.wait(1)',
    farm,
    { programs: [{ name: 'Morning', fields: [0, 1], code: 'run()' }] },
  )
  const [north, east] = replay(farm, steps).days[0].tractors
  assert.deepEqual(north.errors, ['Line 4 · Failed'])
  assert.deepEqual(north.work, [])
  assert.equal(east.work[0].sections, 1)
})

test('wide harvest credits each crop separately and records delivery proceeds', () => {
  const farm = initial()
  farm.stock.wheat = 5
  const field = farm.fields[0]
  field.wide = true
  field.tool = 'harvester'
  for (const i of [0, 1]) {
    field.rows[i].state = 'ripe'
    field.rows[i].crop = i ? 'carrot' : 'wheat'
  }
  const steps = [plan(farm, 'wait', '1', 1)]
  function add(kind: Step['kind'], value = '') {
    steps.push({
      ...plan(steps.at(-1)!.state, kind, value, 2, 0, 'wheat', true),
      program: 'Harvest',
    })
  }
  add('drive')
  for (let i = 0; i < 5; i++) {
    add('move', 'right')
    add('work', '0')
  }
  add('deliver')
  const [t] = replay(farm, steps).days[0].tractors
  assert.deepEqual(
    t.work.map((w) => [w.label, w.sections, w.rows, w.crates]),
    [
      ['Harvest · Wheat', 5, 1, 1],
      ['Harvest · Carrots', 5, 1, 1],
    ],
  )
  assert.equal(t.deliveries, 1)
  assert.equal(t.earned, 800)
})

test('seven busy mornings outlive console eviction without retaining steps or snapshots', () => {
  let farm = initial()
  const report = newReport()
  for (let i = 0; i < 40; i++) {
    const wait = plan(farm, 'wait', '1', 1)
    recordCommit(report, farm, wait)
    farm = wait.state
    for (let j = 0; j < 150; j++)
      recordCommit(report, farm, {
        ...plan(farm, 'print', 'verbose output', 2),
        program: 'Routine',
      })
    if (i === 6) {
      assert.deepEqual(
        report.days.map((d) => d.day),
        [2, 3, 4, 5, 6, 7, 8],
      )
      assert.ok(report.days.every((d) => d.tractors.length === 1))
    }
  }
  assert.equal(report.days.length, 30)
  assert.equal(report.omitted, 10)
  assert.doesNotMatch(JSON.stringify(report), /verbose output|fields|stock|state/)
})

test('a shared routine reports acceptance on the correct field even when names match', () => {
  const farm = twoFields()
  farm.contract = null
  farm.fields[1].name = farm.fields[0].name
  const morning = plan(farm, 'wait', '1', 1)
  const accept = { ...plan(morning.state, 'accept', 'grain', 2, 0), program: 'Rotate' }
  const read = { ...plan(accept.state, 'print', 'grain', 3, 1), program: 'Rotate' }
  const report = replay(farm, [morning, accept, read])
  const [north, east] = report.days[0].tractors
  assert.match(north.events[0], /Grain supplier accepted/)
  assert.equal(east.fieldId, 1)
  assert.deepEqual(east.events, [])
})
