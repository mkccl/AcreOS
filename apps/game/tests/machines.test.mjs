import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  assignHarvester,
  buyHarvester,
  dispatchHarvester,
  equipTractor,
  initial,
  plan,
  purchase,
  seedReserve,
  tomorrow,
  withRunLimits,
  worksDuringMove,
} from '../src/game/farm.ts'
import { upkeep } from '../src/game/growing.ts'
import {
  buyMachine,
  commitMachine,
  machineById,
  machinePrice,
  machines,
  machineView,
  MAX_EXTRA_MACHINES,
  renameMachine,
  tractorId,
  transferTractor,
  validMachines,
} from '../src/game/machines.ts'
import { parseFarm } from '../src/lib/saves.ts'

function ready() {
  return {
    ...initial(),
    balance: 100_000,
    served: ['bakery', 'stand', 'grocer'],
    deliveries: 3,
    contract: null,
  }
}

function loaded(farm) {
  return parseFarm(
    JSON.stringify({
      name: 'Crew',
      createdAt: 1,
      lastPlayedAt: 1,
      progress: { farm, code: '', speed: 5, follow: true },
    }),
  ).progress.farm
}

function ripe(field, rowIndex, crop = 'wheat') {
  Object.assign(field.rows[rowIndex], { state: 'ripe', crop, readyDay: 1, moisture: 40 })
}

test('the initial roster needs no migration and protects the seed budget on every purchase', () => {
  const farm = initial()
  assert.deepEqual(
    machines(farm).map((u) => [u.id, u.name]),
    [
      ['tractor-1', 'A84–01'],
      ['harvester-grain', 'Grain combine'],
    ],
  )
  assert.equal(machineView(farm, 'tractor-1', 0), farm)
  assert.equal(machineView(farm, 'harvester-grain', 0), farm)
  assert.deepEqual(loaded(farm), farm)
  assert.throws(() => buyMachine(ready(), 'carrot', 0), /Unlock/)
  assert.throws(() => buyMachine(ready(), 'heavy', 0), /Unlock/)
  assert.throws(() => buyMachine(ready(), 'a84', 1), /owned field/)
  for (const model of ['a84', 'grain']) {
    const price = machinePrice(model)
    const budget = price + seedReserve(farm)
    assert.ok(price > 0)
    assert.throws(() => buyMachine({ ...farm, balance: budget - 1 }, model, 0), /seed/)
    const next = buyMachine({ ...farm, balance: budget }, model, 0)
    assert.equal(next.balance, seedReserve(farm))
    assert.equal(next.cashFlow.at(-1).purchases, price)
    assert.equal(machines(next).length, 3)
    assert.deepEqual(loaded(next), next)
  }
  assert.equal(machines(farm).length, 2)
  let full = ready()
  for (let i = 0; i < MAX_EXTRA_MACHINES; i++) full = buyMachine(full, 'a84', 0)
  assert.throws(() => buyMachine(full, 'grain', 0), /yard is full/)
  full = buyHarvester(purchase(full, 0, 'field'), 'carrot')
  assert.equal(validMachines(full), true)
  assert.equal(new Set(machines(full).map((m) => m.id)).size, machines(full).length)
})

test('custom names and tractor identities survive upgrades, land purchases, transfers and reload', () => {
  let farm = renameMachine(ready(), 'tractor-1', 'Storm')
  farm = equipTractor(farm, 0, 'compact')
  farm = buyMachine(farm, 'compact', 0)
  const extra = machines(farm).find((m) => !m.primary)
  farm = purchase(farm, 0, 'field')
  farm = equipTractor(farm, 1, 'heavy')
  farm = renameMachine(farm, extra.id, 'Courier')
  assert.throws(() => renameMachine(farm, extra.id, 'storm'), /already in use/)
  assert.throws(() => renameMachine(farm, extra.id, 'harvester-grain'), /label/)
  assert.throws(() => renameMachine(farm, extra.id, 'Grain combine 2'), /label/)
  assert.throws(() => renameMachine(farm, extra.id, 'A84–01'), /label/)
  assert.throws(() => renameMachine(farm, extra.id, 'C65—02'), /label/)
  assert.throws(() => renameMachine(farm, extra.id, '   '), /name/)
  assert.throws(() => transferTractor(farm, 'harvester-grain', 1), /shared/)
  assert.throws(() => machineView(farm, 'tractor-1', 1), /Transfer/)
  assert.throws(() => commitMachine(farm, farm, extra.id, 1), /Transfer/)
  Object.assign(farm.fields[0], { priority: 3, minutes: 170, fuel: 51, tool: 'sprayer' })
  Object.assign(farm.fields[1], { turbo: true, minutes: 219, fuel: 23, tool: 'seeder' })
  ripe(farm.fields[0], 0)
  const away = plan(farm, 'drive', '', 1, 0).state
  assert.throws(() => transferTractor(away, 'tractor-1', 1), /Park/)
  assert.throws(() => transferTractor(away, 'tractor-2', 0), /Park/)
  const swapped = loaded(transferTractor(farm, 'tractor-1', 1))
  assert.deepEqual(swapped.fields.map(tractorId), ['tractor-2', 'tractor-1'])
  assert.deepEqual(
    swapped.fields.map((f) => [f.minutes, f.fuel, f.tool]),
    [
      [219, 23, 'seeder'],
      [170, 51, 'sprayer'],
    ],
  )
  assert.equal(swapped.fields[0].turbo, false)
  assert.equal(swapped.fields[0].priority, 3)
  assert.equal(swapped.fields[0].rows[0].state, 'ripe')
  assert.equal(swapped.fields[1].turbo, true)
  assert.equal(machineById(swapped, 'tractor-1').name, 'Storm')
  assert.equal(machineById(swapped, 'tractor-1').model, 'compact')
  const moved = transferTractor(swapped, extra.id, 1)
  assert.equal(machineById(moved, extra.id).fieldId, 1)
  assert.equal(machineById(moved, extra.id).name, 'Courier')
  assert.equal(machineById(farm, extra.id).fieldId, 0)
})

