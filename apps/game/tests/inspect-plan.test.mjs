import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { demoProgress } from '../src/game/demo.ts'
import { assignHarvester, initial, plan, purchase } from '../src/game/farm.ts'
import { describe, inspectPlan, jump, momentAt } from '../src/game/inspectPlan.ts'
import { storeCrop } from '../src/game/logistics.ts'
import { buyMachine, machines, renameMachine } from '../src/game/machines.ts'
import { machineQueue, operationTimeline } from '../src/game/operationTimeline.ts'
import { compilePlan } from '../src/game/planner.ts'
import { createPlayer, timeline } from '../src/game/playback.ts'
import { build } from '../src/game/production.ts'
import { pythonRunner } from '../src/game/python.ts'
import { newReport, recordCommit, reportTotals } from '../src/game/runReport.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const vite = await createServer({
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  root: new URL('..', import.meta.url).pathname,
  resolve: { alias: { '@': new URL('../src', import.meta.url).pathname } },
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => vite.close())
const { RunPreview } = await vite.ssrLoadModule('/src/game/RunPreview.tsx')
const { Operations } = await vite.ssrLoadModule('/src/game/Operations.tsx')
const { RunReportPanel } = await vite.ssrLoadModule('/src/game/RunReportPanel.tsx')
const { RunBar } = await vite.ssrLoadModule('/src/game/ScriptPane.tsx')

test('Step stays in the tab order until its animation finishes', () => {
  const controls = (mode, stepping = false, canStep = true) => {
    const sim = { mode, stepping, speed: 5, ready: true, running: mode !== 'idle' }
    return renderToStaticMarkup(createElement(RunBar, { sim, canStep }))
  }
  const step = /<button[^>]*aria-label="Run one step"[^>]*>/
  const paused = controls('paused').match(step)[0]
  const playing = controls('running', true).match(step)[0]
  assert.match(paused, /aria-disabled="false"/)
  assert.match(playing, /aria-disabled="true"/)
  assert.doesNotMatch(playing, / disabled|tabindex="-1"/)
  assert.doesNotMatch(controls('running'), step)
  assert.doesNotMatch(controls('paused', false, false), step)
  assert.match(controls('idle'), /aria-label="Preview script"/)
})

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
function demo() {
  const { farm, programs, fieldId, code, language } = demoProgress()
  return { farm, steps: compilePlan(runners, code, farm, { programs, language, fieldId }) }
}
const view = (result) => ({
  ...Object.fromEntries(result.totals.map((t) => [t.label, [t.now, t.difference]])),
  fields: result.fields.map((f) => f.values.map((v) => (v.was ? [v.was, v.now] : v.now))),
})
// Two A84s with the same clock, so each pass finishes at the same instant.
function pair() {
  const farm = initial()
  const [field] = farm.fields
  const rows = field.rows.map((row) => ({ ...row, state: 'tilled' }))
  const ready = { ...field, last: 0, position: 0, tool: 'seeder', rows }
  farm.fields = [ready, { ...ready, id: 1, name: 'East Field' }]
  const steps = []
  for (const id of [0, 1]) {
    for (const [kind, value] of [
      ['move', 'right'],
      ['work', '0'],
    ]) {
      const step = plan(steps.at(-1)?.state ?? farm, kind, value, 1, id)
      steps.push({ ...step, program: 'Plant' })
    }
  }
  return { farm, steps }
}

test('a single action shows its own clock, fuel, position, seed and stock changes', () => {
  const farm = initial()
  const drive = plan(farm, 'drive', '', 1)
  const move = plan(drive.state, 'move', 'right', 2)
  const clips = timeline(farm, [drive, move])
  assert.deepEqual(view(inspectPlan(farm, clips, 0)), {
    Balance: ['$1,250', undefined],
    Wheat: ['0', undefined],
    Carrots: ['0', undefined],
    Corn: ['0', undefined],
    fields: [[['06:00', '06:08'], '60 L', ['Parked', 'Entrance']]],
  })
  assert.deepEqual(view(inspectPlan(farm, clips, 1)).fields, [
    [
      ['06:08', '06:15'],
      ['60 L', '59.6 L'],
      ['Entrance', 'Row 1 · 8 m'],
    ],
  ])
  assert.equal(describe(inspectPlan(farm, clips, 1)), 'North Field 06:15, 59.6 L, Row 1 · 8 m.')
  const idle = timeline(farm, [plan(farm, 'print', 'Hi', 1)])
  assert.match(describe(inspectPlan(farm, idle, 0)), /unchanged/)
  const stocked = { ...farm, stock: { ...farm.stock, wheat: 3 } }
  const sale = timeline(stocked, [plan(stocked, 'sell', '2', 1, 0, 'wheat')])
  const sold = view(inspectPlan(stocked, sale, 0))
  assert.deepEqual(sold.Wheat, ['1', '−2'])
  assert.equal(sold.Balance[1], '+$' + (sale[0].step.state.balance - stocked.balance))
})

