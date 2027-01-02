import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initial, money } from '../src/game/farm.ts'
import { machineById, machines, renameMachine } from '../src/game/machines.ts'
import { activeOffer } from '../src/game/market.ts'
import { freshScripts } from '../src/game/starterScripts.ts'
import { lessons, tutorialJob } from '../src/game/tutorial/lessons.ts'

test('a new farm meets its tractor and combine, learns about scripts, then finds the coach, Next day and the shop', () => {
  const farm = initial()
  const [tractor, harvester, run, scripts, copy, coach, nextDay, shop] = lessons(farm, 0, true)
  assert.equal(machineById(farm, tractor.machine).kind, 'tractor')
  assert.equal(machineById(farm, harvester.machine).kind, 'harvester')
  assert.match(harvester.text, /^Your grain combine .* its own scripts/)
  assert.equal(run.control, 'run')
  assert.match(run.text, /top to bottom.*Press Run script to till every row.*Preview.*API/)
  assert.equal(scripts.control, 'scripts')
  assert.match(scripts.text, /global script runs the farm. It calls jobs/)
  assert.equal(copy.control, 'scriptId')
  assert.match(copy.text, /Open a job.*Copy run call.*global script/)
  assert.equal(copy.example, undefined)
  assert.equal(coach.control, 'coach')
  assert.match(coach.text, /Gemini coach/)
  assert.equal(nextDay.control, 'nextDay')
  assert.match(nextDay.text, /Next day/)
  assert.match(nextDay.text, /After planting.*farm\.sleep\(\)/)
  assert.equal(shop.control, 'shop')
  const offer = activeOffer(farm)
  assert.ok(shop.text.startsWith(`Fill the ${offer.name} order to earn ${money(offer.reward)}.`))
})

test('a replay describes the farm as it is now', () => {
  const { id } = machines(initial()).find((m) => m.kind === 'harvester')
  const farm = renameMachine({ ...initial(), contract: null }, id, 'Goldie')
  const [, harvester, scripts, , , , , shop] = lessons(farm, 0, false)
  assert.match(harvester.text, /^Goldie harvests/)
  assert.doesNotMatch(scripts.text, /first script/)
  assert.match(shop.text, /^Spend your earnings here/)
})

test('the copy lesson names the ID of the open job and shows its run call', () => {
  const farm = initial()
  const { editor, programs } = freshScripts(farm)
  const job = tutorialJob(farm, 0, programs, editor.code)
  assert.equal(job.name, 'Whole field')
  const copy = lessons(farm, 0, false, job).find((l) => l.control === 'scriptId')
  assert.ok(copy.text.includes(`Click \`${job.scriptId}\``))
  assert.match(copy.text, /Copy run call.*global script.*Copy script ID/)
  assert.ok(editor.code.includes(copy.example))
})

test('the tutorial shows the job the open code calls, or none without jobs', () => {
  const farm = initial()
  const [starter] = freshScripts(farm).programs
  const other = { ...starter, name: 'Other', scriptId: '#K7NP2X' }
  assert.equal(tutorialJob(farm, 0, [starter, other], '').name, starter.name)
  assert.equal(tutorialJob(farm, 0, [starter, other], 'x.run("#K7NP2X")').name, 'Other')
  assert.equal(tutorialJob(farm, 0, [{ ...starter, machines: [] }], ''), undefined)
})
