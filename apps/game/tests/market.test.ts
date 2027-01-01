import assert from 'node:assert/strict'
import { test } from 'node:test'
import { items, itemInfo } from '../src/game/industry.ts'

import {
  accept,
  activeOffer,
  canDeliver,
  cancel,
  capacity,
  cropInfo,
  crops,
  deliver,
  initialMarket,
  emptyStock,
  marketPrice,
  nextMarketDay,
  offers,
  sell,
  storeCrop,
  stored,
  type Crop,
  type Market,
} from '../src/game/market.ts'

interface ExtendedFarm extends Market {
  rows: string[]
  turbo: boolean
}

test('initialMarket sets starting economy, empty stock, and active bakery contract', () => {
  const m = initialMarket()
  assert.equal(m.day, 1)
  assert.equal(m.balance, 1250)
  assert.equal(m.silo, false)
  assert.deepEqual(m.stock, Object.fromEntries(crops.map((c) => [c, 0])))
  assert.equal(m.deliveries, 0)
  assert.equal(m.missed, 0)
  assert.deepEqual(m.contract, { id: 'bakery', due: 3 })
  assert.equal(capacity(m), 24)
  assert.equal(stored(m), 0)
  assert.equal(activeOffer(m)?.id, 'bakery')
  assert.equal(canDeliver(m), false)

  // Fresh copies on each call
  const other = initialMarket()
  assert.notEqual(m.stock, other.stock)
  assert.notEqual(m.contract, other.contract)
})

test('catalog metadata and offers satisfy progression and unit-value guarantees', () => {
  assert.equal(crops.length, 20)
  assert.deepEqual(crops.slice(0, 3), ['wheat', 'carrot', 'corn'])
  function starter(crop: Crop) {
    const { name, seed, days, price, unlock } = cropInfo[crop]
    return { name, seed, days, price, unlock }
  }
  assert.deepEqual(starter('wheat'), { name: 'Wheat', seed: 25, days: 1, price: 100, unlock: 0 })
  assert.deepEqual(starter('carrot'), { name: 'Carrots', seed: 40, days: 2, price: 150, unlock: 1 })
  assert.deepEqual(starter('corn'), { name: 'Corn', seed: 60, days: 3, price: 195, unlock: 2 })

  // Every offer only asks for crops already unlocked at that buyer count
  for (const offer of offers) {
    for (const crop of items) {
      if ((offer.needs[crop] ?? 0) > 0) {
        assert.ok(
          offer.unlock >= itemInfo[crop].unlock,
          `offer ${offer.id} requires ${crop} before it unlocks`,
        )
      }
    }
  }

  // At least two starter options, an early mixed contract, recurring supermarket, and 100-crop distributor
  assert.ok(offers.filter((o) => o.unlock === 0).length >= 2)
  assert.ok(
    offers.some(
      (o) => o.unlock <= 1 && crops.filter((crop) => (o.needs[crop] ?? 0) > 0).length >= 2,
    ),
  )
  const supermarket = offers.find((o) => o.id === 'supermarket')
  assert.ok(supermarket?.recurring)
  assert.equal((supermarket?.needs.carrot ?? 0) + (supermarket?.needs.corn ?? 0), 10)
  assert.equal(supermarket?.days, 3)
  assert.equal(supermarket?.reward, 2500)

  const distributor = offers.find((o) => o.id === 'distributor')
  assert.ok(distributor)
  const totalDistributor = crops.reduce((sum, c) => sum + (distributor.needs[c] ?? 0), 0)
  assert.equal(totalDistributor, 100)
  assert.equal(distributor.days, 14)
  assert.ok(distributor.reward >= 18000)

  // Market prices are deterministic, fluctuate around base price, and never exceed contract values
  for (const crop of crops) {
    const prices = Array.from({ length: 120 }, (_, i) => marketPrice(crop, i + 1))
    assert.deepEqual(
      prices,
      Array.from({ length: 120 }, (_, i) => marketPrice(crop, i + 1)),
    )
    assert.ok(Math.min(...prices) < cropInfo[crop].price, `${crop} should dip below base`)
    assert.ok(Math.max(...prices) > cropInfo[crop].price, `${crop} should rise above base`)
    assert.ok(Math.min(...prices) > cropInfo[crop].seed, `${crop} spot price stays above seed cost`)
  }

  for (let day = 1; day <= 120; day++) {
    for (const offer of offers) {
      const spotTotal = items.reduce(
        (sum, crop) => sum + (offer.needs[crop] ?? 0) * marketPrice(crop, day),
        0,
      )
      assert.ok(
        spotTotal < offer.reward,
        `day ${day} spot value (${spotTotal}) must stay below ${offer.id} reward (${offer.reward})`,
      )
    }
  }
})

