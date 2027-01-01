import test from 'node:test'
import assert from 'node:assert/strict'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { calendar, cropInfo, inSeason } from '../src/game/crops.ts'
import {
  addEvents,
  beginEvents,
  eventTonight,
  MAX_EVENTS,
  notice,
  rushOrder,
  upcomingEvents,
} from '../src/game/events.ts'
import { initial, plan } from '../src/game/farm.ts'
import { deliver } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { newReport, recordCommit } from '../src/game/runReport.ts'
import { samplesFor } from '../src/game/scripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { parseFarm } from '../src/lib/saves.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const run = (farm, script, options) => compilePlan(runners, script, farm, options)
const many = (count) => Array.from({ length: count }, (_, i) => 'SEED-' + i)
const wait = (farm, days = 1) => plan(farm, 'wait', String(days), 0)

// A farm with three buyers, so events have begun on its current day.
function started(seed, perSeason = 2, day = 1) {
  const farm = { ...initial(seed, perSeason), day, contract: null, deliveries: 3, balance: 1500 }
  return beginEvents({ ...farm, served: ['bakery', 'stand', 'grocer'] })
}
// The same farm on the day an event strikes.
function onDayOf(kind, seed = 'CLOVER') {
  for (let day = 1; day < 200; day++) {
    const farm = { ...started(seed), day }
    if (eventTonight(farm, kind)) return farm
  }
  throw Error('No ' + kind)
}
const withRows = (farm, row, field = {}) => ({
  ...farm,
  fields: [
    { ...farm.fields[0], ...field, rows: farm.fields[0].rows.map((r) => ({ ...r, ...row })) },
  ],
})
const growing = (farm, moisture) => ({
  state: 'growing',
  crop: 'carrot',
  readyDay: farm.day + 2,
  moisture,
})
const ripe = (farm) => ({ state: 'ripe', crop: 'wheat', readyDay: farm.day })

/** Every event of a farm, in order, with the day it was first announced. */
function timeline(farm, days) {
  const seen = new Map()
  for (let day = farm.day; day < farm.day + days; day++)
    for (const event of upcomingEvents({ ...farm, day }))
      if (!seen.has(event.day)) seen.set(event.day, { ...event, announced: day })
  return [...seen.values()]
}

// Saves only store when events began, so changing these would change farms in progress.
test('a seed always brings the same events', () => {
  assert.deepEqual(
    timeline(started('CLOVER'), 40).map(({ kind, day, rush }) => [kind, day, rush?.crop]),
    [
      ['gale', 9, undefined],
      ['rush', 13, 'sunflower'],
      ['gale', 17, undefined],
      ['frost', 19, undefined],
      ['gale', 23, undefined],
      ['rush', 27, 'barley'],
      ['frost', 31, undefined],
      ['rush', 33, 'carrot'],
      ['gale', 38, undefined],
      ['rush', 40, 'soybean'],
    ],
  )
  assert.notDeepEqual(timeline(started('CLOVES'), 40), timeline(started('CLOVER'), 40))
})

test('events are spaced out and always get their full notice', () => {
  for (const seed of [undefined, ...many(100)])
    for (let perSeason = 1; perSeason <= MAX_EVENTS; perSeason++) {
      const events = timeline(started(seed, perSeason), 120)
      assert.ok(events.length >= 15 * perSeason)
      // The contract card, scripts and the save each hold one rush order.
      const rushes = events.filter((event) => event.rush)
      rushes.forEach(({ announced }, i) => assert.ok(!i || announced > rushes[i - 1].day))
      events.forEach((event, i) => {
        const label = [seed, perSeason, event.kind, event.day].join(' ')
        const { season, rain } = calendar(event.day, seed)
        assert.equal(event.day - event.announced, notice[event.kind], label)
        if (i) assert.ok(event.day - events[i - 1].day > 1, label)
        if (event.kind === 'frost') assert.ok(season !== 'summer' && !rain, label)
        if (!event.rush) return
        const info = cropInfo[event.rush.crop]
        assert.ok(info.unlock <= 3 && event.rush.crop !== 'potato', label)
        assert.ok(inSeason(event.rush.crop, event.announced), label)
        assert.ok(event.announced + info.days < event.day, label)
        assert.ok(event.rush.crates <= 6 * info.crates, label)
      })
    }
})

