import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  initial,
  tractorOrder,
  equipTractor,
  purchase,
  passMinutes,
  hasWide,
} from '../src/game/farm.ts'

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