test('storage respects 24 vs 150 capacity, never auto-sells or auto-delivers, and preserves extras', () => {
  const farm: ExtendedFarm = {
    ...initialMarket(),
    rows: ['soil', 'tilled'],
    turbo: true,
  }

  const filled = storeCrop(farm, 'wheat', 24)
  assert.equal(stored(filled), 24)
  assert.equal(filled.balance, 1250)
  assert.equal(filled.deliveries, 0)
  assert.deepEqual(filled.contract, { id: 'bakery', due: 3 })
  assert.deepEqual(filled.rows, ['soil', 'tilled'])
  assert.equal(filled.turbo, true)
  assert.equal(canDeliver(filled), true)

  // Original input untouched
  assert.equal(stored(farm), 0)

  // Exceeding base capacity fails without mutating state
  assert.throws(() => storeCrop(filled, 'wheat', 1), /storage space/i)
  assert.equal(stored(filled), 24)

  // Silo expands capacity to 150
  const withSilo: ExtendedFarm = { ...filled, silo: true }
  assert.equal(capacity(withSilo), 150)
  const big = storeCrop(withSilo, 'corn', 126)
  assert.equal(stored(big), 150)
  assert.throws(() => storeCrop(big, 'carrot', 1), /storage space/i)
})

test('selling uses current day marketPrice, preserves extra fields, and rejects invalid inputs', () => {
  const farm: ExtendedFarm = {
    ...storeCrop(initialMarket(), 'wheat', 5),
    rows: ['ripe'],
    turbo: false,
  }

  const expectedRevenue = marketPrice('wheat', 1) * 3
  const afterSell = sell(farm, 'wheat', 3)
  assert.equal(afterSell.stock.wheat, 2)
  assert.equal(afterSell.balance, 1250 + expectedRevenue)
  assert.deepEqual(afterSell.rows, ['ripe'])
  assert.equal(farm.stock.wheat, 5)
  assert.equal(farm.balance, 1250)

  // Price changes across days
  const day3 = nextMarketDay(nextMarketDay(afterSell))
  const afterDay3Sell = sell(day3, 'wheat', 2)
  assert.equal(
    afterDay3Sell.balance,
    afterSell.balance + Math.round(marketPrice('wheat', 3) * 0.97) * 2,
  )

  // Failure cases preserve state
  for (const badCount of [0, -1, 1.5, Number.NaN, 10]) {
    assert.throws(() => sell(afterSell, 'wheat', badCount))
  }
  assert.throws(() => sell(afterSell, 'unknown' as Crop, 1), /Unknown crop/)
  assert.throws(() => marketPrice('unknown' as Crop, 1), /Unknown crop/)
  assert.throws(() => marketPrice('wheat', 0), /Day/)
  assert.equal(afterSell.stock.wheat, 2)
})

