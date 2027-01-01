import { harvesterIds } from '../src/game/harvesters.ts'
import { campaign } from './campaign.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import {
  forecast,
  buyHarvester,
  initial,
  orderProgress,
  purchase,
  quote,
  seedReserve,
  sowingNeed,
  tomorrow,
} from '../src/game/farm.ts'
import { calendar, crops } from '../src/game/crops.ts'
import { coachReport, reportLimit } from '../src/game/coachReport.ts'
import { incomeStall } from '../src/game/incomeStall.ts'
import { newPlant, products } from '../src/game/industry.ts'
import {
  collect,
  depotCapacity,
  haul,
  haulCapacity,
  haulLimit,
  room,
  setRoute,
  siteName,
} from '../src/game/logistics.ts'
import {
  accept,
  canDeliver,
  cancel,
  capacity,
  demand,
  deliver,
  marketPrice,
  offers,
  saleValue,
  sell,
  storeCrop,
  stored,
} from '../src/game/market.ts'
import { build, ship } from '../src/game/production.ts'
import { compilePlan } from '../src/game/planner.ts'
import { newReport, recordCommit, reportTotals } from '../src/game/runReport.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { careScript, mission, plantingScript, samplesFor } from '../src/game/scripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const run = (farm, script, options) => compilePlan(runners, script, farm, options)
const fields = (n = 9) => ({
  ...initial(),
  ownedHarvesters: [...harvesterIds],
  balance: 180000,
  contract: null,
  served: offers.slice(0, n).map((o) => o.id),
  deliveries: n,
})
const buy = (farm, ...items) => items.reduce((state, item) => purchase(state, 0, item), farm)
const three = (n = 9) => buy(fields(n), 'field', 'field')
const fleet = () => buy(three(), 'silo', 'farm', 'warehouse', 'farm')

test('a farm purchase adds two independent fields and one depot, reserves seed and enforces expansion order', () => {
  assert.throws(() => purchase(fields(), 0, 'farm'), /three home fields/)
  assert.throws(() => purchase(three(5), 0, 'farm'), /6 different/)
  assert.throws(() => purchase(three(), 0, 'warehouse'), /silo/)
  const ready = three(6)
  const price = quote(ready, ready.fields[1], 'farm').price
  const exact = price + seedReserve(ready, 12)
  assert.throws(() => purchase({ ...ready, balance: exact - 1 }, 1, 'farm'), /for seed/)
  const added = purchase({ ...ready, balance: exact }, 1, 'farm')
  assert.equal(added.balance, seedReserve(added))
  assert.equal(added.fields.length, 5)
  assert.equal(added.depots.length, 1)
  assert.deepEqual(
    added.fields.map((f) => siteName(f.id)),
    ['Home farm', 'Home farm', 'Home farm', 'Riverbend', 'Riverbend'],
  )
  assert.notEqual(added.fields[3].rows, added.fields[4].rows)
  assert.throws(() => purchase(added, 0, 'farm'), /9 different/)
  const all = fleet()
  assert.equal(all.fields.length, 7)
  assert.equal(all.fields[6].name, 'Vale Field')
  assert.equal(capacity(all), 320)
  for (const item of ['field', 'farm', 'warehouse'])
    assert.throws(() => purchase(all, 0, item), /owned|installed/)
})

test('daily demand is shared across sales, independent of order stock, and resets at dawn', () => {
  const ready = storeCrop(fleet(), 'wheat', 60)
  const full = demand(ready, 'wheat')
  const price = marketPrice('wheat', ready.day)
  const count = full + 5
  const income = full * price + 5 * Math.round(price * 0.65)
  assert.equal(saleValue(ready, 'wheat', count), income)
  const one = sell(ready, 'wheat', count)
  const split = sell(sell(ready, 'wheat', full - 1), 'wheat', 6)
  assert.deepEqual(one, split)
  assert.equal(split.balance - ready.balance, income)
  assert.equal(demand(split, 'wheat'), 0)
  assert.equal(demand(split, 'corn'), demand(ready, 'corn'))
  assert.equal(
    run(split, 'print(farm.price(Crop.Wheat), farm.demand(Crop.Wheat))')[0].message,
    Math.round(price * 0.65) + ' 0',
  )
  const next = tomorrow(split)
  assert.ok(demand(next, 'wheat') > 0)
  assert.equal(run(next, 'print(farm.net_today)')[0].message, '0')
  assert.deepEqual(next.net, [next.balance - fields().balance])
  assert.equal(ready.sold.wheat, undefined)
  const plant = build(ready, 'flour')
  plant.plants.flour.stock = 15
  const goods = sell(plant, 'flour', 15)
  assert.equal(demand(goods, 'flour'), 0)
  assert.equal(goods.balance - plant.balance, saleValue(plant, 'flour', 15))
  assert.equal(goods.plants.flour.stock, 0)
})

