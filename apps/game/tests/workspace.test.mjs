import test from 'node:test'
import assert from 'node:assert/strict'
import { suggestions, diagnostic } from '../src/game/workspaceLanguage.ts'

test('Monaco replaces paired quotes with one escaped helper name', async () => {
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

test('workspace reports planner errors on the active script line without executing code', () => {
  const code = '# Load functions\nuse("Check")\ncheck()'
  assert.equal(diagnostic(code, 'python', []).line, 2)
  assert.equal(
    diagnostic(code, 'python', [
      { name: 'Check', fields: [], helper: true, code: 'def check():\n    print(1)' },
    ]),
    undefined,
  )
  assert.equal(diagnostic('const n: number = 1;\nconst x = ;', 'typescript', []).line, 2)
  assert.equal(diagnostic('print(1)\nimport sys', 'python', []).line, 2)
})
