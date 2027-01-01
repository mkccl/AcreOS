import test from 'node:test'
import assert from 'node:assert/strict'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { buyHarvester, initial, orderProgress, purchase, tomorrow } from '../src/game/farm.ts'
import { productInfo, products, space, truckLeft } from '../src/game/industry.ts'
import {
  accept,
  canDeliver,
  deliver,
  inventory,
  marketPrice,
  sell,
  storeCrop,
} from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { build, processBatches, ship, shipLimit } from '../src/game/production.ts'
import { productionScript } from '../src/game/productionScript.ts'
import { pythonRunner } from '../src/game/python.ts'
import { daily, mission } from '../src/game/scripts.ts'
import { member } from '../src/game/pythonValues.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const run = (farm, script, language, programs) =>
  compilePlan(runners, script, farm, { language, programs })
const advanced = () => ({
  ...initial(),
  contract: null,
  served: ['bakery', 'stand', 'grocer', 'bistro', 'grain'],
  deliveries: 5,
  balance: 50000,
  silo: true,
})

test('all seven raw inputs make the correct goods after shipping and processing in both languages', () => {
  for (const product of products) {
    const recipe = productInfo[product]
    for (const crop of recipe.crops) {
      const farm = storeCrop(advanced(), crop, 5)
      const id = 'Product.' + member(product)
      const code = [
        'farm.build(' + id + ')',
        'farm.ship(Crop.' + member(crop) + ', 2)',
        'farm.wait()',
        'farm.process(' + id + ', 2)',
        'farm.wait(' + recipe.days + ')',
        'farm.sell(' + id + ', 1)',
        'print(farm.stock(' + id + '), farm.space(' + id + '))',
      ].join('\n')
      const steps = run(farm, code, 'python')
      assert.deepEqual(
        run(farm, code, 'typescript').map((s) => s.state),
        steps.map((s) => s.state),
      )
      const [built, shipped, arrived, started] = steps.map((s) => s.state)
      assert.equal(built.balance, farm.balance - recipe.build)
      assert.equal(shipped.stock[crop], 1)
      assert.equal(shipped.plants[product].incoming, 2)
      assert.equal(shipped.plants[product].inputs, 0)
      assert.equal(truckLeft(shipped.plants), 6)
      assert.equal(truckLeft(arrived.plants), 8)
      assert.equal(arrived.plants[product].inputs, 2)
      assert.equal(started.plants[product].inputs, 0)
      assert.equal(inventory(steps.at(-4).state, product), 0)
      const finished = steps.at(-3).state
      assert.equal(inventory(finished, product), 2)
      assert.equal(finished.day, 2 + recipe.days)
      assert.equal(finished.balance, built.balance - 20 - 2 * recipe.fee - 96 * (1 + recipe.days))
      assert.equal(steps.at(-1).message, '1 23')
      assert.equal(
        steps.at(-1).state.balance,
        finished.balance + marketPrice(product, finished.day),
      )
      assert.equal(farm.stock[crop], 5)
    }
  }
})

test('truck, daily starts, capacity and seed reserve are enforced without taking partial payment', () => {
  assert.throws(() => build(initial(), 'flour'), /Supply 3/)
  assert.throws(() => build({ ...advanced(), balance: 1900 }, 'flour'), /seed/)
  let f = build(build(storeCrop(storeCrop(advanced(), 'wheat', 60), 'canola', 10), 'flour'), 'oil')
  assert.throws(() => build(f, 'oil'), /Already/)
  assert.throws(() => ship(f, 'wheat', -1), /positive/)
  assert.throws(() => ship(f, 'wheat', 1.5), /positive/)
  assert.throws(() => ship(f, 'lettuce', 1), /No processing/)
  assert.throws(() => ship({ ...f, balance: 34 }, 'canola', 1), /seed/)
  assert.equal(shipLimit(f, 'wheat'), 8)
  for (let i = 0; i < 3; i++) {
    f = ship(f, 'wheat', 8)
    assert.throws(() => ship(f, 'canola', 1), /truck/)
    if (i === 0) assert.throws(() => processBatches(f, 'flour', 1), /arrive/)
    f = tomorrow(f)
  }
  assert.equal(space(f.plants.flour), 0)
  assert.throws(() => ship(f, 'wheat', 1), /full/)
  assert.throws(() => processBatches({ ...f, balance: 54 }, 'flour', 1), /seed/)
  f = processBatches(f, 'flour', 6)
  assert.throws(() => processBatches(f, 'flour', 1), /up to 6/)
  assert.throws(() => sell(f, 'flour', 1), /Not enough/)
  assert.equal(f.stock.wheat, 12)
  f = tomorrow(f)
  assert.equal(space(f.plants.flour), 0)
  assert.equal(shipLimit(sell(f, 'flour', 2), 'wheat'), 2)
})

