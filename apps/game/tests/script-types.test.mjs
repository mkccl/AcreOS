import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { initial, newGame } from '../src/game/farm.ts'
import { starterJobScripts } from '../src/game/starterScripts.ts'
import { helperSources } from '../src/game/prepare.ts'
import { scriptTypes } from '../src/game/scriptTypes.ts'
import { lessons } from '../src/game/practice/lessons.ts'
import { farmSamples, samplesFor } from '../src/game/scripts.ts'
import { yardScript } from '../src/game/yardScripts.ts'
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
    'computer.ts':
      'farm.buy(Gear.Computer); farm.buy(Gear.Workspace); let best: Order | null = null; for (const order of farm.orders) { if (order.available && (!best || order.reward > best.reward)) best = order; for (const item in order.needs) console.log(order.needs[item as Item]); } if (best) farm.accept(best.buyer); console.log(farm.hasComputer && weather.forecast(1), machines.tractor().fuel, machines.tractor().minutesLeft)',
    'trade.ts':
      'if (!farm.hasHarvester(Crop.Carrot) && farm.canBuyHarvester(Crop.Carrot)) farm.buyHarvester(Crop.Carrot); if (farm.buyer) farm.cancel();',
    'first.ts':
      'const row = field.rows[0]; tractor.plant(row, Crop.Corn); console.log(row.index); tractor.move("right")',
    'second.ts':
      'const row = field.rows[1]; tractor.move(42); row.missing; tractor.attach(Crop.Wheat)',
  }
  const practice = { 'acre.d.ts': scriptTypes('typescript', undefined, [], true) }
  for (const lesson of lessons) practice['lesson-' + lesson.id + '.ts'] = lesson.starter.typescript
  for (const [name, code] of Object.entries(samplesFor('typescript')))
    practice['example-' + name + '.ts'] = code
  for (const [name, code] of Object.entries(farmSamples(newGame(), 'typescript')))
    files['yard-' + name + '.ts'] = code
  const check = (files) => {
    const host = ts.createCompilerHost(options)
    const read = host.readFile
    host.readFile = (path) => files[path] ?? read(path)
    const program = ts.createProgram(Object.keys(files), options, host)
    return ts.getPreEmitDiagnostics(program).map((d) => [d.file?.fileName, d.code])
  }
  assert.deepEqual(check(practice), [])
  const plans = { 'acre.d.ts': scriptTypes('typescript', 'farm', ['North Field']) }
  for (const { name, code } of fleetExamples('farm', 'typescript')) plans[name + '.ts'] = code
  assert.deepEqual(check(plans), [])
  const cuts = { 'acre.d.ts': scriptTypes('typescript', 'harvester') }
  for (const { name, code } of fleetExamples('harvester', 'typescript')) cuts[name + '.ts'] = code
  assert.deepEqual(check(cuts), [])
  assert.deepEqual(check(files), [
      ['second.ts', 2345],
      ['second.ts', 2339],
      ['second.ts', 2554],
    ],
  )
})

test('Pyright checks samples, practice starters and fleet examples', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'acre-types-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'globalapi.pyi'), scriptTypes('python', 'global'))
  writeFileSync(join(dir, 'practiceapi.pyi'), scriptTypes('python', undefined, [], true))
  writeFileSync(
    join(dir, 'starter.py'),
    'from globalapi import *\n' +
      starterJobScripts(initial(), 0, 'python', []).code +
      '\nfarm.wait(1)\ntractor.move("right")' +
      '\nfarm.buy(Gear.Computer)\nfarm.buy(Gear.Workspace)\nbest = None\nfor order in farm.orders:\n    if order.available and (best is None or order.reward > best.reward):\n        best = order\n    for item in order.needs:\n        print(farm.stock(item), order.needs[item])\nif best:\n    farm.accept(best.buyer)\nprint(farm.has_computer and weather.forecast(1), machines.tractor().fuel, machines.tractor().minutes_left)',
  )
  writeFileSync(
    join(dir, 'trade.py'),
    'from globalapi import *\nif not farm.has_harvester(Crop.Carrot) and farm.can_buy_harvester(Crop.Carrot):\n    farm.buy_harvester(Crop.Carrot)\nif farm.buyer:\n    farm.cancel()',
  )
  for (const lesson of lessons)
    writeFileSync(
      join(dir, 'lesson-' + lesson.id + '.py'),
      'from practiceapi import *\n' + lesson.starter.python,
    )
  for (const [name, code] of Object.entries(samplesFor('python')))
    writeFileSync(join(dir, 'example-' + name + '.py'), 'from practiceapi import *\n' + code)
  for (const [name, code] of Object.entries(farmSamples(newGame(), 'python')))
    writeFileSync(join(dir, 'yard-' + name + '.py'), 'from globalapi import *\n' + code)
  for (const role of ['farm', 'field', 'harvester', 'tractor']) {
    writeFileSync(join(dir, role + 'api.pyi'), scriptTypes('python', role, ['North Field']))
    const examples = fleetExamples(role, 'python')
      .map((item) => yardScript(item.code, 'python', { cultivator: 3, seeder: 4, sprayer: 5 }))
      .join('\n')
    const extra =
      role === 'farm'
        ? '\nprint(fields.north.has_ripe(), fields.north.has_ripe(Crop.Wheat), fields.north.needs_water)'
        : ''
    writeFileSync(join(dir, role + '.py'), 'from ' + role + 'api import *\n' + examples + extra)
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
