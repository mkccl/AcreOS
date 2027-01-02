import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { editDraft, loadDraft, selectDraft } from '../src/game/drafts.ts'
import { samplesFor } from '../src/game/scripts.ts'
import {
  position,
  currentRow,
  passDirection,
  equipTractor,
  initial,
  MAX_PROGRAMS,
  plan,
  purchase,
  SHIFT_MINUTES,
  tomorrow,
} from '../src/game/farm.ts'
import { offers, sell, storeCrop } from '../src/game/market.ts'
import { haul, setRoute } from '../src/game/logistics.ts'
import {
  isSlot,
  nextSlot,
  readFarm,
  readMenuSaves,
  slotArt,
  slotId,
  slotLabel,
  writeFarm,
} from '../src/lib/saves.ts'

const slots = ['sprout', 'carrot', 'wheat']

const storage = new Map<string, string>()
const farm = { name: 'Hawthorn', createdAt: 100, lastPlayedAt: 100 }
const [first, second] = slots
const legacy = {
  rows: ['soil', 'tilled', 'growing', 'ripe', 'ripe', 'soil', 'soil', 'soil'],
  day: 14,
  balance: 2345,
  harvests: 85,
  distance: 9720,
  turbo: true,
  tool: 'harvester',
  last: 5,
}

beforeEach(() => {
  storage.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return storage.size
      },
      key: (index: number) => [...storage.keys()][index] ?? null,
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  })
})

test('renaming and deleting a farm leave other slots intact', () => {
  const farms = slots.map((slot) => ({ ...farm, name: slot }))
  slots.forEach((slot, index) => writeFarm(slot, null, farms[index]))
  writeFarm(first, farms[0], farm)
  assert.deepEqual(readFarm(first), farm)
  writeFarm(first, farm, null)
  assert.deepEqual(slots.map(readFarm), [null, ...farms.slice(1)])
})

test('players can keep any number of farms, listed most recent first', () => {
  storage.set('acreos:other', '1')
  storage.set('acreos:save:v1:unknown', '{}')
  const created: string[] = []
  for (let i = 1; i <= 25; i++) {
    const slot = nextSlot(created)
    assert.equal(slot, slotId(i))
    assert.ok(isSlot(slot))
    writeFarm(slot, null, { ...farm, lastPlayedAt: i })
    created.push(slot)
  }
  assert.deepEqual(created.slice(0, 4), ['sprout', 'carrot', 'wheat', 'slot-4'])
  const { entries, latest, blocked } = readMenuSaves()
  assert.equal(blocked, false)
  assert.deepEqual(
    entries.map((e) => e.slot),
    created.slice().reverse(),
  )
  assert.equal(latest?.slot, 'slot-25')
  assert.equal(nextSlot(['slot-12']), 'slot-13')
  assert.equal(slotLabel('sprout'), 'Slot 01')
  assert.equal(slotLabel('slot-12'), 'Slot 12')
  assert.equal(slotArt('wheat'), '/menu/wheat.svg')
  for (const bad of ['', 'other', 'slot-3', 'slot-04', 'slot-4x', 'slot-1234567890', 4, null])
    assert.equal(isSlot(bad), false)
})

test('stale tabs cannot create over or delete a changed save', () => {
  writeFarm(second, null, farm)
  assert.throws(() => writeFarm(second, null, farm), /Save changed/)
  const newer = { ...farm, lastPlayedAt: 200 }
  writeFarm(second, farm, newer)
  assert.throws(() => writeFarm(second, farm, null), /Save changed/)
  assert.deepEqual(readFarm(second), newer)
})

test('unreadable saves stay intact while other slots remain available', () => {
  writeFarm(first, null, farm)
  const [key] = storage.keys()
  for (const raw of ['{', '{}', JSON.stringify({ ...farm, lastPlayedAt: 1e30 })]) {
    storage.set(key, raw)
    assert.throws(() => readFarm(first))
    assert.throws(() => writeFarm(first, null, farm))
    assert.equal(storage.get(key), raw)
  }
  writeFarm(second, null, farm)
  assert.deepEqual(readFarm(second), farm)
})

