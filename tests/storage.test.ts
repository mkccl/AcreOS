import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  crops,
  deliver,
  initialMarket,
  marketPrice,
  nextMarketDay,
  sell,
} from '../src/game/market.ts'
import { allocation, priceOutlook, storageSale } from '../src/game/storage.ts'

test('empty and partial orders have no surplus, and manual overrides leave scripted sales unchanged', () => {
  const m = initialMarket()
  assert.deepEqual(allocation(m, 'wheat'), { total: 0, needed: 6, reserved: 0, surplus: 0 })
  m.stock.wheat = 3
  assert.deepEqual(allocation(m, 'wheat'), { total: 3, needed: 6, reserved: 3, surplus: 0 })
  assert.throws(() => storageSale(m, 'wheat', 1), /Confirm/)
  assert.deepEqual(storageSale(m, 'wheat', 1, true), sell(m, 'wheat', 1))
  assert.throws(() => storageSale(m, 'wheat', 4, true), /Not enough/)
})

test('mixed orders reserve independently and release remaining stock after delivery', () => {
  const m = initialMarket()
  m.contract = { id: 'bistro', due: 5 }
  m.stock = { ...m.stock, wheat: 8, carrot: 5, corn: 3 }
  assert.deepEqual(
    crops.map((c) => allocation(m, c).surplus),
    [2, 1, 3, ...crops.slice(3).map(() => 0)],
  )
  assert.throws(() => storageSale(m, 'wheat', 3), /Confirm/)
  const sold = storageSale(m, 'wheat', 2)
  assert.deepEqual(sold, sell(m, 'wheat', 2))
  const done = deliver(sold)
  assert.deepEqual(allocation(done, 'carrot'), { total: 1, needed: 0, reserved: 0, surplus: 1 })
})

test('outlook rolls forward with real prices and picks the earliest peak', () => {
  let m = initialMarket()
  m.stock.wheat = 7
  for (let i = 0; i < 10; i++) {
    for (const crop of crops) {
      const { days, best } = priceOutlook(crop, m.day)
      assert.equal(days.length, 7)
      days.forEach((quote, offset) =>
        assert.deepEqual(quote, {
          day: m.day + offset,
          price: marketPrice(crop, m.day + offset),
        }),
      )
      assert.equal(
        best,
        days.find((q) => q.price === Math.max(...days.map((d) => d.price))),
      )
    }
    assert.equal(storageSale(m, 'wheat', 1).balance, m.balance + marketPrice('wheat', m.day))
    assert.equal(allocation(m, 'wheat').surplus, m.day <= 3 ? 1 : 7)
    m = nextMarketDay(m)
  }
})
