import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompletionContext } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'

import { gameCompletions } from '../src/game/gameCompletions.ts'
import { farmCompletions } from '../src/game/completions.ts'
import { equipTractor, initial, purchase } from '../src/game/farm.ts'
import { accept, canDeliver } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { prepare } from '../src/game/prepare.ts'
import { pythonRunner } from '../src/game/python.ts'
import { advise, mission, samplesFor } from '../src/game/scripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { getAdvice } from '../src/game/gemini.server.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const samples = samplesFor('typescript')
const run = (code, farm = initial(), options = {}) =>
  compilePlan(runners, code, farm, { language: 'typescript', ...options })
const unlocked = () => ({
  ...initial(),
  deliveries: 2,
  served: ['bakery', 'grocer'],
  contract: null,
  balance: 20000,
})

test('the example libraries plan the same farm actions in both languages', () => {
  const python = samplesFor('python')
  assert.deepEqual(Object.keys(samples), Object.keys(python))
  const wide = purchase(unlocked(), 0, 'wide')
  const tilled = run(samples.Cultivate, wide).at(-1).state
  const planted = run(samples['Plant corn'], tilled).at(-1).state
  const dry = run('farm.wait(2)', purchase(planted, 0, 'sensor')).at(-1).state
  const ripe = run(samples['Water corn'] + '\nfarm.wait()', dry).at(-1).state
  const inputs = {
    'Plant wheat': tilled,
    'Plant carrots': tilled,
    'Plant corn': tilled,
    'Mixed planting': tilled,
    'Wide passes': wide,
    'Water corn': dry,
    'Sensor check': dry,
    Harvest: ripe,
  }
  for (const [name, script] of Object.entries(samples)) {
    const farm = inputs[name] ?? initial()
    const steps = run(script, farm)
    const expected = run(python[name], farm, { language: 'python' })
    assert.deepEqual(
      steps.map(({ line, ...action }) => action),
      expected.map(({ line, ...action }) => action),
      name,
    )
    assert.ok(
      steps.every((s) => s.line > 0 && s.line <= script.split('\n').length),
      name,
    )
  }
})

test('TypeScript next scripts complete the first three orders, including mixed wide passes', () => {
  let farm = initial()
  for (const id of ['bakery', 'grocer', 'bistro']) {
    if (!farm.contract) farm = accept(farm, id)
    if (id === 'bistro') farm = purchase(farm, 0, 'wide')
    for (let turn = 0; turn < 18 && !canDeliver(farm); turn++) {
      const job = mission(farm, 0, 'typescript')
      farm = run(job.code, farm).at(-1).state
    }
    assert.ok(canDeliver(farm), id)
    farm = run(mission(farm, 0, 'typescript').code, farm).at(-1).state
  }
  assert.deepEqual(farm.served, ['bakery', 'grocer', 'bistro'])
  assert.equal(farm.missed, 0)
})

test('typed functions read live rows and report original lines in playback and errors', () => {
  const steps = run(
    [
      'type Row = { index: number, state: string };',
      'function seed(row: Row): void {',
      '  tractor.driveToField(); tractor.cultivate(row);',
      '  tractor.park(); tractor.attach(Attachment.Seeder);',
      '  tractor.driveToField(); tractor.plant(row);',
      '  console.log(row.crop, row.state, row.readyDay);',
      '}',
      'seed(field.rows[0]);',
    ].join('\n'),
  )
  assert.deepEqual(
    steps.map((s) => s.line),
    [3, 3, 4, 4, 5, 5, 6],
  )
  assert.equal(steps.at(-1).message, 'wheat growing 2')
  assert.throws(
    () => run('const x: number = 1;\nif (field.rows[x].moisture) print(x)'),
    /Line 2 .*sensor/,
  )
  assert.throws(() => run('const x = 1;\nconst y = ;'), /Line 2 .*TypeScript/)
  assert.throws(() => run('tractor.work(3)'), /Line 1 .*field.rows/)
  assert.throws(() => run('farm.wait(1.5)'), /Line 1 .*between 1 and 30/)
  assert.throws(() => run('for(let i = 0; i < 301; i++) print(i)'), /300 commands/)
  assert.throws(() => run('import x from "x"'), /without imports/)
  assert.throws(() => run('await farm.wait()'), /synchronous/)
  assert.equal(
    run('console.log(typeof fetch, typeof document, typeof postMessage)')[0].message,
    'undefined undefined undefined',
  )
})