test('existing slots accept game progress and retain it across renames', () => {
  writeFarm(first, null, farm)
  writeFarm(second, null, farm)
  const progress = { farm: initial(), code: 'farm.wait(2)', speed: 5, follow: false }
  const played = { ...farm, progress }
  writeFarm(first, farm, played)
  writeFarm(first, played, { ...played, name: 'Foxglove' })
  assert.deepEqual(readFarm(first)?.progress, progress)
  assert.deepEqual(readFarm(second), farm)
  assert.throws(
    () => writeFarm(first, played, { ...played, progress: { ...progress, speed: 10 } }),
    /Save changed/,
  )
  assert.equal(readFarm(first)?.name, 'Foxglove')
})

test('a legacy entrance save with an odd pass count resumes on the left', () => {
  const legacy = initial()
  Object.assign(legacy.fields[0], { last: 'entrance', distance: 40 })
  const code = 'tractor.move(Direction.Down)'
  writeFarm(first, null, { ...farm, progress: { farm: legacy, code, speed: 5, follow: true } })
  const stored = readFarm(first)!.progress!
  assert.equal(stored.code, code)
  const row = plan(stored.farm, 'move', 'down', 1).state
  assert.equal(position(row.fields[0]), 0)
  const moved = plan(row, 'move', 'right', 2).state
  assert.equal(position(moved.fields[0]), 1)
})

test('a save preserves partial coverage and the last unworked move', () => {
  const aligned = plan(plan(initial(), 'drive', '', 1).state, 'move', 'down', 1).state
  const moved = plan(aligned, 'move', 'right', 2).state
  const worked = plan(moved, 'work', '1', 3).state
  const next = plan(worked, 'move', 'right', 4).state
  const progress = { farm: next, code: 'tractor.work()', speed: 5, follow: true }
  writeFarm(first, null, { ...farm, progress })
  const restored = readFarm(first)!.progress!.farm
  const field = restored.fields[0]
  assert.equal(currentRow(field), 1)
  assert.equal(position(field), 2)
  assert.deepEqual(field.rows[1].progress?.sections, [0])
  const finished = plan(restored, 'work', '1', 1).state.fields[0]
  assert.deepEqual(finished.rows[1].progress?.sections, [0, 1])
  assert.equal(position(finished), 2)
  assert.equal(finished.rows[1].state, 'soil')
})

test('corrupt game data cannot be silently replaced by a fresh field', () => {
  writeFarm(first, null, farm)
  const [key] = storage.keys()
  const progress = { farm: initial(), code: '', speed: 1, follow: true }
  for (const invalid of [
    null,
    { ...progress, farm: { ...progress.farm, ownedTractors: [] } },
    { ...progress, farm: { ...progress.farm, ownedTractors: ['a84', 'unknown'] } },
    { ...progress, farm: { ...progress.farm, ownedTractors: ['a84', 'a84'] } },
    {
      ...progress,
      farm: { ...progress.farm, fields: [{ ...progress.farm.fields[0], tractor: 'heavy' }] },
    },
    {
      ...progress,
      farm: { ...progress.farm, fields: [{ ...progress.farm.fields[0], aligned: 1 }] },
    },
    { ...progress, speed: 0 },
    { ...progress, backup: 1 },
    { ...progress, farm: { ...initial(), stubble: [6] } },
    { ...progress, farm: { ...legacy, stubble: [1] } },
    { ...progress, farm: { ...legacy, stubble: [8] } },
    { ...progress, farm: { ...initial(), rows: ['soil'] } },
    { ...progress, farm: { ...legacy, rows: ['soil'] } },
    { ...progress, farm: { ...legacy, rows: [...legacy.rows.slice(1), 'broken'] } },
    { ...progress, farm: { ...legacy, last: 8 } },
    { ...progress, farm: { ...legacy, balance: -1 } },
    { ...progress, farm: { ...legacy, fields: [] } },
  ]) {
    const raw = JSON.stringify({ ...farm, progress: invalid })
    storage.set(key, raw)
    assert.throws(() => readFarm(first), /Invalid save/)
    assert.throws(() => writeFarm(first, null, farm), /Invalid save/)
    assert.equal(storage.get(key), raw)
  }
})

