import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  achievements,
  award,
  earnedRecord,
  farmGoals,
  goalProgress,
  observe,
  resetAchievements,
  restoreAchievements,
  seeAchievement,
  shelves,
  startRun,
  unseenCount,
  validAchievements,
  type Achievements,
} from '../src/game/achievements.ts'
import { cropInfo, crops, inSeason, type Crop } from '../src/game/crops.ts'
import { eventTonight } from '../src/game/events.ts'
import {
  dispatchHarvester,
  initial,
  newField,
  plan,
  tomorrow,
  type Farm,
  type Program,
  type Step,
} from '../src/game/farm.ts'
import type { Row } from '../src/game/growing.ts'
import { harvesterIds, type Harvester } from '../src/game/harvesters.ts'
import { newPlant, products } from '../src/game/industry.ts'
import { fieldNames, newDepot } from '../src/game/logistics.ts'
import { deliver, offers, sell, storeCrop } from '../src/game/market.ts'
import { seasonRuleIds } from '../src/game/seasons.ts'
import { createNewSeasonSave, parseFarm, type Farm as Save } from '../src/lib/saves.ts'

const none: Achievements = { earned: [] }
const allRules = [...seasonRuleIds]
const everyone = offers.map((o) => o.id)
const record = (season: number, rules = allRules) => ({
  season,
  rules: season === 1 ? [] : rules,
  days: 90,
  deliveries: offers.length,
  missed: 0,
})
const save = (farm: Farm, achievements?: Achievements): Save => ({
  name: 'Clover',
  createdAt: 1,
  lastPlayedAt: 1,
  progress: { farm, code: '', speed: 5, follow: true, ...(achievements && { achievements }) },
})
const program = (name: string, fields: number[], language?: 'typescript'): Program => ({
  name,
  code: 'pass',
  fields,
  ...(language && { language }),
})
const work = (farm: Farm, field: number, name?: string): Step => ({
  ...plan(farm, 'print', 'x', 1, 0),
  kind: 'work',
  field,
  ...(name && { program: name }),
})

test('the first bakery delivery earns a packet once, dated and marked as new', () => {
  const farm = initial('FOX-91')
  assert.deepEqual(farmGoals(farm), [])
  const served = deliver(storeCrop(farm, 'wheat', 6))
  const first = award(none, farmGoals(served), served)
  assert.deepEqual(first.fresh, ['first-delivery'])
  assert.deepEqual(first.state.earned, [
    { id: 'first-delivery', season: 1, day: 1, seed: farm.seed, unseen: true },
  ])
  const again = award(first.state, farmGoals(served), served)
  assert.deepEqual(again.fresh, [])
  assert.equal(again.state, first.state)
  const seen = seeAchievement(first.state, 'first-delivery')
  assert.equal(unseenCount(first.state), 1)
  assert.equal(unseenCount(seen), 0)
  assert.equal(seeAchievement(seen, 'first-delivery'), seen)
})

test('wheat seed aid earns the bailout', () => {
  const broke = tomorrow({ ...initial(), balance: 0 })
  assert.deepEqual(farmGoals(broke), ['bailout'])
  assert.deepEqual(farmGoals(tomorrow(initial())), [])
})

test('grandmaster needs every buyer and every rule in the same season', () => {
  const won = { ...initial(), season: 2, rules: allRules, served: everyone, deliveries: 19 }
  assert.ok(farmGoals(won).includes('grandmaster'))
  assert.ok(!farmGoals({ ...won, rules: allRules.slice(1) }).includes('grandmaster'))
  assert.ok(!farmGoals({ ...won, served: everyone.slice(1) }).includes('grandmaster'))
})

