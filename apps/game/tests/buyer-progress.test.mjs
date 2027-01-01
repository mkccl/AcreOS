import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { buyerProgress, justCompleted, milestones } from '../src/game/buyerProgress.ts'
import { initial, quote } from '../src/game/farm.ts'
import { products, productInfo, newPlant, isProduct } from '../src/game/industry.ts'
import { newDepot, estates } from '../src/game/logistics.ts'
import {
  accept,
  cropInfo,
  crops,
  deliver,
  offers,
  unavailable,
  storeCrop,
} from '../src/game/market.ts'
import { parseFarm } from '../src/lib/saves.ts'

const vite = await createServer({
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  cacheDir: 'node_modules/.vite-test',
  optimizeDeps: { noDiscovery: true },
  resolve: { tsconfigPaths: true },
  server: { middlewareMode: true, hmr: false, ws: false },
})
after(() => vite.close())
const { Contracts } = await vite.ssrLoadModule('/src/game/Business.tsx')
const { BuyerWin } = await vite.ssrLoadModule('/src/game/BuyerPath.tsx')
const { unlocks } = await vite.ssrLoadModule('/src/game/useSimulation.ts')

const served = (count) => ({
  ...initial(),
  balance: 50_000,
  contract: null,
  deliveries: count,
  served: offers.slice(0, count).map((o) => o.id),
})
const equipped = (farm) => ({
  ...farm,
  silo: true,
  warehouse: true,
  depots: estates.map(newDepot),
  plants: Object.fromEntries(products.map((p) => [p, newPlant(p)])),
})
const supply = (farm, id) => {
  const { needs } = offers.find((o) => o.id === id)
  const ready = { ...farm, day: Math.max(farm.day, farm.availableFrom[id] ?? 0) }
  let packed = accept(ready, id)
  for (const [item, count] of Object.entries(needs)) {
    if (isProduct(item)) packed.plants[item].stock = count
    else packed = storeCrop(packed, item, count)
  }
  return deliver(packed)
}
const contracts = (farm, busy = false) =>
  renderToStaticMarkup(
    createElement(Contracts, { farm, field: farm.fields[0], busy, trade() {}, open() {} }),
  )
const names = (farm) => buyerProgress(farm).left.map((l) => l.offer.name)

for (const [count, next, hint] of [
  [0, 1, 'Your first buyer unlocks Carrots and 2 new orders'],
  [1, 2, '1 more buyer unlocks Corn, East Field, Direct drill, Script workspace and 2 new orders'],
  [2, 3, '1 more buyer unlocks 6 crops, Flour mill, Oil press and 4 new orders'],
  [3, 4, '1 more buyer unlocks 6 crops, South Field, Sugar factory and 4 new orders'],
  [4, 5, '1 more buyer unlocks 4 crops, Winery, Textile mill and 2 new orders'],
  [5, 6, '1 more buyer unlocks Apples, Warehouse, Riverbend farm and 2 new orders'],
  [6, 9, '3 more buyers unlock Highmoor farm and National retailers'],
  [7, 9, '2 more buyers unlock Highmoor farm and National retailers'],
  [9, 19, '10 buyers left. Expand to see who needs a delivery.'],
  [16, 19, 'Supply Tailor’s workshop, Port authority and National retailers to finish.'],
  [18, 19, 'Supply National retailers to finish.'],
  [19, undefined, 'Every crop, field and order is unlocked. Keep growing and supplying buyers.'],
]) {
  test(count + ' buyers show the next unlock and who is left', () => {
    const farm = served(count)
    const progress = buyerProgress(farm)
    assert.equal(progress.next?.buyers, next)
    assert.equal(progress.hint, hint)
    assert.equal(progress.complete, count === 19)
    assert.deepEqual(
      names(farm),
      offers.slice(count).map((o) => o.name),
    )
    const html = contracts(farm)
    assert.ok(html.includes(hint))
    assert.ok(
      html.includes(count === 19 ? 'All 19 buyers supplied' : count + ' of 19 buyers supplied'),
    )
    assert.equal(html.match(/<i data-done="true"/g)?.length ?? 0, count)
    assert.equal(html.includes('Buyers left'), count < 19)
  })
}