test('nonrecurring delivery clears contract, unlocks next tier, and supports repeatable acceptance', () => {
  const m = storeCrop(initialMarket(), 'wheat', 8)
  const done = deliver(m)
  assert.equal(done.balance, 2050)
  assert.equal(done.stock.wheat, 2)
  assert.equal(done.deliveries, 1)
  assert.equal(done.contract, null)
  assert.equal(activeOffer(done), undefined)
  assert.equal(canDeliver(done), false)

  // A buyer cannot be paid twice in one window, even with ample stock.
  assert.throws(() => accept(done, 'bakery'), /returns on day 4/i)
  const again = accept(nextMarketDay(nextMarketDay(nextMarketDay(done))), 'bakery')
  assert.deepEqual(again.contract, { id: 'bakery', due: 6 })

  // Cannot accept a second contract while one is active
  assert.throws(() => accept(again, 'grocer'), /active contract/i)

  // Cancel clears contract without counting as missed, then unlocked carrot offer can be accepted
  const cancelled = cancel(again)
  assert.equal(cancelled.contract, null)
  assert.equal(cancelled.missed, 0)
  assert.throws(() => cancel(cancelled), /No active contract/)

  // Unlock enforcement: corn/grain offers require 2 buyers, grocer requires 1
  assert.throws(() => accept(cancelled, 'grain'), /2 different buyers/i)
  const grocer = accept(cancelled, 'grocer')
  assert.deepEqual(grocer.contract, { id: 'grocer', due: 8 })
  assert.throws(() => accept(cancelled, 'nonexistent'), /Unknown contract/)
})

test('last day is inclusive and missed deadline keeps stock, increments missed, and clears contract', () => {
  const m1 = storeCrop(initialMarket(), 'wheat', 5)
  const m2 = nextMarketDay(m1)
  const m3 = nextMarketDay(m2)
  assert.equal(m3.day, 3)
  assert.deepEqual(m3.contract, { id: 'bakery', due: 3 })
  assert.equal(m3.missed, 0)

  // Last day (day 3) is still deliverable
  const readyOnLastDay = storeCrop(m3, 'wheat', 1)
  assert.equal(canDeliver(readyOnLastDay), true)
  const deliveredOnLastDay = deliver(readyOnLastDay)
  assert.equal(deliveredOnLastDay.deliveries, 1)
  assert.equal(deliveredOnLastDay.contract, null)

  // Advancing past day 3 without delivering marks contract missed and preserves stock
  const m4 = nextMarketDay(m3)
  assert.equal(m4.day, 4)
  assert.equal(m4.missed, 1)
  assert.equal(m4.contract, null)
  assert.equal(m4.stock.wheat, 5)

  // Subsequent days do not double-count missed
  const m5 = nextMarketDay(m4)
  assert.equal(m5.missed, 1)
})

test('recurring supermarket renews due date by +days and blocks multiple deliveries in the same term', () => {
  const base: ExtendedFarm = {
    ...initialMarket(),
    day: 4,
    silo: true,
    deliveries: 2,
    served: ['bakery', 'stand'],
    contract: null,
    stock: { ...emptyStock(), carrot: 15, corn: 15 },
    rows: ['soil'],
    turbo: true,
  }

  // One planting day precedes the first three-day period (days 5–7)
  const accepted = accept(base, 'supermarket')
  assert.deepEqual(accepted.contract, { id: 'supermarket', due: 7 })
  assert.equal(canDeliver(accepted), true)

  // Deliver early on day 5 -> renews to due 10 (term 2 is days 8..10)
  const afterFirst = deliver(nextMarketDay(accepted))
  assert.equal(afterFirst.balance, 3750)
  assert.equal(afterFirst.deliveries, 3)
  assert.deepEqual(afterFirst.stock, { ...emptyStock(), carrot: 10, corn: 10 })
  assert.deepEqual(afterFirst.contract, { id: 'supermarket', due: 10 })
  assert.deepEqual(afterFirst.rows, ['soil'])

  // Cannot deliver again on days 5, 6, or 7 (same term)
  assert.equal(canDeliver(afterFirst), false)
  assert.throws(() => deliver(afterFirst), /already delivered for this term/i)

  const day6 = nextMarketDay(afterFirst)
  assert.equal(canDeliver(day6), false)
  assert.throws(() => deliver(day6), /opens on day 8/i)

  const day7 = nextMarketDay(day6)
  assert.equal(canDeliver(day7), false)
  assert.throws(() => deliver(day7), /opens on day 8/i)

  // Term 2 opens on day 8
  const day8 = nextMarketDay(day7)
  assert.equal(day8.day, 8)
  assert.equal(canDeliver(day8), true)

  // Deliver on last day of term 2 (day 10) -> renews to due 13 (term 3 is days 11..13)
  const day10 = nextMarketDay(nextMarketDay(day8))
  assert.equal(day10.day, 10)
  const afterSecond = deliver(day10)
  assert.equal(afterSecond.deliveries, 4)
  assert.deepEqual(afterSecond.contract, { id: 'supermarket', due: 13 })
  assert.equal(canDeliver(afterSecond), false)
  assert.throws(() => deliver(afterSecond), /opens on day 11/i)

  // Missing term 3 clears recurring contract and increments missed while keeping remaining stock
  let cursor = afterSecond
  for (let i = 0; i < 4; i++) cursor = nextMarketDay(cursor)
  assert.equal(cursor.day, 14)
  assert.equal(cursor.missed, 1)
  assert.equal(cursor.contract, null)
  assert.deepEqual(cursor.stock, { ...emptyStock(), carrot: 5, corn: 5 })
})

