import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { calendar } from '../src/game/crops.ts'
import { buyHarvester, MAX_PROGRAMS, newGame, purchase } from '../src/game/farm.ts'
import {
  createFleetFile,
  createFromExample,
  fleetChoices,
  wheatRotation,
} from '../src/game/fleetPrograms.ts'
import { sown } from '../src/game/growing.ts'
import { newPlant } from '../src/game/industry.ts'
import { buyMachine, machines } from '../src/game/machines.ts'
import { offers } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { assignProgram, enableFarmPlan } from '../src/game/programLibrary.ts'
import { pythonRunner } from '../src/game/python.ts'
import { farmSamples, mission } from '../src/game/scripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { toolSpots, validParking } from '../src/game/yard.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

function ready(owned = true, served = ['bakery', 'stand'], seed) {
  return {
    ...newGame(seed),
    day: 5,
    balance: 20000,
    deliveries: served.length,
    served,
    contract: null,
    ...(owned && { workspace: true }),
  }
}
const closed = (...ids) => Object.fromEntries(ids.map((id) => [id, 99]))
const ripe = (row, crop = 'wheat') => ({ ...sown(row, crop, 1, false), state: 'ripe' })
const said = (steps) => steps.filter((s) => s.kind === 'print').map((s) => s.value)
const end = (steps, farm) => steps.at(-1)?.state ?? farm

