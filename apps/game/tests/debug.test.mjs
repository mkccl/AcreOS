import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EditorState } from '@codemirror/state'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { points, setPoints } from '../src/game/breakpoints.ts'
import { initial } from '../src/game/farm.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { challenges } from '../src/game/challenges/registry.ts'
import { scoreRun } from '../src/game/challenges/score.ts'
import { solutions } from './fixtures/challenge-solutions.mjs'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
test('breakpoints follow inserted lines and stay attached through a text edit', () => {
  let state = EditorState.create({
    doc: 'first\nsecond\nthird',
    extensions: [points],
  })
  state = state.update({ effects: setPoints.of([2]) }).state
  for (const change of [
    { from: 6, insert: 'new\n' },
    { from: 10, insert: 'also ' },
  ]) {
    state = state.update({ changes: change }).state
    assert.deepEqual(state.field(points), [3])
  }
})
test('deleting a line removes its breakpoint', () => {
  let state = EditorState.create({ doc: 'first\nsecond\nthird', extensions: [points] })
  state = state.update({ effects: setPoints.of([2]) }).state
  assert.deepEqual(state.update({ changes: { from: 6, to: 13 } }).state.field(points), [])
})
for (const language of Object.keys(runners)) {
  const py = language === 'python'
  test(language + ' · trace preserves challenge plans, costs and scores', () => {
    for (const c of challenges) {
      const source = solutions[c.id].gold[language]
      const trace = { frames: [] }
      const steps = compilePlan(runners, source, c.start(), { language })
      const replay = compilePlan(runners, source, c.start(), { language }, trace)
      assert.ok(trace.frames.length)
      assert.deepEqual(replay, steps)
      assert.deepEqual(scoreRun(c, replay, source, language), scoreRun(c, steps, source, language))
    }
  })
  test(language + ' · helper variables, loop iterations, cycles and failure location', () => {
    const code = py
      ? `def visit(row):
    items = [Crop.Wheat, row]
    items.append(items)
    for n in range(2):
        data = {"n": n}
        print(n)
    print(missing)`
      : `function visit(row){
 const items=[Crop.Wheat,row];
 items.push(items);
 for(let n=0;n<2;n++){
  const data={n};
  print(n); }
 print(missing); }`
    const programs = [{ name: 'Rows', language, code, fields: [], helper: true }]
    const trace = { frames: [] }
    const run = () =>
      compilePlan(
        runners,
        'use("Rows")\nvisit(field.rows[0])',
        initial(),
        { language, programs },
        trace,
      )
    assert.throws(run, /Rows · Line 7/)
    const loop = trace.frames.filter((f) => f.line === 6)
    assert.deepEqual(
      loop.map((f) => f.actions),
      [0, 1],
    )
    assert.deepEqual(
      loop.map((f) => Object.fromEntries(f.variables).n),
      ['0', '1'],
    )
    assert.match(Object.fromEntries(loop[1].variables).data, /n.*1/)
    const last = trace.frames.at(-1)
    assert.equal(last.fn, 'visit')
    assert.equal(last.script, 'Rows')
    assert.equal(last.line, 7)
    assert.match(Object.fromEntries(last.variables).items, /Crop.Wheat.*Row\(0\).*…/)
  })
  test(language + ' · trace caps leave the script free to finish', () => {
    const source = py
      ? 'x=0\nfor i in range(3000):\n x+=1\nprint(x)'
      : 'let x=0; for(let i=0;i<3000;i++) x++; print(x);'
    const trace = { frames: [] }
    const steps = compilePlan(runners, source, initial(), { language }, trace)
    assert.equal(steps[0].value, '3000')
    assert.equal(trace.truncated, true)
    assert.equal(trace.frames.length, 2000)
  })
}

test('Python captures annotated assignments and both enumerate targets', () => {
  for (const target of ['i, row', '(i, row)']) {
    const trace = { frames: [] }
    const source = `x: int = 1
for ${target} in enumerate(field.rows):
    print(i)`
    compilePlan(runners, source, initial(), {}, trace)
    assert.deepEqual(Object.fromEntries(trace.frames.at(-1).variables), {
      x: '1',
      i: '5',
      row: 'Row(5)',
    })
  }
})

test('TypeScript probes nested expressions before closing a braceless return', () => {
  const source = `function pick(ok) {
  if (ok) return (r) => r.index
}
print(pick(true)(field.rows[0]))`
  const trace = { frames: [] }
  const steps = compilePlan(runners, source, initial(), { language: 'typescript' }, trace)
  assert.equal(steps[0].value, '0')
  assert.equal(Object.fromEntries(trace.frames.at(-1).variables).r, 'Row(0)')
})

test('TypeScript reports the failing while condition on the correct iteration', () => {
  const source = 'let i=0; const rows=[{ready:true}];\nwhile (rows[i].ready) i++;'
  const trace = { frames: [], failure: 'Line 2 · error' }
  assert.throws(
    () => compilePlan(runners, source, initial(), { language: 'typescript' }, trace),
    /Line 2/,
  )
  assert.equal(Object.fromEntries(trace.frames.at(-1).variables).i, '1')
})

test('only breakpoints in reachable helpers trigger replay', () => {
  const programs = [
    { name: 'Leaf', code: 'print(1)', helper: true, fields: [] },
    { name: 'Parent', code: 'use("Leaf")', helper: true, fields: [] },
  ]
  for (const [source, expected] of [
    ['print(2)', false],
    ['use("Parent")', true],
  ]) {
    let debug
    compilePlan(runners, source, initial(), {
      programs,
      onBundle(script) {
        debug = ['Leaf'].some(script.uses)
      },
    })
    assert.equal(debug, expected)
  }
})

for (const language of Object.keys(runners)) {
  test(language + ' · recursive frames retain their own values and unwind', () => {
    const source =
      language === 'python'
        ? 'def count(n):\n if n:\n  count(n-1)\n print(n)\ncount(2)'
        : 'function count(n){\n if(n)\n  count(n-1);\n print(n);\n}\ncount(2)'
    const trace = { frames: [] }
    compilePlan(runners, source, initial(), { language }, trace)
    const stops = trace.frames.filter((f) => f.line === 4)
    assert.deepEqual(
      stops.map((f) => f.callers.length),
      [3, 2, 1],
    )
    assert.deepEqual(
      stops[0].callers.map((f) => Object.fromEntries(f.variables).n),
      ['1', '2', undefined],
    )
  })
  test(
    language + ' · row watches read the paused frame and respect the sensor upgrade',
    async () => {
      const { watchValue } = await import('../src/game/watch.ts')
      const py = language === 'python'
      const source = py
        ? 'for row in field.rows:\n print(row.index)'
        : 'for (const row of field.rows) {\n print(row.index); }'
      const trace = { frames: [] }
      compilePlan(runners, source, initial(), { language }, trace)
      const frames = trace.frames.filter((f) => f.line === 2)
      const watch = (expr) => watchValue(expr, frames[1], language)
      assert.equal(watch('row.index + 2 * 4'), '9')
      assert.equal(watch('row.state == RowState.Soil'), py ? 'True' : 'true')
      assert.equal(watch('row.moisture'), 'Unavailable')
      assert.equal(watch('farm.wait(1)'), 'Unavailable')
      assert.equal(watch('row.index = 4'), 'Unavailable')
      assert.equal(watch('unknown + 1'), 'Unavailable')
    },
  )
}
