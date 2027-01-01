import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { buyerProgress, justCompleted, milestones } from '../src/game/buyerProgress.ts'
import { initial, quote } from '../src/game/farm.ts'
import { accept, cropInfo, crops, deliver, offers, unavailable } from '../src/game/market.ts'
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
const supply = (farm, id) => {
  const { needs } = offers.find((o) => o.id === id)
  const ready = { ...farm, day: Math.max(farm.day, farm.availableFrom[id] ?? 0) }
  return deliver({ ...accept(ready, id), stock: { wheat: 0, carrot: 0, corn: 0, ...needs } })
}
const contracts = (farm, busy = false) =>
  renderToStaticMarkup(
    createElement(Contracts, { farm, field: farm.fields[0], busy, trade() {}, open() {} }),
  )
const names = (farm) => buyerProgress(farm).left.map((l) => l.offer.name)

for (const [count, next, hint] of [
  [0, 1, 'Your first buyer unlocks Carrots and 2 new orders'],
  [1, 2, '1 more buyer unlocks Corn, East Field, Direct drill and 2 new orders'],
  [2, 4, '2 more buyers unlock South Field and Regional distributor'],
  [4, 7, 'Supply Grain supplier, Supermarket and Regional distributor to finish.'],
  [6, 7, 'Supply Regional distributor to finish.'],
  [7, undefined, 'Every crop, field and order is unlocked. Keep growing and supplying buyers.'],
]) {
  test(count + ' buyers show the next unlock and who is left', () => {
    const farm = served(count)
    const progress = buyerProgress(farm)
    assert.equal(progress.next?.buyers, next)
    assert.equal(progress.hint, hint)
    assert.equal(progress.complete, count === 7)
    assert.deepEqual(
      names(farm),
      offers.slice(count).map((o) => o.name),
    )
    const html = contracts(farm)
    assert.ok(html.includes(hint))
    assert.ok(
      html.includes(count === 7 ? 'All 7 buyers supplied' : count + ' of 7 buyers supplied'),
    )
    assert.equal(html.match(/<i data-done="true"/g)?.length ?? 0, count)
    assert.equal(html.includes('Buyers left'), count < 7)
  })
}

test('each milestone matches the rule that actually opens the item', () => {
  assert.deepEqual(
    milestones.map((m) => m.buyers),
    [1, 2, 4, 7],
  )
  const opensAt = (name) => milestones.find((m) => m.unlocks.some((u) => u.name === name))?.buyers
  for (const offer of offers.filter((o) => o.unlock)) {
    assert.equal(unavailable(served(opensAt(offer.name)), offer), '')
    assert.match(unavailable(served(opensAt(offer.name) - 1), offer), /to unlock/)
  }
  for (const crop of crops.filter((c) => cropInfo[c].unlock))
    assert.equal(opensAt(cropInfo[crop].name), cropInfo[crop].unlock)
  const [field] = initial().fields
  for (const [name, item, fields] of [
    ['Direct drill', 'drill', 1],
    ['East Field', 'field', 1],
    ['South Field', 'field', 2],
  ]) {
    const at = (count) =>
      quote({ ...served(count), fields: Array(fields).fill(field) }, field, item)
    assert.equal(at(opensAt(name)).reason, '', name)
    assert.match(at(opensAt(name) - 1).reason, /to unlock/, name)
  }
})

test('repeating one buyer pays again without moving the path', () => {
  const once = supply({ ...initial(), contract: null }, 'bakery')
  const twice = supply(once, 'bakery')
  assert.equal(twice.deliveries, 2)
  assert.equal(twice.balance, once.balance + 800)
  assert.equal(buyerProgress(twice).count, 1)
  assert.deepEqual(names(twice), names(once))
})

test('only the delivery to the seventh buyer wins', () => {
  let farm = { ...initial(), contract: null }
  const wins = []
  for (const { id } of [...offers, offers[0], offers[5]]) {
    const before = farm
    farm = supply({ ...farm, contract: null }, id)
    const won = justCompleted(before.served.length, farm.served.length)
    assert.equal(/All seven buyers/.test(unlocks(before, farm)), won)
    if (won) wins.push(farm.deliveries)
  }
  assert.deepEqual(wins, [7])
  assert.equal(farm.deliveries, 9)
  assert.equal(buyerProgress(farm).complete, true)
})

test('a completed save keeps its success state in Contracts without a new win', () => {
  const farm = served(7)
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
  const farm = { ...initial(), stock: { wheat: 6, carrot: 0, corn: 0 } }
  const html = contracts(farm)
  assert.match(html, /<details class="buyerPath"[^>]*>/)
  assert.doesNotMatch(html, /<details[^>]* open/)
  assert.ok(html.indexOf('</details>') < html.indexOf('Deliver for $800'))
  assert.ok(html.indexOf('Deliver for $800') < html.indexOf('Other orders'))
})
