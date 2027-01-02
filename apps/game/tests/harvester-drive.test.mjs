import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { apiFor } from '../src/game/api.ts'
import { apiReferenceFor, entriesForTopic } from '../src/game/apiSearch.ts'
import { newGame, SHIFT_MINUTES, withRunLimits } from '../src/game/farm.ts'
import { startingCode } from '../src/game/fleetPrograms.ts'
import { sown } from '../src/game/growing.ts'
import { bayTravel, machineLog, machineSpecs } from '../src/game/harvesters.ts'
import { fleetExamples } from '../src/game/machineExamples.ts'
import { buyMachine, machines } from '../src/game/machines.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { suggestions } from '../src/game/workspaceLanguage.ts'
import { yardOf } from '../src/game/yard.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const grain = 'harvester-grain'
const { pass, fuel, tank } = machineSpecs.grain

function ripe(rows = [0, 2], crop = 'wheat') {
  const farm = { ...newGame(), balance: 50000, contract: null }
  const field = farm.fields[0]
  field.rows = field.rows.map((row, i) =>
    rows.includes(i) ? { ...sown(row, crop, 0, false), state: 'ripe', readyDay: 1 } : row,
  )
  return farm
}
const job = (code, language = 'python', id = grain, name = 'Cut') => ({
  name,
  role: 'machine',
  machines: [id],
  fields: [],
  language,
  code,
})
const run = (farm, code, language = 'python', id = grain) =>
  compilePlan(runners, code, farm, {
    language,
    program: job(code, language, id),
    machineId: id,
    fromGarage: true,
  })
const printed = (steps) => steps.filter((s) => s.kind === 'print').map((s) => s.value)
const end = (steps) => steps.at(-1).state
const log = (steps) => machineLog(end(steps).fleet, 'grain')
const kinds = (steps) => steps.map((s) => s.kind)

const members = (role, name) =>
  new Set(
    apiFor('python', role)
      .flatMap(([heading]) => heading.split(' · '))
      .filter((entry) => entry.startsWith(name + '.'))
      .map((entry) => entry.slice(name.length + 1).split('(')[0]),
  )

test('the harvester shares every tractor command that needs no tool', () => {
  const tools = [
    'attach',
    'detach',
    'tool',
    'attach_minutes',
    'change_minutes',
    'work_pair',
    'cultivate',
    'plant',
    'water',
    'fertilize',
    'weed',
    'clear',
    'shuttle',
  ]
  const harvester = members('harvester', 'harvester')
  const missing = [...members('tractor', 'tractor')].filter(
    (name) => !harvester.has(name) && !tools.includes(name),
  )
  assert.deepEqual(missing, [])
})

