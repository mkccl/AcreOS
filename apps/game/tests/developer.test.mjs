import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { developerEdit } from '../src/server/developer.server.ts'
import { parseFarm } from '../src/lib/saves.ts'
import { cashStatement, todayNet } from '../src/game/cashFlow.ts'
import { initial, plan, tomorrow, tractorModels, withRunLimits } from '../src/game/farm.ts'
import { calendar, crops } from '../src/game/crops.ts'
import { products } from '../src/game/industry.ts'
import { sown } from '../src/game/growing.ts'
import { offers, stored, unavailable } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'

const raw = (progress) => JSON.stringify({ name: 'Test', createdAt: 1, lastPlayedAt: 2, progress })
const start = () => ({ farm: initial('VALLEY', 2), code: 'print(1)', speed: 5, follow: true })
const edit = (action, progress = start()) =>
  parseFarm(developerEdit(raw(progress), action)).progress

test('map reset preserves editor work, removes assignments and restarts the current season', () => {
  const prior = edit({ preset: 'late' })
  prior.fieldId = 6
  prior.programs = [{ name: 'Test', fields: [6], code: 'print(1)', draft: 'print(2)' }]
  prior.activeFile = 'Test'
  prior.farm.season = 2
  prior.farm.rules = ['dry']
  const reset = edit('reset', prior)
  assert.deepEqual(reset.farm, { ...start().farm, season: 2, rules: ['dry'], workspace: true })
  assert.equal(reset.activeFile, 'Test')
  assert.equal(reset.programs[0].draft, 'print(2)')
  assert.deepEqual(reset.programs[0].fields, [])
  assert.equal(reset.fieldId, 0)
  assert.deepEqual(edit({ preset: 'fresh' }, reset).farm, { ...start().farm, workspace: true })
})

test('all buyers can take orders without completing the campaign or replacing the current order', () => {
  const state = start()
  state.farm.availableFrom.bakery = 5
  const buyers = edit('buyers', state)
  assert.ok(offers.every((offer) => !unavailable(buyers.farm, offer)))
  assert.deepEqual(buyers.farm.contract, state.farm.contract)
  assert.ok(buyers.farm.served.length < offers.length)
  assert.equal(buyers.farm.fields[0].greenhouse, false)
  const late = edit('unlock', buyers)
  assert.deepEqual(late.farm.ownedTractors, tractorModels)
  assert.equal(late.farm.fields.length, 7)
  assert.ok(
    late.farm.fields.every(
      (f) =>
        f.sensor &&
        f.turbo &&
        f.drill &&
        f.wide &&
        f.irrigation &&
        f.greenhouse &&
        f.lifter &&
        f.cutter &&
        f.picker &&
        f.rows.length === 12,
    ),
  )
  assert.deepEqual(edit('unlock', late), late)
  assert.equal(edit({ preset: 'early' }).farm.fields.length, 2)
  const mid = edit({ preset: 'mid' })
  assert.equal(mid.farm.fields.length, 3)
  assert.deepEqual(Object.keys(mid.farm.plants), products)
  const done = edit('finish', mid).farm
  assert.equal(done.plants.flour.stock, 4)
  assert.equal(tomorrow(done).plants.flour.stock, 4)
})

test('unlocking irrigation completes watering and keeps unrelated care progress', () => {
  const state = start()
  const rows = state.farm.fields[0].rows
  rows[0] = { ...sown(rows[0], 'wheat', 1, false), progress: { sections: [0] } }
  rows[1] = { ...sown(rows[1], 'wheat', 1, false), progress: { sections: [1], care: 'fertilize' } }
  const upgraded = edit('unlock', state).farm.fields[0].rows
  assert.equal(upgraded[0].moisture, 100)
  assert.equal(upgraded[0].progress, undefined)
  assert.deepEqual(upgraded[1].progress, rows[1].progress)
})