test('older farms receive only what their save still proves', () => {
  const farm: Farm = { ...initial('FOX-91'), season: 3, rules: ['dry'], seasons: [record(1), record(2)] }
  const restored = restoreAchievements(undefined, farm)
  // Seasons can use different seeds, so an earlier one never borrows the current seed.
  const proof = (id: string) => earnedRecord(restored, id)
  assert.deepEqual(proof('first-delivery'), { id: 'first-delivery', season: 1, unseen: true })
  assert.deepEqual(proof('grandmaster'), { id: 'grandmaster', season: 2, day: 90, unseen: true })
  assert.equal(proof('spotless'), undefined)
  assert.equal(restoreAchievements(restored, farm), restored)
  assert.deepEqual(restoreAchievements(undefined, initial()), none)
  // Wine and fabric each come from one crop. Sugar can come from two, so it proves neither.
  const crafted = restoreAchievements(undefined, { ...initial(), served: ['hotel', 'tailor', 'pantry'] })
  assert.ok(crafted.tally?.crops?.includes('grape') && crafted.tally.crops.includes('cotton'))
  assert.ok(!crafted.tally?.crops?.includes('sugarcane'))
  const stock = Object.fromEntries(crops.map((c) => [c, 1])) as Farm['stock']
  const full = { ...initial(), stock: { ...initial().stock, ...stock } }
  assert.ok(earnedRecord(restoreAchievements(undefined, full), 'botanist'))
})

const python = { source: 'pass', language: 'python' as const, programs: [] }
// Plays real steps through the observer the way the game commits them.
function watch(state: Achievements, farm: Farm, steps: Step[], run?: Parameters<typeof startRun>[0]) {
  const current = run && startRun(run)
  const ids = new Set<string>()
  for (const step of steps) {
    const seen = observe(state, farm, step.state, step, current)
    for (const id of seen.ids) ids.add(id)
    state = seen.state
    farm = step.state
  }
  return { state, farm, ids: [...ids] }
}
const night = (farm: Farm) => plan(farm, 'wait', '1', 1, 0)
function rows(farm: Farm, change: Partial<Row>, field = 0): Farm {
  return {
    ...farm,
    fields: farm.fields.map((f) =>
      f.id === field ? { ...f, rows: f.rows.map((r) => ({ ...r, ...change })) } : f,
    ),
  }
}
const allFields = (farm = initial()): Farm => ({
  ...farm,
  depots: [newDepot(), newDepot()],
  fields: fieldNames.map((_, id) => newField(id, undefined)),
})

test('a farm becomes polyglot after both languages have worked the land', () => {
  const farm = initial()
  const first = watch(none, farm, [work(farm, 0)], python)
  assert.deepEqual(first.ids, [])
  assert.deepEqual(first.state.languages, ['python'])
  const printed = { ...work(farm, 0), kind: 'print' as const }
  assert.deepEqual(watch(first.state, farm, [printed], { ...python, language: 'typescript' }).ids, [])
  const typed = [program('Dawn', [0], 'typescript')]
  const scheduled = { ...python, programs: typed }
  const second = watch(first.state, farm, [night(farm), work(farm, 0, 'Dawn')], scheduled)
  assert.deepEqual(second.ids, ['polyglot'])
  // A plan in one language that calls a job in the other uses both at once.
  const mixed = { ...python, programs: [...typed, program('Plan', [])] }
  const step = { ...work(farm, 0, 'Dawn'), planName: 'Plan' }
  assert.deepEqual(watch(none, farm, [step], mixed).ids, ['polyglot'])
  // The harvester buttons write their own script.
  const button = { language: 'typescript' as const, programs: [] }
  const field = { ...farm.fields[0], activeHarvester: 'grain' as const }
  const trip = { ...work(farm, 0), vehicle: { from: field, to: field } }
  assert.deepEqual(watch(first.state, farm, [trip], button).ids, [])
  // A script that sends the harvester is still the player's.
  const sent = { ...python, language: 'typescript' as const }
  assert.deepEqual(watch(first.state, farm, [trip], sent).ids, ['polyglot'])
})

