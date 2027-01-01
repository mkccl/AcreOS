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
import { initial } from '../src/game/farm.ts'
import { newPlant } from '../src/game/industry.ts'
import { ship } from '../src/game/production.ts'
import { allocation, priceOutlook, storageSale, storageShipment } from '../src/game/storage.ts'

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

test('manual shipments and plant sales protect an order while scripts can spend reserved stock', () => {
  const farm = initial()
  farm.plants.flour = { ...newPlant('flour'), stock: 7 }
  farm.stock.wheat = 8
  assert.equal(storageShipment(farm, 'wheat', 1).stock.wheat, 6)
  assert.throws(() => storageShipment(farm, 'wheat', 2), /reserved/)
  assert.deepEqual(storageShipment(farm, 'wheat', 2, true), ship(farm, 'wheat', 2))
  farm.contract = { id: 'baker', due: 7 }
  assert.equal(storageSale(farm, 'flour', 1).plants.flour?.stock, 6)
  assert.throws(() => storageSale(farm, 'flour', 2), /reserved/)
  assert.deepEqual(storageSale(farm, 'flour', 2, true), sell(farm, 'flour', 2))
  const sold = storageSale(farm, 'flour', 7, true)
  const outlook = priceOutlook('flour', farm.day, sold)
  assert.equal(outlook.days[0].price, Math.round(marketPrice('flour', farm.day) * 0.65))
  assert.equal(outlook.days[1].price, Math.round(marketPrice('flour', farm.day + 1) * 0.4))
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

test('repeated sales depress only that item and the outlook matches recovery at dawn', () => {
  let m = initialMarket()
  m.stock.wheat = 20
  m = nextMarketDay(sell(m, 'wheat', 5))
  assert.deepEqual(m.pressure, { wheat: 25 })
  m = nextMarketDay(sell(m, 'wheat', 10))
  assert.deepEqual(m.pressure, { wheat: 60 })
  const outlook = priceOutlook('wheat', m.day, m)
  for (const cut of [60, 48, 36, 24, 12, 0, 0]) {
    const price = Math.round((marketPrice('wheat', m.day) * (100 - cut)) / 100)
    assert.equal(outlook.days[m.day - 3].price, price)
    assert.equal(sell(m, 'wheat', 1).balance - m.balance, price)
    m = nextMarketDay(m)
  }
})