for (const language of Object.keys(runners)) {
  const py = language === 'python'
  const drive = py ? 'harvester.drive_to_field()' : 'harvester.driveToField()'

  test(language + ' driving a harvester by hand costs the same as an automatic trip', () => {
    const [auto, manual] = fleetExamples('harvester', language).map(({ code }) =>
      run(ripe(), code, language),
    )
    assert.equal(end(manual).harvests, 2)
    assert.deepEqual(log(manual), log(auto))
    assert.equal(log(manual).minutes, 2 * pass + 2 * bayTravel)
    assert.equal(log(manual).fuel, tank - 2 * fuel)
    assert.deepEqual(end(manual).fields, end(auto).fields)
    assert.deepEqual(
      kinds(manual).filter((k) => k === 'drive' || k === 'park'),
      ['drive', 'park'],
    )

    const clips = timeline(ripe(), manual)
    const passes = clips.filter((c) => c.step.kind === 'work')
    assert.equal(passes.length, 10)
    for (const { step } of passes)
      assert.equal(step.vehicle.to.distance - step.vehicle.from.distance, 8)
  })

  test(language + ' reports where the harvester is', () => {
    const code = py
      ? `def show():
    print(harvester.in_field, harvester.is_parked, harvester.in_garage, harvester.spot, harvester.position)
show()
print(harvester.model, harvester.travel_minutes, harvester.pass_minutes, harvester.fuel_per_pass)
print(field.rows[0].work_minutes, harvester.can_work(field.rows[0]), harvester.can_harvest(field.rows[0]))
harvester.drive_to_field()
harvester.drive_to_field()
show()
print(field.rows[0].work_minutes, harvester.route_minutes, harvester.can_work(), harvester.minutes_left == farm.minutes_left)
harvester.move(Direction.Right)
harvester.work(field.rows[0])
print(harvester.position, harvester.position.tile, harvester.row.completed)
harvester.move(Direction.Down)
print(harvester.row.index, harvester.can_work())
harvester.park()
harvester.park()
show()`
      : `const show = () => print(harvester.inField, harvester.isParked, harvester.inGarage, harvester.spot, harvester.position);
show();
print(harvester.model, harvester.travelMinutes, harvester.passMinutes, harvester.fuelPerPass);
print(field.rows[0].workMinutes, harvester.canWork(field.rows[0]), harvester.canHarvest(field.rows[0]));
harvester.driveToField();
harvester.driveToField();
show();
print(field.rows[0].workMinutes, harvester.routeMinutes, harvester.canWork(), harvester.minutesLeft === farm.minutesLeft);
harvester.move(Direction.Right);
harvester.work(field.rows[0]);
print(harvester.position, harvester.position.tile, harvester.row.completed);
harvester.move(Direction.Down);
print(harvester.row.index, harvester.canWork());
harvester.park();
harvester.park();
show();`
    const [yes, no, none] = py ? ['True', 'False', 'None'] : ['true', 'false', 'null']
    const home = `${no} ${yes} ${yes} Spot 2 Garage`
    assert.deepEqual(printed(run(ripe(), code, language)), [
      home,
      `grain ${bayTravel} ${pass} ${fuel}`,
      `${pass + bayTravel} ${no} ${yes}`,
      `${yes} ${no} ${no} ${none} R1 C0`,
      `${pass} ${pass} ${yes} ${yes}`,
      'R1 C1 R1 C1 1',
      `1 ${no}`,
      home,
    ])
  })

  test(language + ' whole rows continue from the field and the job ends at home', () => {
    const code = [
      drive,
      'harvester.move("right")',
      'harvester.work()',
      'harvester.harvest([field.rows[0], field.rows[2]])',
      `print(${py ? 'harvester.in_field' : 'harvester.inField'}, harvester.row.index)`,
    ].join('\n')
    const steps = run(ripe(), code, language)
    assert.deepEqual(printed(steps), [py ? 'True 2' : 'true 2'])
    assert.equal(kinds(steps).filter((k) => k === 'drive').length, 1)
    assert.equal(steps.at(-1).kind, 'park')
    assert.equal(steps.at(-1).vehicle.from.last, 2)
    assert.equal(end(steps).harvests, 2)
    assert.equal(log(steps).minutes, 2 * pass + 2 * bayTravel)
    // Each step starts where the one before it ended.
    for (let i = 1; i < steps.length; i++) {
      assert.equal(steps[i].vehicle.from.last, steps[i - 1].vehicle.to.last)
      assert.equal(steps[i].vehicle.from.minutes, steps[i - 1].vehicle.to.minutes)
    }
  })

  test(language + ' parks in another spot straight from the field', () => {
    const steps = run(ripe(), `${drive}\nharvester.move(parking.get(8))`, language)
    assert.deepEqual(kinds(steps), ['drive', 'park'])
    assert.equal(yardOf(end(steps), 0).spots[grain], 7)
    assert.equal(steps[1].yard.spot, 7)
  })

  test(language + ' explains refused driving commands', () => {
    const refused = (code, pattern, farm = ripe()) =>
      assert.throws(() => run(farm, code, language), pattern)
    refused('harvester.move("right")', /harvester\.drive/)
    refused('harvester.work()', /harvester\.drive/)
    refused(`${drive}\nharvester.work()`, /before calling harvester\.work/)
    refused(`${drive}\nharvester.move("left")`, /left end/)
    refused(`${drive}\nharvester.move("up")`, /outside the field/)
    refused(`${drive}\nharvester.work(field.rows[2])`, /harvester\.move\(row\)/)
    refused(`${drive}\nharvester.move("down")\nharvester.work()`, /Row 2 is soil/)
    refused(`${drive}\nharvester.work()`, /needs the Carrot top-lifter/, ripe([0], 'carrot'))
    const spent = { fuel: tank, minutes: SHIFT_MINUTES - 8, metres: 0, cost: 0 }
    const late = { ...ripe(), fleet: { grain: spent } }
    refused(drive, /out of shift time/, late)
    assert.throws(() => run(ripe(), drive, language, 'tractor-1'), /in a harvester script/)
  })

  test(language + ' mentions the harvester object in every farm reference', async () => {
    for (const role of ['global', 'tractor', 'harvester', 'field', 'farm']) {
      const entries = entriesForTopic(apiReferenceFor(language, role), 'harvester')
      assert.ok(
        entries.some((e) => e.heading === 'harvester'),
        role,
      )
    }
    assert.equal(entriesForTopic(apiReferenceFor(language, undefined, true), 'harvester').length, 0)
    const farm = ripe()
    const fleet = {
      role: 'harvester',
      machines: machines(farm),
      programs: [],
      field: farm.fields[0],
      fields: farm.fields,
    }
    const labels = async (code) =>
      (await suggestions(code, code.length, language, [], fleet)).map((o) => o.label)
    assert.ok((await labels('harvester.')).includes(py ? 'drive_to_field' : 'driveToField'))
    assert.ok((await labels('harvester.position.')).includes('column'))
    assert.ok((await labels('harvester.row.')).includes('crop'))
    assert.ok((await labels('harvester.move(')).includes('Direction.Right'))
  })

  test(language + ' a new harvester script names its object and runs', () => {
    const target = (machineId) => ({ role: 'machine', machineId })
    const code = startingCode(ripe(), target(grain), language)
    assert.match(code, /harvester\./)
    assert.deepEqual(run(ripe(), code, language), [])
    assert.equal(startingCode(ripe(), target('tractor-1'), language), '')
  })
}

