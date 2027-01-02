import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer, type ViteDevServer } from 'vite'
import { fileURLToPath } from 'node:url'
import {
  dispatchHarvester,
  initial,
  plan,
  returnHome,
  SECTIONS,
  type Farm,
  type Field,
  type Row,
} from '../src/game/farm.ts'
import {
  mapSections,
  mapSelection,
  rowLabel,
  rowReport,
  rowStatus,
  sectionNames,
  tractorPlace,
} from '../src/game/fieldReport.ts'

const soil: Row = initial().fields[0].rows[0]
const tilled: Row = { ...soil, state: 'tilled' }
const growing: Row = { ...soil, state: 'growing', crop: 'corn', readyDay: 4, moisture: 60 }
const ripe: Row = { ...soil, state: 'ripe', crop: 'carrot', readyDay: 1, moisture: 35 }

function setup(row: Row, change: Partial<Field> = {}, index = 0) {
  const farm = initial()
  farm.ownedHarvesters.push('carrot', 'corn')
  const rows = [...farm.fields[0].rows]
  rows[index] = row
  const field: Field = {
    ...farm.fields[0],
    last: 0,
    position: 0,
    facesRight: true,
    rows,
    ...change,
  }
  return { farm: { ...farm, fields: [field] } as Farm, field }
}
const facts = (row: Row, change?: Partial<Field>) => {
  const { farm, field } = setup(row, change)
  return rowReport(farm, field, 0).facts.join(' ')
}

test('a pinned expansion row falls back to the tractor when a retry restores six rows', () => {
  const { field } = setup(soil, { last: 2 })
  const expanded = { ...field, rows: [...field.rows, soil, soil] }
  assert.deepEqual(mapSelection(expanded, 7), { index: 7, following: false })
  assert.deepEqual(mapSelection(field, 7), { index: 2, following: true })
  assert.deepEqual(mapSelection(field, 0), { index: 0, following: false })
  assert.deepEqual(mapSelection(field), { index: 2, following: true })
})

let server: ViteDevServer
let FieldMap: typeof import('../src/game/FieldMap.tsx').FieldMap
let FieldTable: typeof import('../src/game/FieldMap.tsx').FieldTable
before(async () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  const views = await server.ssrLoadModule('/src/game/FieldMap.tsx')
  FieldMap = views.FieldMap
  FieldTable = views.FieldTable
})
after(() => server?.close())

test('the field map names the primary tractor and the fallback tracks a separate harvester', () => {
  const { field, farm } = setup(ripe, { last: 1 }, 3)
  farm.machineNames = { 'tractor-1': 'Sprout' }
  const task = dispatchHarvester(farm, field.id, 'carrot').find((s) => s.kind === 'move')
  const map = renderToStaticMarkup(createElement(FieldMap, { farm, field, busy: false }))
  const table = renderToStaticMarkup(createElement(FieldTable, { field, farm, task }))
  assert.match(map, /Sprout · /)
  assert.match(table, /<tr class="moving"><th scope="row" aria-label="Row 4">/)
})

test('the fallback marks highlighted rows and is unchanged without them', () => {
  const { field, farm } = setup(ripe)
  const table = (coachRows?: number[]) =>
    renderToStaticMarkup(createElement(FieldTable, { field, farm, coachRows }))
  const html = table([2, 4, 99])
  assert.equal(html.match(/data-highlighted="true"/g)?.length, 2)
  assert.match(html, /aria-label="Row 2, highlighted">R2/)
  assert.match(html, /aria-label="Row 4, highlighted">R4/)
  assert.doesNotMatch(table(), /highlighted/)
  assert.equal(table([]), table())
})

test('the row summary shows remaining work and time without walking through a route', () => {
  const summary = (row: Row, change?: Partial<Field>) => {
    const props = setup(row, change)
    const html = renderToStaticMarkup(
      createElement(FieldMap, { ...props, busy: true, paused: true }),
    )
    return html.slice(html.indexOf('<section class="mapReport"'))
  }
  const fresh = summary(soil)
  assert.match(fresh, /Cultivate/)
  assert.match(fresh, /5\/5 sections remaining · Est. 52 min/)
  assert.doesNotMatch(fresh, /<ol>|Start a new run|These directions/)
  const partial = summary({ ...soil, progress: { sections: [0, 3] } })
  assert.match(partial, /3\/5 sections remaining/)
  assert.match(partial, /Gaps in sections 2–3 .* and 5/)
  const blocked = summary(soil, { minutes: 715 })
  assert.match(blocked, /Shift ends/)
  assert.doesNotMatch(blocked, /Est\./)
  assert.doesNotMatch(summary(growing), /sections remaining|Est\./)
})

