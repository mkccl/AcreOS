import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import {
  initial,
  MAX_CODE,
  MAX_NAME,
  MAX_PROGRAMS,
  purchase,
  type Program,
} from '../src/game/farm.ts'
import {
  assignProgram,
  countLines,
  duplicateProgram,
  editFile,
  saveDrafts,
  saveFile,
  programLanguage,
  renameProgram,
  suggestCopyName,
  validateProgramName,
} from '../src/game/programLibrary.ts'
import { readFarm, writeFarm } from '../src/lib/saves.ts'

const slots = ['sprout', 'carrot', 'wheat']

const storage = new Map<string, string>()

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

function samplePrograms(): Program[] {
  return [
    { name: 'Wheat morning', fields: [0], code: 'print(farm.day)', language: 'python' },
    {
      name: 'Carrot pass',
      fields: [1],
      code: 'console.log(farm.day);\nconsole.log(field.rows.length);',
      language: 'typescript',
    },
    { name: 'Legacy spare', fields: [], code: 'print(farm.balance)' },
  ]
}

test('renaming updates a saved routine in place without losing tractor assignments or language', () => {
  const before = samplePrograms()
  const { programs, program, message } = renameProgram(before, 'Carrot pass', '  East carrots  ')
  assert.equal(message, 'Carrot pass renamed to East carrots')
  assert.equal(programs.length, before.length)
  assert.deepEqual(
    programs.map((p) => p.name),
    ['Wheat morning', 'East carrots', 'Legacy spare'],
  )
  assert.deepEqual(program, {
    name: 'East carrots',
    fields: [1],
    code: before[1].code,
    language: 'typescript',
  })
  // Original array and field references remain untouched.
  assert.equal(before[1].name, 'Carrot pass')
  assert.notEqual(program.fields, before[1].fields)

  // Legacy routines without an explicit language stay compatible and resolve as Python.
  const legacy = renameProgram(programs, 'Legacy spare', 'Spare routine')
  assert.equal(legacy.program.language, undefined)
  assert.equal(programLanguage(legacy.program), 'python')
})

test('renaming enforces existing name limits, rejects unchanged and duplicate names, and handles missing entries', () => {
  const programs = samplePrograms()
  assert.throws(() => renameProgram(programs, 'Wheat morning', '   '), /Name this script first/)
  assert.throws(
    () => renameProgram(programs, 'Wheat morning', 'a'.repeat(MAX_NAME + 1)),
    new RegExp(String(MAX_NAME)),
  )
  assert.throws(
    () => renameProgram(programs, 'Wheat morning', '  Wheat morning '),
    /different name/,
  )
  assert.throws(() => renameProgram(programs, 'Wheat morning', 'Carrot pass'), /taken/)
  assert.throws(() => renameProgram(programs, 'Unknown', 'Fresh name'), /not found/)
  // Exact MAX_NAME length succeeds.
  const exact = 'a'.repeat(MAX_NAME)
  const renamed = renameProgram(programs, 'Wheat morning', exact)
  assert.equal(renamed.program.name, exact)
  assert.deepEqual(renamed.program.fields, [0])
})

test('duplicating creates an unassigned copy right after the source while preserving code and language', () => {
  const before = samplePrograms()
  const { programs, program, message } = duplicateProgram(
    before,
    'Carrot pass',
    '  South carrots  ',
  )
  assert.equal(message, 'Carrot pass duplicated as South carrots')
  assert.deepEqual(
    programs.map((p) => p.name),
    ['Wheat morning', 'Carrot pass', 'South carrots', 'Legacy spare'],
  )
  assert.deepEqual(program, {
    name: 'South carrots',
    fields: [],
    code: before[1].code,
    language: 'typescript',
  })
  // Source assignment stays intact and copy is unassigned.
  assert.deepEqual(programs[1].fields, [1])
  assert.deepEqual(programs[2].fields, [])

  // Legacy routine copy preserves omitted language too.
  const legacyCopy = duplicateProgram(programs, 'Legacy spare', 'Legacy spare copy')
  assert.equal(legacyCopy.program.language, undefined)
  assert.equal(programLanguage(legacyCopy.program), 'python')
})

test('duplicating enforces capacity, name limits, uniqueness and code length', () => {
  const programs = samplePrograms()
  assert.throws(() => duplicateProgram(programs, 'Wheat morning', ''), /Name this script first/)
  assert.throws(
    () => duplicateProgram(programs, 'Wheat morning', 'x'.repeat(MAX_NAME + 1)),
    new RegExp(String(MAX_NAME)),
  )
  assert.throws(() => duplicateProgram(programs, 'Wheat morning', 'Wheat morning'), /taken/)
  assert.throws(() => duplicateProgram(programs, 'Wheat morning', 'Carrot pass'), /taken/)
  assert.throws(() => duplicateProgram(programs, 'Missing', 'Fresh'), /not found/)

  const full: Program[] = Array.from({ length: MAX_PROGRAMS }, (_, i) => ({
    name: 'Routine ' + (i + 1),
    fields: [],
    code: 'print(farm.day)',
    language: 'python',
  }))
  assert.throws(() => duplicateProgram(full, 'Routine 1', 'Routine 25'), /make room/)

  const oversized: Program[] = [{ name: 'Huge', fields: [], code: '#'.repeat(MAX_CODE + 1) }]
  assert.throws(() => duplicateProgram(oversized, 'Huge', 'Huge copy'), /12,000/)
})