test('remote harvests share depot capacity, only hauled stock can satisfy a buyer', () => {
  let farm = accept(fleet(), 'bakery')
  const samples = samplesFor('python')
  const opts = { fieldId: 3 }
  for (const code of [samples.Cultivate, samples['Plant wheat'], samples.Grow, samples.Harvest])
    farm = run(farm, code, opts).at(-1).state
  assert.equal(farm.depots[0].stock.wheat, 6)
  assert.equal(room(farm, 4), depotCapacity - 6)
  assert.equal(room(farm, 6), depotCapacity)
  assert.equal(farm.stock.wheat, 0)
  assert.equal(forecast(farm, 'wheat').shortage, 0)
  assert.equal(orderProgress(farm).count, 0)
  assert.equal(canDeliver(farm), false)
  assert.equal(mission(farm).action, 'farms')
  assert.equal(canDeliver(collect(farm, 0)), true)
  const full = storeCrop(farm, 'corn', depotCapacity - 6, 4)
  assert.throws(() => storeCrop(full, 'corn', 1, 3), /storage space/)
  assert.throws(() => haul(full, 0, 'corn', haulCapacity + 1), /Can haul/)
  const moved = haul(full, 0, 'corn', haulCapacity)
  assert.equal(haulLimit(moved, 0, 'wheat'), 0)
  assert.equal(haulLimit(tomorrow(moved), 0, 'wheat'), 6)
})

test('auto pickup expires old lots before hauling and keeps partial loads in expiry order', () => {
  let first = storeCrop(fleet(), 'wheat', 312)
  first = storeCrop(first, 'onion', 6, 3)
  first = storeCrop(first, 'lettuce', 5, 4)
  first = storeCrop(first, 'wheat', 10, 3)
  first = storeCrop(first, 'lettuce', 3, 6)
  const next = tomorrow(setRoute(first, 0, true))
  assert.equal(stored(next), 320)
  assert.deepEqual(next.lots, [
    { crop: 'lettuce', count: 5, expires: 3 },
    { crop: 'onion', count: 3, expires: 7 },
  ])
  assert.equal(next.depots[0].stock.onion, 3)
  assert.equal(next.depots[0].stock.wheat, 10)
  assert.equal(next.depots[0].hauled, 8)
  const day3 = tomorrow(setRoute(next, 1, true))
  assert.equal(day3.spoiled, 8)
  assert.equal(day3.depots[1].hauled, 0)
  assert.equal(day3.depots[0].hauled, 5)
  assert.deepEqual(day3.lots, [{ crop: 'onion', count: 6, expires: 7 }])
  assert.equal(day3.depots[0].stock.wheat, 8)
  assert.equal(stored(first), 312)
  const fresher = storeCrop(tomorrow(storeCrop(fleet(), 'tomato', 5, 4)), 'tomato', 2)
  const partial = haul(fresher, 0, 'tomato', 3)
  assert.equal(partial.lots[0].expires, 4)
  assert.equal(partial.lots[1].expires, 5)
  assert.equal(sell(partial, 'tomato', 3).lots[0].expires, 5)
})

test('both runtimes can route, haul, inspect demand and sign a ready order from either depot field', () => {
  const farm = storeCrop(fleet(), 'wheat', 8, 3)
  const python = `assert field.site == "Riverbend" and field.remote and farm.farm_count == 3
assert farm.haul_left == 36 and farm.haul_limit(Crop.Wheat) == 8
assert farm.local_stock(Crop.Wheat) == 8 and farm.local_left == 88
assert not farm.auto_haul
farm.set_route(True)
farm.haul(Crop.Wheat, 6)
assert farm.auto_haul and farm.ready_for(Buyer.Bakery) and farm.can_accept(Buyer.Bakery)
farm.accept(Buyer.Bakery)
assert not farm.can_accept(Buyer.Stand)
farm.deliver()
farm.collect()
print(farm.stock(Crop.Wheat), farm.margin(Crop.Wheat), farm.net_today)`
  const ts = `if (!field.remote || field.site !== "Riverbend" || farm.farmCount !== 3 ||
    farm.haulLeft !== 36 || farm.haulLimit(Crop.Wheat) !== 8 || farm.autoHaul ||
    farm.localStock(Crop.Wheat) !== 8 || farm.localLeft !== 88) throw Error("depot");
farm.setRoute(true);
farm.haul(Crop.Wheat, 6);
if (!farm.autoHaul || !farm.readyFor(Buyer.Bakery) || !farm.canAccept(Buyer.Bakery)) throw Error("offer");
farm.accept(Buyer.Bakery);
if (farm.canAccept(Buyer.Stand)) throw Error("taken");
farm.deliver();
farm.collect();
console.log(farm.stock(Crop.Wheat), farm.margin(Crop.Wheat), farm.netToday);`
  const py = run(farm, python, { fieldId: 4 })
  const js = run(farm, ts, { fieldId: 4, language: 'typescript' })
  assert.deepEqual(py.at(-1).state, js.at(-1).state)
  assert.equal(py.at(-1).message, js.at(-1).message)
  assert.equal(py.at(-1).state.depots[0].hauled, 8)
  assert.equal(py.at(-1).state.stock.wheat, 2)
  assert.throws(() => run(farm, 'farm.collect()'), /outlying farm/)
  assert.throws(() => run(farm, 'farm.set_route(1)', { fieldId: 3 }), /True or False/)
  assert.throws(
    () => run(farm, 'farm.setRoute("false")', { fieldId: 3, language: 'typescript' }),
    /true or false/,
  )
  assert.throws(() => run(farm, 'farm.ready_for("missing")'), /buyer/)
})