test('the map and fallback number tiles from one and keep worked sections in their columns', () => {
  const { field, farm } = setup({ ...soil, progress: { sections: [3, 0] } }, {}, 2)
  const map = renderToStaticMarkup(createElement(FieldMap, { farm, field, busy: false }))
  const table = renderToStaticMarkup(createElement(FieldTable, { field, farm }))
  for (const html of [map, table]) {
    assert.deepEqual(html.match(/C\d+(?=<\/)/g), ['C1', 'C2', 'C3', 'C4', 'C5'])
    assert.deepEqual(html.match(/R\d+(?=<\/)/g), ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'])
  }
  assert.equal(table.match(/data-stage=/g)?.length, field.rows.length * SECTIONS)
  assert.deepEqual(table.match(/Row 3 · Col \d · \w+/g), [
    'Row 3 · Col 1 · tilled',
    'Row 3 · Col 2 · soil',
    'Row 3 · Col 3 · soil',
    'Row 3 · Col 4 · tilled',
    'Row 3 · Col 5 · soil',
  ])
})

test('the fallback and map use the same forecast for a dry row on a seeded farm', () => {
  const { field, farm } = setup({ ...growing, moisture: 10, readyDay: 11 })
  for (const [seed, forecast] of [
    ['GRID', 'Rain tonight'],
    [undefined, 'Water now'],
  ] as const) {
    const props = { field, farm: { ...farm, day: 7, seed } }
    const map = renderToStaticMarkup(createElement(FieldMap, { ...props, busy: false }))
    const table = renderToStaticMarkup(createElement(FieldTable, props))
    for (const view of [map, table]) assert.ok(view.includes(forecast))
  }
})

test('sections keep their gaps and show the result of work already done', () => {
  const sections = mapSections(
    { ...tilled, progress: { sections: [3, 0], seed: 'corn' } },
    1,
    false,
  )
  assert.deepEqual(
    sections.map((s) => [s.state, s.gap]),
    [
      ['growing', false],
      ['tilled', true],
      ['tilled', true],
      ['growing', false],
      ['tilled', true],
    ],
  )
  assert.ok(mapSections(tilled, 1, false).every((s) => !s.worked && !s.gap))
  assert.equal(sectionNames([4, 1, 3], true), 'sections 2 (8–16 m) and 4–5 (24–40 m)')
})

test('estimates account for every possible gap, starting position and tool', () => {
  const stages: [Row, Field['tool']][] = [
    [soil, 'cultivator'],
    [tilled, 'seeder'],
    [growing, 'sprayer'],
    [ripe, 'harvester'],
  ]
  const places: Partial<Field>[] = [{ last: -1 }, { last: 'entrance' }]
  for (let position = 0; position <= SECTIONS; position++) {
    for (const last of [0, 2]) places.push({ last, position })
    for (const pendingSection of [position - 1, position])
      if (pendingSection >= 0 && pendingSection < SECTIONS)
        places.push({ last: 2, position, pendingSection })
  }
  for (const [row, right] of stages)
    for (let mask = 1; mask < 31; mask++)
      for (const place of places)
        for (const tool of [right, right === 'seeder' ? 'sprayer' : 'seeder'] as const) {
          const sections = [0, 1, 2, 3, 4].filter((n) => mask & (1 << n))
          const progress =
            row.state === 'tilled' ? { sections, seed: 'corn' as const } : { sections }
          const { farm, field } = setup({ ...row, progress }, { ...place, tool }, 2)
          // Locked corn is normally unlocked by the time it can be planted.
          farm.served = ['bakery', 'market']
          const original = structuredClone(farm)
          for (const fromGarage of [true, false]) {
            const report = rowReport(farm, field, 2, fromGarage)
            assert.equal(report.blocker, '')
            assert.equal(report.remaining, SECTIONS - sections.length)
            let state = fromGarage ? returnHome(farm, 0).state : farm
            for (const { kind, value } of report.commands)
              state = plan(state, kind, value, 1, 0, progress.seed ?? 'wheat').state
            const after = state.fields[0]
            assert.equal(
              after.rows[2].progress,
              undefined,
              JSON.stringify({ place, sections, tool }),
            )
            assert.notDeepEqual(after.rows[2], row)
            assert.equal(after.minutes - field.minutes, report.minutes)
            assert.deepEqual(farm, original, 'reading the map never changes the farm')
          }
        }
})

test('a planted gap names its locked seed and a new row stays open', () => {
  assert.match(
    facts({ ...tilled, progress: { sections: [0], seed: 'carrot' } }),
    /locked to carrots and paid for/,
  )
  assert.match(facts(tilled), /Choose any unlocked seed/)
})

test('readiness is precise and watering is requested only when dry or unfinished', () => {
  const { farm, field } = setup(growing)
  const report = rowReport(farm, field, 0)
  assert.match(report.facts.join(' '), /Ripens on day 4, in 3 days/)
  assert.equal(report.remaining, 0)
  assert.equal(rowStatus(field, growing).text, 'Ripe day 4')
  const dry = setup({ ...growing, moisture: 10 })
  const water = rowReport(dry.farm, dry.field, 0)
  assert.equal(water.status.text, 'Water now')
  assert.match(water.facts.join(' '), /Each dry night adds a day/)
  assert.equal(water.remaining, SECTIONS)
  assert.equal(water.commands[0].value, 'sprayer')
  // Practice fields can start at the entrance, with no trip to make or pay for.
  const entrance = setup(soil, { last: 'entrance' })
  const practice = rowReport(entrance.farm, entrance.field, 0, false)
  assert.equal(practice.minutes, 36)
  assert.equal(rowReport(entrance.farm, entrance.field, 0).minutes, 52)
  assert.match(facts(ripe, { greenhouse: true }), /2 crates are stored/)
})

test('the field map previews the actual care tool, costs, yield and expiry', () => {
  const { field, farm } = setup({
    ...growing,
    crop: 'tomato',
    weeds: true,
    fertility: 20,
    progress: { sections: [0, 1], care: 'weed' },
  })
  const report = rowReport(farm, field, 0)
  assert.equal(report.status.text, '2/5 weeded')
  assert.match(report.facts.join(' '), /fertility 20.+weeds.+Pick by day 6/)
  assert.equal(report.blocker, '')
  assert.ok(report.minutes > 0)
  assert.ok(report.commands.some((c) => c.kind === 'attach' && c.value === 'sprayer'))
  assert.match(
    facts({ ...ripe, crop: 'tomato', fertility: 100 }, { greenhouse: true }),
    /10 crates are stored/,
  )
  const cleared = mapSections(
    { ...ripe, crop: 'apple', progress: { sections: [1], care: 'clear' } },
    1,
    false,
  )
  assert.equal(cleared[1].state, 'soil')
  assert.equal(cleared[2].state, 'ripe')
})

test('exact moisture is private until the field has a sensor', () => {
  for (const row of [growing, { ...growing, moisture: 17 }, ripe]) {
    const reading = new RegExp(row.moisture + '%')
    const plain = setup(row)
    const text = JSON.stringify(rowReport(plain.farm, plain.field, 0)) + rowLabel(plain.field, 0)
    assert.doesNotMatch(text, reading)
    const html = renderToStaticMarkup(createElement(FieldMap, { ...plain, busy: false }))
    assert.doesNotMatch(html, reading)
    const sensed = setup(row, { sensor: true })
    assert.match(facts(row, { sensor: true }), reading)
    assert.match(rowLabel(sensed.field, 0), reading)
  }
})

test('the tractor is placed in the garage, at the entrance or at an exact stop', () => {
  const at = (change: Partial<Field>) => tractorPlace(setup(soil, change).field)
  assert.equal(at({ last: -1 }).place, 'garage')
  assert.equal(at({ last: 'entrance' }).place, 'entrance')
  assert.match(at({ last: 2, position: 2 }).text, /Row 3 · 16 m, between sections 2 and 3/)
  assert.match(at({ last: 1, position: 5, lastPair: true }).text, /Rows 2–3 · 40 m, right end/)
  const { field } = setup(soil, { last: 1, lastPair: true })
  assert.deepEqual(
    [0, 1, 2].map((i) => rowLabel(field, i).includes('tractor here')),
    [false, true, true],
  )
})

test('real limits are reported before the player runs a script', () => {
  const full = setup(ripe, { tool: 'harvester' })
  full.farm.stock.wheat = 24
  assert.match(rowReport(full.farm, full.field, 0).blocker, /Storage full/)
  const late = setup(soil, { minutes: 715 })
  assert.match(rowReport(late.farm, late.field, 0).blocker, /Shift ends/)
})

test('every row of 6 to 12 row fields is one labelled choice, also during playback', () => {
  for (const count of [6, 8, 10, 12]) {
    const { farm, field } = setup(soil, { rows: Array(count).fill(soil), last: 3, position: 2 })
    const html = renderToStaticMarkup(createElement(FieldMap, { farm, field, busy: true }))
    const inputs = html.match(/<input[^>]*>/g)!
    assert.equal(inputs.length, count)
    assert.ok(inputs.every((input) => /aria-label="Row \d+, /.test(input)))
    assert.ok(!html.includes('disabled'))
    assert.match(inputs[3], /checked/)
    assert.match(html, /--row:3;--at:0.4/)
    assert.match(html, /A script is running/)
    const paused = renderToStaticMarkup(
      createElement(FieldMap, { farm, field, busy: true, paused: true }),
    )
    assert.match(paused, /Playback is paused/)
    assert.doesNotMatch(paused, /A script is running/)
  }
})