test('stress preset harvests on all seven tractors in real scheduled playback', async () => {
  const { farm, programs } = edit({ preset: 'stress' }, edit({ preset: 'stress' }))
  assert.equal(programs.length, 1)
  assert.equal(
    farm.fields.flatMap((f) => f.rows).filter((row) => row.state === 'growing').length,
    84,
  )
  const runners = { python: pythonRunner(await loadMicroPython()) }
  const steps = compilePlan(runners, 'farm.wait(1)', farm, { programs })
  assert.deepEqual(
    steps.filter((s) => s.error).map((s) => s.message),
    [],
  )
  const played = timeline(farm, steps).at(-1).step.state
  assert.equal(played.harvests, 84)
  assert.deepEqual(played.fields, steps.at(-1).state.fields)
  parseFarm(raw({ ...start(), farm: played, programs }))
})

test('time jumps run all overnight effects and weather overrides only one night', () => {
  const state = start()
  const field = state.farm.fields[0]
  field.last = 'entrance'
  field.rows[0] = { ...sown(field.rows[0], 'wheat', 1, false), moisture: 0 }
  const rain = edit({ weather: 'rain' }, state)
  assert.equal(rain.farm.fields[0].rows[0].state, 'ripe')
  const frost = edit({ weather: 'frost' }, state)
  assert.equal(frost.farm.fields[0].rows[0].readyDay, 4)
  const gale = edit({ weather: 'gale' }, rain)
  assert.equal(gale.farm.fields[0].minutes, 180)
  assert.equal(gale.farm.fields[0].rows[0].state, 'soil')
  for (const days of [1, 7, 30]) {
    let expected = gale.farm
    for (let i = 0; i < days; i++) expected = tomorrow(expected)
    assert.deepEqual(edit({ days }, gale).farm, JSON.parse(JSON.stringify(expected)))
  }
  for (const season of ['spring', 'summer', 'autumn', 'winter']) {
    const { day, seed } = edit({ season }, state).farm
    assert.ok(day > 1)
    assert.equal(calendar(day, seed).season, season)
    assert.equal(calendar(day, seed).seasonDay, 1)
  }
  const ripe = edit('grow', edit('expand', state))
  assert.equal(ripe.farm.fields[0].rows[0].state, 'ripe')
  assert.equal(ripe.farm.day, 1)
  assert.equal(ripe.farm.fields[0].rows.length, 12)
  assert.ok(edit('clear', ripe).farm.fields[0].rows.every((r) => r.state === 'soil'))
})

test('storage honors expiry, balance edits reconcile and arbitrary actions are rejected', () => {
  for (const crop of crops) {
    const farm = edit({ crop }).farm
    assert.equal(farm.stock[crop], 24)
    assert.equal(stored(farm), 24)
  }
  const zero = edit({ balance: 0 })
  assert.equal(zero.farm.balance, 0)
  assert.equal(todayNet(zero.farm), -1250)
  assert.equal(cashStatement(zero.farm).days[0].costs, 1250)
  assert.equal(edit({ balance: 100 }, zero).farm.balance, 100)
  for (const action of [
    { balance: -1 },
    { balance: 1.5 },
    { crop: 'nope' },
    { days: 500 },
    { weather: 'wind' },
    { preset: 'other' },
    { season: 'rain' },
    { balance: 45, days: 1 },
    null,
  ])
    assert.throws(() => edit(action))
})

test('only developer runs freeze the selected limits, including moves and return trips', () => {
  const progress = edit('fuel', edit('shift'))
  const limited = withRunLimits(progress.farm, progress.developerLimits)
  assert.throws(() => parseFarm(raw({ ...progress, farm: limited })))
  let farm = limited
  for (let i = 0; i < 60; i++) {
    farm = plan(farm, 'drive', '', 1).state
    farm = plan(farm, 'move', 'right', 1).state
    farm = plan(farm, 'park', '', 1).state
  }
  assert.equal(farm.fields[0].fuel, 60)
  assert.equal(farm.fields[0].minutes, 0)
  const normal = edit('fuel', edit('shift', progress))
  const drive = plan(withRunLimits(normal.farm, normal.developerLimits), 'drive', '', 1)
  const move = plan(drive.state, 'move', 'right', 1)
  assert.ok(move.state.fields[0].fuel < 60)
  assert.ok(move.state.fields[0].minutes > 0)
})