test('work delegated by the global draft credits the caller and the linked machine job', () => {
  const farm = initial()
  const job: Program = { ...program('Till', []), role: 'machine', machines: ['tractor-1'] }
  const helper = { ...program('Tools', [], 'typescript'), helper: true, code: 'const row = 0;' }
  const run = {
    language: 'typescript' as const,
    source: 'use("Tools")\nmachines.tractor().run("Till");',
    programs: [job, helper],
  }
  const step = { ...work(farm, 0, 'Till'), planName: 'farm.ts', machineId: 'tractor-1' }
  assert.deepEqual(watch(none, farm, [step], run).ids, ['polyglot', 'helper'])
  const next = { ...farm, day: 2, memory: { brook: 1 } }
  const recall = { ...run, source: 'memory.get("brook");\n' + run.source }
  const prior = { ...none, tally: { remembered: 1 } }
  assert.ok(watch(prior, next, [{ ...step, state: next }], recall).ids.includes('memory'))
  const saved = { ...program('farm.ts', [0]), role: 'field' as const }
  const scheduled = { ...run, programs: [...run.programs, saved] }
  assert.deepEqual(watch(none, farm, [night(farm), step], scheduled).ids, [])
  assert.deepEqual(watch(none, farm, [step], scheduled).ids, ['polyglot', 'helper'])
})

test('schedules earn the hands-off morning and the orchestra within a single morning', () => {
  const farm = allFields()
  const all = farm.fields.map((f) => f.id)
  const run = { ...python, programs: [program('Dawn', all)] }
  const play = (ids: number[], name?: string) => ids.map((id) => work(farm, id, name))
  const wait = { ...work(farm, 0), kind: 'wait' as const }
  const ids = (steps: Step[]) => watch(none, farm, steps, run).ids
  assert.equal(all.length, 7)
  assert.deepEqual(ids([wait, ...play([0, 1, 2], 'Dawn')]), ['hands-off'])
  assert.deepEqual(ids([wait, ...play(all, 'Dawn')]), ['hands-off', 'orchestra'])
  // Running the same plan by hand is not a schedule.
  assert.deepEqual(ids(play(all, 'Dawn')), [])
  assert.deepEqual(ids([wait, ...play(all)]), [])
  assert.deepEqual(ids([wait, ...play(all.slice(1), 'Dawn')]), ['hands-off'])
  const split = [wait, ...play(all.slice(0, 4), 'Dawn'), wait, ...play(all.slice(4), 'Dawn')]
  assert.ok(!ids(split).includes('orchestra'))
  // Harvesters work the field too, but they are not tractors.
  const trips = play(all, 'Dawn').map((step) => {
    const pose = { ...farm.fields[step.field], activeHarvester: 'grain' as const }
    return { ...step, vehicle: { from: pose, to: pose } }
  })
  assert.deepEqual(ids([wait, ...trips]), ['hands-off'])
  assert.equal(goalProgress('orchestra', none, farm, run.programs)?.value, 7)
})

test('hello furrow needs every section of the field from one job', () => {
  const farm = initial()
  const pass = (row: number, section: number) => ({ ...work(farm, 0), worked: [row], section })
  const all = farm.fields[0].rows.flatMap((_, row) => [0, 1, 2, 3, 4].map((s) => pass(row, s)))
  assert.deepEqual(watch(none, farm, all, python).ids, ['furrow'])
  assert.deepEqual(watch(none, farm, all.slice(1), python).ids, [])
  const watered = { ...all[0], care: 'weed' as const }
  assert.deepEqual(watch(none, farm, [watered, ...all.slice(1)], python).ids, [])
  assert.deepEqual(watch(none, farm, all, { language: 'python', programs: [] }).ids, [])
})

