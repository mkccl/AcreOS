import test from 'node:test'
import assert from 'node:assert/strict'
import { initial } from '../src/game/farm.ts'
import { offers } from '../src/game/market.ts'
import { playMorning } from './playFarm.mjs'

// Kept apart from seeds.test.mjs so both files run side by side.
const many = (count) => Array.from({ length: count }, (_, i) => 'SEED-' + i)

test('every seed opens as gently as the original farm', () => {
  function opening(seed) {
    let farm = initial(seed)
    while (farm.served.length < 3 && farm.day < 20) farm = playMorning(farm)
    return farm.day
  }
  const usual = opening()
  for (const seed of many(250)) assert.ok(opening(seed) <= usual, seed)
})

test('all buyers can be supplied on every sampled seed', () => {
  for (const seed of [undefined, ...many(20)]) {
    let farm = initial(seed)
    while (farm.served.length < offers.length && farm.day < 150) farm = playMorning(farm)
    assert.equal(farm.served.length, offers.length, seed + ' stopped after ' + farm.served.at(-1))
  }
})
