import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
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
  function panel(stale: boolean, available: boolean) {
    return renderToStaticMarkup(
      createElement(CoachPanel, {
        tutor: {
          answer: {
            source: '# Original\n\n\nfor row in field.rows[::2]:',
            lesson,
            label: 'Saved Gemini example',
            id: 1,
          },
          visible: true,
          stale,
          available,
        },
        apply: () => assert.fail('displaying a hint must leave the script unchanged'),
      }),
    )
  }
  const fresh = panel(false, false)
  assert.match(fresh, /<dialog[^>]+aria-labelledby=/)
  assert.match(fresh, /aria-label="Close coach"/)
  assert.match(fresh, /Saved Gemini example/)
  assert.match(fresh, /Line 4/)
  assert.match(fresh, /<code>for row in field\.rows\[::2\]:<\/code>/)
  assert.match(fresh, /View rows 2, 4, 6/)
  assert.match(fresh, /Which rows does this loop visit/)
  assert.match(fresh, /Review fix/)
  assert.doesNotMatch(
    fresh,
    /corrected_script|Remove the slice|Use this script|Diagnose with Gemini/,
  )
  const changed = panel(true, true)
  assert.match(changed, /Your code changed/)
  assert.match(changed, /Diagnose with Gemini/)
  assert.doesNotMatch(changed, /Line 4|View rows 2, 4, 6|Review fix/)
})
