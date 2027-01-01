import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { cashStatement, todayNet, validCashFlow } from '../src/game/cashFlow.ts'
import { equipTractor, initial, plan, purchase, tomorrow, tractorOrder } from '../src/game/farm.ts'
import { deliver, marketPrice, sell, storeCrop } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { build, processBatches, ship } from '../src/game/production.ts'
import { careScript, samplesFor } from '../src/game/scripts.ts'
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
  test(
    language + ' weekly and annual records agree on field care, plants, freight and sales',
    () => {
      const start = {
        ...initial(),
        balance: 8000,
        deliveries: 3,
        served: ['bakery', 'stand', 'grocer'],
        contract: null,
      }
      const care = compilePlan(runtimes, careScript('fertilize', language), start, { language })
      const fertilized = timeline(start, care).at(-1).step.state
      assert.equal(todayNet(fertilized), -120)
      const loaded = ship(build(storeCrop(fertilized, 'wheat', 16), 'flour'), 'wheat', 8)
      const milling = processBatches(tomorrow(restore(loaded)), 'flour', 6)
      const ready = tomorrow(restore(milling))
      const paid = sell(ready, 'flour', 6)
      const receipt = paid.balance - ready.balance
      const { days, net } = cashStatement(paid)
      assert.equal(net, paid.balance - start.balance)
      assert.deepEqual(
        days.map((d) => [d.operations, d.purchases, d.sales, d.closing]),
        [
          [296, 1800, 0, loaded.balance - 96],
          [276, 0, 0, milling.balance - 96],
          [0, 0, receipt, paid.balance],
        ],
      )
      const code = language === 'python' ? 'print(farm.net_today)' : 'console.log(farm.netToday);'
      assert.equal(compilePlan(runtimes, code, paid, { language })[0].message, String(receipt))
      const next = restore(tomorrow(paid))
      assert.deepEqual(next.net, [-2096, -276, receipt - 96])
      assert.equal(todayNet(next), 0)
      assert.equal(start.cashFlow, undefined)
    },
  )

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

test('three-crop saves preserve actual payments and idle days without inventing earlier history', () => {
  const prior = {
    ...initial(),
    day: 18,
    contract: null,
    cashFlow: [
      { day: 15, sales: 0, orders: 800, purchases: 350, seed: 0 },
      { day: 17, sales: 300, orders: 0, purchases: 0, seed: 25 },
      { day: 18, sales: 0, orders: 0, purchases: 0, seed: 50 },
    ],
    stock: { wheat: 3, carrot: 0, corn: 0 },
  }
  for (const key of ['lots', 'spoiled', 'sold', 'net', 'warehouse', 'depots', 'plants'])
    delete prior[key]
  for (const field of prior.fields) {
    for (const key of ['lifter', 'picker', 'cutter']) delete field[key]
    for (const row of field.rows)
      for (const key of ['soil', 'fertility', 'previous', 'weeds']) delete row[key]
  }
  const upgraded = restore(prior)
  assert.deepEqual(upgraded.net, [450, 0, 275])
  assert.equal(todayNet(upgraded), -50)
  assert.equal(upgraded.balance, prior.balance)
  assert.equal(upgraded.stock.wheat, prior.stock.wheat)
  assert.deepEqual(
    upgraded.cashFlow,
    prior.cashFlow.map((d) => ({ ...d, operations: 0 })),
  )
  assert.deepEqual(restore(tomorrow(upgraded)).net, [450, 0, 275, -50])
  const invalid = structuredClone(upgraded)
  delete invalid.cashFlow[0].operations
  assert.throws(() => restore(invalid), /Invalid save/)
})

test('upkeep protects a full wheat planting and a broke farm can grow again', () => {
  const start = {
    ...initial(),
    served: ['bakery', 'stand', 'grocer'],
    deliveries: 3,
    contract: null,
  }
  const low = tomorrow({ ...start, balance: 160 })
  assert.equal(low.balance, 150)
  assert.equal(cashStatement(low).totals.operations, 10)
  assert.equal(tomorrow(low).balance, 150)
  const recovered = restore(tomorrow({ ...start, balance: 0 }))
  assert.equal(recovered.balance, 25)
  assert.equal(cashStatement(recovered).totals.aid, 25)
  assert.deepEqual(recovered.net, [25])
  const programs = [{ name: 'Restart', fields: [0], code: samplesFor('python')['Farm manager'] }]
  const steps = compilePlan(runtimes, 'farm.wait(2)', recovered, { programs })
  assert.ok(steps.every((s) => !s.error))
  assert.ok(steps.at(-1).state.harvests > 0)
})

test('old saves keep cash and stock, and sale discounts survive reload in both runtimes', () => {
  const legacy = storeCrop(initial(), 'wheat', 12)
  assert.deepEqual(restore(legacy), legacy)
  const farm = restore(tomorrow(sell(legacy, 'wheat', 6)))
  assert.equal(farm.stock.wheat, 6)
  assert.equal(farm.pressure.wheat, 30)
  assert.throws(() => restore({ ...farm, pressure: { wheat: 61 } }), /Invalid save/)
  const grown = {
    ...farm,
    served: ['bakery', 'stand', 'grocer'],
    deliveries: 3,
    contract: null,
  }
  for (const language of ['python', 'typescript']) {
    const steps = compilePlan(
      runtimes,
      'print(farm.discount(Crop.Wheat), farm.upkeep, farm.price(Crop.Wheat, 1), farm.margin(Crop.Wheat))',
      grown,
      { language },
    )
    assert.equal(
      steps[0].message,
      [
        30,
        96,
        Math.round(marketPrice('wheat', 3) * 0.82),
        6 * (Math.round(marketPrice('wheat', 2) * 0.7) - 25 - 16),
      ].join(' '),
    )
  }
})