test('a failed truck routine rolls back its changes before the other tractor takes the order', () => {
  const farm = storeCrop(fleet(), 'wheat', 8, 3)
  const programs = [
    {
      name: 'Too much',
      fields: [3],
      code: 'farm.set_route(True)\nfarm.haul(Crop.Wheat, 5)\nfarm.haul(Crop.Wheat, 4)',
    },
    {
      name: 'Rescue',
      language: 'typescript',
      fields: [4],
      code: 'farm.collect(); farm.accept(Buyer.Bakery); farm.deliver()',
    },
  ]
  const steps = run(farm, 'farm.wait()', { programs })
  assert.equal(steps.filter((s) => s.error).length, 1)
  const end = steps.at(-1).state
  assert.equal(end.depots[0].auto, false)
  assert.equal(end.depots[0].hauled, 8)
  assert.equal(end.stock.wheat, 2)
  assert.equal(end.deliveries, farm.deliveries + 1)
  assert.deepEqual(timeline(farm, steps).at(-1).step.state, end)
})

test('large supply orders require farms, a warehouse and the right plants, with no double counting of ingredients', () => {
  const ready = three()
  assert.throws(() => accept(ready, 'port'), /Riverbend/)
  assert.throws(() => accept(buy(ready, 'farm'), 'port'), /warehouse/)
  assert.throws(() => accept(fleet(), 'port'), /flour mill/)
  const port = accept(build(fleet(), 'flour'), 'port')
  assert.equal(orderProgress(port).total, 232)
  assert.equal(sowingNeed(port, 'wheat'), 144)
  for (const language of ['python', 'typescript']) {
    const quantity = language === 'python' ? 'sowing_need' : 'sowingNeed'
    const step = run(port, 'print(farm.shortage(Crop.Wheat), farm.' + quantity + '(Crop.Wheat))', {
      language,
    })
    assert.equal(step[0].message, '120 144')
  }
  const stock = storeCrop(storeCrop(port, 'wheat', 126), 'wheat', 8, 3)
  assert.equal(sowingNeed(stock, 'wheat'), 10)
  const sent = ship(stock, 'wheat', 3)
  assert.equal(sowingNeed(sent, 'wheat'), 10)
  assert.equal(orderProgress(sent).count, 120)
  const base = ['oil', 'fabric', 'sugar'].reduce((farm, id) => build(farm, id), fleet())
  const network = accept(base, 'network')
  assert.equal(orderProgress(network).total, 320)
  for (const language of ['python', 'typescript']) {
    const report = run(network, samplesFor(language)['Check demand'], { language })
    assert.ok(report.some((s) => s.message.startsWith('barley 100 short')))
    assert.ok(report.some((s) => s.message.startsWith('sugar 12 short')))
  }
  const inDepot = storeCrop(network, 'canola', 8, 5)
  assert.equal(sowingNeed(inDepot, 'sunflower'), 24)
  assert.equal(sowingNeed(inDepot, 'canola'), 24)
  assert.equal(sowingNeed(inDepot, 'cotton'), 24)
  assert.equal(sowingNeed(inDepot, 'sugar_beet'), 24)
})

function morning(farm, language = 'python', code = campaign(language)) {
  const programs = [
    {
      name: 'Manager',
      fields: farm.fields.map((f) => f.id),
      language,
      code,
    },
  ]
  const steps = run(farm, 'farm.wait(1)', { programs, language })
  assert.deepEqual(
    steps.filter((s) => s.error).map((s) => s.message),
    [],
    'Day ' + (farm.day + 1),
  )
  const end = steps.at(-1).state
  assert.deepEqual(timeline(farm, steps).at(-1).step.state, end)
  return end
}

const starter = (farm, language = 'python') =>
  morning(farm, language, samplesFor(language)['Farm manager'])

