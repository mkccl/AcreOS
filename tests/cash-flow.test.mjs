import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { cashStatement, validCashFlow } from '../src/game/cashFlow.ts'
import { equipTractor, initial, plan, purchase, tomorrow, tractorOrder } from '../src/game/farm.ts'
import { deliver, marketPrice, sell, storeCrop } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { samplesFor } from '../src/game/scripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { parseFarm } from '../src/lib/saves.ts'

const runtimes = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const restore = (farm) =>
  parseFarm(
    JSON.stringify({
      name: 'Cash flow',
      createdAt: 1,
      lastPlayedAt: 2,
      progress: { farm, code: '', speed: 5, follow: true },
    }),
  ).progress.farm

for (const language of ['python', 'typescript']) {
  test(language + ' previews reconcile with the first delivery without spending real seed', () => {
    const before = initial()
    const code = samplesFor(language)['Full season'] + '\nfarm.deliver()'
    const steps = compilePlan(runtimes, code, before, { language })
    const clips = timeline(before, steps)
    const after = restore(clips.at(-1).step.state)
    assert.equal(before.cashFlow, undefined)
    assert.equal(before.balance, 1250)
    assert.equal(after.balance, 1900)
    const { days, net } = cashStatement(after)
    assert.equal(net, 650)
    assert.deepEqual(
      days.map((d) => [d.day, d.orders, d.seed, d.net, d.closing]),
      [
        [1, 0, 150, -150, 1100],
        [2, 800, 0, 800, 1900],
      ],
    )
    assert.equal(clips.find((c) => c.step.state.balance < 1250).step.state.cashFlow[0].seed, 25)
  })
}

test('a paid section survives stopping and resuming without counting seed twice', () => {
  const farm = initial()
  farm.fields[0].tool = 'seeder'
  farm.fields[0].rows[0].state = 'tilled'
  const moved = plan(plan(farm, 'drive', '', 1).state, 'move', 'right', 2)
  const one = restore(plan(moved.state, 'work', '0', 3).state)
  const steps = compilePlan(runtimes, samplesFor('python')['Plant wheat'], one)
  const done = steps.at(-1).state
  assert.equal(one.cashFlow[0].seed, 25)
  assert.equal(done.fields[0].rows[0].state, 'growing')
  assert.equal(cashStatement(done).net, -25)
})

test('bundle, market and contract payments accumulate independently and free switches cost nothing', () => {
  const farm = { ...initial(), balance: 18000 }
  const order = tractorOrder(farm, farm.fields[0], 'heavy', true, true)
  const bought = order.change(farm)
  const switched = equipTractor(bought, 0, 'a84')
  assert.deepEqual(switched.cashFlow, bought.cashFlow)
  const packed = storeCrop(switched, 'wheat', 8)
  const paid = deliver(sell(packed, 'wheat', 2))
  const { totals, net } = cashStatement(paid)
  assert.equal(totals.purchases, 14000)
  assert.equal(totals.orders, 800)
  assert.equal(totals.sales, 200)
  assert.equal(net, -13000)
  assert.equal(net, paid.balance - farm.balance)
  assert.equal(switched.cashFlow[0].sales, 0)
  assert.equal(farm.cashFlow, undefined)
})

test('a failed morning rolls back its purchases while the other tractor keeps its sales', () => {
  const input = { ...initial(), balance: 5000, deliveries: 2, served: ['stand', 'bakery'] }
  const farm = storeCrop(purchase(input, 0, 'field'), 'carrot', 3)
  const programs = [
    { fields: [0], name: 'Broken', code: 'farm.buy(Gear.Sensor)\nfarm.deliver()' },
    { fields: [1], name: 'Sales', language: 'typescript', code: 'farm.sell(Crop.Carrot, 2)' },
  ]
  const clips = timeline(farm, compilePlan(runtimes, 'farm.wait(1)', farm, { programs }))
  assert.ok(clips.some((c) => c.step.error))
  const after = restore(clips.at(-1).step.state)
  const { totals, days } = cashStatement(after)
  assert.equal(totals.sales, marketPrice('carrot', 2) * 2)
  assert.equal(totals.purchases, 2400)
  assert.equal(days[1].purchases, 0)
  assert.equal(after.fields[0].sensor, false)
})

test('seven calendar days include idle days and drop old activity even without new trades', () => {
  let farm = purchase(initial(), 0, 'sensor')
  for (let day = 2; day <= 7; day++) farm = tomorrow(farm)
  assert.deepEqual(
    cashStatement(farm).days.map((d) => d.net),
    [-350, 0, 0, 0, 0, 0, 0],
  )
  farm = tomorrow(farm)
  assert.deepEqual(restore(farm).cashFlow, [])
  assert.equal(cashStatement(farm).net, 0)
  for (let day = 8; day <= 22; day++) {
    farm = sell(storeCrop(farm, 'corn', 2), 'corn', 2)
    assert.equal(validCashFlow(farm), true)
    assert.ok(farm.cashFlow.length <= 7)
    farm = tomorrow(farm)
  }
  assert.deepEqual(
    cashStatement(farm).days.map((d) => d.day),
    [17, 18, 19, 20, 21, 22, 23],
  )
})

test('legacy saves start at the actual balance and malformed cash history is rejected', () => {
  const farm = { ...initial(), day: 18, balance: 9000, contract: null }
  assert.equal(restore(farm).cashFlow, undefined)
  const first = purchase(farm, 0, 'turbo')
  assert.equal(cashStatement(first).days.length, 1)
  assert.equal(restore(first).balance, 8100)
  const entry = first.cashFlow[0]
  for (const bad of [
    false,
    null,
    [null],
    [entry, entry],
    [{ ...entry, day: 11 }],
    [{ ...entry, day: 19 }],
    [{ ...entry, sales: -1 }],
    [{ ...entry, purchases: 1.5 }],
    [{ ...entry, orders: '800' }],
  ]) {
    assert.throws(() => restore({ ...farm, cashFlow: bad }), /Invalid save/)
  }
})