test('events wait for the third buyer and never reach farms without them', () => {
  for (const farm of [initial('CLOVER'), initial(), initial('CLOVER', 2)])
    for (let day = 1; day < 60; day++) assert.deepEqual(upcomingEvents({ ...farm, day }), [])
  assert.ok(!Object.hasOwn(initial('CLOVER'), 'events'))

  for (let day = 5; day < 33; day++) {
    const farm = { ...initial('CLOVER', 3), day, served: ['bakery', 'stand'], deliveries: 2 }
    farm.contract = { id: 'grocer', due: day }
    farm.stock = { ...farm.stock, carrot: 10 }
    const after = deliver(farm)
    assert.equal(after.events.from, day)
    for (const event of upcomingEvents(after)) assert.equal(event.day - day, notice[event.kind])
  }
  // An existing farm can add them without a surprise on the same night.
  const old = { ...started('CLOVER'), events: undefined, day: 30 }
  assert.deepEqual(addEvents(old).events, { perSeason: 2, from: 30 })
  assert.deepEqual(addEvents(initial('CLOVER')).events, { perSeason: 2 })
  const active = started('CLOVER')
  assert.equal(addEvents(active), active)
})

test('reloading, previewing and skipping days never change events', () => {
  for (const seed of many(5)) {
    let farm = started(seed, 3)
    const expected = timeline(farm, 30)
    const skipped = wait(farm, 30)
    const night = []
    for (let i = 0; i < 30; i++) {
      assert.deepEqual(
        upcomingEvents(farm),
        expected.filter((e) => e.announced <= farm.day && e.day >= farm.day).map(strip),
      )
      wait(farm, 5)
      const step = wait(JSON.parse(JSON.stringify(farm)))
      night.push(...(step.night ?? []))
      farm = step.state
    }
    assert.deepEqual(farm, skipped.state)
    assert.deepEqual(night, skipped.night)
  }
})
const strip = ({ announced, ...event }) => event

test('frost sets dry growing rows back two days and spares protected ones', () => {
  const farm = onDayOf('frost')
  const after = (row, field) => wait(withRows(farm, row, field))
  const hit = after(growing(farm, 69))
  assert.equal(hit.state.fields[0].rows[0].readyDay, farm.day + 4)
  assert.deepEqual(hit.night, ['Frost set 6 rows back 2 days'])
  for (const [moisture, field] of [
    [70, {}],
    [30, { irrigation: true }],
    [30, { greenhouse: true }],
  ]) {
    const safe = after(growing(farm, moisture), field)
    assert.equal(safe.state.fields[0].rows[0].readyDay, farm.day + 2)
    assert.deepEqual(safe.night, ['Frost did no damage'])
  }
  assert.equal(after(ripe(farm)).state.fields[0].rows[0].state, 'ripe')
  // The row keeps growing afterwards.
  const late = after({ ...growing(farm, 60), readyDay: farm.day + 1 })
  const grown = wait(late.state, 2).state
  assert.equal(grown.fields[0].rows[0].state, 'ripe')
})

test('a gale takes ripe rows and the morning of tractors left outside', () => {
  const farm = onDayOf('gale')
  const exposed = wait(withRows(farm, ripe(farm), { last: 0, greenhouse: true }))
  assert.ok(exposed.state.fields[0].rows.every((r) => r.state === 'soil'))
  assert.equal(exposed.state.fields[0].minutes, 180)
  assert.equal(exposed.night[0], 'Gale · 12 ripe crates lost · 1 tractor under repair until 09:00')
  const prepared = wait(withRows(farm, growing(farm, 60)))
  assert.equal(prepared.state.fields[0].rows[0].readyDay, farm.day + 2)
  assert.equal(prepared.state.fields[0].minutes, 0)
  assert.deepEqual(prepared.night, ['Gale did no damage'])
})