test('all seven expanded tractors can work a busy morning without sharing one command limit', () => {
  let farm = { ...fleet(), balance: 350000 }
  for (const product of ['flour', 'oil', 'fabric', 'sugar']) farm = build(farm, product)
  for (const field of farm.fields) {
    for (const item of [
      'lifter',
      'picker',
      'wide',
      'irrigation',
      'turbo',
      'expand',
      'expand',
      'expand',
    ])
      farm = purchase(farm, field.id, item)
  }
  farm = accept(farm, 'network')
  for (let day = 0; day < 5; day++) farm = morning(farm)
  assert.ok(farm.harvests >= 84)
  assert.equal(farm.day, 6)
  const programs = [{ name: 'Runaway', fields: [6], code: 'for i in range(301):\n    print(i)' }]
  assert.throws(() => run(farm, 'farm.wait(1)', { programs }), /300 commands/)
})

test('the tutor sees the current order, depot and incomplete rows even with a full yard and long logs', () => {
  const farm = fleet()
  for (const product of products) farm.plants[product] = newPlant(product)
  const field = farm.fields.at(-1)
  field.rows = Array.from({ length: 12 }, () => ({
    ...field.rows[0],
    state: 'growing',
    crop: 'strawberry',
    previous: 'strawberry',
    moisture: 19,
    readyDay: 15,
    progress: { sections: [0, 1, 3, 4], care: 'fertilize' },
  }))
  for (const crop of crops) {
    farm.stock[crop] = 4
    farm.depots[1].stock[crop] = 3
  }
  farm.contract = { id: 'network', due: 28 }
  const logs = Array(3).fill({ text: '"'.repeat(300) })
  const text = coachReport(farm, field, 'Line 7: wrong tool', logs)
  assert.ok(text.length <= reportLimit)
  const report = JSON.parse(text)
  assert.equal(report.rows.length, 12)
  assert.equal(report.rows[0][3], 'dry')
  assert.equal(report.rows[0].at(-1), 'fertilize')
  assert.equal(report.order.needs.fabric, 12)
  assert.equal(report.depot.stock.wheat, 3)
  assert.equal(report.error, 'Line 7: wrong tool')
  field.sensor = true
  assert.equal(JSON.parse(coachReport(farm, field, '', [])).rows[0][3], 19)
})

test('the two Farm manager scripts agree on the first three buyers for 28 mornings', () => {
  let farm = buyHarvester(initial(), 'carrot')
  const harvests = new Set()
  for (let n = 0; n < 28; n++) {
    if (n === 12) farm = buyHarvester(farm, 'corn')
    const next = starter(farm)
    if (next.day === 14) assert.equal(next.served.length, 3)
    assert.deepEqual(starter(farm, 'typescript'), next)
    farm = next
    const crop = farm.fields[0].rows[0].crop
    if (crop) harvests.add(crop)
  }
  assert.equal(calendar(farm.day).year, 2)
  assert.equal(farm.missed, 0)
  assert.equal(farm.deliveries, 3)
  assert.ok(farm.balance > initial().balance)
  assert.deepEqual([...harvests].sort(), ['carrot', 'corn', 'wheat'])
  assert.equal(farm.net.length, 28)
  assert.equal(
    farm.net.reduce((a, b) => a + b, 0),
    farm.balance - initial().balance - Number(run(farm, 'print(farm.net_today)')[0].message),
  )
})

test('Farm manager keeps earning after three buyers and grows an accepted order first', () => {
  let farm = buyHarvester(initial(), 'carrot')
  while (farm.day < 29) {
    if (farm.day === 13) farm = buyHarvester(farm, 'corn')
    farm = starter(farm)
  }
  const cash = farm.balance
  while (farm.day < 57) {
    farm = starter(farm)
    assert.equal(incomeStall(farm), undefined, 'Day ' + farm.day)
  }
  assert.ok(farm.balance > cash + 2800, '$' + farm.balance)
  // Players take other orders themselves, even before the grocer's carrots.
  for (const language of ['python', 'typescript']) {
    for (const start of [farm, { ...fields(2), balance: 2000 }]) {
      let order = accept(start, 'bistro')
      while (order.contract) order = starter(order, language)
      assert.ok(order.served.includes('bistro'))
      assert.equal(order.missed, 0)
    }
  }
})

