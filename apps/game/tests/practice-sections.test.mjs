import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'

import { SECTIONS } from '../src/game/farm.ts'
import { timeline } from '../src/game/playback.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { lessons } from '../src/game/practice/lessons.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

// The registered lesson carries the practice rules the game runs with.
const sections = lessons.find((l) => l.id === 'sections')

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

const languages = ['python', 'typescript']

function assertResultShape(result) {
  assert.equal(typeof result.done, 'boolean')
  assert.equal(typeof result.progress, 'string')
  assert.equal(typeof result.feedback, 'string')
  assert.ok(result.progress.length > 0 && result.progress.length <= 28, result.progress)
  assert.ok(result.feedback.length > 0 && result.feedback.length <= 140, result.feedback)
}

function play(language, code, start = sections.start()) {
  const before = structuredClone(start)
  const steps = compilePlan(runners, code, start, { language, fieldId: 0 })
  assert.ok(steps.every((step) => !step.error))
  const clips = timeline(start, steps)
  const after = clips.at(-1)?.step.state ?? start
  if (steps.length > 0) assert.deepEqual(after, steps.at(-1).state)
  assert.deepEqual(start, before)
  const afterCopy = structuredClone(after)
  const result = sections.check(after)
  assertResultShape(result)
  assert.deepEqual(after, afterCopy)
  return { steps, clips, after, result }
}

test('sections metadata, starter and hints satisfy the exercise contract', () => {
  assert.equal(sections.id, 'sections')
  const words = sections.title.trim().split(/\s+/)
  assert.ok(words.length >= 2 && words.length <= 4)
  assert.ok(sections.title.length <= 22)
  assert.ok(sections.goal.length > 0 && sections.goal.length <= 110)

  for (const language of languages) {
    assert.ok(sections.starter[language].trim().length > 0)
    const hints = sections.hints[language]
    assert.equal(hints.length, 2)
    assert.ok(hints[0].length > 0 && hints[1].length > 0)
    assert.notEqual(hints[0], hints[1])
    assert.doesNotMatch(hints[0], /field\.sections|range\(5\)|<\s*5/)
    assert.match(hints[1], /field\.sections/)
  }
})

test('start creates fresh independent single-field setups and check leaves state untouched', () => {
  const first = sections.start()
  const second = sections.start()
  assert.deepEqual(first, second)
  assert.notEqual(first, second)
  assert.notEqual(first.fields[0], second.fields[0])
  assert.notEqual(first.fields[0].rows[0], second.fields[0].rows[0])

  assert.equal(first.day, 1)
  assert.equal(first.fields.length, 1)
  assert.equal(first.fields[0].id, 0)
  assert.equal(first.fields[0].tool, 'cultivator')
  assert.equal(first.fields[0].last, 'entrance')
  assert.equal(first.fields[0].position, 0)
  assert.equal(first.fields[0].rows.length, 6)
  assert.ok(first.fields[0].rows.every((row) => row.state === 'soil' && !row.progress))

  const snapshot = structuredClone(first)
  const initialCheck = sections.check(first)
  assertResultShape(initialCheck)
  assert.equal(initialCheck.done, false)
  assert.match(initialCheck.progress, /0\/5/)
  assert.deepEqual(first, snapshot)

  first.fields[0].rows[0].state = 'tilled'
  first.fields[0].stubble.push(0)
  first.stock.wheat = 4
  assert.equal(second.fields[0].rows[0].state, 'soil')
  assert.deepEqual(second.fields[0].stubble, [])
  assert.equal(second.stock.wheat, 0)
  assert.equal(sections.start().fields[0].rows[0].state, 'soil')
})