test('old saves keep planted wheat, tractor progress and editor settings until the next write', () => {
  const key = 'acreos:save:v1:' + first
  const editor = { code: 'farm.wait(1)', speed: 10, follow: false }
  const raw = JSON.stringify({ ...farm, progress: { ...editor, farm: legacy } })
  storage.set(key, raw)
  const loaded = readFarm(first)
  assert.ok(loaded?.progress)
  const { farm: game, ...settings } = loaded.progress
  assert.deepEqual(settings, editor)
  assert.deepEqual(game.contract, { id: 'bakery', due: 16 })
  assert.deepEqual(game.stock, initial().stock)
  assert.equal(game.fields.length, 1)
  const field = game.fields[0]
  assert.deepEqual(
    field.rows.map((r) => r.state),
    legacy.rows,
  )
  assert.deepEqual(
    field.rows.map((r) => r.crop),
    [null, null, 'wheat', 'wheat', 'wheat', null, null, null],
  )
  assert.deepEqual(
    field.rows.map((r) => r.readyDay),
    [0, 0, 15, 14, 14, 0, 0, 0],
  )
  assert.equal(field.minutes, 0)
  assert.deepEqual(field.stubble, [])
  assert.equal(tomorrow(game).fields[0].rows[2].state, 'ripe')
  for (const key of ['day', 'balance', 'harvests'] as const) assert.equal(game[key], legacy[key])
  for (const key of ['last', 'distance', 'tool', 'turbo'] as const)
    assert.equal(field[key], legacy[key])
  const secondTab = readFarm(first)
  assert.deepEqual(secondTab, loaded)
  assert.equal(storage.get(key), raw)
  const renamed = { ...loaded, name: 'Wheatsheaf' }
  writeFarm(first, loaded, renamed)
  assert.deepEqual(JSON.parse(storage.get(key)!), renamed)
  assert.throws(() => writeFarm(first, secondTab, null), /Save changed/)
  assert.deepEqual(readFarm(first), renamed)
})

test('harvested rows from single-field saves retain stubble after migration', () => {
  const progress = { farm: { ...legacy, stubble: [0, 5] }, code: '', speed: 5, follow: true }
  storage.set('acreos:save:v1:' + first, JSON.stringify({ ...farm, progress }))
  const migrated = readFarm(first)!
  assert.deepEqual(migrated.progress?.farm.fields[0].stubble, [0, 5])
  writeFarm(first, migrated, migrated)
  assert.deepEqual(readFarm(first), migrated)
})

test('multi-field saves from before the stubble change still open and keep their assignments', () => {
  const game = purchase(
    { ...initial(), balance: 5000, deliveries: 2, served: ['bakery', 'stand'] },
    0,
    'field',
  )
  const programs = [{ name: 'Morning', code: 'print(farm.day)', fields: [1] }]
  const progress = { farm: game, fieldId: 1, programs, code: 'print(1)', speed: 5, follow: true }
  const raw = JSON.stringify({ ...farm, progress }, (k, v) =>
    ['stubble', 'ownedTractors', 'fuel', 'tractor'].includes(k) ? undefined : v,
  )
  const key = 'acreos:save:v1:' + first
  storage.set(key, raw)
  const loaded = readFarm(first)!
  assert.deepEqual(loaded.progress, progress)
  assert.equal(storage.get(key), raw)
  writeFarm(first, loaded, loaded)
  assert.deepEqual(readFarm(first), loaded)
})

test('multi-field programs, stock and equipment round-trip within one slot', () => {
  let game = { ...initial(), balance: 30_000, deliveries: 2, served: ['stand', 'bakery'] }
  for (const item of ['field', 'sensor', 'wide', 'irrigation', 'greenhouse', 'silo'] as const) {
    game = purchase(game, game.fields.length - 1, item)
  }
  game = equipTractor(equipTractor(game, 0, 'compact'), 1, 'heavy')
  game.fields[1].fuel = 2
  game.fields[1].minutes = SHIFT_MINUTES
  game.fields[1].tool = 'sprayer'
  game.stock.wheat = 30
  const progress = {
    farm: game,
    code: '',
    backup: 'print("My previous draft")',
    speed: 2,
    follow: false,
    fieldId: 1,
    programs: [
      { name: 'Morning', code: 'print(farm.day)', fields: [0, 1] },
      { name: 'Spare', code: 'print(farm.balance)', fields: [] },
    ],
  }
  writeFarm(first, null, { ...farm, progress })
  writeFarm(second, null, farm)
  assert.deepEqual(readFarm(first)?.progress, progress)
  assert.equal(readFarm(second)?.progress, undefined)
})

