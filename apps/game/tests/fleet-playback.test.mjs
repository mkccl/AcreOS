import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { initial, purchase } from '../src/game/farm.ts'
import { sown } from '../src/game/growing.ts'
import { fleetExamples } from '../src/game/machineExamples.ts'
import { buyMachine, machines } from '../src/game/machines.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { parseFarm } from '../src/lib/saves.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const save = (farm, programs) =>
  parseFarm(
    JSON.stringify({
      name: 'Crew',
      createdAt: 1,
      lastPlayedAt: 2,
      progress: { farm, code: '', speed: 5, follow: true, programs },
    }),
  ).progress

function ready(farm) {
  for (const field of farm.fields)
    field.rows = field.rows.map((row) => sown(row, 'wheat', farm.day, false))
  return farm
}

function rotation(farm, language) {
  const seeder = machines(farm).find((m) => !m.primary).id
  const plan = {
    name: 'North',
    role: 'field',
    fields: [0],
    language,
    code: [
      'machines.harvester("grain").run("Harvest")',
      'machines.tractor().run("Cultivate")',
      'machines.tractor("' + seeder + '").run("Plant", Crop.Wheat)',
    ].join('\n'),
  }
  const jobs = [...fleetExamples('tractor', language), ...fleetExamples('harvester', language)]
    .filter(({ name }) => ['Cultivate', 'Plant', 'Harvest'].includes(name))
    .map((job) => ({
      ...job,
      fields: [],
      language,
      role: 'machine',
      machines: [
        job.name === 'Harvest' ? 'harvester-grain' : job.name === 'Plant' ? seeder : 'tractor-1',
      ],
    }))
  return [plan, ...jobs]
}

for (const language of Object.keys(runners)) {
  test(
    language + ' harvest, till and sow on one field overlap without committing future work',
    () => {
      const farm = ready(buyMachine({ ...initial(), balance: 5000, contract: null }, 'a84', 0))
      const programs = rotation(farm, language)
      const steps = compilePlan(runners, 'farm.wait()', farm, { programs, language })
      assert.deepEqual(
        steps.filter((s) => s.error),
        [],
      )
      const clips = timeline(farm, steps)
      // The debugger stops at source-action boundaries in script order,
      // even when normal playback would overlap these passes.
      const manual = steps.slice(1)
      const debug = timeline(steps[0].state, manual, true)
      assert.deepEqual(
        debug.map((clip) => clip.step),
        manual,
      )
      for (let i = 1; i < debug.length; i++) assert.equal(debug[i - 1].end, debug[i].start)
      const passes = clips.filter((c) => c.step.kind === 'work')
      assert.equal(passes.length, 90)
      for (const { step } of clips) save(step.state, programs)

      for (let row = 0; row < 6; row++) {
        const tasks = passes.filter((c) => c.step.worked.includes(row))
        assert.deepEqual(
          tasks.filter((_, n) => n % 5 === 0).map((c) => c.step.program),
          ['Harvest', 'Cultivate', 'Plant'],
        )
        for (let i = 1; i < tasks.length; i++) assert.ok(tasks[i].start >= tasks[i - 1].end)
      }
      const firstSeed = passes.find((c) => c.step.program === 'Plant')
      const together = passes.filter((c) => c.start <= firstSeed.start && firstSeed.start < c.end)
      assert.equal(new Set(together.map((c) => c.step.machineId)).size, 3)
      assert.equal(new Set(together.map((c) => c.step.worked[0])).size, 3)
      assert.ok(clips.some((c) => c.waitMs > 0 && c.waitReason.includes('Grain combine')))
      assert.equal(firstSeed.step.vehicle.from.distance, 0)
      assert.equal(firstSeed.step.vehicle.to.distance, 8)
      const end = clips.at(-1).step.state
      assert.deepEqual(end, steps.at(-1).state)
      assert.equal(end.stock.wheat, 6)
      assert.equal(end.balance, farm.balance - 150)
      assert.ok(end.fields[0].rows.every((r) => r.state === 'growing'))

      // Stop on a simultaneous boundary, reload, and resume the partly worked
      // rows. The trip is charged again, but the first section's seed isn't.
      const stopped = clips.filter((c) => c.end === firstSeed.end).at(-1).step.state
      const saved = save(stopped, programs)
      assert.equal(stopped.balance, farm.balance - 25)
      assert.ok(stopped.stock.wheat > 0 && stopped.stock.wheat < 6)
      assert.equal(stopped.fields[0].rows[0].progress.seed, 'wheat')
      const program = saved.programs[0]
      const rest = compilePlan(runners, program.code, saved.farm, {
        language,
        program,
        programs: saved.programs,
      })
      const resumed = timeline(saved.farm, rest).at(-1).step.state
      assert.deepEqual(resumed.fields[0].rows, end.fields[0].rows)
      assert.equal(resumed.stock.wheat, 6)
      assert.equal(resumed.balance, end.balance)
      assert.equal(resumed.fleet.grain.minutes, end.fleet.grain.minutes + 16)
      assert.equal(resumed.fleet.grain.metres, end.fleet.grain.metres)
      assert.equal(resumed.fleet.grain.fuel, end.fleet.grain.fuel)
    },
  )
}