test('inspection follows crates from a remote depot to the oil press and a sale', () => {
  let farm = {
    ...initial(),
    balance: 50000,
    contract: null,
    deliveries: 6,
    served: ['bakery', 'stand', 'grocer', 'grain', 'bistro', 'distributor'],
  }
  for (const item of ['field', 'field', 'farm']) farm = purchase(farm, 0, item)
  farm = storeCrop(build(farm, 'oil'), 'sunflower', 4, 3)
  const steps = compilePlan(
    runners,
    [
      'farm.collect()',
      'farm.ship(Crop.Sunflower, 2)',
      'farm.wait(1)',
      'farm.process(Product.Oil, 2)',
      'farm.wait(1)',
      'farm.sell(Product.Oil, 2)',
    ].join('\n'),
    farm,
    { fieldId: 3 },
  )
  const clips = timeline(farm, steps)
  const at = (index) => view(inspectPlan(farm, clips, index))
  assert.deepEqual(at(0)['Riverbend · Sunflowers'], ['0', '−4'])
  assert.deepEqual(at(0)['Home · Sunflowers'], ['4', '+4'])
  assert.deepEqual(at(1)['Home · Sunflowers'], ['0', '−4'])
  assert.deepEqual(at(1)['Cooking oil in transit'], ['2', '+2'])
  assert.deepEqual(at(2)['Cooking oil inputs'], ['2', '+2'])
  assert.deepEqual(at(3)['Cooking oil processing'], ['2', '+2'])
  assert.deepEqual(at(4)['Cooking oil'], ['2', '+2'])
  assert.deepEqual(at(5)['Cooking oil'], ['0', '−2'])
  assert.equal(farm.depots[0].stock.sunflower, 4)
})

test('tractors that finish together are inspected as one moment with their combined cost', () => {
  const { farm, steps } = pair()
  const clips = timeline(farm, steps)
  assert.equal(clips.length, 2)
  assert.equal(clips[0].end, clips[1].end)
  const result = inspectPlan(farm, clips, 0)
  assert.deepEqual(inspectPlan(farm, clips, 1), result)
  assert.deepEqual([result.first, result.last], [0, 1])
  assert.deepEqual(view(result).Balance, ['$1,200', '−$50'])
  assert.ok(result.fields.every((f) => f.active && f.values.every((v) => v.was)))
})

test('a new morning and a bought field stay readable', () => {
  const farm = { ...initial(), balance: 9000, served: ['bakery', 'stand'] }
  const clips = timeline(farm, [plan(farm, 'buy', 'field', 1)])
  const { fields } = inspectPlan(farm, clips, 0)
  assert.deepEqual(
    fields.map((f) => f.added),
    [false, true],
  )
  assert.ok(fields[1].values.every((v) => v.was === undefined))
  assert.deepEqual(clips[0].step.state, purchase(farm, 0, 'field'))
  const night = inspectPlan(farm, timeline(farm, [plan(farm, 'wait', '1', 1)]), 0)
  assert.deepEqual([night.previousDay, night.day], [1, 2])
})