for (const language of ['python', 'typescript'] as const) {
  test(language + ' undoing a replacement keeps the custom draft through the next load', () => {
    const scripts = samplesFor(language)
    const original = { language, code: 'print("Handwritten")' }
    const routine = scripts['Daily routine']
    const loaded = loadDraft(original, routine)
    const changed = editDraft(loaded, routine.replace('Crop.Wheat', 'Crop.Carrot'), routine)
    assert.equal(changed.loadedScript, false)
    const undone = editDraft(changed, routine, routine)
    assert.equal(undone.loadedScript, true)
    const harvest = loadDraft(undone, scripts.Harvest)
    assert.equal(harvest.backup, original.code)
    const next = { ...farm, progress: { ...harvest, farm: initial(), speed: 5, follow: true } }
    writeFarm(first, null, next)
    assert.equal(readFarm(first)?.progress?.backup, original.code)
    assert.equal(loadDraft(changed, scripts.Harvest).backup, changed.code)
    assert.equal(loadDraft(original, original.code), original)
  })
}

test('switching languages preserves drafts, backups and program languages across reloads', () => {
  const legacyDraft = { code: 'print(42)', backup: 'print(9)' }
  const typed = selectDraft(legacyDraft, 'typescript', 'const x = 1;')
  const loaded = loadDraft(
    { ...typed, code: 'console.log(42)', loadedScript: false },
    'farm.wait()',
  )
  const progress = {
    ...loaded,
    farm: initial(),
    speed: 5,
    follow: true,
    programs: [
      { name: 'Old', fields: [], code: 'print(42)' },
      { name: 'New', fields: [0], code: 'console.log(1)', language: 'typescript' as const },
    ],
  }
  writeFarm(first, null, { ...farm, progress })
  const restored = readFarm(first)!.progress!
  assert.deepEqual(restored, progress)
  assert.equal(restored.language, 'typescript')
  assert.equal(restored.backup, 'console.log(42)')
  const { language, code, backup, loadedScript, otherDrafts } = restored
  const python = selectDraft({ language, code, backup, loadedScript, otherDrafts }, 'python', '')
  assert.equal(python.code, legacyDraft.code)
  assert.equal(python.backup, legacyDraft.backup)
  assert.deepEqual(selectDraft(python, 'typescript', ''), loaded)
})

test('malformed editor and program languages cannot overwrite a save', () => {
  writeFarm(first, null, farm)
  const progress = { farm: initial(), speed: 5, follow: true, code: '' }
  for (const invalid of [
    { language: 'unknown' },
    { otherDrafts: { python: { code: 'duplicate' } } },
    { otherDrafts: { typescript: { code: 123 } } },
    { otherDrafts: { bad: { code: '' } } },
    { programs: [{ name: 'Test', fields: [0], code: 'print(1)', language: 'bad' }] },
  ]) {
    const next = JSON.parse(JSON.stringify({ ...farm, progress: { ...progress, ...invalid } }))
    assert.throws(() => writeFarm(first, farm, next), /Invalid save/)
    assert.deepEqual(readFarm(first), farm)
  }
})

test('broken schedules and invalid farm states never replace a playable save', () => {
  const f = initial()
  const field = f.fields[0]
  const rows = field.rows.slice(1)
  const program = { name: 'Morning', code: 'print(farm.day)', fields: [0] }
  const progress = { farm: f, code: '', speed: 5, follow: true }
  writeFarm(first, null, farm)
  for (const invalid of [
    { fieldId: 1 },
    { programs: [program, { ...program, fields: [] }] },
    { programs: [program, { ...program, name: 'Other' }] },
    { programs: [{ ...program, fields: [1] }] },
    { programs: [{ ...program, fields: [0, 0] }] },
    { programs: [{ ...program, code: '  ' }] },
    { programs: [{ ...program, code: '#'.repeat(12_001) }] },
    { programs: [{ ...program, name: ' ' }] },
    { programs: [{ ...program, name: 'a'.repeat(41) }] },
    {
      programs: Array.from({ length: MAX_PROGRAMS + 1 }, (_, i) => ({
        ...program,
        name: String(i),
        fields: [],
      })),
    },
    { farm: { ...f, stock: { ...f.stock, corn: -1 } } },
    { farm: { ...f, stock: { ...f.stock, wheat: 25 } } },
    { farm: { ...f, served: ['unknown'], deliveries: 1 } },
    { farm: { ...f, served: ['stand', 'stand'], deliveries: 2 } },
    { farm: { ...f, availableFrom: { bakery: -10 } } },
    { farm: { ...f, fields: [{ ...field, fuel: -1 }] } },
    { farm: { ...f, fields: [{ ...field, fuel: 61 }] } },
    { farm: { ...f, fields: [{ ...field, lastPair: true }] } },
    { farm: { ...f, fields: [{ ...field, stubble: [6] }] } },
    { farm: { ...f, contract: { id: 'missing', due: 2 } } },
    { farm: { ...f, contract: { id: 'bakery', due: 0 } } },
    { farm: { ...f, fields: [] } },
    { farm: { ...f, fields: [field, field] } },
    { farm: { ...f, fields: [{ ...field, minutes: SHIFT_MINUTES + 1 }] } },
    ...[
      { ...field.rows[0], moisture: 101 },
      { ...field.rows[0], state: 'ripe' as const, readyDay: 1 },
      { ...field.rows[0], state: 'growing' as const, crop: 'corn' as const, readyDay: 1 },
      { ...field.rows[0], crop: 'wheat' as const },
    ].map((row) => ({ farm: { ...f, fields: [{ ...field, rows: [row, ...rows] }] } })),
  ]) {
    assert.throws(
      () => writeFarm(first, farm, { ...farm, progress: { ...progress, ...invalid } }),
      /Invalid save/,
    )
    assert.deepEqual(readFarm(first), farm)
  }
})

