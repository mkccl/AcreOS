import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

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
