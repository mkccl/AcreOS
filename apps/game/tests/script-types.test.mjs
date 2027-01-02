import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { initial } from '../src/game/farm.ts'
import { starterJobScripts } from '../src/game/starterScripts.ts'
import { helperSources } from '../src/game/prepare.ts'
import { scriptTypes } from '../src/game/scriptTypes.ts'
import { lessons } from '../src/game/practice/lessons.ts'
import { samplesFor } from '../src/game/scripts.ts'
import { fleetExamples } from '../src/game/machineExamples.ts'

test('only enabled, same-language helpers used by the draft contribute bindings', () => {
  const programs = [
    { name: 'One', helper: true, code: 'first = 1' },
    { name: 'Two', helper: true, code: 'use("One")\nsecond = first+1' },
    { name: 'Three', helper: false, code: 'ignored = 1' },
    { name: 'Four', helper: true, language: 'typescript', code: 'const ignored = 2' },
  ]
  assert.deepEqual(
    helperSources(
      'use("Two")\nuse("One")\nuse("Three")\nuse("Four")\nunfinished(',
      'python',
      programs,
    ),
    ['first = 1', 'use("One")\nsecond = first+1'],
  )
})

test('TypeScript checks samples and practice starters in independent tabs', () => {
  const options = {
    target: ts.ScriptTarget.ES2020,
    lib: ['lib.es2020.d.ts'],
    moduleDetection: ts.ModuleDetectionKind.Force,
    strict: false, // Match Monaco’s bundled TypeScript defaults.
    types: [],
    noEmit: true,
  }
  const files = {
    'acre.d.ts': scriptTypes('typescript', 'global'),
    'starter.ts': starterJobScripts(initial(), 0, 'typescript', []).code + '\nfarm.wait(1);',
    'first.ts':
      'const row = field.rows[0]; tractor.plant(row, Crop.Corn); console.log(row.index); tractor.move("right")',
    'second.ts':
      'const row = field.rows[1]; tractor.move(42); row.missing; tractor.attach(Crop.Wheat)',
  }
  for (const lesson of lessons) files['lesson-' + lesson.id + '.ts'] = lesson.starter.typescript
  for (const [name, code] of Object.entries(samplesFor('typescript')))
    files['example-' + name + '.ts'] = code
  const host = ts.createCompilerHost(options)
  const read = host.readFile
  host.readFile = (path) => files[path] ?? read(path)
  const program = ts.createProgram(Object.keys(files), options, host)
  const diagnostics = ts.getPreEmitDiagnostics(program)
  assert.deepEqual(
    diagnostics.map((d) => [d.file?.fileName, d.code]),
    [
      ['second.ts', 2345],
      ['second.ts', 2339],
      ['second.ts', 2345],
    ],
  )
})

test('Pyright checks samples, practice starters and fleet examples', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'acre-types-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'globalapi.pyi'), scriptTypes('python', 'global'))
  writeFileSync(
    join(dir, 'starter.py'),
    'from globalapi import *\n' +
      starterJobScripts(initial(), 0, 'python', []).code +
      '\nfarm.wait(1)\ntractor.move("right")',
  )
  for (const lesson of lessons)
    writeFileSync(
      join(dir, 'lesson-' + lesson.id + '.py'),
      'from globalapi import *\n' + lesson.starter.python,
    )
  for (const [name, code] of Object.entries(samplesFor('python')))
    writeFileSync(join(dir, 'example-' + name + '.py'), 'from globalapi import *\n' + code)
  for (const role of ['farm', 'field', 'harvester', 'tractor']) {
    writeFileSync(join(dir, role + 'api.pyi'), scriptTypes('python', role, ['North Field']))
    const examples = fleetExamples(role, 'python')
      .map((item) => item.code)
      .join('\n')
    writeFileSync(join(dir, role + '.py'), 'from ' + role + 'api import *\n' + examples)
  }
  writeFileSync(
    join(dir, 'errors.py'),
    'from tractorapi import *\ntractor.move(42)\nfield.rows[0].missing\n',
  )
  const cli = fileURLToPath(import.meta.resolve('pyright'))
  let output
  try {
    output = execFileSync(process.execPath, [cli, '--outputjson', '.'], {
      cwd: dir,
      encoding: 'utf8',
    })
  } catch (error) {
    if (error.status !== 1) throw error
    output = error.stdout
  }
  const errors = JSON.parse(output).generalDiagnostics.filter((d) => d.severity === 'error')
  assert.deepEqual(
    new Set(errors.map((d) => basename(d.file) + ':' + d.range.start.line)),
    new Set(['errors.py:1', 'errors.py:2']),
    JSON.stringify(errors),
  )
  assert.match(errors[0].message, /target/)
  assert.match(errors[1].message, /missing/)
})
