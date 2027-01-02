import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initial, money } from '../src/game/farm.ts'
import { machineById, machines, renameMachine } from '../src/game/machines.ts'
import { activeOffer } from '../src/game/market.ts'
import { lessons } from '../src/game/tutorial/lessons.ts'

test('a new farm meets its tractor and combine, then finds its scripts, the coach, Next day and the shop', () => {
  const farm = initial()
  const [tractor, harvester, scripts, coach, nextDay, shop] = lessons(farm, 0, true)
  assert.equal(machineById(farm, tractor.machine).kind, 'tractor')
  assert.equal(machineById(farm, harvester.machine).kind, 'harvester')
  assert.match(harvester.text, /^Your grain combine .* its own scripts/)
  assert.equal(scripts.control, 'scripts')
  assert.match(scripts.text, /Press Run script to till every row/)
  assert.equal(coach.control, 'coach')
  assert.match(coach.text, /Gemini coach/)
  assert.equal(nextDay.control, 'nextDay')
  assert.match(nextDay.text, /Next day/)
  assert.doesNotMatch(nextDay.text, /farm\.wait/)
  assert.equal(shop.control, 'shop')
  const offer = activeOffer(farm)
  assert.ok(shop.text.startsWith(`Fill the ${offer.name} order to earn ${money(offer.reward)}.`))
})

test('a replay describes the farm as it is now', () => {
  const { id } = machines(initial()).find((m) => m.kind === 'harvester')
  const farm = renameMachine({ ...initial(), contract: null }, id, 'Goldie')
  const [, harvester, scripts, , , shop] = lessons(farm, 0, false)
  assert.match(harvester.text, /^Goldie harvests/)
  assert.doesNotMatch(scripts.text, /first script/)
  assert.match(shop.text, /^Spend your earnings here/)
})
