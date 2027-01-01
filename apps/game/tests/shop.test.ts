import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  initial,
  buyHarvester,
  harvesterQuote,
  plan,
  tractorOrder,
  equipTractor,
  purchase,
  passMinutes,
  hasWide,
} from '../src/game/farm.ts'
import { plantingBlock } from '../src/game/growing.ts'
import { mission } from '../src/game/scripts.ts'
import { parseFarm } from '../src/lib/saves.ts'

test('the workshop quotes the exact installed configuration and only charges new parts', () => {
  const farm = { ...initial(), balance: 18000 }
  const order = tractorOrder(farm, farm.fields[0], 'heavy', true, true)
  assert.equal(order.total, 14000)
  assert.equal(order.reason, '')
  assert.equal(passMinutes(order.preview), 16)
  assert.equal(hasWide(order.preview), true)
  const next = order.change(farm)
  assert.deepEqual(next, purchase(purchase(equipTractor(farm, 0, 'heavy'), 0, 'turbo'), 0, 'wide'))
  assert.equal(tractorOrder(next, next.fields[0], 'heavy', true, true).total, 0)
  const compact = tractorOrder(next, next.fields[0], 'compact', false, true)
  assert.equal(compact.total, 2500)
  assert.equal(hasWide(compact.preview), false)
  assert.equal(compact.change(next).fields[0].wide, true)
})
test('bundles respect the combined seed reserve and never persist a partial purchase', () => {
  const farm = initial()
  const order = tractorOrder(farm, farm.fields[0], 'a84', true, true)
  assert.match(order.reason, /Need \$900 more/)
  assert.throws(() => order.change(farm), /Need \$900 more/)
  assert.deepEqual(farm, initial())
})

test('Script workspace unlocks with East Field, reserves seed and is paid for once across fields', () => {
  const farm = { ...initial(), balance: 5000 }
  assert.throws(() => purchase(farm, 0, 'workspace'), /buyers/)
  const east = purchase({ ...farm, deliveries: 2, served: ['bakery', 'stand'] }, 0, 'field')
  assert.throws(() => purchase({ ...east, balance: 600 }, 0, 'workspace'), /for seed/)
  const next = purchase(east, 1, 'workspace')
  assert.equal(next.workspace, true)
  assert.equal(next.balance, east.balance - 600)
  assert.equal(next.fields, east.fields)
  assert.throws(() => purchase(next, 0, 'workspace'), /Already installed/)
})

test('buy a harvester once across fields, preserve seed money and record the cost', () => {
  const start = initial()
  assert.deepEqual(start.ownedHarvesters, ['grain'])
  assert.throws(() => buyHarvester(start, 'grain'), /Already owned/)
  const east = purchase(
    { ...start, balance: 5000, deliveries: 2, served: ['bakery', 'stand'] },
    0,
    'field',
  )
  const price = harvesterQuote(east, 'carrot').price
  assert.ok(price > 0)
  assert.throws(() => buyHarvester({ ...east, balance: price + 299 }, 'carrot'), /Need \$1 more/)
  const bought = buyHarvester({ ...east, balance: price + 300 }, 'carrot')
  assert.equal(bought.balance, 300)
  assert.equal(bought.cashFlow?.at(-1)?.purchases, 2400 + price)
  assert.equal(harvesterQuote(bought, 'carrot').owned, true)
  assert.throws(() => buyHarvester(bought, 'carrot'), /Already owned/)
  for (const field of east.fields) {
    assert.match(plantingBlock(east, field, 'carrot'), /carrot top-lifter/)
    assert.equal(plantingBlock(bought, field, 'carrot'), '')
  }
  assert.deepEqual(east.ownedHarvesters, ['grain'])
})

test('the shop is required before sowing and on both sides of a wide harvest', () => {
  const farm = initial()
  farm.served = ['bakery']
  farm.deliveries = 1
  farm.contract = { id: 'grocer', due: 5 }
  const field = farm.fields[0]
  field.tool = 'seeder'
  field.last = 0
  field.wide = true
  field.pendingSection = 0
  for (const row of field.rows) row.state = 'tilled'
  assert.equal(mission(farm).machine, 'carrot')
  assert.throws(() => plan(farm, 'work', '0', 1, 0, 'carrot'), /Shop → Harvesters/)
  assert.equal(farm.balance, 1250)
  field.tool = 'harvester'
  for (const i of [0, 1])
    Object.assign(field.rows[i], { state: 'ripe', crop: i ? 'carrot' : 'wheat', readyDay: 1 })
  assert.throws(() => plan(farm, 'work', '0', 1, 0, 'wheat', true), /carrot top-lifter/)
  assert.ok(field.rows.every((row) => !row.progress))
  const result = plan(buyHarvester(farm, 'carrot'), 'work', '0', 1, 0, 'wheat', true)
  assert.deepEqual(result.worked, [0, 1])
})

test('legacy saves keep standing and paid crops, while current saves require valid ownership', () => {
  const farm = initial()
  farm.served = ['bakery', 'stand']
  farm.deliveries = 2
  farm.contract = null
  const rows = farm.fields[0].rows
  Object.assign(rows[0], { state: 'growing', crop: 'carrot', readyDay: 3 })
  Object.assign(rows[1], { state: 'tilled', progress: { sections: [0], seed: 'corn' } })
  const reload = (ownedHarvesters: unknown) =>
    parseFarm(
      JSON.stringify({
        name: 'Orchard',
        createdAt: 1,
        lastPlayedAt: 1,
        progress: { farm: { ...farm, ownedHarvesters }, code: '', speed: 5, follow: true },
      }),
    ).progress!.farm
  const migrated = reload(undefined)
  assert.deepEqual(migrated.ownedHarvesters, ['grain', 'carrot', 'corn'])
  assert.deepEqual(reload(migrated.ownedHarvesters), migrated)
  for (const bad of [
    null,
    [],
    ['grain'],
    ['grain', 'carrot'],
    ['grain', 'carrot', 'corn', 'corn'],
    ['grain', 'carrot', 'corn', 'missing'],
  ])
    assert.throws(() => reload(bad), /Invalid save/)
})