test('TypeScript recursion reports the script line and leaves the runtime usable', () => {
  const code = 'function recurse() { recurse(); } recurse();'
  assert.throws(() => run(code), /Line 1 .*stack overflow/i)
  const programs = [{ name: 'Recursive', fields: [0], language: 'typescript', code }]
  const steps = run('farm.wait(); console.log(farm.day);', initial(), { programs })
  assert.match(steps[1].message, /Line 1 .*stack overflow/i)
  assert.equal(steps.at(-1).message, '2')
  assert.equal(run('console.log(42);')[0].message, '42')
})

test('Python and TypeScript can each advance a mixed schedule with independent scopes', () => {
  const farm = purchase(unlocked(), 0, 'field')
  const programs = [
    { name: 'Legacy', fields: [0], code: 'x = 1\nprint(field.index, farm.day, x)' },
    {
      name: 'Typed',
      fields: [1],
      language: 'typescript',
      code: 'const x = 2; console.log(field.index, farm.day, x);',
    },
  ]
  for (const [language, code] of [
    ['python', 'x = 3\nfarm.wait(2)\nprint(field.index, x)'],
    ['typescript', 'const x = 3;\nfarm.wait(2);\nconsole.log(field.index, x);'],
  ]) {
    const steps = run(code, farm, { language, fieldId: 1, programs })
    assert.deepEqual(
      steps.filter((s) => s.kind === 'print').map((s) => s.message),
      ['0 2 1', '1 2 2', '0 3 1', '1 3 2', '1 3'],
    )
    assert.deepEqual(
      steps.filter((s) => !s.program).map((s) => s.line),
      [2, 2, 3],
    )
  }
})

test('a failed TypeScript schedule rolls back only its own passes and cannot advance time', () => {
  const farm = purchase(unlocked(), 0, 'field')
  assert.throws(() => prepare('farm . wait()', true, 'typescript'), /Daily scripts/)
  assert.doesNotThrow(() =>
    prepare('// farm.wait()\nconsole.log("farm.wait()")', true, 'typescript'),
  )
  for (const [failure, message] of [
    ['console.log(field.rows[0].moisture)', /Line 2 .*sensor/],
    ['const {wait} = farm; wait()', /Line 2 .*Daily scripts/],
  ]) {
    const programs = [
      {
        name: 'Typed',
        fields: [0],
        language: 'typescript',
        code:
          'tractor.driveToField(); tractor.cultivate(field.rows[0]); tractor.park(); tractor.attach(Attachment.Seeder); tractor.driveToField(); tractor.plant(field.rows[0]);\n' +
          failure,
      },
      {
        name: 'Legacy',
        fields: [1],
        code: 'tractor.drive_to_field()\ntractor.cultivate(field.rows[0])\ntractor.park()\ntractor.attach(Attachment.Seeder)\ntractor.drive_to_field()\ntractor.plant(field.rows[0])',
      },
    ]
    const steps = run('farm.wait()', farm, { programs })
    assert.match(steps[1].message, message)
    const state = steps.at(-1).state
    assert.deepEqual(
      state.fields.map((f) => f.rows[0].state),
      ['soil', 'growing'],
    )
    assert.equal(state.balance, farm.balance - 25)
    assert.equal(state.day, 2)
  }
})