for (const language of languages) {
  test(language + ' starter makes partial progress without errors and does not pass', () => {
    const { clips, after, result } = play(language, sections.starter[language])
    assert.equal(clips.length, 1)
    assert.equal(after.fields[0].rows[0].state, 'soil')
    assert.deepEqual(after.fields[0].rows[0].progress?.sections, [0])
    assert.ok(after.fields[0].rows.slice(1).every((row) => row.state === 'soil' && !row.progress))
    assert.equal(result.done, false)
    assert.match(result.progress, /1\/5/)
  })

  test(language + ' passes when only the starter loop bound is changed to field.sections', () => {
    const solution =
      language === 'python'
        ? sections.starter.python.replace('range(1)', 'range(field.sections)')
        : sections.starter.typescript.replace('i < 1', 'i < field.sections')
    assert.notEqual(solution, sections.starter[language])

    const { clips, after, result } = play(language, solution)
    assert.equal(clips.length, SECTIONS)
    assert.equal(after.day, 1)
    assert.equal(after.fields[0].rows[0].state, 'tilled')
    assert.equal(after.fields[0].rows[0].progress, undefined)
    assert.ok(after.fields[0].rows.slice(1).every((row) => row.state === 'soil' && !row.progress))
    assert.equal(result.done, true)
    assert.match(result.progress, /5\/5/)
  })

  test(language + ' accepts alternative valid strategies without unstated requirements', () => {
    const strategies =
      language === 'python'
        ? [
            // Using tractor.route
            `for direction in tractor.route:
    tractor.move(direction)
    tractor.work()`,
            // Reverse pass from right to left
            `for _ in range(field.sections):
    tractor.move(Direction.Right)
for _ in range(field.sections):
    tractor.move(Direction.Left)
    tractor.work()`,
            // Explicit drive_to_field, cultivate helper, and parking afterwards
            `tractor.drive_to_field()
for _ in range(5):
    tractor.move(Direction.Right)
    tractor.cultivate(field.rows[0])
tractor.park()`,
            // Moving onto row 2 afterwards without working it
            `for _ in range(5):
    tractor.move(Direction.Right)
    tractor.work()
tractor.move(field.rows[1])`,
          ]
        : [
            // Using tractor.route
            `for (const direction of tractor.route) {
  tractor.move(direction);
  tractor.work();
}`,
            // Reverse pass from right to left
            `for (let i = 0; i < field.sections; i++) {
  tractor.move(Direction.Right);
}
for (let i = 0; i < field.sections; i++) {
  tractor.move(Direction.Left);
  tractor.work();
}`,
            // Explicit driveToField, cultivate helper, and parking afterwards
            `tractor.driveToField();
for (let i = 0; i < 5; i++) {
  tractor.move(Direction.Right);
  tractor.cultivate(field.rows[0]);
}
tractor.park();`,
            // Moving onto row 2 afterwards without working it
            `for (let i = 0; i < 5; i++) {
  tractor.move(Direction.Right);
  tractor.work();
}
tractor.move(field.rows[1]);`,
          ]

    for (const code of strategies) {
      const { result } = play(language, code)
      assert.equal(result.done, true)
    }
  })

  test(language + ' rejects partial progress, unworked moves and no-op runs', () => {
    const noOp = play(language, language === 'python' ? 'pass' : 'console.log("check");')
    assert.equal(noOp.result.done, false)
    assert.match(noOp.result.progress, /0\/5/)

    const moveOnly =
      language === 'python'
        ? 'for _ in range(field.sections):\n    tractor.move(Direction.Right)'
        : 'for (let i = 0; i < field.sections; i++) { tractor.move(Direction.Right); }'
    const unworked = play(language, moveOnly)
    assert.equal(unworked.result.done, false)
    assert.match(unworked.result.progress, /0\/5/)

    const partialCode =
      language === 'python'
        ? sections.starter.python.replace('range(1)', 'range(3)')
        : sections.starter.typescript.replace('i < 1', 'i < 3')
    const partial = play(language, partialCode)
    assert.equal(partial.result.done, false)
    assert.match(partial.result.progress, /3\/5/)
  })

  test(
    language + ' rejects advancing the day, disturbing other rows and unrelated operations',
    () => {
      const solve =
        language === 'python'
          ? sections.starter.python.replace('range(1)', 'range(field.sections)')
          : sections.starter.typescript.replace('i < 1', 'i < field.sections')
      const drive = language === 'python' ? 'drive_to_field' : 'driveToField'

      // Advancing the day after completing row 1
      assert.equal(play(language, `${solve}\nfarm.wait(1)`).result.done, false)

      // Advancing the day without cultivating
      assert.equal(play(language, 'farm.wait(1)').result.done, false)

      // Disturbing row 2 after completing row 1 (even just 1 section)
      const disturbRow2 = `${solve}
tractor.move(field.rows[1])
tractor.move(Direction.Left)
tractor.work()`
      const extraRow = play(language, disturbRow2)
      assert.equal(extraRow.result.done, false)
      assert.match(extraRow.result.feedback, /row 2/i)

      // Cultivating row 2 instead of row 1
      const wrongRow =
        language === 'python'
          ? `tractor.move(field.rows[1])
for _ in range(field.sections):
    tractor.move(Direction.Right)
    tractor.work()`
          : `tractor.move(field.rows[1]);
for (let i = 0; i < field.sections; i++) {
  tractor.move(Direction.Right);
  tractor.work();
}`
      assert.equal(play(language, wrongRow).result.done, false)

      // Partly planting wheat on row 1 (still state 'tilled' with progress.seed)
      const partlyPlanted = `${solve}
tractor.park()
tractor.attach(Attachment.Seeder)
tractor.${drive}()
tractor.move(Direction.Right)
tractor.work(field.rows[0], Crop.Wheat)`
      const partialSeed = play(language, partlyPlanted)
      assert.equal(partialSeed.after.fields[0].rows[0].state, 'tilled')
      assert.equal(partialSeed.after.fields[0].rows[0].progress?.seed, 'wheat')
      assert.equal(partialSeed.result.done, false)

      // Fully planting wheat on row 1
      const fullyPlanted =
        language === 'python'
          ? `${solve}
tractor.park()
tractor.attach(Attachment.Seeder)
tractor.drive_to_field()
for _ in range(field.sections):
    tractor.move(Direction.Right)
    tractor.work(field.rows[0], Crop.Wheat)`
          : `${solve}
tractor.park();
tractor.attach(Attachment.Seeder);
tractor.driveToField();
for (let i = 0; i < field.sections; i++) {
  tractor.move(Direction.Right);
  tractor.work(field.rows[0], Crop.Wheat);
}`
      const planted = play(language, fullyPlanted)
      assert.equal(planted.after.fields[0].rows[0].state, 'growing')
      assert.equal(planted.result.done, false)

      // Unrelated field operations in place of or alongside cultivating row 1
      assert.equal(play(language, 'farm.buy(Gear.Sensor)').result.done, false)
      assert.equal(play(language, 'farm.expand()').result.done, false)
      assert.equal(play(language, `${solve}\nfarm.expand()`).result.done, false)
    },
  )
}

