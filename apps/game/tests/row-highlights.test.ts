import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { initial, SECTIONS } from '../src/game/farm.ts'
import { badgeColumn, highlightedRows } from '../src/game/rowHighlights.ts'

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  resolve: { tsconfigPaths: true },
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())
const { useTileGrid } = await server.ssrLoadModule('/src/game/TileGrid.tsx')

function overlay(coachRows?: number[], change = {}) {
  const sim = { field: initial().fields[0], sceneReady: true, fallback: false, ...change }
  function View() {
    const tiles = useTileGrid(sim, coachRows)
    return createElement('div', null, tiles.highlights, tiles.overlay)
  }
  return renderToStaticMarkup(createElement(View))
}

test('highlighted rows are valid, unique and in field order', () => {
  assert.deepEqual(highlightedRows([4, 1, 4, 0, -1, 7, 2.5, NaN], 6), [1, 4])
  assert.deepEqual(highlightedRows(undefined, 6), [])
})

test('highlights are numbered and named without turning on the grid', () => {
  const html = overlay([5, 2])
  assert.match(html, /role="img" aria-label="Highlighted in [^"]+: row 2, row 5"/)
  assert.equal(html.match(/class="rowGlow"/g)?.length, 2)
  // One-based row 2 covers the field plane from 1 to 2.
  assert.match(html, /class="rowGlow" x="0" y="1.05"/)
  assert.match(html, />R2<.*>R5</)
  assert.doesNotMatch(html, /tileGrid/)
})

test('no overlay is drawn without rows, before the scene is ready or without WebGL', () => {
  const empty = '<div></div>'
  assert.equal(overlay(), empty)
  assert.equal(overlay([]), empty)
  assert.equal(overlay([2], { sceneReady: false }), empty)
  assert.equal(overlay([2], { fallback: true }), empty)
})

test('a badge sits at the left end, then slides along its row to stay visible', () => {
  const at = (m: number[], y = 2.5) => {
    const x = badgeColumn(m, y, 1000, 800)
    return { x, left: m[0] * x + m[2] * y + m[4], top: m[1] * x + m[3] * y + m[5] }
  }
  assert.equal(at([52, 0, 0, 40, 300, 200]).x, 0.5)
  // Zoomed in with the row's left end off screen.
  assert.ok(Math.abs(at([200, 0, 0, 150, -500, 0]).left - 200) < 1e-6)
  // Only the row's far end is visible, outside the preferred area.
  assert.ok(Math.abs(at([200, 0, 0, 150, -900, 0]).left - 20) < 1e-6)
  // Orbited: rows run diagonally, or from right to left.
  for (const m of [
    [150, -90, 90, 75, -400, 500],
    [-150, 20, -20, -75, 1300, 500],
  ]) {
    const { x, left, top } = at(m)
    assert.ok(x >= 0 && x <= SECTIONS)
    assert.ok(left >= 199 && left <= 901 && top >= 109 && top <= 661, `${left}, ${top}`)
  }
  // A row entirely off screen keeps its default place.
  assert.equal(at([52, 0, 0, 40, 300, 5000]).x, 0.5)
})

test('the coach presents the question before the solution and hides stale positions', async () => {
  const { CoachPanel } = await server.ssrLoadModule('/src/game/CoachPanel.tsx')
  const lesson = {
    note: 'Half the field remains.',
    code: 'corrected_script()',
    line: 4,
    rows: [2, 4, 6],
    quiz: {
      question: 'Which rows does this loop visit?',
      choices: ['Odd rows', 'All rows'],
      correct: 0,
      explanation: 'Remove the slice.',
    },
  }
  const { useCoach } = await server.ssrLoadModule('/src/game/useCoach.ts')
  const original = '# Original\n\n\nfor row in field.rows[::2]:'
  // Drive the local hook through a close, edit and reopen without a DOM or live account.
  const farm = initial()
  function Panel({ edit }: { edit: boolean }) {
    const [step, setStep] = useState(0)
    const source = edit && step >= 2 ? original.replace('[::2]', '') : original
    const tutor = useCoach({ farm, fieldId: 0 }, source, 'python', '', {
      checkOnMount: true,
    })
    if (step === 0) void tutor.open(false, lesson)
    if (step === 1) tutor.close()
    if (step === 2) void tutor.open()
    if (step < 3) {
      setStep(step + 1)
      return null
    }
    assert.equal(tutor.visible, true)
    assert.equal(tutor.answer.lesson, lesson)
    assert.equal(tutor.stale, edit)
    assert.equal(tutor.line, edit ? undefined : lesson.line)
    assert.deepEqual(tutor.rows, edit ? undefined : lesson.rows)
    assert.equal(tutor.answer.test.status, 'testing')
    const totals = { rows: 3, crates: 3, cash: 0, days: 0, errors: [] }
    const test = {
      ...tutor.answer.test,
      status: 'done',
      result: { passed: true, progress: '3 of 6 crates → 6 of 6', totals, added: [] },
    }
    return createElement(CoachPanel, {
      tutor: { ...tutor, available: edit, answer: { ...tutor.answer, test } },
      apply: () => assert.fail('displaying a hint must leave the script unchanged'),
    })
  }
  const fresh = renderToStaticMarkup(createElement(Panel, { edit: false }))
  assert.match(fresh, /<dialog[^>]+aria-labelledby=/)
  assert.match(fresh, /aria-label="Close coach"/)
  assert.match(fresh, /Saved Gemini example/)
  assert.match(fresh, /Line 4/)
  assert.match(fresh, /<code>for row in field\.rows\[::2\]:<\/code>/)
  assert.match(fresh, /View rows 2, 4, 6/)
  assert.match(fresh, /Which rows does this loop visit/)
  assert.match(fresh, /Review fix/)
  assert.match(fresh, /Tested in the simulator: 3 of 6 crates → 6 of 6/)
  assert.doesNotMatch(
    fresh,
    /corrected_script|Remove the slice|Use this script|Diagnose with Gemini/,
  )
  const changed = renderToStaticMarkup(createElement(Panel, { edit: true }))
  assert.match(changed, /Saved Gemini example/)
  assert.match(changed, /Your code changed/)
  assert.match(changed, /Diagnose with Gemini/)
  assert.doesNotMatch(changed, /Line 4|View rows 2, 4, 6|Review fix|Tested in the simulator/)
})