test('helpers count once a script that loads them works', () => {
  const farm = initial()
  const helper = { ...program('Routes', []), helper: true }
  const run = { ...python, source: 'use("Routes")\ntend()', programs: [helper] }
  assert.deepEqual(watch(none, farm, [work(farm, 0)], run).ids, ['helper'])
  assert.deepEqual(watch(none, farm, [{ ...work(farm, 0), kind: 'print' }], run).ids, [])
  const off = { ...run, programs: [{ ...helper, helper: false }] }
  assert.deepEqual(watch(none, farm, [work(farm, 0)], off).ids, [])
  const comment = { ...run, source: '# use("Routes")' }
  assert.deepEqual(watch(none, farm, [work(farm, 0)], comment).ids, [])
  // The script in the editor goes on after it waits for a morning.
  assert.deepEqual(watch(none, farm, [night(farm), work(farm, 0)], run).ids, ['helper'])
  // A field plan can load the helper and leave the work to a machine script.
  const plans = [helper, program('Dawn', []), { ...program('Plan', []), code: 'use("Routes")' }]
  const step = { ...work(farm, 0, 'Dawn'), planName: 'Plan' }
  assert.deepEqual(watch(none, farm, [step], { ...python, programs: plans }).ids, ['helper'])
})

test('memory counts when a script reads a value from an earlier day', () => {
  const farm = initial()
  const read = { ...python, source: 'memory.get("brook")' }
  const stored = watch(none, farm, [plan(farm, 'memory', '["brook",1]', 1)], python)
  assert.equal(stored.state.tally?.remembered, 1)
  assert.deepEqual(watch(stored.state, stored.farm, [work(stored.farm, 0)], read).ids, [])
  const next = tomorrow(stored.farm)
  assert.deepEqual(watch(stored.state, next, [work(next, 0)], python).ids, [])
  assert.deepEqual(watch(stored.state, next, [work(next, 0)], read).ids, ['memory'])
  const cleared = { ...next, memory: {} }
  assert.deepEqual(watch(stored.state, cleared, [work(cleared, 0)], read).ids, [])
  const again = watch(stored.state, cleared, [plan(cleared, 'memory', '["a",1]', 1)], python)
  assert.equal(again.state.tally?.remembered, 2)
})

test('the autonomous week ends when the player steps in', () => {
  const farm = initial()
  const run = { ...python, source: 'farm.wait(1)', programs: [program('Dawn', [0])] }
  const wait = { ...work(farm, 0), kind: 'wait' as const }
  const deliver = { ...work(farm, 0, 'Dawn'), kind: 'deliver' as const }
  const week = Array.from({ length: 7 }, () => wait)
  const done = ['autonomous-week']
  assert.deepEqual(watch(none, farm, [wait, deliver, ...week.slice(1)], run).ids, done)
  assert.deepEqual(watch(none, farm, [...week, deliver], run).ids, done)
  assert.deepEqual(watch(none, farm, week, run).ids, [])
  assert.deepEqual(watch(none, farm, [...week, deliver], { ...run, programs: [] }).ids, [])
  const six = watch(none, farm, [wait, deliver, ...week.slice(2)], run).state
  assert.deepEqual(six.tally?.week, { mornings: 6, delivered: true })
  assert.deepEqual(watch(six, farm, [wait], run).ids, done)
  const traded = observe(six, farm, { ...farm, balance: farm.balance + 5 }).state
  assert.equal(traded.tally, undefined)
  assert.equal(watch(six, farm, [work(farm, 0)], run).state.tally?.week, undefined)
  // Moving the save along without touching the business changes nothing.
  assert.equal(observe(six, farm, { ...farm, workspace: true }).state, six)
})

// Cuts a ripe row with the real harvester, so these follow the game's own steps.
function reap(farm: Farm, state: Achievements = none, kind: Harvester = 'grain') {
  const steps = dispatchHarvester({ ...farm, ownedHarvesters: [...harvesterIds] }, 0, kind)
  return watch(state, farm, steps, { language: 'python', programs: [] })
}
const ripe = (crop: Crop, more: Partial<Row> = {}) =>
  rows({ ...initial(), silo: true }, { state: 'ripe', crop, readyDay: 1, moisture: 50, ...more })