test('stalled income needs six weak days and a depressed price, and ignores gear', () => {
  const week = (sales, purchases = 0) => ({
    ...fields(3),
    day: 29,
    pressure: { wheat: 60 },
    cashFlow: [23, 24, 25, 26, 27, 28].map((day) => ({
      day,
      orders: 0,
      sales,
      seed: 150,
      purchases,
      operations: 96,
      aid: 0,
    })),
  })
  const stalled = week(240)
  assert.deepEqual(incomeStall(stalled), { item: 'wheat', cut: 60, net: -36 })
  assert.equal(incomeStall(week(400, 900)), undefined)
  assert.equal(incomeStall({ ...stalled, pressure: {} }), undefined)
  assert.equal(incomeStall({ ...stalled, served: stalled.served.slice(1) }), undefined)
  assert.equal(incomeStall({ ...stalled, cashFlow: stalled.cashFlow.slice(1) }), undefined)
})

test('a custom schedule funds three farms and serves all 19 buyers from scratch', () => {
  let farm = buyHarvester(initial(), 'carrot')
  function days(count) {
    for (let i = 0; i < count; i++) farm = morning(farm)
  }
  function earn(cash) {
    for (let i = 0; farm.balance < cash && i < 60; i++) days(1)
    assert.ok(farm.balance >= cash)
  }
  function order(id) {
    farm = accept(farm, id)
    const due = farm.contract.due
    const before = farm.deliveries
    while (farm.deliveries === before && farm.day < due) days(1)
    if (id === 'supermarket' && farm.served.includes(id)) farm = cancel(farm)
    assert.ok(farm.served.includes(id), 'Day ' + farm.day + ' · ' + id)
    assert.equal(farm.contract, null)
  }
  function equip(...items) {
    for (const f of farm.fields)
      for (const item of items) if (!f[item]) farm = purchase(farm, f.id, item)
  }
  days(12)
  farm = buyHarvester(farm, 'corn')
  days(16)
  earn(4200)
  farm = buy(farm, 'silo', 'field')
  order('grain')
  order('bistro')
  earn(8500)
  farm = build(buy(farm, 'field'), 'flour')
  order('baker')
  earn(18000)
  equip('wide', 'irrigation')
  order('distributor')
  earn(39000)
  farm = buy(farm, 'farm', 'warehouse')
  order('port')
  earn(30000)
  equip('wide', 'irrigation', 'greenhouse', 'lifter')
  for (const id of ['sieve', 'pea']) farm = buyHarvester(farm, id)
  order('kitchen')
  earn(25000)
  farm = buy(farm, 'farm')
  earn(49000)
  equip('wide', 'irrigation', 'greenhouse', 'picker', 'lifter')
  for (const p of ['fabric', 'oil', 'sugar']) farm = build(farm, p)
  for (const id of ['beet', 'cotton', 'sunflower']) {
    earn(8000)
    farm = buyHarvester(farm, id)
  }
  order('network')
  for (const id of harvesterIds) {
    if (farm.ownedHarvesters.includes(id)) continue
    earn(8000)
    farm = buyHarvester(farm, id)
  }
  for (const id of [
    'cooperative',
    'maltster',
    'paddy',
    'pantry',
    'tailor',
    'salad',
    'supermarket',
    'orchard',
    'hotel',
  ]) {
    if (id === 'supermarket') {
      // Pre-plant before the supermarket's short delivery window.
      const corn = campaign('python', true)
      for (let i = 0; i < 3; i++) farm = morning(farm, 'python', corn)
    }
    if (id === 'hotel') farm = build(farm, 'wine')
    if (!farm.served.includes(id)) order(id)
  }
  assert.equal(farm.served.length, 19)
  assert.ok(farm.day <= 225, 'Day ' + farm.day)
  assert.equal(farm.fields.length, 7)
  assert.equal(farm.net.length, 28)
  assert.equal(farm.missed, 0)
  assert.ok(farm.depots.every((d) => d.auto))
  assert.ok(farm.fields.every((f) => f.distance > 0))
})

test('automatic routes compete for the last warehouse slot by expiry across sites', () => {
  let farm = storeCrop(fleet(), 'wheat', 319)
  farm = storeCrop(farm, 'onion', 2, 3)
  farm = storeCrop(farm, 'wheat', 5, 3)
  farm = storeCrop(farm, 'strawberry', 1, 5)
  const next = tomorrow(setRoute(setRoute(farm, 0, true), 1, true))
  assert.equal(next.stock.strawberry, 1)
  assert.equal(next.depots[1].hauled, 1)
  assert.equal(next.depots[0].hauled, 0)
  assert.equal(stored(next), 320)
})

test('batches cannot mix two odd lots of alternative ingredients', () => {
  const pantry = accept(build(build(fields(), 'oil'), 'sugar'), 'pantry')
  const stock = storeCrop(storeCrop(pantry, 'sunflower', 15), 'canola', 1)
  for (const farm of [stock, ship(stock, 'sunflower', 7)]) {
    for (const raw of ['canola', 'sunflower']) {
      assert.equal(sowingNeed(farm, raw), 1)
      assert.equal(sowingNeed(storeCrop(farm, raw, 1), 'canola'), 0)
    }
  }
  const odd = storeCrop(pantry, 'sunflower', 15)
  assert.equal(sowingNeed(odd, 'sunflower'), 1)
  assert.equal(sowingNeed(odd, 'canola'), 2)
})