test('check rejects synthetic invalid row progress and crop side effects', () => {
  const duplicateSections = sections.start()
  duplicateSections.fields[0].rows[0].progress = { sections: [0, 0, 0, 0, 0] }
  const dupResult = sections.check(duplicateSections)
  assertResultShape(dupResult)
  assert.equal(dupResult.done, false)
  assert.match(dupResult.progress, /1\/5/)

  const uncommittedSoil = sections.start()
  uncommittedSoil.fields[0].rows[0].progress = { sections: [0, 1, 2, 3, 4] }
  const soilResult = sections.check(uncommittedSoil)
  assertResultShape(soilResult)
  assert.equal(soilResult.done, false)

  const tilledWithHarvest = sections.start()
  tilledWithHarvest.fields[0].rows[0].state = 'tilled'
  tilledWithHarvest.harvests = 1
  const harvestResult = sections.check(tilledWithHarvest)
  assertResultShape(harvestResult)
  assert.equal(harvestResult.done, false)

  const tilledWithStubble = sections.start()
  tilledWithStubble.fields[0].rows[0].state = 'tilled'
  tilledWithStubble.fields[0].stubble = [0]
  const stubbleResult = sections.check(tilledWithStubble)
  assertResultShape(stubbleResult)
  assert.equal(stubbleResult.done, false)
})