for (const [name, build] of Object.entries({ demo, pair }))
  test('every inspected ' + name + ' action matches a farm that Run one step stops on', (t) => {
    const { farm, steps } = build()
    const clips = timeline(farm, steps)
    const original = structuredClone({ farm, clips })

    const stops = []
    let worker, callback, job, paused, done
    let now = 0
    let count = 0
    const globals = {
      window: globalThis,
      performance: { now: () => now },
      requestAnimationFrame: (fn) => ((callback = fn), 1),
      cancelAnimationFrame: () => {},
      Worker: class {
        postMessage(data) {
          worker = this
          this.id = data.id
        }
        terminate() {}
      },
    }
    for (const [key, value] of Object.entries(globals)) {
      const descriptor = Object.getOwnPropertyDescriptor(globalThis, key)
      Object.defineProperty(globalThis, key, { value, configurable: true })
      t.after(() => {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else delete globalThis[key]
      })
    }
    job = createPlayer().play({
      farm,
      preview: true,
      speed: () => 100,
      ready() {},
      frame() {},
      commit: () => count++,
      stepped: () => (paused = true),
      done: () => (done = true),
      fail: assert.fail,
    })
    worker.onmessage({ data: { id: worker.id, steps } })
    while (!done) {
      paused = false
      job.step()
      while (!paused && !done) callback((now += 100))
      stops.push(count)
    }
    job.stop()

    const moments = clips.map((_, i) => momentAt(clips, i).last + 1)
    assert.deepEqual([...new Set(moments)], stops)
    for (let i = 0; i < clips.length; i++) inspectPlan(farm, clips, i)
    assert.deepEqual({ farm, clips }, original, 'inspecting must not change the plan')
  })

test('long plans jump by ten and to either end, and leave other keys alone', () => {
  assert.equal(jump('Home', 40, 232), 0)
  assert.equal(jump('End', -1, 232), 231)
  assert.equal(jump('PageDown', 228, 232), 231)
  assert.equal(jump('PageDown', 20, 232), 30)
  assert.equal(jump('PageUp', 4, 232), 0)
  assert.equal(jump('ArrowDown', 4, 232), undefined)
  assert.equal(jump('Escape', 4, 232), undefined)
})

test('the preview opens on the end forecast with every action selectable', () => {
  const { farm, steps } = demo()
  const clips = timeline(farm, steps)
  const html = renderToStaticMarkup(
    createElement(RunPreview, { farm, fieldId: 2, clips, error: '', play() {}, close() {} }),
  )
  assert.equal(html.match(/type="radio"/g).length, clips.length)
  assert.doesNotMatch(html, /checked|previewInspect/)
  assert.match(html, /Day 40/)
  assert.match(html, /\$27,677/)
  for (const label of ['Edit', 'Run one step', 'Run all']) assert.match(html, new RegExp(label))
})

test('a schedule preview explains why it ends early and identifies the failing field', () => {
  const { farm, programs, fieldId } = demoProgress()
  function preview(assigned) {
    const steps = compilePlan(runners, 'farm.wait(1)', farm, { programs: assigned, fieldId })
    const clips = timeline(farm, steps)
    return renderToStaticMarkup(
      createElement(RunPreview, { farm, fieldId, clips, mornings: 7, error: '' }),
    )
  }
  const normal = preview(programs)
  assert.match(normal, /1 of 7 mornings · Order delivered/)
  assert.match(normal, />Back<\/button>/)
  assert.match(normal, /\$27,677/)
  const failed = preview([
    { fields: [1], name: 'East sale', language: 'typescript', code: 'farm.sell(Crop.Corn, 8)' },
  ])
  assert.match(failed, /1 of 7 mornings · Routine needs attention/)
  assert.match(failed, /role="alert".*East Field · East sale · Line 1/)
  assert.deepEqual(farm, demoProgress().farm)
})

test('a harvester preview follows the machine clock without changing the tractor', () => {
  const farm = initial()
  farm.fields[0].minutes = 710
  Object.assign(farm.fields[0].rows[0], { state: 'ripe', crop: 'wheat', readyDay: 1 })
  const clips = timeline(farm, compilePlan(runners, 'farm.harvest(Crop.Wheat)', farm))
  const html = renderToStaticMarkup(
    createElement(RunPreview, { farm, fieldId: 0, clips, error: '' }),
  )
  assert.match(html, /<time>06:08<\/time>/)
  assert.match(html, /<time>06:21<\/time>/)
  assert.match(html, /Grain combine · 69 L remaining/)
  assert.equal(farm.fields[0].minutes, 710)
})