test('an extra tractor pays for each section, drives and stops without disturbing its field tractor', () => {
  const farm = buyMachine(ready(), 'a84', 0)
  Object.assign(farm.fields[0], {
    last: 2,
    position: 3,
    pendingSection: 2,
    lastDirection: 1,
    fuel: 3,
    minutes: 718,
  })
  farm.fields[0].rows[0].state = 'tilled'
  const extra = machines(farm).find((u) => !u.primary)
  let state = farm
  for (const [action, value] of [
    ['attach', 'seeder'],
    ['drive', ''],
    ['move', '0'],
    ['move', 'right'],
    ['work', '0'],
  ]) {
    const view = machineView(state, extra.id, 0)
    const changed = plan(view, action, value, 1, 0, 'wheat')
    state = loaded(commitMachine(state, changed.state, extra.id, 0))
    assert.deepEqual({ ...state.fields[0], rows: farm.fields[0].rows }, farm.fields[0])
  }
  assert.deepEqual(state.fields[0].rows[0].progress, { sections: [0], seed: 'wheat' })
  assert.equal(state.balance, farm.balance - 25)
  assert.deepEqual(machineById(state, extra.id), {
    ...extra,
    metres: 8,
    minutes: 19,
    tool: 'seeder',
    fuel: 59.6,
    parked: false,
  })
  const field = machineView(state, extra.id, 0).fields[0]
  assert.equal(field.last, 0)
  assert.equal(field.position, 1)
  assert.equal(field.pendingSection, undefined)
  assert.equal(tomorrow(state, 'gale').extraTractors[0].minutes, 180)
  assert.equal(tomorrow(state, 'rain').extraTractors[0].minutes, 0)
  assert.equal(tomorrow(state, 'rain').extraTractors[0].fuel, 60)
  assert.equal(tomorrow(state, 'rain').extraTractors[0].distance, 8)
  const unlimited = withRunLimits(state, { fuel: true, shift: true })
  assert.equal(unlimited.extraTractors[0].minutes, 0)
  assert.equal(unlimited.extraTractors[0].fuel, 60)
})

test('ordered harvester trips reject duplicates, incompatible crops and unripe rows before dispatch', () => {
  const farm = buyHarvester(ready(), 'carrot')
  for (const i of [1, 3, 5]) ripe(farm.fields[0], i)
  ripe(farm.fields[0], 2, 'carrot')
  const dispatch = (rows) => dispatchHarvester(farm, 0, 'grain', 2, undefined, rows)
  assert.throws(() => dispatch([]), /at least one/)
  assert.throws(() => dispatch([1, 1]), /only once/)
  assert.throws(() => dispatch([1, 2]), /Carrot top-lifter/)
  assert.throws(() => dispatch([3, 0]), /not ready/)
  assert.throws(() => dispatch([3, 6]), /Choose rows/)
  const steps = dispatch([5, 1])
  assert.deepEqual(
    steps.filter((s) => s.kind === 'work' && s.section === 0).map((s) => s.worked),
    [[5], [1]],
  )
  const end = steps.at(-1).state
  assert.equal(end.stock.wheat, 2)
  assert.equal(end.fields[0].rows[3].state, 'ripe')
  assert.equal(end.fleet.grain.minutes, 26)
  assert.equal(farm.fleet, undefined)
})