test('suggestCopyName produces unique trimmed names within MAX_NAME across repeated and long names', () => {
  const base: Program[] = [{ name: 'Daily', fields: [], code: 'print(1)' }]
  assert.equal(suggestCopyName(base, 'Daily'), 'Daily copy')

  const withCopy = duplicateProgram(base, 'Daily', 'Daily copy').programs
  assert.equal(suggestCopyName(withCopy, 'Daily'), 'Daily copy 2')
  assert.equal(suggestCopyName(withCopy, 'Daily copy'), 'Daily copy 2')

  const withTwo = duplicateProgram(withCopy, 'Daily copy', 'Daily copy 2').programs
  assert.equal(suggestCopyName(withTwo, 'Daily copy 2'), 'Daily copy 3')

  // Long names near MAX_NAME truncate cleanly without trailing spaces or collisions.
  const stem = 'x'.repeat(MAX_NAME - 6)
  assert.equal(suggestCopyName([], stem + '🚜'), stem + ' copy')
  const longName = 'Very long tractor automation routine 123'
  assert.equal(longName.length, MAX_NAME)
  const longList: Program[] = [{ name: longName, fields: [], code: 'print(1)' }]
  const first = suggestCopyName(longList, longName)
  assert.ok(first.length <= MAX_NAME)
  assert.equal(first, first.trim())
  assert.equal(validateProgramName(longList, first), first)

  const second = suggestCopyName(
    [...longList, { name: first, fields: [], code: 'print(1)' }],
    longName,
  )
  assert.ok(second.length <= MAX_NAME)
  assert.notEqual(second, first)
  assert.equal(second, second.trim())
})

test('renamed and duplicated routines round-trip cleanly through save validation and schedule assignment', () => {
  const game = purchase(
    { ...initial(), balance: 5000, deliveries: 2, served: ['bakery', 'stand'] },
    0,
    'field',
  )
  const renamed = renameProgram(samplePrograms(), 'Wheat morning', 'North wheat').programs
  const duplicated = duplicateProgram(renamed, 'North wheat', 'East wheat').programs
  const reassigned = assignProgram(duplicated, 1, 'East wheat')
  assert.deepEqual(
    reassigned.map((p) => [p.name, p.fields]),
    [
      ['North wheat', [0]],
      ['East wheat', [1]],
      ['Carrot pass', []],
      ['Legacy spare', []],
    ],
  )
  const save = {
    name: 'Hawthorn',
    createdAt: 100,
    lastPlayedAt: 100,
    progress: {
      farm: game,
      fieldId: 0,
      language: 'python' as const,
      code: '# editor draft stays intact',
      programs: reassigned,
      speed: 5,
      follow: true,
    },
  }
  writeFarm(slots[0], null, save)
  assert.deepEqual(readFarm(slots[0]), save)
})

test('countLines reports physical line counts accurately for code previews', () => {
  assert.equal(countLines(''), 0)
  assert.equal(countLines('print(farm.day)'), 1)
  assert.equal(countLines('a = 1\nb = 2\nc = 3'), 3)
  assert.equal(countLines('a = 1\r\nb = 2'), 2)
})

test('valid edits save at once and unfinished ones wait beside the last valid code', () => {
  const originals = samplePrograms()
  const a = editFile(originals, 'Wheat morning', '')
  const b = editFile(a, 'Carrot pass', 'console.log(field.name);')
  assert.equal(b[0].draft, '')
  assert.equal(b[0].code, originals[0].code)
  assert.deepEqual(b[1], { ...originals[1], code: 'console.log(field.name);' })
  assert.equal(b[2], originals[2])
  assert.throws(() => saveFile(b[0], b[0].draft!, 'python'), /Write a script/)
  assert.throws(() => saveFile(b[0], 'farm.wait()', 'python'), /Daily scripts/)
  assert.equal(editFile(originals, 'Wheat morning', 'farm.wait(1)')[0].draft, 'farm.wait(1)')
  assert.equal(editFile(originals, 'Legacy spare', 'farm.wait(1)')[2].code, 'farm.wait(1)')
  const broken = editFile(b, 'Carrot pass', 'console.log(;')
  assert.equal(broken[1].draft, 'console.log(;')
  assert.throws(() => assignProgram(broken, 0, 'Carrot pass'), /Fix “Carrot pass”/)
  assert.deepEqual(editFile(broken, 'Carrot pass', 'console.log(field.name);'), b)
  assert.deepEqual(editFile(a, 'Wheat morning', originals[0].code), originals)
  const renamed = renameProgram(b, 'Wheat morning', 'North')
  assert.equal(renamed.program.draft, '')
  assert.deepEqual(renamed.program.fields, [0])
  const copy = duplicateProgram(renamed.programs, 'North', 'South')
  assert.equal(copy.program.draft, undefined)
  assert.equal(copy.program.code, originals[0].code)
})

test('drafts left from before autosave are saved when they are valid', () => {
  const originals = samplePrograms()
  assert.equal(saveDrafts(originals), originals)
  const [first, second, third] = saveDrafts([
    { ...originals[0], draft: 'print(1)' },
    { ...originals[1], draft: 'console.log(;' },
    originals[2],
  ])
  assert.deepEqual(first, { ...originals[0], code: 'print(1)' })
  assert.deepEqual(second, { ...originals[1], draft: 'console.log(;' })
  assert.equal(third, originals[2])
})

test('edits that only a schedule forbids are saved when the schedule ends', () => {
  const originals = samplePrograms()
  const edited = editFile(originals, 'Wheat morning', 'farm.wait(1)')
  assert.deepEqual(assignProgram(edited, 0, '')[0], {
    ...originals[0],
    fields: [],
    code: 'farm.wait(1)',
  })
})