test('hand-driven harvesters play alongside tractors and other harvesters', () => {
  const farm = buyMachine(ripe([0, 1, 2, 3]), 'grain', 0)
  const spare = machines(farm).find((m) => m.kind === 'harvester' && !m.primary).id
  const cut = (rows) => `harvester.drive_to_field()
for i in [${rows}]:
    harvester.move(field.rows[i])
    for d in harvester.route:
        harvester.move(d)
        harvester.work()`
  const till = `tractor.move(parking.get(3))
tractor.attach()
tractor.drive_to_field()
tractor.move(field.rows[4])
for d in tractor.route:
    tractor.move(d)
    tractor.work()
tractor.park()`
  const programs = [
    job(cut('0, 1')),
    job(cut('2, 3'), 'python', spare, 'More'),
    job(till, 'python', 'tractor-1', 'Till'),
  ]
  const plan = {
    name: 'Plan',
    role: 'field',
    fields: [],
    code: `machines.harvester("grain").run("Cut")
print(machines.harvester("${spare}").run("More"))
machines.tractor().run("Till")`,
  }
  const steps = compilePlan(runners, plan.code, farm, { program: plan, programs })
  assert.deepEqual(printed(steps), ['True'])
  const clips = timeline(farm, steps)
  const before = clips.filter((c) => c.step.machineId === spare && c.step.kind === 'work').at(-2)
  assert.equal(before.step.state.extraHarvesters[0].log.metres, 72)
  assert.deepEqual(clips.at(-1).step.state, end(steps))
  assert.equal(end(steps).harvests, 4)
  assert.equal(end(steps).extraHarvesters[0].log.minutes, 2 * pass + 2 * bayTravel)
})

test('unlimited shifts stay free while driving a harvester', () => {
  const farm = withRunLimits(ripe(), { fuel: true, shift: true })
  const steps = run(farm, fleetExamples('harvester', 'python')[1].code)
  assert.equal(end(steps).harvests, 2)
  assert.equal(log(steps).minutes, 0)
})

test('an idle scan with can_work explains why nothing was harvested', () => {
  const notice = (steps) => steps.filter((s) => s.kind === 'notice').map((s) => s.message)
  assert.match(
    notice(run(ripe(), 'print(harvester.can_work(field.rows[0]))'))[0],
    /No passes · Drive to the field first with harvester/,
  )
  const late = {
    ...ripe(),
    fleet: { grain: { fuel: tank, minutes: SHIFT_MINUTES - 2 * bayTravel, metres: 0, cost: 0 } },
  }
  assert.deepEqual(
    notice(run(late, 'harvester.drive_to_field()\nprint(harvester.can_work(field.rows[0]))')),
    ['No passes · Grain combine is out of shift time. Try again tomorrow.'],
  )
})
