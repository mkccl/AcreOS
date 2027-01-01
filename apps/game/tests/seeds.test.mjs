import test from 'node:test'
import assert from 'node:assert/strict'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { calendar, seasonDays, soils, yearDays } from '../src/game/crops.ts'
import { initial, plan, purchase } from '../src/game/farm.ts'
import { bareRow } from '../src/game/growing.ts'
import { itemInfo, items, plantCapacity } from '../src/game/industry.ts'
import { crops, marketPrice, offers, offersFor } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { parseSeed, randomSeed } from '../src/game/seeds.ts'
import { priceOutlook } from '../src/game/storage.ts'

const runners = { python: pythonRunner(await loadMicroPython()) }
const run = (farm, script, options) => compilePlan(runners, script, farm, options)

const many = (count) => Array.from({ length: count }, (_, i) => 'SEED-' + i)
const soilOf = (farm) => farm.fields.map((f) => f.rows.map((r) => r.soil[0]).join(''))

// Saves store only the seed, so changing any of these values would change farms in progress.
test('a seed always gives the same farm', () => {
  const farm = initial('CLOVER')
  const rain = Array.from({ length: 56 }, (_, i) => i + 1).filter((d) => calendar(d, 'CLOVER').rain)
  const grain = offersFor(farm).find((o) => o.id === 'grain')
  assert.deepEqual(
    {
      soil: soilOf(farm),
      rain,
      wheat: [1, 2, 3, 4, 5].map((day) => marketPrice('wheat', day, 'CLOVER')),
      fabric: marketPrice('fabric', 30, 'CLOVER'),
      grain: [grain.needs.wheat, grain.reward],
    },
    {
      soil: ['cllcsc'],
      rain: [6, 7, 8, 9, 10, 17, 24, 26, 28, 30, 34, 36, 41, 44, 48, 49, 50, 52, 56],
      wheat: [95, 97, 103, 109, 111],
      fabric: 788,
      grain: [30, 4100],
    },
  )
  assert.notDeepEqual(offersFor(initial('CLOVES')), offersFor(farm))
})

test('farms without a seed keep the fixed rain, soil, prices and orders', () => {
  const farm = initial()
  assert.ok(!Object.hasOwn(farm, 'seed'))
  assert.equal(offersFor(farm), offers)
  assert.deepEqual(soilOf(farm), ['lsclsc'])
  const rain = Array.from({ length: 56 }, (_, i) => i + 1).filter(
    (d) => calendar(d, farm.seed).rain,
  )
  assert.deepEqual(rain, [6, 9, 14, 16, 18, 21, 26, 31, 34, 39, 41, 43, 46, 51])
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7].map((day) => marketPrice('wheat', day)),
    [100, 108, 110, 104, 96, 90, 92],
  )
})

test('typed seeds have one canonical spelling', () => {
  assert.equal(parseSeed('  green  acres '), 'GREEN-ACRES')
  assert.equal(parseSeed('2027-01-01'), '2027-01-01')
  for (const bad of ['', '  ', 'A/B', 'grün', 'A'.repeat(17)]) assert.equal(parseSeed(bad), '')
  for (let i = 0; i < 50; i++) {
    const seed = randomSeed()
    assert.equal(parseSeed(seed), seed)
  }
})

test('every seed stays within fair limits', () => {
  for (const seed of many(500)) {
    for (let day = 1; day <= 5; day++) assert.equal(calendar(day, seed).rain, false)
    for (let start = 1; start <= 2 * yearDays; start += seasonDays) {
      const nights = Array.from({ length: seasonDays }, (_, i) => calendar(start + i, seed).rain)
      const wet = nights.filter(Boolean).length
      assert.ok(wet >= 1 && wet <= 3, seed + ' day ' + start)
    }
    for (let field = 0; field < 7; field++)
      for (const half of [0, 6])
        assert.equal(
          new Set(Array.from({ length: 6 }, (_, i) => bareRow(field, half + i, seed).soil)).size,
          soils.length,
        )
    const peak = {}
    for (const item of items) {
      const prices = Array.from({ length: 24 }, (_, i) => marketPrice(item, i + 1, seed))
      const { price, seed: cost = 0, crates = 1 } = itemInfo[item]
      assert.ok(Math.min(...prices) > Math.max(cost / crates, price * 0.78), seed + ' ' + item)
      assert.ok(Math.max(...prices) < price * 1.24, seed + ' ' + item)
      peak[item] = Math.max(...prices)
    }
    offersFor({ seed }).forEach((offer, i) => {
      const usual = offers[i]
      const label = seed + ' ' + offer.id
      const { needs, reward, ...terms } = offer
      const { needs: usualNeeds, reward: usualReward, ...usualTerms } = usual
      assert.deepEqual(terms, usualTerms)
      assert.deepEqual(Object.keys(needs).sort(), Object.keys(usualNeeds).sort())
      for (const item in needs) {
        const change = needs[item] / usualNeeds[item]
        const most = usual.unlock < 2 || usual.recurring || usual.farms ? 1 : 1.25
        assert.ok(change >= 0.75 && change <= most, label)
        if (!crops.includes(item)) assert.ok(needs[item] <= plantCapacity, label)
      }
      if (usual.unlock < 2) assert.ok(reward >= usualReward, label)
      assert.ok(reward > items.reduce((sum, c) => sum + (needs[c] ?? 0) * peak[c], 0), label)
    })
  }
})

test('rain and price outlooks come true, and looking ahead changes nothing', () => {
  for (const seed of many(5)) {
    let farm = initial(seed)
    farm.fields[0].rows[0] = {
      ...farm.fields[0].rows[0],
      state: 'growing',
      crop: 'corn',
      readyDay: 99,
      moisture: 0,
    }
    const expected = items.map((item) => priceOutlook(item, farm.day, farm).days)
    const skipped = plan(farm, 'wait', '20', 0).state
    for (let i = 0; i < 20; i++) {
      const { rain } = calendar(farm.day, seed)
      assert.equal(run(farm, 'print(weather.rain_expected)')[0].message, rain ? 'True' : 'False')
      if (i < 7)
        items.forEach((item, n) =>
          assert.equal(priceOutlook(item, farm.day, farm).days[0].price, expected[n][i].price),
        )
      const watered = Math.min(100, farm.fields[0].rows[0].moisture + (rain ? 50 : 0))
      farm = plan(JSON.parse(JSON.stringify(farm)), 'wait', '1', 0).state
      assert.equal(farm.fields[0].rows[0].moisture, watered < 25 ? watered : watered - 25)
    }
    assert.deepEqual(farm, skipped)
  }
})

test('bought land continues the seeded soil', () => {
  let farm = { ...initial('CLOVER'), balance: 99999, served: offers.slice(0, 2).map((o) => o.id) }
  farm = purchase(purchase(farm, 0, 'expand'), 0, 'field')
  assert.deepEqual(
    farm.fields.map((f) => f.rows.map((r) => r.soil)),
    [8, 6].map((count, id) =>
      Array.from({ length: count }, (_, i) => bareRow(id, i, 'CLOVER').soil),
    ),
  )
})

test('scripts read the prices and orders of the seeded farm', () => {
  const farm = initial('CLOVER')
  farm.contract = { id: 'grocer', due: 9 }
  farm.served = ['bakery']
  farm.stock.carrot = 9
  const code =
    'print(farm.target(Crop.Carrot), farm.ready_for(Buyer.Grocer), farm.price(Crop.Wheat, 3))'
  assert.equal(run(farm, code)[0].message, '9 True 109')
  assert.equal(run({ ...farm, seed: undefined }, code)[0].message, '10 False 104')
})