test('the coach names a called file and hides fixes that do not apply', async () => {
  const { CoachPanel } = await server.ssrLoadModule('/src/game/CoachPanel.tsx')
  const { useCoach } = await server.ssrLoadModule('/src/game/useCoach.ts')
  const job = {
    name: 'Picker',
    code: 'a\nb',
    role: 'machine',
    machines: ['harvester-grain'],
    fields: [],
  }
  function Panel({ called }: { called: boolean }) {
    const [step, setStep] = useState(0)
    const tutor = useCoach({ farm: initial(), fieldId: 0 }, 'a\nb', 'python', 'Line 2 · Oops', {
      checkOnMount: true,
      library: { programs: [job], file: 'Picker', machineId: 'harvester-grain' },
    })
    if (step === 0) {
      tutor.hint()
      setStep(1)
      return null
    }
    const target = { name: 'Helper file', source: 'one\ntwo()', fieldId: 0 }
    const shown = called ? { ...tutor, answer: { ...tutor.answer, target } } : tutor
    return createElement(CoachPanel, { tutor: shown, apply: () => {} })
  }
  const local = renderToStaticMarkup(createElement(Panel, { called: false }))
  assert.match(local, /Line 2 · Oops/)
  assert.match(local, /<code>harvester.harvest\(rows\)<\/code>/)
  assert.doesNotMatch(local, /Review fix/)
  const called = renderToStaticMarkup(createElement(Panel, { called: true }))
  assert.match(called, /<strong>Helper file<\/strong>/)
  assert.match(called, /<code>two\(\)<\/code>/)
})

test('the coach offers only a fix that passed in the simulator', async () => {
  const { CoachPanel } = await server.ssrLoadModule('/src/game/CoachPanel.tsx')
  const { useCoach } = await server.ssrLoadModule('/src/game/useCoach.ts')
  const lesson = { note: 'Look.', code: 'suggested()', line: 0, rows: [] }
  const totals = { rows: 6, crates: 6, cash: -25, days: 0, errors: ['No passes'] }
  function render(test: object, outdated = false) {
    function Panel() {
      const tutor = useCoach({ farm: initial(), fieldId: 0 }, 'a', 'python', '', {
        checkOnMount: true,
      })
      const answer = { lesson, source: 'a', label: 'Gemini', id: 1, test }
      return createElement(CoachPanel, {
        tutor: { ...tutor, answer, outdated, stale: false },
        apply: () => {},
      })
    }
    return renderToStaticMarkup(createElement(Panel))
  }
  const passed = {
    status: 'done',
    result: { passed: true, totals, own: { ...totals, rows: 3, errors: [] }, added: ['sales'] },
  }
  const good = render(passed)
  assert.match(good, /Tested in the simulator: this fix runs/)
  assert.match(good, /Your script/)
  assert.match(good, /−\$25/)
  assert.match(good, /No passes/)
  assert.match(good, /adds sales/)
  assert.match(good, /Review fix/)

  const failed = { passed: false, error: 'Line 1 · boom', failure: 'Line 1 · boom' }
  const bad = render({ status: 'done', retried: true, result: failed })
  assert.match(bad, /neither fix works/)
  assert.match(bad, /Line 1 · boom/)
  for (const html of [
    bad,
    render(passed, true),
    render({ status: 'testing' }),
    render({ status: 'retrying', result: failed }),
    render({ status: 'stopped' }),
    render({ status: 'unavailable' }),
  ])
    assert.doesNotMatch(html, /Review fix|Use this script/)
  assert.match(render({ status: 'testing' }), /Stop test/)
})