test('Continue picks the last farm played and skips unavailable or deleted saves', () => {
  assert.equal(readMenuSaves().latest, undefined)
  const recent = { ...farm, name: 'Foxglove', lastPlayedAt: 300 }
  writeFarm(first, null, farm)
  writeFarm(second, null, recent)
  writeFarm(slots[2], null, { ...farm, createdAt: 200, lastPlayedAt: 200 })
  assert.deepEqual(readMenuSaves().latest, { slot: second, farm: recent })
  writeFarm(second, recent, null)
  assert.equal(readMenuSaves().latest?.slot, slots[2])
  storage.set('acreos:save:v1:wheat', 'invalid')
  const { entries, latest } = readMenuSaves()
  assert.deepEqual(
    entries.map(({ farm }) => farm),
    [farm, 'unavailable'],
  )
  assert.deepEqual(latest, { slot: first, farm })
})

test('parking and a fresh departure survive save and restore even after an odd number of passes', () => {
  function workRow(state: ReturnType<typeof initial>, index: string) {
    let next = plan(state, 'move', index, 1).state
    for (let i = 0; i < 5; i++) {
      next = plan(plan(next, 'move', 'right', 1).state, 'work', index, 1).state
    }
    return next
  }
  const outside = workRow(plan(initial(), 'drive', '', 1).state, '1')
  const parked = plan(outside, 'park', '', 2).state
  const settings = { code: '', speed: 5, follow: true }
  writeFarm(first, null, { ...farm, progress: { ...settings, farm: parked } })
  const slot = readFarm(first)!
  const restored = slot.progress!.farm
  assert.equal(restored.fields[0].last, -1)
  assert.equal(restored.fields[0].tool, 'cultivator')
  const arrived = plan(restored, 'drive', '', 3).state
  writeFarm(first, slot, { ...farm, progress: { ...settings, farm: arrived } })
  const atGate = readFarm(first)!
  assert.equal(atGate.progress!.farm.fields[0].last, 'entrance')
  const next = workRow(atGate.progress!.farm, '2')
  writeFarm(first, atGate, { ...farm, progress: { ...settings, farm: next } })
  const field = readFarm(first)!.progress!.farm.fields[0]
  assert.equal(field.distance, 80)
  assert.equal(passDirection(field), -1)
  // Older saves with two uninterrupted passes finished on the opposite side.
  assert.equal(passDirection({ ...field, lastDirection: undefined }), 1)
})

test('three-crop saves gain soil history and empty specialty stock without rewriting the original', () => {
  const game = initial()
  game.stock.wheat = 3
  const old = JSON.parse(
    JSON.stringify(game, (k, v) =>
      [
        'lots',
        'spoiled',
        'previous',
        'soil',
        'fertility',
        'weeds',
        'lifter',
        'picker',
        'cutter',
      ].includes(k)
        ? undefined
        : v,
    ),
  )
  old.stock = { wheat: 3, carrot: 0, corn: 0 }
  const key = 'acreos:save:v1:' + first
  const raw = JSON.stringify({
    ...farm,
    progress: { code: 'print(1)', speed: 5, follow: true, farm: old },
  })
  storage.set(key, raw)
  const loaded = readFarm(first)!
  assert.deepEqual(loaded.progress?.farm, game)
  assert.equal(storage.get(key), raw)
  writeFarm(first, loaded, loaded)
  const bad = structuredClone(loaded)
  bad.progress!.farm.stock.lettuce = 2
  assert.throws(() => writeFarm(first, loaded, bad), /Invalid save/)
  bad.progress!.farm.lots = [{ crop: 'lettuce', count: 2, expires: 3 }]
  writeFarm(first, loaded, bad)
  assert.deepEqual(readFarm(first), bad)
  const invalid = structuredClone(bad)
  invalid.progress!.farm.fields[0].rows[0].fertility = 110
  assert.throws(() => writeFarm(first, bad, invalid), /Invalid save/)
})

