import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'

import { dayLesson, guidance } from '../src/game/dayLesson.ts'
import { buyHarvester, initial, SHIFT_MINUTES } from '../src/game/farm.ts'
import { sown } from '../src/game/growing.ts'
import { accept, canDeliver, deliver } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { mission, samplesFor } from '../src/game/scripts.ts'
import { localLesson } from '../src/game/lesson.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

function plantedFarm() {
  const farm = initial()
  const field = farm.fields[0]
  field.rows = field.rows.map((row) => sown(row, 'wheat', farm.day, false))
  return farm
}

test('later orders, new seasons and untaught farms keep the usual suggestions', () => {
  const farm = plantedFarm()
  assert.equal(dayLesson(farm), 'nextDay')
  assert.equal(dayLesson({ ...farm, served: ['bakery'] }), 'wait')
  assert.equal(dayLesson({ ...farm, season: 2 }), undefined)
  const later = { ...farm, served: ['bakery', 'stand'], deliveries: 2 }
  assert.deepEqual(guidance(later), mission(later))
  assert.deepEqual(guidance(farm, 0, 'python', false), mission(farm))
  assert.equal(localLesson(farm, 0, 'python', '', '').code, mission(farm).code)
})

for (const language of ['python', 'typescript']) {
  const play = (farm, code) => {
    const steps = compilePlan(runners, code, farm, { language, fromGarage: true })
    assert.ok(steps.every((s) => !s.error))
    return steps.at(-1).state
  }
  const secondOrder = (id) =>
    accept(
      buyHarvester(
        { ...initial(), day: 2, balance: 1900, contract: null, served: ['bakery'], deliveries: 1 },
        'carrot',
      ),
      id,
    )

  test(`${language} teaches one night after planting and leaves harvest for the next run`, () => {
    let farm = initial()
    let nights = 0
    for (let i = 0; i < 10 && !canDeliver(farm); i++) {
      const goal = guidance(farm, 0, language)
      const hint = localLesson(farm, 0, language, '', '', true)
      const after = play(farm, goal.code)
      if (goal.lesson === 'nextDay') {
        assert.match(goal.description, /farm\.sleep\(\).*Next day/)
        assert.match(goal.code, /farm\.sleep\(\)/)
        assert.equal(hint.code, goal.code)
        assert.equal(farm.fields[0].rows[0].state, 'growing')
        assert.equal(after.fields[0].rows[0].state, 'ripe')
        assert.equal(after.day, farm.day + 1)
        nights++
      }
      farm = after
    }
    assert.equal(nights, 1)
    assert.ok(canDeliver(farm))
    assert.equal(dayLesson(deliver(farm)), 'wait')

    const tired = initial()
    tired.fields[0].minutes = SHIFT_MINUTES
    const goal = guidance(tired, 0, language)
    assert.equal(goal.lesson, 'nextDay')
    assert.equal(goal.code, samplesFor(language).Grow)
  })

  test(`${language} sleep and wait run the same mornings and resume on the same day`, () => {
    const farm = plantedFarm()
    const programs = [{ name: 'Dawn', fields: [0], code: 'print(farm.day)' }]
    const run = (name) =>
      compilePlan(runners, `farm.${name}()\nfarm.${name}(3)\nprint(farm.day)`, farm, {
        language,
        programs,
      })
    const steps = run('sleep')
    assert.deepEqual(steps, run('wait'))
    assert.deepEqual(
      steps.filter((s) => s.kind === 'print').map((s) => s.message),
      ['2', '3', '4', '5', '5'],
    )
    for (const days of [0, 1.5, 31])
      assert.throws(() => play(farm, `farm.sleep(${days})`), /1 and 30/)
  })

  for (const [id, nights] of [
    ['stand', 1],
    ['grocer', 2],
    ['bistro', 1],
  ]) {
    test(`${language} teaches farm.sleep on the ${id} order`, () => {
      let farm = secondOrder(id)
      const lessons = []
      for (let i = 0; i < 12 && !canDeliver(farm); i++) {
        const goal = guidance(farm, 0, language)
        if (goal.lesson === 'wait') {
          assert.match(goal.description, /farm\.sleep/)
          assert.equal(localLesson(farm, 0, language, '', '', true).code, goal.code)
          lessons.push(goal)
          const after = play(farm, goal.code)
          assert.ok(after.harvests > farm.harvests, 'the lesson harvests in the same run')
        }
        farm = play(farm, goal.code)
      }
      assert.ok(canDeliver(farm))
      assert.equal(farm.missed, 0)
      assert.ok(lessons[0].code.includes(`farm.sleep(${nights === 1 ? '' : nights})`))
    })
  }

  test(`${language} lesson waits one day when the order is due or the shift is over`, () => {
    const farm = secondOrder('grocer')
    const field = farm.fields[0]
    field.rows = field.rows.map((row) => sown(row, 'carrot', farm.day, false))
    for (const due of [farm.day, farm.day + 1]) {
      const goal = guidance({ ...farm, contract: { ...farm.contract, due } }, 0, language)
      assert.equal(goal.lesson, 'wait')
      assert.match(goal.code, /farm\.sleep\(\)/)
      assert.doesNotMatch(goal.code, /harvest/)
    }
    const tired = secondOrder('grocer')
    tired.fields[0].minutes = SHIFT_MINUTES
    assert.equal(play(tired, guidance(tired, 0, language).code).day, tired.day + 1)
  })
}
