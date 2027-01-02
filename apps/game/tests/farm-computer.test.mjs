import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { apiFor, COMPUTER_ONLY } from '../src/game/api.ts'
import { apiReferenceFor, apiTopics, entriesForTopic } from '../src/game/apiSearch.ts'
import { coachReport } from '../src/game/coachReport.ts'
import { calendar } from '../src/game/crops.ts'
import { getAdvice } from '../src/game/gemini.server.ts'
import { initial, newField } from '../src/game/farm.ts'
import { buyMachine, machines } from '../src/game/machines.ts'
import { dueDay, offersFor } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { suggestions } from '../src/game/workspaceLanguage.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

function ready(owned = true) {
  const farm = {
    ...initial('VALLEY'),
    day: 5,
    balance: 5000,
    deliveries: 2,
    served: ['bakery', 'stand'],
    contract: null,
    ...(owned && { workspace: true }),
  }
  farm.fields.push(newField(1))
  return farm
}

for (const language of Object.keys(runners)) {
  const py = language === 'python'
  const pick = (python, typescript) => (py ? python : typescript)
  const file = (code, role, extra) => ({
    name: 'Probe',
    fields: [],
    language,
    code,
    role,
    ...extra,
  })
  const run = (code, farm = ready(), options = {}) =>
    compilePlan(runners, code, farm, { language, ...options })
  const output = (steps) =>
    steps.filter((s) => s.kind === 'print').map((s) => s.value.toLowerCase())
  const read = (code, farm, options) => output(run(code, farm, options))
  const has = pick('farm.has_computer', 'farm.hasComputer')
  const left = pick('minutes_left', 'minutesLeft')
  const ripe = pick('has_ripe', 'hasRipe')

  test(language + ' buys the Farm computer under its new and old names', () => {
    for (const name of ['Computer', 'Workspace']) {
      const steps = run(`print(${has})\nfarm.buy(Gear.${name})\nprint(${has})`, ready(false))
      assert.deepEqual(output(steps), ['false', 'true'])
      assert.equal(steps.at(-1).state.workspace, true)
      assert.equal(steps.at(-1).state.balance, 4400)
    }
  })

  test(language + ' locks only the new commands', () => {
    const farm = ready(false)
    for (const code of [
      'print(farm.orders)',
      'print(weather.forecast(1))',
      'print(machines.tractor().fuel)',
      `print(machines.tractor().${left})`,
    ])
      assert.throws(() => run(code, farm), /Buy the Farm computer/, code)
    const plan = file(`print(fields.east.${ripe}())`, 'farm')
    assert.throws(() => run(plan.code, farm, { program: plan }), /Buy the Farm computer/)
    assert.deepEqual(read('print(machines.tractor().id)', farm), ['tractor-1'])
    if (!py)
      assert.deepEqual(
        read('print(JSON.parse(JSON.stringify({...machines.tractor()})).id)', farm),
        ['tractor-1'],
      )
  })

  test(language + ' lists unlocked orders with seeded terms', () => {
    const farm = ready()
    const open = offersFor(farm).filter((o) => o.unlock <= 2)
    const code = pick(
      'for o in farm.orders:\n    print(o.buyer, o.reward, o.due, o.available, o.recurring, sum(o.needs.values()))',
      'for (const o of farm.orders) print(o.buyer, o.reward, o.due, o.available, o.recurring, Object.values(o.needs).reduce((a, b) => a + b))',
    )
    assert.deepEqual(
      read(code, farm),
      open.map((o) =>
        [
          o.id,
          o.reward,
          dueDay(5, o),
          true,
          o.recurring,
          Object.values(o.needs).reduce((a, b) => a + b),
        ].join(' '),
      ),
    )
    const active = { ...farm, contract: { id: 'bakery', due: 6 } }
    assert.deepEqual(
      read(
        'print(farm.orders[0].due, farm.orders[0].available, farm.orders[0].needs[Crop.Wheat])',
        active,
      ),
      ['6 false 6'],
    )
  })

  test(language + ' forecasts the same week as the Crops menu', () => {
    const farm = ready()
    const days = [0, 1, 2, 3, 4, 5, 6]
    assert.deepEqual(
      read(days.map((d) => `print(weather.forecast(${d}))`).join('\n'), farm),
      days.map((d) => String(calendar(5 + d, 'VALLEY').rain)),
    )
    for (const bad of ['7', '-1', '1.5', '"2"'])
      assert.throws(() => run(`print(weather.forecast(${bad}))`), /from 0 to 6/)
  })

  test(language + ' reads live fuel and shift time for each machine', () => {
    const farm = buyMachine(ready(), 'a84', 0)
    farm.extraTractors[0].fuel = 30
    const extra = machines(farm).find((m) => !m.primary).id
    const job = file(pick('tractor.drive_to_field()', 'tractor.driveToField()'), 'machine', {
      name: 'Go',
      machines: [extra],
    })
    const plan = file(
      `unit = machines.tractor("${extra}")\nprint(unit.fuel, unit.${left})\nunit.run("Go")\nprint(unit.${left}, machines.tractor().${left})`.replace(
        'unit =',
        pick('unit =', 'const unit ='),
      ),
      'field',
    )
    assert.deepEqual(read(plan.code, farm, { program: plan, programs: [job] }), [
      '30 720',
      '712 720',
    ])
  })

  test(language + ' inspects other fields from a farm plan', () => {
    const farm = ready()
    const rows = farm.fields[1].rows
    Object.assign(rows[0], { state: 'ripe', crop: 'wheat', readyDay: 5 })
    Object.assign(rows[1], { state: 'growing', crop: 'wheat', readyDay: 6, moisture: 0 })
    const plan = file(
      [
        `print(fields.north.${ripe}(), fields.east.${ripe}(), fields.east.${ripe}(Crop.Wheat), fields.east.${ripe}(Crop.Carrot))`,
        pick(
          'print(fields.east.has_soil, fields.east.has_tilled, fields.east.needs_water, fields.north.needs_water)',
          'print(fields.east.hasSoil, fields.east.hasTilled, fields.east.needsWater, fields.north.needsWater)',
        ),
      ].join('\n'),
      'farm',
    )
    assert.deepEqual(read(plan.code, farm, { program: plan }), [
      'false true true false',
      'true false true false',
    ])
    assert.throws(() => run(plan.code, farm), /from a farm plan/)
  })

  test(language + ' documents and suggests the new commands', async () => {
    const farm = ready()
    const labels = async (code, role = 'global') =>
      (
        await suggestions(code, code.length, language, [], {
          role,
          machines: machines(farm),
          programs: [],
          field: farm.fields[0],
          fields: farm.fields,
        })
      ).map((o) => o.label)
    const loop = pick(
      'for deal in farm.orders:\n    deal.',
      'for (const deal of farm.orders) {\n  deal.',
    )
    assert.ok((await labels(loop)).includes('reward'))
    assert.ok((await labels('machines.tractor().')).includes(left))
    assert.ok((await labels('fields.east.', 'farm')).includes(ripe))
    assert.ok((await labels('weather.')).includes('forecast'))
    const gear = await labels('Gear.')
    assert.ok(gear.includes('Computer') && !gear.includes('Workspace'))
    for (const role of [undefined, 'global', 'field', 'farm', 'tractor', 'harvester']) {
      assert.ok(apiFor(language, role).some(([, text]) => text.startsWith(COMPUTER_ONLY)))
      const entries = apiReferenceFor(language, role)
      const covered = new Set(Object.keys(apiTopics).flatMap((t) => entriesForTopic(entries, t)))
      assert.ok(entries.filter((e) => e.heading.startsWith('order.')).every((e) => covered.has(e)))
    }
  })
}

test('the coach sees the new commands only when the Farm computer is owned', async () => {
  const prompt = async (farm) => {
    let body = ''
    const report = coachReport(farm, farm.fields[0], '', [])
    await getAdvice({ code: 'print(1)', report, image: '' }, 'test', 'test', async (_, options) => {
      body = options.body
      return new Response(null, { status: 400 })
    }).catch(() => {})
    assert.match(body, /farm.has_computer/)
    return body
  }
  assert.doesNotMatch(await prompt(ready(false)), /farm\.orders|weather\.forecast/)
  assert.match(await prompt(ready()), /order\.buyer/)
})