test('a farm that loses everything to a gale recovers with seed aid', () => {
  const farm = { ...onDayOf('gale'), balance: 0 }
  const after = wait(withRows(farm, ripe(farm), { last: 0 }), 2).state
  assert.ok(after.balance >= cropInfo.wheat.seed)
})

test('a rush order pays once beside the contract and expires quietly', () => {
  const farm = { ...onDayOf('rush'), contract: { id: 'grain', due: 300 } }
  const { crop, crates, reward } = rushOrder(farm).rush
  assert.ok(reward > crates * cropInfo[crop].price)
  const stock = (count) => ({ ...farm, stock: { ...farm.stock, [crop]: count } })
  assert.throws(() => plan(stock(crates - 1), 'rush', '', 0), /needs 1 more/)
  const { state } = plan(stock(crates + 1), 'rush', '', 0)
  assert.equal(state.balance, farm.balance + reward)
  assert.equal(state.stock[crop], 1)
  assert.deepEqual([state.served, state.contract], [farm.served, farm.contract])
  assert.equal(eventTonight(state, 'rush'), false)
  assert.throws(() => plan(state, 'rush', '', 0), /No rush order/)
  assert.deepEqual(wait(farm).night, ['Rush order expired'])
  assert.equal(wait(state).night, undefined)
  assert.equal(wait(farm).state.missed, farm.missed)
})

test('both languages read the same notices as the player', () => {
  const python = `for event in farm.events:
    print(event.kind, event.day, event.days_left, event.crop, event.crates, event.reward, event.sow_by)
print(farm.event_tonight(FarmEvent.Frost), farm.can_deliver_rush, field.rows[0].frost_safe)`
  const typescript = `for (const event of farm.events)
  print(event.kind, event.day, event.daysLeft, event.crop, event.crates, event.reward, event.sowBy)
print(farm.eventTonight(FarmEvent.Frost), farm.canDeliverRush, field.rows[0].frostSafe)`
  const words = (steps) =>
    steps.map((s) => s.message.replaceAll('None', 'null').toLowerCase()).join('\n')
  for (const kind of ['frost', 'gale', 'rush']) {
    const farm = withRows(onDayOf(kind), growing(onDayOf(kind), 60))
    const expected = upcomingEvents(farm).map(({ kind, day, rush }) =>
      [
        kind,
        day,
        day - farm.day,
        rush?.crop ?? 'null',
        rush?.crates ?? 'null',
        rush?.reward ?? 'null',
        rush ? day - cropInfo[rush.crop].days : 'null',
      ].join(' '),
    )
    expected.push(`${kind === 'frost'} false false`)
    assert.equal(words(run(farm, python)), expected.join('\n'))
    assert.equal(words(run(farm, typescript, { language: 'typescript' })), expected.join('\n'))
  }
  assert.throws(() => run(initial(), 'farm.event_tonight("hail")'), /FarmEvent\.Frost/)
  const before = onDayOf('rush')
  const { crop, crates } = rushOrder(before).rush
  before.stock = { ...before.stock, [crop]: crates }
  const ts = run(before, 'farm.deliverRush()', { language: 'typescript' }).at(-1).state
  assert.deepEqual(run(before, 'farm.deliver_rush()').at(-1).state, ts)
})

const program = (code, language = 'python') => [{ name: 'Routine', language, code, fields: [0] }]
function season(farm, code, days, language) {
  const steps = []
  for (let i = 0; i < days; i++) {
    steps.push(...run(farm, 'farm.wait(1)', { programs: program(code, language) }))
    farm = steps.at(-1).state
  }
  assert.deepEqual(
    steps.filter((s) => s.error).map((s) => s.message),
    [],
  )
  return { farm, steps }
}
const ready = samplesFor('python')['Prepare for events']
const swap = (code, from, to) => {
  assert.ok(code.includes(from), from)
  return code.replace(from, to)
}