test('a farm plan reports legacy field calls only after their work completes', () => {
  const farm = purchase({ ...initial(), balance: 5000, served: ['bakery', 'stand'] }, 0, 'field')
  const program = {
    name: 'Manager',
    role: 'farm',
    fields: [],
    code: 'fields.east.run_plan()\nfields.north.run_plan()\nprint("Both done")',
  }
  const legacy = {
    name: 'Old routine',
    fields: [0, 1],
    code: 'tractor.drive_to_field()\ntractor.move(Direction.Right)\ntractor.work(tractor.row)',
  }
  const steps = compilePlan(runners, program.code, farm, { program, programs: [legacy] })
  const trace = { frames: [] }
  compilePlan(runners, program.code, farm, { program, programs: [legacy] }, trace)
  // Both calls must pause on the work line after moving on their own field.
  assert.deepEqual(
    trace.frames
      .filter((f) => f.script === legacy.name && f.line === 3)
      .map((f) => [f.fieldId, f.actions]),
    [
      [1, 2],
      [0, 5],
    ],
  )
  for (const debug of [false, true]) {
    const clips = timeline(farm, steps, debug)
    assert.equal(clips.at(-1).step.message, 'Both done')
    assert.equal(clips.at(-1).start, clips.at(-2).end)
    assert.equal(clips.at(-1).step.state.fields[1].distance, 8)
    if (debug) {
      // Stopping on the second call must not see North already driving.
      const east = clips.findLast((c) => c.step.field === 1)
      assert.equal(east.step.state.fields[0].last, -1)
    }
  }
})

test('one combine queues two fields while another works independently, joining before a sale', () => {
  const farm = ready(
    buyMachine(
      purchase(
        { ...initial(), balance: 12000, served: ['bakery', 'stand'], deliveries: 2 },
        0,
        'field',
      ),
      'grain',
      0,
    ),
  )
  const shared = 'harvester-grain'
  const extra = machines(farm).find((m) => !m.primary).id
  const programs = [
    {
      name: 'Order',
      role: 'farm',
      fields: [],
      enabled: true,
      code: 'fields.east.run_plan()\nfields.north.run_plan()\nfarm.sell(Crop.Wheat, 1)',
    },
    { name: 'East', role: 'field', fields: [1], code: 'machines.harvester("grain").run("Cut")' },
    {
      name: 'North',
      role: 'field',
      fields: [0],
      code:
        'machines.harvester("grain").run("Cut")\nmachines.harvester("' + extra + '").run("Finish")',
    },
    {
      name: 'Cut',
      role: 'machine',
      machines: [shared],
      fields: [],
      code: 'harvester.harvest(field.rows[:3])',
    },
    {
      name: 'Finish',
      role: 'machine',
      machines: [extra],
      fields: [],
      code: 'harvester.harvest(field.rows[3:])',
    },
  ]
  const steps = compilePlan(runners, 'farm.wait()', farm, { programs })
  assert.deepEqual(
    steps.filter((s) => s.error),
    [],
  )
  const clips = timeline(farm, steps)
  const lane = (id, field) => clips.filter((c) => c.step.machineId === id && c.step.field === field)
  const first = lane(shared, 1)
  const queued = lane(shared, 0)
  const second = lane(extra, 0)
  assert.equal(first.at(-1).end, queued[0].start)
  assert.equal(queued[0].waitMs, first.at(-1).end - first[0].start)
  assert.match(queued[0].waitReason, /East Field/)
  assert.ok(second[0].start < first.at(-1).end)
  for (const { step } of clips) save(step.state, programs)
  const end = clips.at(-1)
  assert.equal(end.step.kind, 'sell')
  assert.equal(end.start, Math.max(second.at(-1).end, queued.at(-1).end))
  assert.equal(end.step.state.stock.wheat, 8)
  assert.equal(end.step.state.fleet.grain.minutes, 62)
  assert.equal(end.step.state.extraHarvesters[0].log.minutes, 31)
  assert.deepEqual(end.step.state, steps.at(-1).state)
  assert.equal(first[0].step.state.fleet.grain.minutes, 16)
  assert.equal(first[0].step.state.extraHarvesters[0].log.minutes, 0)
  assert.equal(second[0].step.state.extraHarvesters[0].log.minutes, 16)
})

