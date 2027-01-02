import test from 'node:test'
import assert from 'node:assert/strict'
import { suggestions } from '../src/game/workspaceLanguage.ts'
import { bundle } from '../src/game/prepare.ts'

test('CodeMirror replaces paired quotes with one escaped helper name', async () => {
  const code = 'use("Ha")'
  const [item] = await suggestions(code, 7, 'python', ['Harvest "A"'])
  assert.equal(
    code.slice(0, item.from) + item.text + code.slice(item.to),
    'use(' + JSON.stringify(item.label) + ')',
  )
})

test('workspace suggests documented members in row loops in both languages', async () => {
  for (const [language, code, member] of [
    ['python', 'for plot in field.rows:\n    if plot.ne', 'needs_water'],
    ['typescript', 'for (const plot of field.rows) {\n  plot.ne', 'needsWater'],
  ]) {
    const options = await suggestions(code, code.length, language)
    const option = options.find((o) => o.label === member)
    assert.equal(option.from, code.length - 2)
    assert.match(option.info, /Dry/)
    const comment =
      (language === 'python' ? '# note\n' : '// note\n').repeat(800) +
      (language === 'python' ? '# tractor.' : '// tractor.')
    assert.deepEqual(await suggestions(comment, comment.length, language), [])
  }
})

test('the planner reports the source line without executing code', () => {
  const code = '# Load functions\nuse("Check")\ncheck()'
  assert.throws(() => bundle(code, false, 'python', []), /Line 2/)
  assert.doesNotThrow(() =>
    bundle(code, false, 'python', [
      { name: 'Check', fields: [], helper: true, code: 'def check():\n    print(1)' },
    ]),
  )
  assert.throws(() => bundle('const n: number = 1;\nconst x = ;', false, 'typescript', []), /Line 2/)
  assert.throws(() => bundle('print(1)\nimport sys', false, 'python', []), /Line 2/)
})