test('harvests fill the botanist’s book', () => {
  const wheat = reap(ripe('wheat'))
  assert.deepEqual(wheat.ids, [])
  assert.deepEqual(wheat.state.tally?.crops, ['wheat'])
  const nearly = { ...none, tally: { crops: crops.filter((c) => c !== 'wheat') } }
  assert.deepEqual(reap(ripe('wheat'), nearly).ids, ['botanist'])
  // A gale or spoiled row is not a harvest.
  const lost = tomorrow(ripe('lettuce'))
  assert.equal(watch(none, ripe('lettuce'), [{ ...night(lost), state: lost }]).state.tally, undefined)
})

test('fruit, greenhouse and perfect soil earn their own packets', () => {
  const fruit = ripe('apple')
  assert.ok(!reap(fruit, none, 'apple').ids.includes('perennial'))
  assert.ok(reap(rows(fruit, { previous: 'apple' }), none, 'apple').ids.includes('perennial'))

  const weedy = ripe('barley', { weeds: true })
  const winter = { ...weedy, day: Array.from({ length: 28 }, (_, i) => i + 1).find((d) => !inSeason('barley', d))! }
  assert.deepEqual(reap(winter).ids, [])
  const glass = { ...winter, fields: winter.fields.map((f) => ({ ...f, greenhouse: true })) }
  assert.deepEqual(reap(glass).ids, ['greenhouse'])

  const soil = cropInfo.barley.soil!
  assert.deepEqual(reap(ripe('barley', { soil })).ids, ['fertility'])
  assert.deepEqual(reap(ripe('barley', { soil, weeds: true })).ids, [])
  assert.deepEqual(reap(ripe('wheat')).ids, [])
  // The rows may ripen on different days, but one bad harvest spoils the set.
  const five = ['0:0', '0:1', '0:2', '0:3', '0:4', '0:5']
  const kept = { ...none, tally: { clean: five } }
  assert.equal(reap(ripe('wheat'), kept).state.tally?.clean, undefined)
  assert.equal(goalProgress('fertility', kept, initial(), [])?.value, 6)
})

test('frost and gales reward preparation and punish a tractor left outside', () => {
  const base: Farm = {
    ...initial('FOX-91'),
    served: everyone.slice(0, 3),
    deliveries: 3,
    contract: null,
    events: { perSeason: 3, from: 1 },
  }
  const strike = (kind: 'frost' | 'gale') => {
    for (let day = 4; day < 200; day++) if (eventTonight({ ...base, day }, kind)) return { ...base, day }
    throw Error('No ' + kind)
  }
  const ids = (farm: Farm) => watch(none, farm, [night(farm)]).ids
  const growing = { state: 'growing', crop: 'wheat', readyDay: 999 } as const
  const frost = strike('frost')
  assert.deepEqual(ids(rows(frost, { ...growing, moisture: 80 })), ['frostproof'])
  assert.deepEqual(ids(rows(frost, { ...growing, moisture: 60 })), [])
  assert.deepEqual(ids(frost), [])
  const gale = rows(strike('gale'), { ...growing, moisture: 80 })
  assert.deepEqual(ids(gale), ['hatches'])
  assert.deepEqual(ids({ ...gale, day: gale.day + 1 }), [])
  const out = { ...gale, fields: gale.fields.map((f) => ({ ...f, last: 0 })) }
  assert.deepEqual(ids(out), ['umbrella'])
  assert.deepEqual(ids(rows(gale, { state: 'ripe' })), [])
  assert.deepEqual(ids(strike('gale')), [])
  // A longer wait passes the same night.
  const eve = { ...gale, day: gale.day - 1 }
  assert.ok(watch(none, eve, [plan(eve, 'wait', '3', 1, 0)]).ids.includes('hatches'))
  const broke = { ...initial(), balance: 0 }
  assert.ok(watch(none, broke, [plan(broke, 'wait', '20', 1, 0)]).ids.includes('bailout'))
  const glut = sell(storeCrop(initial(), 'wheat', 8), 'wheat', 8)
  assert.ok(watch(none, glut, [plan(glut, 'wait', '2', 1, 0)]).ids.includes('crash'))
})