test('processing plants migrate once and pending batches survive a save without overbooking', () => {
  const state = initial()
  state.contract = null
  state.served = ['bakery', 'stand', 'grocer', 'bistro', 'grain']
  state.deliveries = 5
  const save = { ...farm, progress: { farm: state, code: 'print(1)', speed: 5, follow: true } }
  const key = 'acreos:save:v1:' + first
  const old = JSON.stringify(save, (k, v) => (k === 'plants' ? undefined : v))
  storage.set(key, old)
  assert.deepEqual(readFarm(first), save)
  assert.equal(storage.get(key), old)
  const next = structuredClone(save)
  next.progress.farm.plants.wine = { incoming: 2, inputs: 3, queue: [3, 2, 1], stock: 6 }
  writeFarm(first, readFarm(first), next)
  assert.deepEqual(readFarm(first), next)
  const advanced = tomorrow(readFarm(first)!.progress!.farm)
  assert.deepEqual(advanced.plants.wine, { incoming: 0, inputs: 5, queue: [2, 1, 0], stock: 9 })
  for (const bad of [
    { stock: 15 },
    { inputs: -1 },
    { queue: [3, 4] },
    { queue: [0, 7, 0] },
    { incoming: 9 },
  ]) {
    const invalid = structuredClone(next)
    Object.assign(invalid.progress.farm.plants.wine!, bad)
    assert.throws(() => writeFarm(first, next, invalid), /Invalid save/)
  }
  assert.deepEqual(readFarm(first), next)
})

test('cash history, demand, depot limits and routes survive reload and reject incomplete state', () => {
  const base = {
    ...initial(),
    balance: 55000,
    contract: null,
    served: offers.slice(0, 6).map((o) => o.id),
    deliveries: 6,
  }
  const land = purchase(purchase(base, 0, 'field'), 0, 'field')
  const previous = {
    ...farm,
    progress: { farm: land, code: 'print(farm.day)', speed: 5, follow: true },
  }
  const key = 'acreos:save:v1:' + first
  const old = JSON.stringify(previous, (k, v) =>
    ['warehouse', 'sold', 'depots', 'net'].includes(k) ? undefined : v,
  )
  storage.set(key, old)
  const migrated = readFarm(first)!
  assert.deepEqual(migrated.progress!.farm.cashFlow, land.cashFlow)
  assert.deepEqual(migrated.progress!.farm.net, [])
  assert.equal(storage.get(key), old)
  const expanded = tomorrow(
    purchase(purchase(purchase(land, 0, 'farm'), 0, 'silo'), 0, 'warehouse'),
  )
  const stocked = setRoute(storeCrop(expanded, 'tomato', 12, 4), 0, true)
  const trading = sell(haul(stocked, 0, 'tomato', 6), 'tomato', 3)
  const next = { ...previous, progress: { ...previous.progress, farm: trading, fieldId: 4 } }
  writeFarm(first, migrated, next)
  assert.deepEqual(readFarm(first), next)
  const depot = trading.depots[0]
  for (const change of [
    { depots: [] },
    { depots: [{ ...depot, hauled: 37 }] },
    { depots: [{ ...depot, auto: 1 }] },
    { depots: [{ ...depot, lots: [] }] },
    { sold: { tomato: -1 } },
    { sold: { pear: 1 } },
    { net: undefined },
    { net: [1, 2] },
    { net: [0.5] },
    { silo: false },
  ]) {
    const invalid = structuredClone(next)
    Object.assign(invalid.progress.farm, change)
    assert.throws(() => writeFarm(first, next, invalid), /Invalid save/)
  }
  assert.deepEqual(readFarm(first), next)
  const fresh = tomorrow(readFarm(first)!.progress!.farm)
  assert.equal(fresh.stock.tomato, 9)
  assert.deepEqual(fresh.sold, {})
  assert.equal(fresh.depots[0].hauled, 6)
})
