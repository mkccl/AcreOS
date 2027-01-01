import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { initial, newField } from '../src/game/farm.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

for (const language of Object.keys(runners)) {
  const py = language === 'python'
  const run = (program, farm, programs = [], machineId) =>
    compilePlan(runners, program.code, farm, { language, program, programs, machineId })

  test(language + ' attributes a conditional machine call to the line that dispatched it', () => {
    const job = {
      name: 'Cut',
      role: 'machine',
      machines: ['harvester-grain'],
      fields: [],
      language,
      code: 'harvester.harvest(field.rows[0])',
    }
    const plan = {
      name: 'Order',
      role: 'field',
      fields: [],
      language,
      code: py
        ? `print("checking")
if machines.harvester("grain").run("Cut"):
    print("cut")`
        : `print("checking");
if (machines.harvester("grain").run("Cut"))
  print("cut");`,
    }
    const farm = initial()
    Object.assign(farm.fields[0].rows[0], { state: 'ripe', crop: 'wheat', readyDay: 1 })
    const steps = run(plan, farm, [job])
    assert.equal(steps.find((s) => s.kind === 'work').planLine, 2)
    assert.equal(steps.at(-1).value, 'cut')
  })

  test(language + ' only starts run(crop) automatically for a machine job', () => {
    const code = py
      ? 'def run(crop):\n    print(crop, job.crop)\nprint("top")'
      : 'function run(crop: string) {\n  print(crop, job.crop);\n}\nprint("top");'
    const script = { name: 'Probe', fields: [], language, code }
    const output = (steps) => steps.filter((s) => s.kind === 'print').map((s) => s.value)
    assert.deepEqual(output(compilePlan(runners, code, initial(), { language })), ['top'])
    assert.deepEqual(output(run({ ...script, role: 'field' }, initial())), ['top'])
    const job = { ...script, role: 'machine', machines: ['tractor-1'] }
    const steps = run(job, initial(), [job], 'tractor-1')
    assert.deepEqual(output(steps), ['top', 'wheat wheat'])
    assert.equal(steps.find((s) => s.value === 'wheat wheat').line, 2)
    const trace = { frames: [] }
    const traced = compilePlan(
      runners,
      code,
      initial(),
      { language, program: job, machineId: 'tractor-1' },
      trace,
    )
    assert.deepEqual(traced, steps)
    const frame = trace.frames.find((f) => f.fn === 'run')
    assert.equal(frame.line, 2)
    assert.equal(Object.fromEntries(frame.variables).crop, 'Crop.Wheat')
  })

  test(language + ' never presents tractor fuel as a harvester reading', () => {
    const job = {
      name: 'Gauge',
      role: 'machine',
      machines: ['tractor-1'],
      fields: [],
      language,
      code: 'print(harvester.fuel)',
    }
    assert.throws(
      () => run(job, initial(), [job], 'tractor-1'),
      /harvester details in a harvester script/,
    )
  })

  test(
    language + ' keeps the caller scope, job arguments and source lines across nested plans',
    () => {
      const farm = initial()
      farm.fields.push(newField(1))
      const plan = {
        name: 'Manager',
        role: 'farm',
        fields: [],
        language,
        code: py
          ? `label = "farm"
fields.east.priority = 1
if fields.get(1).scheduled:
    fields.all[1].run_plan(); print(label, fields.east.priority)`
          : `const label = "farm";
fields.east.priority = 1;
if (fields.get(1).scheduled) {
  fields.all[1].runPlan(); print(label, fields.east.priority); }`,
      }
      const field = {
        name: 'East',
        role: 'field',
        fields: [1],
        language,
        code: py
          ? `label = "field"
driver = machines.tractor()
driver.run("Probe", Crop.Barley); print(label)
driver.run("Probe")`
          : `const label = "field";
const driver = machines.tractor();
driver.run("Probe", Crop.Barley); print(label);
driver.run("Probe");`,
      }
      const job = {
        name: 'Probe',
        role: 'machine',
        machines: ['tractor-2'],
        fields: [],
        language,
        code: py
          ? `label = "job"
def run(crop):
    print(label, machine.id, crop, job.crop)`
          : `const label = "job";
function run(crop: string) {
  print(label, machine.id, crop, job.crop); }`,
      }
      const steps = run(plan, farm, [field, job])
      assert.deepEqual(
        steps.filter((s) => s.kind === 'print').map((s) => [s.line, s.value]),
        [
          [3, 'job tractor-2 barley barley'],
          [3, 'field'],
          [3, 'job tractor-2 wheat wheat'],
          [4, 'farm 1'],
        ],
      )
    },
  )

  test(
    language + ' exposes live conditions and equipment readings for a custom harvest order',
    () => {
      const farm = initial()
      const rows = farm.fields[0].rows
      for (const i of [0, 2]) Object.assign(rows[i], { state: 'ripe', crop: 'wheat', readyDay: 1 })
      Object.assign(rows[1], { state: 'growing', crop: 'wheat', moisture: 0, readyDay: 3 })
      rows[3].state = 'tilled'
      const job = {
        name: 'Cut',
        role: 'machine',
        machines: ['harvester-grain'],
        fields: [],
        language,
        code: py
          ? `if field.has_ripe(Crop.Wheat) and field.needs_water and field.has_soil and field.has_tilled:
    print(machine.name, machine.kind, machine.tank)
    if job.crop in harvester.crops:
        harvester.harvest([r for r in reversed(field.rows) if harvester.can_harvest(r)])
if not field.has_ripe(Crop.Wheat):
    print(harvester.fuel, harvester.metres, harvester.minutes_left)`
          : `if (field.hasRipe(Crop.Wheat) && field.needsWater && field.hasSoil && field.hasTilled) {
  print(machine.name, machine.kind, machine.tank);
  if (harvester.crops.includes(job.crop))
    harvester.harvest(field.rows.reverse().filter(r => harvester.canHarvest(r)));
}
if (!field.hasRipe(Crop.Wheat)) print(harvester.fuel, harvester.metres, harvester.minutesLeft);`,
      }
      const steps = run(job, farm, [job], 'harvester-grain')
      assert.deepEqual(
        steps.filter((s) => s.kind === 'print').map((s) => s.value),
        ['Grain combine harvester 72', '66 80 694'],
      )
      assert.deepEqual(
        steps.filter((s) => s.kind === 'work' && s.section === 0).map((s) => s.worked),
        [[2], [0]],
      )
      assert.equal(steps.filter((s) => s.kind === 'drive').length, 1)
    },
  )
}