test('the example handles events the same way in both languages', () => {
  const play = (language) =>
    season(started('SEED-3', 3), samplesFor(language)['Prepare for events'], 21, language).steps
  const actions = (steps) => steps.map(({ line, ...action }) => action)
  const steps = play('python')
  assert.deepEqual(actions(play('typescript')), actions(steps))
  assert.ok(steps.some((s) => s.kind === 'rush'))
})

// One routine, with and without its event checks. Nothing else differs.
test('a prepared script clearly beats the same script without event checks', () => {
  // Follow the best margin, so that neither farm floods the wheat market.
  const rotate = `for c in [Crop.Soybean, Crop.Oats, Crop.Barley, Crop.Pea, Crop.Sunflower, Crop.Carrot, Crop.Corn]:
    if farm.can_plant(c) and farm.margin(c) > farm.margin(crop):
        crop = c
`
  const heading = '# Plant for the rush order'
  const noRush = (code) =>
    swap(
      swap(code, 'orders[0] if orders else None', 'None'),
      'if farm.can_deliver_rush:',
      'if False:',
    )
  const prepared = swap(ready, heading, rotate + heading)
  const weather = noRush(prepared)
  const unprepared = swap(
    swap(weather, 'farm.event_tonight(FarmEvent.Frost)', 'False'),
    'farm.event_tonight(FarmEvent.Gale)',
    'False',
  )
  const total = { prepared: 0, weather: 0, unprepared: 0 }
  for (const seed of many(3)) {
    const cash = (code) => season(started(seed), code, 56).farm.balance
    const result = {
      prepared: cash(prepared),
      weather: cash(weather),
      unprepared: cash(unprepared),
    }
    for (const key in total) total[key] += result[key]
    assert.ok(result.prepared > result.unprepared, seed)
    // Ignoring events costs money, but the farm still earns.
    assert.ok(result.unprepared > 1500, seed)
  }
  assert.ok(total.prepared > total.unprepared * 1.25, JSON.stringify(total))
  assert.ok(total.weather > total.unprepared, JSON.stringify(total))
})

test('run reports name what an event did overnight', () => {
  const farm = onDayOf('frost')
  const before = withRows(farm, growing(farm, 60))
  const report = newReport()
  recordCommit(report, before, wait(before))
  assert.deepEqual(report.days[0].events, ['Frost set 6 rows back 2 days'])
})

test('saves keep events and reject impossible ones', () => {
  const save = (farm, extra) =>
    JSON.stringify({
      name: 'Farm',
      createdAt: 1,
      lastPlayedAt: 1,
      ...extra,
      progress: { farm, code: '', speed: 1, follow: true },
    })
  const farm = started('CLOVER')
  assert.deepEqual(parseFarm(save(farm, { events: 2 })).progress.farm, farm)
  parseFarm(save(initial('CLOVER', 2)))
  parseFarm(save(initial('CLOVER')))
  const rushed = plan(
    { ...onDayOf('rush'), stock: { ...farm.stock, ...Object.fromEntries([rushStock()]) } },
    'rush',
    '',
    0,
  ).state
  parseFarm(save(rushed))
  for (const events of [
    null,
    {},
    { perSeason: 9, from: 1 },
    { perSeason: 2 },
    { perSeason: 2, from: 2 },
    { perSeason: 2, from: 1, rushed: 99 },
  ])
    assert.throws(() => parseFarm(save({ ...farm, events })), /Invalid save/)
  assert.throws(() => parseFarm(save({ ...initial(), events: { perSeason: 2, from: 1 } })))
  assert.throws(() => parseFarm(save(farm, { events: 9 })), /Invalid save/)
})
function rushStock() {
  const { crop, crates } = rushOrder(onDayOf('rush')).rush
  return [crop, crates]
}