test('two tractors using the same job on one field keep both clocks, positions and call sites', () => {
  const farm = buyMachine({ ...initial(), balance: 9000 }, 'a84', 0)
  farm.fields[0].last = 0
  farm.extraTractors[0].last = 1
  const tractors = machines(farm).filter((m) => m.kind === 'tractor')
  const job = {
    name: 'Cultivate',
    role: 'machine',
    fields: [],
    machines: tractors.map((t) => t.id),
    code: [
      'index = 0 if machine.id == "' + tractors[0].id + '" else 1',
      'tractor.move(Direction.Right)',
      'tractor.work(field.rows[index])',
    ].join('\n'),
  }
  const program = {
    name: 'Prepare North',
    role: 'field',
    fields: [],
    code: tractors.map((t) => 'machines.tractor("' + t.id + '").run("Cultivate")').join('\n'),
  }
  const clips = timeline(
    farm,
    compilePlan(runners, program.code, farm, { programs: [job], program }),
  )
  const inspected = inspectPlan(farm, clips, 0)
  assert.deepEqual(inspected, inspectPlan(farm, clips, 1))
  assert.deepEqual(
    inspected.fields.map((f) => f.name),
    tractors.map((t) => 'North Field · ' + t.name),
  )
  assert.deepEqual(
    inspected.fields.map((f) => f.values[2].now),
    ['Row 1 · 8 m', 'Row 2 · 8 m'],
  )
  const report = newReport()
  clips.forEach(({ step }, i) => recordCommit(report, clips[i - 1]?.step.state ?? farm, step))
  assert.equal(report.days[0].day, farm.day)
  assert.deepEqual(
    report.days[0].tractors.map((t) => [t.machineId, t.planLine, t.work[0].sections]),
    tractors.map((t, i) => [t.id, i + 1, 1]),
  )
  const html = renderToStaticMarkup(createElement(RunReportPanel, { report }))
  for (const [i, t] of tractors.entries()) {
    assert.ok(html.includes('North Field · ' + t.name + ' · Cultivate'))
    assert.ok(html.includes('Prepare North · Line ' + (i + 1)))
  }
})

test('a shared combine queues in field priority order and replaces a legacy morning route', () => {
  let farm = purchase({ ...initial(), balance: 9000, served: ['bakery', 'stand'] }, 0, 'field')
  farm = assignHarvester(renameMachine(farm, 'harvester-grain', 'Goldfinch'), 'grain', 0)
  farm.fields[0].priority = 5
  for (const f of farm.fields)
    Object.assign(f.rows[0], { state: 'ripe', crop: 'wheat', readyDay: 1 })
  const programs = [
    {
      name: 'Cut wheat',
      role: 'machine',
      fields: [],
      machines: ['harvester-grain'],
      language: 'typescript',
      code: 'harvester.harvest(field.rows[0]);',
    },
    {
      name: 'Morning grain',
      role: 'field',
      fields: [0, 1],
      code: 'machines.harvester("grain").run("Cut wheat")',
    },
  ]
  const clips = timeline(farm, compilePlan(runners, 'farm.wait()', farm, { programs }))
  const [day] = operationTimeline(clips)
  const lane = day.lanes.get('harvester-grain')
  assert.deepEqual(
    lane.map((j) => [j.field, j.machine, j.minutes]),
    [
      ['East Field', 'Goldfinch', 21],
      ['North Field', 'Goldfinch', 21],
    ],
  )
  assert.equal(lane[0].end, lane[1].start)
  assert.equal(lane[0].end, lane[1].queuedFrom)
  assert.match(lane[1].waits[0].reason, /Goldfinch · East Field/)
  assert.equal(machineQueue(lane, lane[0].start).next, lane[1])
  assert.equal(machineQueue(lane, lane[1].start).current, lane[1])
  assert.deepEqual(machineQueue(lane, lane[1].end), {})
  const report = newReport()
  clips.forEach(({ step }, i) => recordCommit(report, clips[i - 1]?.step.state ?? farm, step))
  assert.equal(reportTotals(report.days).crates, 2)
  const preview = renderToStaticMarkup(
    createElement(RunPreview, { farm, clips, fieldId: 0, error: '' }),
  )
  assert.match(preview, /Machine timeline/)
  assert.match(preview, /Queued [^<]+Goldfinch · East Field/)
  assert.match(preview, /North Field · Goldfinch · Cut wheat ← Morning grain L1/)
  const active = clips[lane[0].first].step
  const live = renderToStaticMarkup(
    createElement(Operations, {
      farm,
      programs,
      clips,
      busy: true,
      activities: [{ step: active, progress: 0.1, line: active.line }],
    }),
  )
  assert.match(live, /Goldfinch<\/th><td>East Field · Cut wheat<\/td><td>North Field · Cut wheat/)
  assert.match(live, /Harvester route paused by field plan/)
  assert.ok(live.indexOf('Priority for East Field') < live.indexOf('Priority for North Field'))
  assert.doesNotMatch(live, /<option[^>]*>Cut wheat<\/option>/)
})
