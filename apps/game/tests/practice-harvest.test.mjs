import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { passMinutes, SHIFT_MINUTES } from '../src/game/farm.ts'
import { accept, deliver, emptyStock } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { lessons } from '../src/game/practice/lessons.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { parseFarm } from '../src/lib/saves.ts'

// The registered lesson carries the practice rules the game runs with.
const harvest = lessons.find((l) => l.id === 'harvest')

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const languages = ['python', 'typescript']

// Play against a fresh farm, and prove the run never touched it.
function play(language, code) {
  const farm = harvest.start()
  const clips = timeline(farm, compilePlan(runners, code, farm, { language }))
  assert.deepEqual(farm, harvest.start())
  // Missing a deadline overnight is a game outcome. Anything else flagged is a broken script.
  for (const { step } of clips) assert.ok(!step.error || step.kind === 'wait', step.message)
  return clips.at(-1).step.state
}

function result(farm) {
  const before = structuredClone(farm)
  const outcome = harvest.check(farm)
  assert.deepEqual(farm, before)
  assert.ok(outcome.progress.length <= 28, outcome.progress)
  assert.ok(outcome.feedback.length <= 140, outcome.feedback)
  return outcome
}

// The smallest edit to each starter, and a different approach that counts rows in twos.
const edited = {
  python: harvest.starter.python
    .replace('can_work(row)', 'can_work(row, pair=True)')
    .replace('work(row)\n\n', 'work_pair(row)\n\n'),
  typescript: harvest.starter.typescript
    .replace('canWork(row)', 'canWork(row, Crop.Wheat, true)')
    .replace('tractor.work(row)', 'tractor.workPair(row)'),
}
const stepped = {
  python: `for i in [4, 2, 0]:
    tractor.move(field.rows[i])
    for direction in tractor.route:
        tractor.move(direction)
        tractor.work_pair(field.rows[i])
farm.deliver()`,
  typescript: `for (let i = 4; i >= 0; i -= 2) {
  tractor.move(field.rows[i]);
  for (const direction of tractor.route) {
    tractor.move(direction);
    tractor.workPair(field.rows[i]);
  }
}
farm.deliver();`,
}
const wait = { python: '\nfarm.wait(1)', typescript: '\nfarm.wait(1);' }

test('harvest starts at 16:00 on the deadline with six ripe rows and time for three passes', () => {
  const farm = harvest.start()
  const [field] = farm.fields
  assert.equal(farm.fields.length, 1)
  assert.deepEqual(
    field.rows.map((row) => [row.state, row.crop]),
    ['wheat', 'carrot', 'wheat', 'carrot', 'wheat', 'carrot'].map((crop) => ['ripe', crop]),
  )
  assert.deepEqual(farm.stock, { ...emptyStock(), wheat: 3, carrot: 1 })
  assert.deepEqual(farm.contract, { id: 'bistro', due: farm.day })
  assert.deepEqual(farm.served, ['bakery'])
  assert.equal(farm.balance, 755)
  assert.equal(field.tool, 'harvester')
  assert.equal(field.wide, true)
  assert.equal(field.last, 'entrance')
  assert.equal(field.minutes, 600)
  assert.equal(Math.floor((SHIFT_MINUTES - field.minutes) / passMinutes(field)), 3)
  // The same validation a player's save goes through.
  const progress = { farm, code: '', speed: 5, follow: true }
  const save = JSON.stringify({ name: 'Practice', createdAt: 1, lastPlayedAt: 2, progress })
  assert.deepEqual(parseFarm(save).progress.farm, JSON.parse(save).progress.farm)
  assert.equal(result(farm).done, false)
  assert.equal(result(farm).progress, '4/10 crates packed')
})

