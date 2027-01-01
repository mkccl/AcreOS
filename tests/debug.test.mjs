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