test('plant scripts only sell surplus and mixed orders settle once from plant stock', () => {
  let farm = build(advanced(), 'flour')
  assert.throws(() => accept(farm, 'hotel'), /winery/)
  farm = accept(build(farm, 'wine'), 'hotel')
  farm = storeCrop(storeCrop(farm, 'wheat', 10), 'grape', 14)
  const programs = [
    { name: 'Mill', fields: [0], code: productionScript('flour', 'wheat', 'python') },
    {
      name: 'Winery',
      fields: [1],
      language: 'typescript',
      code: productionScript('wine', 'grape', 'typescript'),
    },
  ]
  farm = purchase(farm, 0, 'field')
  for (let day = 1; day <= 5; day++) {
    const steps = run(farm, 'farm.wait()', 'python', programs)
    assert.ok(!steps.some((s) => s.error))
    const after = steps.at(-1).state
    assert.deepEqual(timeline(farm, steps).at(-1).step.state, after)
    farm = after
  }
  assert.equal(orderProgress(farm).count, 7)
  assert.equal(orderProgress(farm).total, 10)
  assert.equal(canDeliver(farm), false)
  assert.throws(() => deliver(farm), /3 more Wine/)
  assert.equal(farm.plants.flour.stock, 4)
  const last = run(farm, 'farm.wait()', 'typescript', programs)
  assert.equal(last.filter((s) => s.kind === 'deliver').length, 1)
  assert.equal(last.at(-1).state.deliveries, 6)
  assert.equal(last.at(-1).state.plants.wine.stock, 0)
  assert.equal(last.at(-1).state.plants.flour.stock, 0)
})

test('a failed scheduled shipment rolls back that tractor and releases truck space for the next one', () => {
  const farm = purchase(build(storeCrop(advanced(), 'wheat', 20), 'flour'), 0, 'field')
  const programs = [
    { name: 'Overbook', fields: [0], code: 'farm.ship(Crop.Wheat, 8)\nfarm.ship(Crop.Wheat, 1)' },
    {
      name: 'Backup',
      fields: [1],
      language: 'typescript',
      code: 'farm.ship(Crop.Wheat, farm.shipLimit(Crop.Wheat))',
    },
  ]
  const steps = run(farm, 'farm.wait()', 'python', programs)
  assert.ok(steps.find((s) => s.error && s.program === 'Overbook'))
  const end = steps.at(-1).state
  assert.equal(end.stock.wheat, 4)
  assert.equal(end.plants.flour.incoming, 8)
  assert.equal(end.balance, farm.balance - 80 - 192)
  assert.deepEqual(timeline(farm, steps).at(-1).step.state, end)
})

test('a new farm earns its mill and supplies flour using only in-game plans and examples', () => {
  let farm = initial()
  for (const id of ['bakery', 'grocer', 'bistro']) {
    if (id === 'grocer') farm = buyHarvester(farm, 'carrot')
    if (!farm.contract) farm = accept(farm, id)
    for (let turn = 0; turn < 18 && !canDeliver(farm); turn++) {
      farm = run(farm, mission(farm).code, 'python').at(-1).state
    }
    farm = deliver(farm)
  }
  const mill = productionScript('flour', 'wheat', 'python')
  farm = run(farm, mill, 'python').at(-1).state
  assert.ok(farm.plants.flour)
  farm = accept(farm, 'baker')
  const programs = [{ name: 'Farm to flour', fields: [0], code: daily + '\n' + mill }]
  const deadline = farm.contract.due
  while (farm.contract && farm.day < deadline) {
    const steps = run(farm, 'farm.wait()', 'python', programs)
    assert.ok(!steps.some((s) => s.error))
    farm = steps.at(-1).state
  }
  assert.ok(farm.served.includes('baker'))
  assert.ok(farm.balance > 2000)
  assert.equal(farm.missed, 0)
})