for (const language of Object.keys(runners)) {
  const run = (code, farm, options = {}) => {
    const steps = compilePlan(runners, code, farm, { language, fromGarage: true, ...options })
    assert.deepEqual(
      steps.filter((s) => s.error).map((s) => s.message),
      [],
    )
    return steps
  }
  const trade = (farm) => {
    const steps = run(farmSamples(farm, language)['Farm computer'], farm)
    return { steps, after: end(steps, farm), output: said(steps) }
  }
  const chosen = (farm) => trade(farm).steps.find((s) => s.kind === 'accept')?.value
  const start = (farm, programs, target, id, title) => {
    const choice = fleetChoices(farm, programs, target, language).find((c) => !id || c.id === id)
    const result = createFromExample(
      farm,
      programs,
      target,
      language,
      title ?? choice.name,
      choice.id,
    )
    const program = result.programs.find((p) => p.name === result.name)
    return { ...result, program, choice }
  }
  const play = (farm, { programs, program }, options = {}) =>
    run(program.code, farm, {
      programs,
      program,
      machineId: program.machines?.[0],
      ...options,
    })

  test(language + ' Farm computer example explains how to get the computer', () => {
    for (const farm of [newGame(), ready(false)]) {
      const { steps, output } = trade(farm)
      assert.ok(steps.every((s) => s.kind === 'print'))
      assert.match(output.join(' '), /Buy the Farm computer in Shop > Farm/)
    }
  })

  test(language + ' Farm computer example takes the best order the field can fill', () => {
    // Without a carrot harvester only wheat orders fit, and grain needs 30 crates.
    const farm = ready()
    const { after, output } = trade(farm)
    assert.deepEqual(after.contract, { id: 'bakery', due: 7 })
    const rain = [0, 1, 2, 3, 4, 5, 6].filter((d) => calendar(5 + d).rain).length
    assert.deepEqual(output, [
      'Accepted bakery for $800 due day 7',
      'Grow 6 wheat',
      'Rainy nights in the next week: ' + rain,
    ])
    const carrots = buyHarvester(farm, 'carrot')
    assert.equal(chosen(carrots), 'grocer')

    // Grain fits once storage and rows, or stored wheat, cover it.
    const stocked = { ...carrots, stock: { ...carrots.stock, wheat: 20 } }
    assert.equal(chosen(stocked), 'bistro')
    assert.equal(chosen({ ...stocked, silo: true }), 'grain')
    let wide = purchase(carrots, 0, 'greenhouse')
    wide = purchase(purchase(wide, 0, 'silo'), 0, 'expand')
    assert.equal(chosen(wide), 'grain')

    // $200 covers either crop of the bistro order but not both.
    assert.equal(chosen({ ...carrots, balance: 200 }), 'bakery')
    assert.equal(chosen({ ...carrots, balance: 110 }), 'stand')
    const busy = structuredClone(carrots)
    busy.fields[0].rows = busy.fields[0].rows.map((r) => sown(r, 'corn', 5, false))
    assert.equal(chosen(busy), undefined)
    assert.equal(trade(busy).output[0], 'No order fits this field today.')
    busy.fields[0].rows = busy.fields[0].rows.map((r) => sown(r, 'wheat', 5, false))
    assert.equal(chosen(busy), 'bakery')
  })

  test(language + ' Farm computer example skips recurring orders and ships ready ones', () => {
    let farm = buyHarvester(buyHarvester(ready(), 'carrot'), 'corn')
    farm.stock = { ...farm.stock, carrot: 5, corn: 5 }
    farm.availableFrom = closed('bakery', 'stand', 'grocer', 'bistro', 'grain')
    assert.equal(chosen(farm), undefined)
    assert.equal(trade(farm).after.contract, null)

    farm = { ...farm, availableFrom: {}, stock: { ...farm.stock, carrot: 10, corn: 0 } }
    const { after } = trade(farm)
    assert.equal(after.deliveries, farm.deliveries + 1)
    assert.ok(after.served.includes('grocer'))
    assert.equal(after.contract, null)

    const open = { ...ready(), contract: { id: 'stand', due: 6 } }
    assert.deepEqual(trade(open).after.contract, open.contract)
    assert.equal(trade(open).output[0], 'Finish the order for stand first.')
    const done = trade({ ...open, stock: { ...open.stock, wheat: 4 } }).after
    assert.equal(done.deliveries, 3)
    assert.equal(done.contract.id, 'bakery')
  })

  test(language + ' Farm computer example handles later orders and seeded farms', () => {
    const served = offers.slice(0, 10).map((o) => o.id)
    const farm = { ...ready(true, served), silo: true, plants: { flour: newPlant('flour') } }
    farm.availableFrom = closed('bakery', 'stand', 'grocer', 'bistro', 'grain')
    assert.equal(chosen(farm), undefined)
    farm.plants.flour.stock = 6
    assert.equal(chosen(farm), 'baker')

    for (const seed of ['VALLEY', 'ACRE-1', 'RIVER']) {
      let now = buyHarvester(ready(true, undefined, seed), 'carrot')
      now = trade(now).after
      const id = now.contract?.id
      assert.ok(id, seed)
      // The game's own guidance fills the chosen order before its deadline.
      for (let turn = 0; turn < 30 && now.contract; turn++)
        now = end(run(mission(now, 0, language).code, now), now)
      assert.equal(now.missed, 0, seed + ' ' + id)
      assert.equal(now.deliveries, 3, seed + ' ' + id)
    }
  })

  for (const owned of [true, false]) {
    const label = language + (owned ? ' with' : ' without') + ' the computer'

    test(label + ' starts working machine scripts from examples', () => {
      const farm = ready(owned)
      const rows = farm.fields[0].rows
      rows[1].state = 'tilled'
      rows[2] = { ...sown(rows[2], 'corn', 3, false), moisture: 0 }
      rows[3] = ripe(rows[3])
      const tractor = { role: 'machine', machineId: 'tractor-1' }
      const harvester = { role: 'machine', machineId: 'harvester-grain' }
      const labels = (target) => fleetChoices(farm, [], target, language).map((c) => c.label)
      assert.deepEqual(labels(tractor), ['Cultivate', 'Plant', 'Water'])
      assert.deepEqual(labels(harvester), ['Harvest', 'Drive and harvest'])
      const spots = toolSpots(farm, 0)
      const cases = [
        ['Cultivate', spots.cultivator, (f) => f.fields[0].rows[0].state === 'tilled'],
        ['Plant', spots.seeder, (f) => f.fields[0].rows[1].crop === 'wheat'],
        ['Water', spots.sprayer, (f) => f.fields[0].rows[2].moisture === 100],
      ]
      for (const [id, spot, worked] of cases) {
        const made = start(farm, [], tractor, id)
        assert.ok(made.choice.summary)
        assert.deepEqual(made.program.machines, ['tractor-1'])
        assert.ok(made.program.code.includes(`parking.get(${spot})`))
        assert.doesNotMatch(made.program.code, /tractor\.attach\([^)]/)
        const after = end(play(farm, made), farm)
        assert.ok(worked(after), id)
        assert.equal(after.fields[0].tool, 'none')
      }
      for (const id of labels(harvester)) {
        const harvest = start(farm, [], harvester, id)
        assert.ok(harvest.choice.summary)
        assert.equal(end(play(farm, harvest), farm).stock.wheat, 1)
      }
      assert.throws(() => createFromExample(farm, [], harvester, language, 'X', 'Plant'))
    })

    test(label + ' starts a field plan together with the jobs it calls', () => {
      const farm = purchase(ready(owned), 0, 'field')
      const target = { role: 'field', fieldId: 1 }
      const made = start(farm, [], target)
      assert.equal(made.name, 'East rotation')
      assert.match(made.choice.summary, /Adds Cultivate, Plant, Water and Harvest to your machines/)
      assert.equal(made.programs.length, 5)
      assert.ok(made.programs.every((p) => !p.fields.length))
      assert.doesNotMatch(made.program.code, /\.run\("[A-Z]/)
      let after = end(play(farm, made, { fieldId: 1 }), farm)
      assert.ok(after.fields[1].rows.every((r) => r.crop === 'wheat'))
      assert.ok(validParking(after))
      const programs = assignProgram(made.programs, 1, made.name)
      after = end(run('farm.wait(1)', after, { programs }), after)
      assert.equal(after.harvests, 6)
    })

    test(label + ' starts working farm plans from examples', () => {
      const farm = purchase(ready(owned), 0, 'field')
      farm.fields[1].rows[0] = ripe(farm.fields[1].rows[0])
      const target = { role: 'farm', fieldId: 0 }
      const files = [0, 1].map((id) => ({
        name: 'Plan ' + id,
        role: 'field',
        fields: [id],
        code: `print("field ${id}")`,
      }))
      const order = (steps) => said(steps).filter((line) => line.startsWith('field'))
      assert.deepEqual(
        fleetChoices(farm, files, target, language).map((c) => c.label),
        ['Farm priorities', 'Ripe fields first'],
      )
      const fixed = start(farm, files, target, 'Farm priorities')
      assert.deepEqual(order(play(farm, fixed)), ['field 0', 'field 1'])

      const ranked = start(farm, files, target, 'Ripe fields first')
      assert.ok(!ranked.program.enabled)
      const expected = owned ? ['field 1', 'field 0'] : ['field 0', 'field 1']
      const steps = play(farm, ranked)
      assert.deepEqual(order(steps), expected)
      assert.equal(
        said(steps).some((line) => line.includes('Buy the Farm computer')),
        !owned,
      )
      assert.equal(end(steps, farm).fields[1].priority, owned ? 1 : undefined)
      const programs = enableFarmPlan(ranked.programs, ranked.name)
      assert.deepEqual(order(run('farm.wait(1)', farm, { programs })), expected)
      assert.match(
        said(play(farm, start(farm, [], target, 'Ripe fields first'))).at(-1),
        /Operations/,
      )
    })
  }

  test(language + ' a field plan example reuses only unchanged example jobs', () => {
    const farm = ready()
    const target = { role: 'field', fieldId: 0 }
    const tractor = { role: 'machine', machineId: 'tractor-1' }
    const other = language === 'python' ? 'typescript' : 'python'
    let files = createFromExample(farm, [], tractor, other, 'My planter', 'Plant').programs
    files = createFleetFile(farm, files, tractor, language, 'Water', 'print("mine")', false)
    const made = start(farm, files, target, undefined, 'Cultivate')
    assert.match(made.choice.summary, /Adds Cultivate, Water and Harvest to your machines/)
    assert.match(made.choice.summary, /Reuses your My planter job/)
    assert.equal(made.program.role, 'field')
    assert.ok(made.program.code.includes(files[0].scriptId))
    assert.ok(!made.program.code.includes(files[1].scriptId))
    assert.deepEqual(
      made.programs.map((p) => p.name),
      ['My planter', 'Water', 'Cultivate copy', 'Water copy', 'Harvest', 'Cultivate'],
    )
    assert.ok(end(play(farm, made), farm).fields[0].rows.every((r) => r.crop === 'wheat'))
    assert.throws(() => start(farm, files, target, undefined, 'Water'), /taken/)

    const again = start(farm, wheatRotation(farm, [], 0, language, true).programs, target)
    assert.equal(again.name, 'North rotation copy')
    assert.equal(again.programs.length, 6)
    assert.doesNotMatch(again.choice.summary, /Adds/)

    const full = Array.from({ length: MAX_PROGRAMS - 2 }, (_, i) => ({
      name: 'File ' + i,
      code: 'print(1)',
      fields: [],
    }))
    assert.match(fleetChoices(farm, full, target, language)[0].summary, /make room for 5 files/)
    assert.throws(() => start(farm, full, target), /make room/)
  })

  test(language + ' a tractor example reads the tool held by an extra tractor', () => {
    let farm = buyMachine(ready(), 'a84', 0)
    const extra = machines(farm).find((m) => !m.primary).id
    const target = { role: 'machine', machineId: extra }
    const hold = createFleetFile(
      farm,
      [],
      target,
      language,
      'Hold',
      `tractor.move(parking.get(${toolSpots(farm, 0).sprayer}))\ntractor.attach()`,
      false,
    )
    farm = end(play(farm, { programs: hold, program: hold[0] }), farm)
    assert.equal(farm.extraTractors[0].tool, 'sprayer')
    const made = start(farm, hold, target, 'Cultivate')
    const after = end(play(farm, made), farm)
    assert.ok(after.fields[0].rows.every((r) => r.state === 'tilled'))
    assert.equal(after.extraTractors[0].tool, 'none')
    assert.ok(validParking(after))
  })
}