for (const language of ['python', 'typescript']) {
  test(language + ' manager finds a new buyer after the bakery and village grocer', () => {
    const bakery = deliver(storeCrop(initial(), 'wheat', 6))
    let farm = deliver(storeCrop(accept(bakery, 'grocer'), 'carrot', 10))
    for (let n = 0; n < 14 && farm.served.length < 3; n++) farm = starter(farm, language)
    assert.deepEqual(farm.served, ['bakery', 'grocer', 'stand'])
    assert.equal(farm.missed, 0)
  })
  test(
    language + ' manager can fund the third buyer after buying a drill or a second field',
    () => {
      const start = fields(2)
      for (let farm of [
        buy({ ...start, balance: 2250 }, 'drill'),
        buy({ ...start, balance: 2700 }, 'field'),
        storeCrop({ ...start, balance: 0 }, 'carrot', 3),
      ]) {
        const cash = farm.balance
        for (let n = 0; n < 20; n++) farm = starter(farm, language)
        assert.ok(farm.served.includes('grocer'))
        assert.ok(farm.balance > cash)
        assert.equal(farm.missed, 0)
      }
    },
  )
  test(language + ' scripts see seed budgets, perishable reserves and unique buyer history', () => {
    const rows = language === 'python' ? 'affordable_rows' : 'affordableRows'
    const budget = (cash) =>
      run(
        { ...fields(4), balance: cash },
        'print(farm.' + rows + '(Crop.Wheat))\nprint(farm.' + rows + '(Crop.Tomato))',
        { language },
      ).map((s) => s.message)
    assert.deepEqual(budget(99), ['3', '0'])
    assert.deepEqual(budget(100), ['4', '1'])
    const farm = storeCrop(initial(), 'wheat', 6)
    const supplied = 'print(farm.supplied(Buyer.Bakery))'
    const steps = run(farm, supplied + '\nfarm.deliver()\n' + supplied, { language })
    assert.deepEqual(
      steps.filter((s) => s.kind === 'print').map((s) => s.message.toLowerCase()),
      ['false', 'true'],
    )
  })
  test(language + ' clearing a vineyard leaves enough cash to plant wheat', () => {
    const start = { ...fields(5), balance: 1060 }
    const sow = plantingScript('grape', false, language)
    const planted = run(start, sow, { language }).at(-1).state
    assert.ok(planted.fields[0].rows.some((row) => row.crop === 'grape'))
    const cleared = run(planted, 'farm.wait(1)\n' + careScript('clear', language), { language }).at(
      -1,
    ).state
    assert.ok(cleared.fields[0].rows.every((row) => !row.crop))
    assert.ok(cleared.balance >= 25)
    const wheat = run(cleared, 'farm.wait(1)\n' + plantingScript('wheat', false, language), {
      language,
    }).at(-1).state
    assert.ok(wheat.fields[0].rows.some((row) => row.crop === 'wheat'))
  })
  test(
    language + ' kitchen hints use each field’s equipment instead of switching in a loop',
    () => {
      const home = buy(fields(3), 'field', 'greenhouse')
      const farm = accept({ ...purchase(home, 1, 'lifter'), day: 30 }, 'kitchen')
      for (const field of farm.fields) for (const row of field.rows) row.state = 'tilled'
      for (const [fieldId, crop] of [
        [0, 'pea'],
        [1, 'potato'],
      ]) {
        const job = mission(farm, fieldId, language)
        assert.equal(job.target, undefined)
        assert.equal(job.action, undefined)
        const planted = run(farm, job.code, { fieldId, language }).at(-1).state
        assert.ok(planted.fields[fieldId].rows.some((row) => row.crop === crop))
      }
      const noPeas = { ...farm, stock: { ...farm.stock, pea: 8 } }
      assert.equal(mission(noPeas, 0, language).target, 1)
    },
  )
  test(language + ' campaign sells expiring surplus after full-price demand runs out', () => {
    const home = storeCrop(buy(fields(4), 'silo'), 'lettuce', 30)
    Object.assign(home.fields[0].rows[0], {
      state: 'growing',
      crop: 'lettuce',
      readyDay: 2,
      moisture: 60,
    })
    const next = morning(home, language)
    assert.equal(demand(next, 'lettuce'), 0)
    assert.equal(next.sold.lettuce, 30)
    assert.ok(next.stock.lettuce > 0)
    assert.deepEqual(next.lots, [{ crop: 'lettuce', count: next.stock.lettuce, expires: 4 }])
    assert.equal(morning(next, language).spoiled, 0)

    const reserved = morning(accept(home, 'salad'), language)
    assert.equal(reserved.stock.lettuce, 6)
    assert.equal(reserved.sold.lettuce, 24 + next.stock.lettuce)
  })
  test(language + ' a paused fertilizer pass does not use a slot in a mixed seed plan', () => {
    const farm = storeCrop(accept(fields(2), 'bistro'), 'carrot', 3)
    farm.balance = 40
    for (const row of farm.fields[0].rows) row.state = 'tilled'
    // Another tractor bought seed, so the first row cannot finish fertilizing yet.
    const partial = { sections: [0], care: 'fertilize' }
    farm.fields[0].rows[0].progress = partial
    const job = mission(farm, 0, language)
    assert.match(job.title, /carrots & wheat/)
    const after = run(farm, job.code, { language }).at(-1).state
    assert.deepEqual(after.fields[0].rows[0].progress, partial)
    assert.equal(after.fields[0].rows[1].crop, 'carrot')
  })

  test(
    language + ' plant surplus and prices track the contract and today’s remaining demand',
    () => {
      const farm = accept(build(fields(3), 'flour'), 'baker')
      const quota = demand(farm, 'flour')
      farm.plants.flour.stock = quota + 6
      const steps = run(
        farm,
        [
          'print(farm.surplus(Product.Flour))',
          'farm.sell(Product.Flour, farm.surplus(Product.Flour))',
          'print(farm.surplus(Product.Flour))',
          'print(farm.price(Product.Flour))',
          'print(farm.price(Product.Flour, 0))',
          'print(farm.price(Product.Flour, 1))',
        ].join('\n'),
        { language },
      )
      const full = marketPrice('flour', farm.day)
      const discounted = Math.round(full * 0.65)
      assert.deepEqual(
        steps.filter((s) => s.kind === 'print').map((s) => Number(s.message)),
        [quota, 0, discounted, discounted, Math.round(marketPrice('flour', farm.day + 1) * 0.6)],
      )
      const sold = steps.at(-1).state
      assert.equal(sold.balance, farm.balance + quota * full)
      assert.ok(canDeliver(sold))
    },
  )

  test(language + ' campaign postpones an excess harvest until the next depot pickup', () => {
    const contract = accept(build(fleet(), 'flour'), 'port')
    const farm = setRoute(storeCrop(contract, 'soybean', depotCapacity, 3), 0, true)
    for (const field of farm.fields.slice(3, 5)) {
      field.greenhouse = true
      for (const row of field.rows)
        Object.assign(row, { state: 'ripe', crop: 'soybean', soil: 'loam', readyDay: 1 })
    }
    const first = morning(farm, language)
    assert.equal(first.depots[0].hauled, haulCapacity)
    assert.equal(stored(first.depots[0]), depotCapacity)
    assert.ok(first.fields[4].rows.every((r) => r.state === 'ripe'))
    const second = morning(first, language)
    assert.ok(second.fields[4].rows.every((r) => r.previous === 'soybean'))
  })
  test(language + ' campaign releases surplus after shipments already cover the order', () => {
    const farm = storeCrop(accept(build(fields(), 'flour'), 'baker'), 'wheat', 24)
    const next = morning(farm, language)
    assert.equal(next.plants.flour.incoming, 8)
    assert.equal(next.stock.wheat, 0)
    assert.equal(next.sold.wheat, 8)
  })
  test(language + ' campaign frees storage and retries the ripe rows in the same morning', () => {
    const farm = storeCrop({ ...initial(), contract: null }, 'wheat', 24)
    farm.fields[0].rows = farm.fields[0].rows.map((r) => ({
      ...r,
      state: 'ripe',
      crop: 'wheat',
      readyDay: 1,
    }))
    const next = morning(farm, language)
    assert.equal(next.harvests, 6)
    assert.equal(next.stock.wheat, 6)
  })
  for (const limit of ['cash', 'storage']) {
    test(
      language + ' animated replay respects the planned order of partial work at low ' + limit,
      () => {
        const feed = limit === 'cash'
        const farm = buy(fields(), 'field')
        const [north, east] = farm.fields
        farm.balance = 55
        const ripe = { ...north.rows[0], state: 'ripe', crop: 'wheat', readyDay: 1 }
        if (feed) {
          east.tool = 'seeder'
          east.rows[0].state = 'tilled'
        } else {
          farm.stock.wheat = 23
          north.rows[0] = ripe
          east.tool = 'harvester'
          east.rows[0] = { ...ripe, progress: { sections: [1, 2, 3, 4] } }
        }
        const drive = language === 'python' ? 'tractor.drive_to_field()' : 'tractor.driveToField()'
        const pass = drive + '\ntractor.move(Direction.Right)\ntractor.work(tractor.row)'
        const programs = [
          {
            name: 'North',
            fields: [0],
            language,
            code:
              'tractor.attach(Attachment.' +
              (feed ? 'Sprayer' : 'Harvester') +
              ')\n' +
              (feed ? pass.replace('.work(', '.fertilize(') : pass),
          },
          { name: 'East', fields: [1], language, code: pass },
        ]
        const steps = run(farm, 'farm.wait(1)', { programs, language })
        assert.ok(steps.every((s) => !s.error))
        const planned = steps.at(-1).state
        assert.equal(feed ? planned.balance : stored(planned), feed ? 30 : 24)
        assert.deepEqual(planned.fields[0].rows[0].progress.sections, [0])
        assert.deepEqual(timeline(farm, steps).at(-1).step.state, planned)
      },
    )
  }
}

