import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixFile, forgetEdits, replacedEdits } from '../src/game/coachFix.ts'
import { newGame } from '../src/game/farm.ts'
import { createFleetFile } from '../src/game/fleetPrograms.ts'
import { editFile } from '../src/game/programLibrary.ts'
import { freshScripts } from '../src/game/starterScripts.ts'

const farm = newGame()
const fix = 'print(farm.day)'

function library() {
  let programs = freshScripts(farm).programs
  programs = createFleetFile(farm, programs, 'global', 'python', 'Morning', 'print(1)', false)
  for (const role of ['field', 'farm'] as const)
    programs = createFleetFile(
      farm,
      programs,
      { role, fieldId: 0 },
      'python',
      role + ' plan',
      'print(2)',
      false,
    )
  return programs
}

test('a coach fix is saved in the open file and can be undone', () => {
  const programs = library()
  assert.deepEqual(
    programs.map((p) => p.role),
    ['machine', undefined, 'field', 'farm'],
  )
  for (const file of programs) {
    const fixed = fixFile(programs, file.name, fix, [])
    assert.ok(fixed, file.name)
    assert.deepEqual(
      fixed.programs,
      programs.map((p) => (p === file ? { ...p, code: fix } : p)),
    )
    const after = fixed.programs.find((p) => p.name === file.name)!
    assert.equal(replacedEdits(fixed.replaced, after)?.before, file.code)
  }
})

test('a coach fix for the scratch draft is left to the scratch draft', () => {
  assert.equal(fixFile(library(), undefined, fix, []), undefined)
})

test('repeated coach fixes keep the text from before the first one', () => {
  const programs = editFile(library(), 'Morning', 'print(')
  const morning = (files: typeof programs) => files.find((p) => p.name === 'Morning')!

  const first = fixFile(programs, 'Morning', fix, [])!
  assert.equal(morning(first.programs).code, fix)
  assert.equal(morning(first.programs).draft, undefined)
  assert.equal(replacedEdits(first.replaced, morning(first.programs))?.before, 'print(')
  assert.equal(replacedEdits(first.replaced, first.programs[0]), undefined)

  const second = fixFile(first.programs, 'Morning', 'print(4)', first.replaced)!
  assert.equal(replacedEdits(second.replaced, morning(second.programs))?.before, 'print(')

  const edited = editFile(second.programs, 'Morning', 'print(5)')
  const third = fixFile(edited, 'Morning', fix, second.replaced)!
  assert.equal(replacedEdits(third.replaced, morning(third.programs))?.before, 'print(5)')

  assert.deepEqual(forgetEdits(first.replaced, 'Morning'), [])
})
