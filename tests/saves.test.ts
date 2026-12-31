import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { initial } from '../src/game/farm.ts'
import { readFarm, slots, writeFarm } from '../src/lib/saves.ts'

const storage = new Map<string, string>()
const farm = { name: 'Hawthorn', createdAt: 100, lastPlayedAt: 100 }
const [first, second] = slots

beforeEach(() => {
  storage.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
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

test('corrupt game data cannot be silently replaced by a fresh field', () => {
  writeFarm(first, null, farm)
  const [key] = storage.keys()
  const progress = { farm: initial(), code: '', speed: 1, follow: true }
  for (const invalid of [
    null,
    { ...progress, speed: 0 },
    { ...progress, farm: { ...initial(), stubble: [6] } },
    { ...progress, farm: { ...initial(), rows: ['soil'] } },
  ]) {
    const raw = JSON.stringify({ ...farm, progress: invalid })
    storage.set(key, raw)
    assert.throws(() => readFarm(first), /Invalid save/)
    assert.throws(() => writeFarm(first, null, farm), /Invalid save/)
    assert.equal(storage.get(key), raw)
  }
})
