import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_EVENTS, MAX_EVENTS } from '../src/game/events.ts'
import { initial } from '../src/game/farm.ts'
import { offers } from '../src/game/market.ts'
import { playMorning } from './playFarm.mjs'

// This player ignores every notice. Kept apart so it runs beside seed-campaigns.test.mjs.
for (const [perSeason, count] of [
  [DEFAULT_EVENTS, 20],
  [MAX_EVENTS, 10],
])
  test(`all buyers can be supplied with ${perSeason} events per season`, () => {
    for (let i = 0; i < count; i++) {
      let farm = initial('SEED-' + i, perSeason)
      let hits = 0
      while (farm.served.length < offers.length && farm.day < 150) {
        farm = playMorning(farm)
        if (farm.fields.some((f) => f.minutes)) hits++
      }
      assert.equal(farm.served.length, offers.length, `SEED-${i} after ${farm.served.at(-1)}`)
      assert.ok(hits, 'Events never reached SEED-' + i)
    }
  })