test('TypeScript hints and tutor examples stay in the selected language', async () => {
  const code = samples['Debug skipped rows']
  const farm = run(code).at(-1).state
  const local = advise(farm, code, '', 0, 'typescript')
  assert.match(local.note, /2, 4, 6/)
  assert.deepEqual(
    run(local.code, farm)
      .filter((s) => s.kind === 'work')
      .map((s) => s.value),
    ['1', '3', '5'],
  )
  const input = { code, language: 'typescript', image: '', question: 'Why gaps?', report: '' }
  await getAdvice(input, 'test', 'example', async (_, options) => {
    const prompt = JSON.parse(options.body).systemInstruction.parts[0].text
    assert.match(prompt, /TypeScript/)
    assert.match(prompt, /tractor\.canWork/)
    assert.ok(prompt.includes(samples.Cultivate))
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(local) }] } }],
    })
  })
})

test('editor suggestions match the farm API for the selected language', () => {
  const doc = 'if (tractor.ca'
  const context = new CompletionContext(EditorState.create({ doc }), doc.length, false)
  for (const [language, name] of [
    ['python', 'can_work'],
    ['typescript', 'canWork'],
  ]) {
    const result = farmCompletions(language)(context)
    assert.equal(result.from, doc.indexOf('ca'))
    const method = result.options.find((o) => o.label === name)
    assert.equal(method.detail, '(row, Crop.Wheat)')
    assert.match(method.info, /before a pass/)
  }
})

test('TypeScript sees model-specific timing, refill costs and usable wide gear', () => {
  const wide = purchase(accept(unlocked(), 'bakery'), 0, 'wide')
  wide.fields[0].fuel = 3
  const inspect =
    'console.log(tractor.model, tractor.fuel, tractor.fuelPerPass, tractor.attachMinutes, tractor.passMinutes, field.wide)'
  const compact = equipTractor(wide, 0, 'compact')
  assert.equal(run(inspect, compact)[0].message, 'C65 3 1 2 30 false')
  assert.doesNotMatch(mission(compact, 0, 'typescript').code, /workPair/)
  const heavy = equipTractor(wide, 0, 'heavy')
  assert.equal(run(inspect, heavy)[0].message, 'H180 3 4 5 36 true')
  const steps = run(mission(heavy, 0, 'typescript').code, heavy)
  assert.equal(steps.filter((s) => s.kind === 'work').length, 3)
  assert.equal(steps.at(-1).state.fields[0].fuel, 48)
})

test('TypeScript supports named values and completion for strict comparisons', () => {
  const doc = 'if (row.state === So'
  const result = gameCompletions(
    new CompletionContext(EditorState.create({ doc }), doc.length, false),
  )
  assert.deepEqual(
    result.options.map((option) => option.label),
    ['RowState.Soil'],
  )
  const steps = run(`farm.buy(Gear.Sensor);
    const row = field.rows[0];
    if (tractor.model === TractorModel.A84 && row.state === RowState.Soil) {
      tractor.driveToField();
      tractor.cultivate(row);
      tractor.park();
      tractor.attach(Attachment.Seeder);
      tractor.driveToField();
      tractor.plant(row, Crop.Wheat);
      console.log(tractor.tool === Attachment.Seeder, row.crop, field.sensor);
    }`)
  assert.equal(steps.at(-1).message, 'true wheat true')
  assert.throws(() => run('Attachment.Seeder = Attachment.Sprayer'), /read.only/i)
})

test('TypeScript and Python share the same explicit trip and garage constraints', () => {
  assert.throws(() => run('tractor.work(field.rows[0])'), /driveToField/)
  const arrived = run('tractor.driveToField();', initial()).at(-1).state
  assert.throws(() => run('tractor.attach(Attachment.Seeder)', arrived), /park/)
  assert.throws(() => run('tractor.harvest(field.rows[0])', arrived), /park/)
  const parked = run('assert tractor.in_field\ntractor.park()', arrived, { language: 'python' }).at(
    -1,
  ).state
  const steps = run(
    'console.log(tractor.inGarage, tractor.inField, tractor.travelMinutes, tractor.changeMinutes)',
    parked,
  )
  assert.equal(steps[0].message, 'true false 8 4')
})