for (const language of Object.keys(runners)) {
  test(
    language + ' a timed call waits on just its assigned machine and never rewinds the shift',
    () => {
      const farm = buyMachine({ ...initial(), balance: 5000, contract: null }, 'a84', 0)
      const py = language === 'python'
      const plan = {
        name: 'Timed',
        role: 'field',
        fields: [],
        language,
        code: [
          'machines.tractor("tractor-8").run("Early", Crop.Wheat, "09:30")',
          'machines.tractor().run("Other")',
          'machines.tractor("tractor-8").run("Early", Crop.Wheat, "08:00")',
        ].join('\n'),
      }
      const job = {
        role: 'machine',
        fields: [],
        language,
        code: py
          ? 'tractor.drive_to_field()\ntractor.park()'
          : 'tractor.driveToField(); tractor.park()',
      }
      const programs = [
        { ...job, name: 'Early', machines: ['tractor-8'] },
        { ...job, name: 'Other', machines: ['tractor-1'] },
      ]
      const options = { program: plan, programs, language }
      const steps = compilePlan(runners, plan.code, farm, options)
      assert.equal(steps.filter((s) => s.startAt !== undefined).length, 1)
      const clips = timeline(farm, steps)
      assert.equal(clips[0].step.machineId, 'tractor-1')
      assert.equal(clips[0].step.state.extraTractors[0].minutes, 0)
      const hold = clips.find((c) => c.step.startAt === 210)
      assert.ok(hold.start > clips[0].end)
      assert.match(hold.waitReason, /09:30/)
      const end = clips.at(-1).step.state
      assert.deepEqual(end, steps.at(-1).state)
      assert.equal(end.fields[0].minutes, 16)
      assert.equal(end.extraTractors[0].minutes, 242)
      assert.equal(end.extraTractors[0].fuel, 60)
      for (const { step } of clips) save(step.state, programs)
      assert.throws(
        () => compilePlan(runners, plan.code.replace('09:30', '19:00'), farm, options),
        /06:00 to 17:59/,
      )
    },
  )
  test(
    language + ' a full store trigger can reserve the second combine without charging the first',
    () => {
      const farm = buyMachine({ ...initial(), balance: 5000, contract: null }, 'grain', 0)
      farm.stock.wheat = 20
      Object.assign(farm.fields[0].rows[0], { state: 'ripe', crop: 'wheat', readyDay: 1 })
      const code =
        language === 'python'
          ? 'if farm.storage_percent >= 80:\n    machines.harvester("harvester-grain-2").run("Cut", at="07:00")'
          : 'if (farm.storagePercent >= 80) machines.harvester("harvester-grain-2").run("Cut", undefined, "07:00");'
      const program = { name: 'Morning', role: 'field', fields: [], language, code }
      const programs = [
        {
          name: 'Cut',
          role: 'machine',
          fields: [],
          language,
          machines: ['harvester-grain-2'],
          code: 'harvester.harvest(field.rows[0])',
        },
      ]
      const steps = compilePlan(runners, code, farm, { program, programs, language })
      assert.equal(steps[0].startAt, 60)
      const end = steps.at(-1).state
      assert.equal(end.extraHarvesters[0].log.minutes, 81)
      assert.equal(end.fleet?.grain, undefined)
      assert.equal(end.stock.wheat, 21)
    },
  )
}