test('each milestone matches the rule that actually opens the item', () => {
  assert.deepEqual(
    milestones.map((m) => m.buyers),
    [1, 2, 3, 4, 5, 6, 9, 19],
  )
  const opensAt = (name) => milestones.find((m) => m.unlocks.some((u) => u.name === name))?.buyers
  for (const offer of offers.filter((o) => o.unlock)) {
    assert.equal(unavailable(equipped(served(opensAt(offer.name))), offer), '')
    assert.match(unavailable(served(opensAt(offer.name) - 1), offer), /to unlock/)
  }
  for (const crop of crops.filter((c) => cropInfo[c].unlock))
    assert.equal(opensAt(cropInfo[crop].name), cropInfo[crop].unlock)
  for (const product of products)
    assert.equal(opensAt(productInfo[product].plant), productInfo[product].unlock)
  for (const estate of estates) assert.equal(opensAt(estate.name + ' farm'), estate.unlock)
  assert.equal(opensAt('Warehouse'), 6)
  const [field] = initial().fields
  for (const [name, item, fields] of [
    ['Direct drill', 'drill', 1],
    ['Script workspace', 'workspace', 1],
    ['East Field', 'field', 1],
    ['South Field', 'field', 2],
  ]) {
    const at = (count) =>
      quote({ ...served(count), fields: Array(fields).fill(field) }, field, item)
    assert.equal(at(opensAt(name)).reason, '', name)
    assert.match(at(opensAt(name) - 1).reason, /to unlock/, name)
  }
})

test('a fast morning reports unlocks even when several tractors supply new buyers', () => {
  const opening = unlocks(served(1), served(3))
  assert.match(opening, /East Field/)
  assert.match(opening, /flour mill/)
  assert.match(unlocks(served(5), served(7)), /Riverbend/)
  assert.match(unlocks(served(8), served(10)), /Highmoor/)
  assert.equal(unlocks(served(10), served(10)), '')
})

test('repeating one buyer pays again without moving the path', () => {
  const once = supply({ ...initial(), contract: null }, 'bakery')
  const twice = supply(once, 'bakery')
  assert.equal(twice.deliveries, 2)
  assert.equal(twice.balance, once.balance + 800)
  assert.equal(buyerProgress(twice).count, 1)
  assert.deepEqual(names(twice), names(once))
})

test('only the delivery to the final buyer wins', () => {
  let farm = equipped({ ...initial(), contract: null })
  const wins = []
  for (const { id } of [...offers, offers[0], offers[5]]) {
    const before = farm
    farm = supply({ ...farm, contract: null }, id)
    const won = justCompleted(before.served.length, farm.served.length)
    assert.equal(/All 19 buyers/.test(unlocks(before, farm)), won)
    if (won) wins.push(farm.deliveries)
  }
  assert.deepEqual(wins, [19])
  assert.equal(farm.deliveries, 21)
  assert.equal(buyerProgress(farm).complete, true)
})

test('a completed save keeps its success state in Contracts without a new win', () => {
  const farm = served(19)
  const save = { name: 'Done', createdAt: 1, lastPlayedAt: 2 }
  const progress = { farm, code: '', speed: 5, follow: true }
  const loaded = parseFarm(JSON.stringify({ ...save, progress })).progress.farm
  assert.deepEqual(loaded, farm)
  assert.match(contracts(loaded), /data-complete="true"/)
  const win = renderToStaticMarkup(createElement(BuyerWin, { farm: loaded, open() {} }))
  assert.doesNotMatch(win, /buyers supplied/)
})

test('buyers left name their current order, lock or return day', () => {
  const farm = { ...served(1), contract: { id: 'grocer', due: 5 }, availableFrom: { stand: 4 } }
  const status = Object.fromEntries(buyerProgress(farm).left.map((l) => [l.offer.id, l.status]))
  assert.equal(status.grocer, 'Current order')
  assert.equal(status.stand, 'Returns on day 4')
  assert.equal(status.bistro, 'Available')
  assert.equal(status.grain, 'Supply 2 different buyers to unlock')
})

test('delivery stays ahead of other orders and outside the collapsed path', () => {
  const farm = { ...initial(), stock: { ...initial().stock, wheat: 6 } }
  const html = contracts(farm)
  assert.match(html, /<details class="buyerPath"[^>]*>/)
  assert.doesNotMatch(html, /<details[^>]* open/)
  assert.ok(html.indexOf('</details>') < html.indexOf('Deliver for $800'))
  assert.ok(html.indexOf('Deliver for $800') < html.indexOf('Other orders'))
})