test('rush orders and last-day deliveries are counted from any delivery', () => {
  const farm = { ...initial(), events: { perSeason: 2, from: 1 } }
  let state = none
  let before: Farm = farm
  const ids: string[] = []
  for (const day of [5, 12, 19]) {
    const after = { ...before, deliveries: before.deliveries + 1, events: { ...farm.events, rushed: day } }
    const seen = observe(state, before, after)
    state = seen.state
    ids.push(...seen.ids)
    before = after
  }
  assert.deepEqual(ids, ['express'])
  assert.equal(goalProgress('express', state, before, [])?.value, 3)

  const due = storeCrop({ ...initial(), deliveries: 2, day: 3 }, 'wheat', 6)
  assert.deepEqual(observe(none, due, deliver(due)).ids, ['buzzer'])
  const early = { ...due, day: 2 }
  assert.deepEqual(observe(none, early, deliver(early)).ids, [])
  const first = { ...due, deliveries: 0 }
  assert.deepEqual(observe(none, first, deliver(first)).ids, [])
})

test('the farm itself proves every milestone', () => {
  const has = (change: Partial<Farm>, id: string) =>
    (farmGoals({ ...initial(), ...change }) as string[]).includes(id)
  const plant = newPlant('flour')
  const plants = Object.fromEntries(products.map((p) => [p, newPlant(p)]))
  const wide = allFields().fields.map((f) => ({ ...f, rows: [...f.rows, ...f.rows] }))
  const auto = [newDepot(), newDepot()].map((d) => ({ ...d, auto: true }))
  const cases: [string, Partial<Farm>, Partial<Farm>][] = [
    ['double-digits', { served: everyone.slice(0, 10) }, { served: everyone.slice(0, 9) }],
    ['first-plant', { plants: { flour: plant } }, {}],
    ['all-plants', { plants }, { plants: { flour: plant } }],
    ['riverbend', { depots: [newDepot()] }, {}],
    ['empire', { depots: auto }, { depots: [newDepot()] }],
    ['legend', { served: everyone }, { served: everyone.slice(1) }],
    ['sommelier', { served: ['hotel'] }, {}],
    ['couture', { served: ['tailor'] }, {}],
    ['warehouse', { warehouse: true }, { silo: true }],
    ['garage', { ownedTractors: ['a84', 'compact', 'heavy'] }, { ownedTractors: ['a84', 'heavy'] }],
    ['machinery', { ownedHarvesters: harvesterIds }, { ownedHarvesters: harvesterIds.slice(1) }],
    ['acres', { fields: wide }, { fields: wide.slice(1) }],
    ['fortune', { balance: 100_000 }, { balance: 99_999 }],
    ['conveyor', { depots: auto }, { depots: [auto[0], newDepot()] }],
    ['spotless', { served: everyone }, { served: everyone, missed: 1 }],
    ['spotless', { served: everyone }, { served: everyone, spoiled: 1 }],
    ['compost', { spoiled: 10 }, { spoiled: 9 }],
    ['crash', { pressure: { wheat: 40 } }, { pressure: { wheat: 35, carrot: 39 } }],
  ]
  for (const [id, met, missed] of cases) {
    assert.ok(has(met, id), id)
    assert.ok(!has(missed, id), id + ' too early')
  }
  const glut = tomorrow(sell(storeCrop(initial(), 'wheat', 8), 'wheat', 8))
  assert.ok(farmGoals(glut).includes('crash'))
})

test('a finished season proves what it took, without claiming a clean record', () => {
  const farm = { ...initial(), season: 2, rules: ['dry' as const], seasons: [record(1)] }
  const state = restoreAchievements(undefined, farm)
  assert.deepEqual(
    state.earned.map((e) => e.id).sort(),
    ['all-plants', 'couture', 'double-digits', 'empire', 'first-delivery', 'first-plant', 'legend']
      .concat('riverbend', 'sommelier', 'warehouse')
      .sort(),
  )
  assert.deepEqual(earnedRecord(state, 'legend'), { id: 'legend', season: 1, day: 90, unseen: true })
  assert.ok(state.tally?.crops?.includes('wheat'))
  // Once a farm keeps count, loading it again adds nothing.
  assert.equal(restoreAchievements(state, farm), state)
})