test('Brook harvests and Marsh shuttles overflow after the shared pickup', () => {
  const farm = storeCrop(fleet(), 'wheat', 36, 3)
  for (const row of farm.fields[3].rows)
    Object.assign(row, { state: 'ripe', crop: 'wheat', readyDay: 1 })
  for (const language of ['python', 'typescript']) {
    const harvest = { name: 'Brook', fields: [3], language, code: samplesFor(language).Harvest }
    const other = language === 'python' ? 'typescript' : 'python'
    const partner = {
      name: 'Marsh',
      fields: [4],
      language: other,
      code: samplesFor(other)['Shuttle wheat'],
    }
    const alone = run(farm, 'farm.wait(1)', {
      programs: [harvest, { ...partner, code: 'farm.collect()' }],
    }).at(-1).state
    const steps = run(farm, 'farm.wait(1)', { programs: [partner, harvest] })
    const clips = timeline(farm, steps)
    const trip = clips.at(-1)
    assert.equal(trip.step.kind, 'shuttle')
    assert.equal(trip.start, clips.at(-2).end)
    assert.deepEqual(trip.step.state, steps.at(-1).state)
    const after = trip.step.state
    assert.equal(stored(alone), 36)
    assert.equal(stored(after), 42)
    assert.equal(after.depots[0].hauled, 36)
    assert.equal(after.fields[4].minutes, 120)
    assert.equal(after.fields[4].last, -1)
    assert.deepEqual(after.fields[3], alone.fields[3])
    const report = newReport()
    clips.forEach(({ step }, i) => recordCommit(report, clips[i - 1]?.step.state ?? farm, step))
    assert.equal(reportTotals(report.days).crates, 6)
    assert.equal(
      report.days[0].tractors.find((t) => t.fieldId === 4).events.at(-1),
      trip.step.message,
    )
  }
})