test('deliver rejects missing stock, expired contract, unknown contract, and no active contract without mutating state', () => {
  const m = initialMarket()
  assert.throws(() => deliver(m), /need 6 more Wheat/i)
  assert.deepEqual(m, initialMarket())

  const noContract = cancel(m)
  assert.throws(() => deliver(noContract), /No active contract/i)

  const expired: Market = { ...storeCrop(m, 'wheat', 6), day: 4 }
  assert.equal(canDeliver(expired), false)
  assert.throws(() => deliver(expired), /expired/i)

  const unknown: Market = { ...m, contract: { id: 'ghost', due: 5 } }
  assert.equal(activeOffer(unknown), undefined)
  assert.equal(canDeliver(unknown), false)
  assert.throws(() => deliver(unknown), /Unknown active contract/i)
})

test('mixed contracts require every needed crop and deduct all of them on delivery', () => {
  const readyForBistro: Market = {
    ...initialMarket(),
    deliveries: 1,
    served: ['bakery'],
    contract: null,
  }
  const bistro = accept(readyForBistro, 'bistro')
  assert.deepEqual(bistro.contract, { id: 'bistro', due: 5 })

  const onlyWheat = storeCrop(bistro, 'wheat', 6)
  assert.equal(canDeliver(onlyWheat), false)
  assert.throws(() => deliver(onlyWheat), /4 more Carrots/i)

  const fullStock = storeCrop(onlyWheat, 'carrot', 5)
  assert.equal(canDeliver(fullStock), true)
  const completed = deliver(fullStock)
  assert.equal(completed.balance, 2850)
  assert.deepEqual(completed.stock, { ...emptyStock(), carrot: 1, corn: 0 })
  assert.equal(completed.deliveries, 2)
  assert.equal(completed.contract, null)
})
test('cancelling and reaccepting cannot collect a second supermarket payment for the same term', () => {
  const farm: Market = {
    ...initialMarket(),
    deliveries: 2,
    served: ['bakery', 'stand'],
    contract: null,
    stock: { ...emptyStock(), carrot: 10, corn: 10 },
  }
  const done = cancel(deliver(accept(farm, 'supermarket')))
  assert.throws(() => accept(done, 'supermarket'), /returns on day 5/i)
  const day4 = nextMarketDay(nextMarketDay(nextMarketDay(done)))
  assert.throws(() => accept(day4, 'supermarket'), /returns on day 5/i)
  assert.ok(canDeliver(accept(nextMarketDay(day4), 'supermarket')))
  assert.equal(done.balance, 3750)
})