test('achievements survive saving and a new season, but not a fresh start', () => {
  const farm: Farm = { ...initial(), contract: null, day: 90, served: everyone, deliveries: offers.length }
  const kept = { crops: ['wheat' as const], rushes: 2 }
  const state = award(
    { earned: [], languages: ['python'], tally: kept },
    ['first-delivery', 'polyglot'],
    farm,
  ).state
  // Clean rows, a streak and stored memory belong to the season that is over.
  const over = { clean: ['0:0'], week: { mornings: 6, delivered: true as const }, remembered: 4 }
  const current = save(farm, { ...state, tally: { ...kept, ...over } })
  assert.deepEqual(parseFarm(JSON.stringify(current)), current)
  const next = createNewSeasonSave(current, current.progress!, {
    name: 'Clover',
    rules: ['dry'],
    preserveCreatedAt: true,
  })
  assert.deepEqual(next.progress!.achievements, state)
  const second = next.progress!.farm
  const both = award(state, ['bailout'], second).state
  assert.deepEqual(
    resetAchievements(both, second).earned.map((e) => e.id),
    ['first-delivery', 'polyglot'],
  )
  assert.deepEqual(resetAchievements(state, farm), none)
})

test('damaged achievement records are rejected, newer ones are kept', () => {
  const entry = { id: 'bailout', season: 1, day: 3 }
  for (const earned of [
    [entry, entry],
    [{ ...entry, day: 0 }],
    [{ ...entry, season: 1.5 }],
    [{ ...entry, id: '' }],
    [{ ...entry, seed: 7 }],
    [null],
    'bailout',
  ])
    assert.ok(!validAchievements({ earned }), JSON.stringify(earned))
  assert.ok(!validAchievements(null))
  assert.ok(!validAchievements({ earned: [], languages: ['ruby'] }))
  for (const tally of [
    { crops: ['wheat', 'wheat'] },
    { crops: ['gold'] },
    { rushes: -1 },
    { remembered: 1.5 },
    { clean: ['0:0:0'] },
    { week: { mornings: 0 } },
    { week: null },
    [],
  ])
    assert.ok(!validAchievements({ earned: [], tally }), JSON.stringify(tally))
  const tally = { crops: ['wheat'], rushes: 2, clean: ['6:11'], week: { mornings: 3, delivered: true } }
  assert.ok(validAchievements({ earned: [], tally }))
  const future = { earned: [{ id: 'from-the-future', season: 1, unseen: true }] }
  assert.ok(validAchievements(future))
  assert.equal(unseenCount(future as Achievements), 0)
  assert.throws(() => parseFarm(JSON.stringify(save(initial(), { earned: [entry, entry] }))))
  // Saves from before achievements still load unchanged.
  assert.equal(parseFarm(JSON.stringify(save(initial()))).progress!.achievements, undefined)
})

test('the rack holds all 36 packets, and rare ones have a two-line title', () => {
  assert.equal(achievements.length, 36)
  assert.equal(new Set(achievements.map((a) => a.id)).size, 36)
  const sizes = shelves.map((shelf) => achievements.filter((a) => a.shelf === shelf).length)
  assert.deepEqual(sizes, [7, 7, 7, 5, 5, 5])
  for (const a of achievements) {
    assert.equal(a.tier === 'Oops', a.shelf === 'Secret packets')
    if (a.tier === 'Oops' || a.tier === 'Legend') assert.equal(a.title.length, 2, a.id)
  }
})

test('each achievement fits its packet', () => {
  assert.equal(new Set(achievements.map((a) => a.id)).size, achievements.length)
  for (const a of achievements) for (const line of a.title) assert.ok(line.length <= 12, line)
})