test('shuttle conflicts and routine failures roll back only the failing tractor', () => {
  const farm = storeCrop(fleet(), 'wheat', 6, 3)
  const code = 'tractor.shuttle(Crop.Wheat, 6)'
  const first = { name: 'Brook', fields: [3], code }
  const second = { name: 'Marsh', fields: [4], code }
  const conflict = run(farm, 'farm.wait(1)', { programs: [second, first] })
  assert.match(conflict.at(-1).message, /Can shuttle 0 wheat/)
  assert.equal(conflict.at(-1).state.stock.wheat, 6)
  assert.equal(conflict.at(-1).state.fields[4].minutes, 0)
  const failed = {
    ...first,
    code: code + '\nmemory.set("sent", farm.day)\nraise ValueError("oops")',
  }
  const retry = run(farm, 'farm.wait(1)', { programs: [failed, second] })
  assert.match(retry[1].message, /oops/)
  const after = retry.at(-1).state
  assert.equal(after.memory?.sent, undefined)
  assert.equal(after.fields[3].minutes, 0)
  assert.equal(after.fields[4].minutes, 120)
  assert.equal(after.stock.wheat, 6)
})

test('manual shuttles respect the garage, shift, trailer, expiry and home slots', () => {
  const farm = storeCrop(fleet(), 'lettuce', 8, 3)
  const code = 'tractor.shuttle(Crop.Lettuce, 6)'
  const opts = { fieldId: 4 }
  assert.throws(() => run(farm, code), /outlying/)
  assert.throws(() => run(farm, 'tractor.drive_to_field()\n' + code, opts), /park/)
  assert.throws(() => run(farm, code.replace('6', '7'), opts), /carrier/)
  assert.throws(() => run(storeCrop(farm, 'corn', 315), code, opts), /Can shuttle 5/)
  const after = run(farm, code, opts)[0].state
  assert.deepEqual(after.lots, [{ ...farm.depots[0].lots[0], count: 6 }])
  assert.equal(after.depots[0].hauled, 0)
  farm.fields[4].minutes = 601
  assert.throws(() => run(farm, code, opts), /Shift ends/)
})
