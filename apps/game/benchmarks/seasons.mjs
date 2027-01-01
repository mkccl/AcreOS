// Automated winnability proof for every individual New Season rule and the
// hardest 5-rule combination in both Python and TypeScript.
// Run with: node benchmarks/seasons.mjs
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { codeSize } from '../src/game/challenges/codeSize.ts'
import { calendar } from '../src/game/crops.ts'
import { DEFAULT_EVENTS, MAX_EVENTS } from '../src/game/events.ts'
import { harvesterPrices } from '../src/game/harvesters.ts'
import { buyHarvester, initial, purchase, quote } from '../src/game/farm.ts'
import { accept, cancel, offers, unavailable } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { build } from '../src/game/production.ts'
import { pythonRunner } from '../src/game/python.ts'
import { COMPACT_LIMIT, seasonRuleIds } from '../src/game/seasons.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { playMorning } from '../tests/playFarm.mjs'
import { compactScripts } from '../tests/seasonScripts.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

function playScripted(language, rules, eventsPerSeason = rules.includes('events') ? MAX_EVENTS : DEFAULT_EVENTS) {
  const { worker, trade } = compactScripts[language]
  const limit = COMPACT_LIMIT[language]
  if (codeSize(worker, language) > limit || codeSize(trade, language) > limit) {
    throw Error(`${language} scripts exceed compact token limit ${limit}`)
  }
  let farm = { ...initial(undefined, eventsPerSeason), season: 2, rules }
  const run = (code, programs) => compilePlan(runners, code, farm, { language, programs })

  function morning(code = worker) {
    const pre = run(trade)
    if (pre.length) farm = pre.at(-1).state
    const steps = run('farm.wait(1)', [
      { name: 'Worker', fields: farm.fields.map((f) => f.id), language, code },
    ])
    const err = steps.find((s) => s.error)
    if (err) throw Error(`Day ${farm.day}: ${err.message}`)
    farm = steps.at(-1).state
    const post = run(trade)
    if (post.length) farm = post.at(-1).state
  }
  function earn(cash) {
    for (let i = 0; farm.balance < cash && i < 120; i++) morning()
    if (farm.balance < cash) throw Error(`Could not earn $${cash} (day ${farm.day})`)
  }
  function machines(...kinds) {
    for (const kind of kinds) {
      earn(harvesterPrices[kind] + (farm.fields.length === 1 ? 900 : 2500))
      farm = buyHarvester(farm, kind)
    }
  }
  function order(id) {
    const offer = offers.find((o) => o.id === id)
    for (let i = 0; unavailable(farm, offer) && i < 40; i++) morning()
    farm = accept(farm, id)
    const due = farm.contract.due
    const before = farm.deliveries
    while (farm.deliveries === before && farm.day <= due) {
      if (id === 'supermarket' && farm.contract && farm.served.includes(id)) break
      morning()
    }
    if (id === 'supermarket' && farm.served.includes(id) && farm.contract) farm = cancel(farm)
    if (!farm.served.includes(id)) throw Error(`Failed ${id} on day ${farm.day}`)
  }
  const buy = (fid, ...items) => {
    for (const item of items)
      if (!quote(farm, farm.fields[fid], item).reason) farm = purchase(farm, fid, item)
  }

  farm = run(worker).at(-1).state
  while (!farm.served.includes('bakery')) morning()
  order('stand')
  machines('carrot')
  order('bistro')
  earn(2000)
  buy(0, 'silo')
  earn(3000)
  buy(0, 'field')
  order('grocer')
  order('grain')
  earn(2500)
  farm = build(farm, 'flour')
  while (
    farm.plants.flour.incoming +
      farm.plants.flour.inputs +
      farm.plants.flour.stock +
      farm.plants.flour.queue[0] <
      6 &&
    farm.stock.wheat < 12
  )
    morning()
  order('baker')
  earn(5500)
  buy(0, 'field')
  for (const f of farm.fields) {
    earn(1800)
    buy(f.id, 'wide')
  }
  earn(4500)
  buy(0, 'greenhouse')
  machines('sunflower', 'corn')
  order('cooperative')
  order('maltster')
  machines('sieve', 'pea')
  earn(2500)
  buy(0, 'lifter')
  order('kitchen')
  machines('tomato', 'lettuce')
  order('salad')
  order('paddy')
  const cornCode =
    language === 'python'
      ? worker.replace(
          "crop = next((c for c in av if farm.sowing_need(c)), max([c for c in av if c not in 'strawberry grape apple'] or av, key=farm.margin))",
          'crop = Crop.Corn',
        )
      : worker.replace(
          "const crop = av.find(c => farm.sowingNeed(c)) || av.filter(c => !'strawberry grape apple'.includes(c)).sort((a, b) => farm.margin(b) - farm.margin(a))[0] || av[0];",
          'const crop = Crop.Corn;',
        )
  for (let i = 0; i < 3; i++) morning(cornCode)
  order('supermarket')
  earn(4500)
  buy(1, 'greenhouse')
  order('distributor')
  buy(0, 'warehouse')
  order('distributor')
  machines('beet')
  earn(7000)
  farm = build(farm, 'oil')
  farm = build(farm, 'sugar')
  order('pantry')
  machines('cotton')
  earn(7000)
  buy(0, 'picker')
  farm = build(farm, 'fabric')
  order('tailor')
  if (farm.balance < 22800) order('distributor')
  earn(22800)
  buy(0, 'farm')
  for (const f of farm.fields) buy(f.id, 'wide', 'turbo')
  while (calendar(farm.day, farm.seed).season !== 'spring') morning()
  order('port')
  while (calendar(farm.day, farm.seed).season !== 'autumn') morning()
  earn(40000)
  buy(0, 'farm')
  for (const f of farm.fields) buy(f.id, 'wide', 'turbo')
  buy(1, 'lifter')
  buy(1, 'picker')
  // Start in summer so the oats and barley windows overlap the order.
  while (calendar(farm.day, farm.seed).season !== 'summer') morning()
  order('network')
  machines('apple', 'grape', 'strawberry')
  earn(7000)
  farm = build(farm, 'wine')
  while (calendar(farm.day, farm.seed).season !== 'spring') morning()
  order('hotel')
  order('orchard')
  return farm
}

console.log('rule(s)                          lang        buyers  day  balance  missed')
for (const rule of ['dry', 'upkeep', 'market', 'events']) {
  const events = rule === 'events' ? MAX_EVENTS : DEFAULT_EVENTS
  let farm = { ...initial(undefined, events), season: 2, rules: [rule] }
  while (farm.served.length < offers.length && farm.day < 200) farm = playMorning(farm)
  if (farm.served.length !== offers.length) throw Error(`${rule} failed`)
  console.log(
    rule.padEnd(32),
    'sim'.padEnd(11),
    `${farm.served.length}/${offers.length}`.padEnd(7),
    String(farm.day).padEnd(4),
    `$${farm.balance}`.padEnd(8),
    farm.missed,
  )
}
for (const [label, rules] of [
  ['compact', ['compact']],
  [seasonRuleIds.join('+'), [...seasonRuleIds]],
]) {
  for (const language of ['python', 'typescript']) {
    const farm = playScripted(language, rules)
    if (farm.served.length !== offers.length) throw Error(`${label} (${language}) failed`)
    console.log(
      label.padEnd(32),
      language.padEnd(11),
      `${farm.served.length}/${offers.length}`.padEnd(7),
      String(farm.day).padEnd(4),
      `$${farm.balance}`.padEnd(8),
      farm.missed,
    )
  }
}
