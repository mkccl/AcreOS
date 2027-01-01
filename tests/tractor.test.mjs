import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gap, length, route } from '../src/game/fieldWorld.ts'

test('the A84 can turn into every single or paired row from either end of the field', () => {
  // Half steps include the centerlines used by wide implements.
  for (const right of [true, false]) {
    for (let from = 0; from <= 11; from += 0.5) {
      for (let to = 0; to <= 11; to += 0.5) {
        const start = { x: right ? length + 4 : -4, z: from * gap, angle: right ? 0 : Math.PI }
        const target = { x: right ? length - 4 : 4, z: to * gap, angle: right ? Math.PI : 0 }
        const path = route(start, target)
        const end = path.at(path.length)
        assert.ok(Math.hypot(end.x - target.x, end.z - target.z) < 1e-6)
        assert.ok(Math.cos(end.angle - target.angle) > 1 - 1e-6)
        let previous = start
        for (let n = 1; n <= 16; n++) {
          const point = path.at((path.length * n) / 16)
          const chord = Math.hypot(point.x - previous.x, point.z - previous.z)
          assert.ok(chord <= path.length / 16 + 1e-6, 'The path must be continuous through turns')
          previous = point
        }
      }
    }
  }
})