test('additional harvesters keep service, fuel, stops and operating costs independent of a scheduled base unit', () => {
  let farm = assignHarvester(ready(), 'grain', 0)
  farm.fleet.grain.cost = 7
  farm = buyMachine(farm, 'grain', 0)
  farm = buyMachine(buyHarvester(farm, 'corn'), 'corn', 0)
  farm = buyMachine(farm, 'grain', 0)
  const id = 'harvester-grain-3'
  const log = farm.extraHarvesters[2].log
  log.metres = 1000
  log.fuel = 0
  const base = structuredClone(farm.fleet)
  ripe(farm.fields[0], 3)
  const trip = (f) => dispatchHarvester(machineView(f, id, 0), 0, 'grain', 1, 'wheat')
  const half = trip(farm).find((s) => s.section === 1)
  const cut = loaded(commitMachine(farm, half.state, id, 0))
  assert.deepEqual(cut.fleet, base)
  assert.equal(cut.stock.wheat, 0)
  assert.equal(cut.extraHarvesters[0].log.minutes, 0)
  assert.equal(cut.extraHarvesters[2].log.minutes, 60)
  assert.equal(cut.extraHarvesters[2].log.metres, 1016)
  assert.equal(cut.extraHarvesters[2].log.cost, 25)
  const after = loaded(commitMachine(cut, trip(cut).at(-1).state, id, 0))
  assert.deepEqual(after.fleet, base)
  assert.equal(after.stock.wheat, 1)
  assert.equal(after.extraHarvesters[2].log.minutes, 79)
  assert.equal(after.extraHarvesters[2].log.metres, 1040)
  assert.equal(after.extraHarvesters[2].log.fuel, 69)
  assert.equal(after.extraHarvesters[2].log.cost, 28)
  assert.equal(upkeep(after), upkeep(farm) + 28)
  assert.equal(upkeep(machineView(after, id, 0)), upkeep(after))
  const next = tomorrow(after)
  assert.equal(after.balance - next.balance, upkeep(after))
  assert.deepEqual(next.extraHarvesters[2].log, { minutes: 0, fuel: 72, cost: 0, metres: 1040 })
  assert.equal(next.fleet.grain.morning, 0)
  const unlimited = withRunLimits(after, { fuel: true, shift: true })
  assert.deepEqual(unlimited.extraHarvesters[2].log, {
    minutes: 0,
    fuel: 72,
    cost: 28,
    metres: 1040,
  })
})

test('extra machine projection restores absence of the base record when it has never worked', () => {
  const farm = buyMachine(ready(), 'grain', 0)
  ripe(farm.fields[0], 0)
  const id = 'harvester-grain-2'
  const view = machineView(farm, id, 0)
  assert.deepEqual(commitMachine(farm, view, id, 0), farm)
  const result = dispatchHarvester(view, 0, 'grain', 1, 'wheat').at(-1).state
  const end = commitMachine(farm, result, id, 0)
  assert.equal(Object.hasOwn(end, 'fleet'), false)
  assert.equal(machineById(end, 'harvester-grain').minutes, 0)
  assert.equal(machineById(end, id).minutes, 21)
})

test('roster rejects corrupt identities, ownership, poses, logs and priorities on load', () => {
  const farm = buyMachine(buyMachine(purchase(ready(), 0, 'field'), 'a84', 1), 'grain', 1)
  for (const corrupt of [
    (f) => (f.fields[1].tractorNumber = 1),
    (f) => (f.fields[1].priority = 0),
    (f) => (f.fields[1].priority = 1.5),
    (f) => (f.fields[1].priority = 100),
    (f) => (f.extraTractors = null),
    (f) => (f.extraTractors[0] = false),
    (f) => (f.extraTractors[0].fuel = 61),
    (f) => (f.extraTractors[0].fieldId = 2),
    (f) => (f.extraTractors[0].tractor = 'heavy'),
    (f) => (f.extraTractors[0].distance = 1),
    (f) => (f.extraTractors[0].tool = 'harvester'),
    (f) => (f.extraTractors[0].last = 100),
    (f) => (f.extraHarvesters[0].log = null),
    (f) => (f.extraHarvesters[0].kind = 'carrot'),
    (f) => (f.extraHarvesters[0].log.metres = 5),
    (f) => (f.extraHarvesters[0].log.cost = -1),
    (f) => (f.extraHarvesters[0].log.morning = 0),
    (f) => (f.machineNames = { 'tractor-999': 'Lost' }),
    (f) => (f.machineNames = { 'tractor-1': 'Big', 'tractor-2': 'big' }),
  ]) {
    const bad = structuredClone(farm)
    corrupt(bad)
    assert.equal(validMachines(bad), false)
    assert.throws(() => loaded(bad), /Invalid save/)
  }
})

test('tractor actions pair only inside the same scoped machine job', () => {
  const field = ready().fields[0]
  const move = {
    kind: 'move',
    field: 0,
    value: 'right',
    program: 'Plant',
    jobId: 1,
    machineId: 'tractor-8',
    vehicle: { from: field, to: field },
  }
  const work = { ...move, kind: 'work' }
  assert.equal(worksDuringMove(move, work), true)
  assert.equal(worksDuringMove(move, { ...work, jobId: 2 }), false)
  assert.equal(worksDuringMove(move, { ...work, machineId: 'tractor-1' }), false)
})