test('harvest setups are independent and the copy fits the practice screen', () => {
  const first = harvest.start()
  first.fields[0].rows[0].state = 'soil'
  first.stock.wheat = 99
  first.served.push('bistro')
  assert.equal(harvest.start().fields[0].rows[0].state, 'ripe')
  assert.equal(harvest.start().stock.wheat, 3)
  assert.deepEqual(harvest.start().served, ['bakery'])
  assert.ok(harvest.title.length <= 22)
  assert.ok(harvest.goal.length <= 110)
})

for (const language of languages) {
  test(language + ' harvest starter runs cleanly but leaves the order short', () => {
    const farm = play(language, harvest.starter[language])
    assert.equal(farm.fields[0].rows.filter((row) => row.state === 'ripe').length, 3)
    assert.deepEqual(farm.contract, { id: 'bistro', due: 5 })
    assert.deepEqual(result(farm), {
      done: false,
      progress: '7/10 crates packed',
      feedback:
        'Short 1 wheat and 2 carrots with 12 min left. A pass takes 36 min, so make each one count.',
    })
  })

  test(language + ' harvest accepts any route that delivers on time', () => {
    for (const code of [edited[language], stepped[language], stepped[language] + wait[language]]) {
      assert.notEqual(code, harvest.starter[language])
      const farm = play(language, code)
      assert.ok(farm.fields[0].rows.every((row) => row.state === 'soil'))
      assert.equal(farm.balance, 755 + 1600)
      assert.deepEqual(farm.stock, emptyStock())
      assert.equal(result(farm).done, true)
    }
  })

  test(language + ' accepts a bistro delivery at the shift boundary', () => {
    const code = stepped[language].replace(
      'farm.deliver()',
      'tractor.park()\ntractor.attach(Attachment.Seeder)\nfarm.deliver()',
    )
    const farm = play(language, code)
    assert.equal(farm.fields[0].minutes, SHIFT_MINUTES)
    assert.equal(result(farm).done, true)
  })

  test(language + ' harvest explains packed, sold and missed orders', () => {
    const packed = stepped[language].replace(/farm\.deliver\(\);?/, '')
    const full = result(play(language, packed))
    assert.equal(full.done, false)
    assert.equal(full.progress, '10/10 crates packed')
    assert.match(full.feedback, /Deliver/)

    const sold = result(play(language, packed + '\nfarm.sell(Crop.Wheat, 2)'))
    assert.equal(sold.done, false)
    assert.equal(sold.progress, '8/10 crates packed')
    assert.match(sold.feedback, /Keep every stored crate/)

    const missed = result(play(language, packed + wait[language]))
    assert.equal(missed.done, false)
    assert.equal(missed.progress, 'Order missed')
  })

  test(language + ' harvest rejects another buyer and a late bistro order', () => {
    const packed = stepped[language].replace(/farm\.deliver\(\);?/, '')
    const late = (days, buyer) =>
      play(language, `${packed}\nfarm.wait(${days})\nfarm.accept(Buyer.${buyer})\nfarm.deliver()`)
    const other = late(1, 'Stand')
    assert.deepEqual(other.served, ['bakery', 'stand'])
    assert.equal(result(other).done, false)
    const bistro = late(2, 'Bistro')
    assert.deepEqual(bistro.served, ['bakery', 'bistro'])
    assert.equal(result(bistro).done, false)
  })
}

test('harvest does not mistake a newly accepted bistro order for the original', () => {
  const farm = { ...harvest.start(), day: 7, contract: null, availableFrom: { bistro: 7 } }
  assert.equal(result(accept(farm, 'bistro')).progress, 'Order missed')
})

test('a later bistro shipment cannot erase an on-time delivery in the same run', () => {
  const start = harvest.start()
  const steps = compilePlan(runners, edited.python, start, { language: 'python' })
  const first = steps.at(-1).state
  const later = deliver(
    accept({ ...first, day: 9, stock: { ...first.stock, wheat: 6, carrot: 4 } }, 'bistro'),
  )
  assert.notEqual(first.availableFrom.bistro, later.availableFrom.bistro)
  assert.equal(harvest.check(later, steps).done, true)
})
