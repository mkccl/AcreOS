import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import {
  assignHarvester,
  initial,
  newField,
  SHIFT_MINUTES,
  withRunLimits,
} from '../src/game/farm.ts'
import { sown } from '../src/game/growing.ts'
import { machineLog } from '../src/game/harvesters.ts'
import { buyMachine, machineById, machines, renameMachine } from '../src/game/machines.ts'
import { compilePlan, runLanguages } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const languages = ['python', 'typescript']
const other = (language) => languages.find((l) => l !== language)
const plan = (farm, code, options) => compilePlan(runners, code, farm, options)

function farm(count = 1) {
  const start = initial()
  return {
    ...start,
    balance: 50000,
    fields: Array.from({ length: count }, (_, id) => newField(id)),
  }
}
function ripe(state, id, rows, crop = 'wheat') {
  const fields = state.fields.map((field) =>
    field.id !== id
      ? field
      : {
          ...field,
          rows: field.rows.map((row, i) =>
            rows.includes(i) ? { ...sown(row, crop, 0, false), state: 'ripe', readyDay: 1 } : row,
          ),
        },
  )
  return { ...state, fields }
}

// Cultivates the first bare row, so a second job on the field takes the next one.
const cultivate = {
  python: `row = next(r for r in field.rows if r.state == RowState.Soil)
tractor.drive_to_field()
tractor.move(row)
for direction in tractor.route:
    tractor.move(direction)
    tractor.cultivate(row)
tractor.park()`,
  typescript: `const row = field.rows.find((r) => r.state === RowState.Soil)!
tractor.driveToField()
tractor.move(row)
for (const direction of tractor.route) {
  tractor.move(direction)
  tractor.cultivate(row)
}
tractor.park()`,
}
const harvest = {
  python: `rows = [row for row in field.rows if harvester.can_harvest(row)]
harvester.harvest(rows)`,
  typescript: `const rows = field.rows.filter((row) => harvester.canHarvest(row))
harvester.harvest(rows)`,
}
const script = (name, language, code, machineIds) => ({
  name,
  role: 'machine',
  language,
  code: typeof code === 'string' ? code : code[language],
  fields: [],
  ...(machineIds && { machines: machineIds }),
})
const fieldPlan = (name, language, code, fields = []) => ({
  name,
  role: 'field',
  language,
  code,
  fields,
})
const farmPlan = (name, language, code, enabled = true) => ({
  name,
  role: 'farm',
  language,
  code,
  fields: [],
  enabled,
})
// A manual run supplies the editor's source along with its role and name.
const manual = (program, options) => ({ language: program.language, program, ...options })
const run = (state, program, programs, options) =>
  plan(state, program.code, manual(program, { programs, ...options }))
const morning = (state, programs, options) => plan(state, 'farm.wait(1)', { programs, ...options })
// Later fields keep the lower numbers, so an extra tractor starts above them.
const spareId = machines(buyMachine(farm(), 'a84', 0)).find(
  (m) => m.id.startsWith('tractor-') && !m.primary,
).id
const names = (steps) => [...new Set(steps.map((s) => s.program).filter(Boolean))]
const errors = (steps) => steps.filter((s) => s.error).map((s) => s.message)
const job = (kind, ref, name, crop) =>
  `machines.${kind}(${ref ? JSON.stringify(ref) : ''}).run(${[name, crop]
    .filter(Boolean)
    .map((v) => JSON.stringify(v))
    .join(', ')})`

for (const language of languages) {
  test(language + ' global scripts choose when to call saved jobs across languages', () => {
    const driver = script('Work', other(language), cultivate, ['tractor-1'])
    const combine = script('Harvest', language, harvest, ['harvester-grain'])
    const call = job('tractor', '', driver.name)
    const source = language === 'python' ? 'if field.has_soil:\n    ' + call : 'if (field.hasSoil) {\n  ' + call + ';\n}'
    const options = { language, programs: [driver, combine], fromGarage: true }
    const steps = plan(farm(), source, options)
    assert.deepEqual(names(steps), [driver.name])
    assert.ok(steps.every((s) => s.machineId === 'tractor-1' && s.planLine === 2))
    assert.equal(steps.at(-1).state.fields[0].rows[0].state, 'tilled')
    const global = { name: 'Manager', fields: [], code: job('harvester', 'grain', 'Harvest'), language }
    const collection = run(ripe(farm(), 0, [0]), global, [driver, combine])
    assert.deepEqual(names(collection), [combine.name])
    assert.equal(collection[0].planName, 'Manager')
  })
}

for (const outer of languages) {
  for (const inner of languages) {
    test(`a ${outer} plan runs ${inner} machine scripts with exact attribution`, () => {
      const state = ripe(farm(), 0, [5])
      const code = [
        'print("start")',
        job('harvester', 'Grain combine', 'Harvest'),
        '',
        // Two jobs share a line. Neither may inherit the nested script's line.
        job('tractor', '', 'Cultivate') + '; ' + job('tractor', 'A84-01', 'Cultivate'),
        'print("end")',
      ].join('\n')
      const steps = run(state, fieldPlan('North rotation', outer, code), [
        script('Cultivate', inner, cultivate, ['tractor-1']),
        script('Harvest', inner, harvest, ['harvester-grain']),
      ])
      assert.deepEqual(
        steps
          .filter((s) => s.kind === 'print')
          .map((s) => [s.program, s.planName, s.line, s.planLine]),
        [
          ['North rotation', 'North rotation', 1, 1],
          ['North rotation', 'North rotation', 5, 5],
        ],
      )
      const jobs = Map.groupBy(
        steps.filter((s) => s.machineId),
        (s) => s.jobId,
      )
      assert.deepEqual(
        [...jobs.values()].map(([s]) => [
          s.machineId,
          s.machineName,
          s.program,
          s.planName,
          s.planLine,
        ]),
        [
          ['harvester-grain', 'Grain combine', 'Harvest', 'North rotation', 2],
          ['tractor-1', 'A84–01', 'Cultivate', 'North rotation', 4],
          ['tractor-1', 'A84–01', 'Cultivate', 'North rotation', 4],
        ],
      )
      // The line numbers belong to the machine script, not the plan that called it.
      const source = cultivate[inner].split('\n')
      for (const step of steps.filter((s) => s.program === 'Cultivate' && s.kind === 'work'))
        assert.match(source[step.line - 1], /cultivate/)
      const end = steps.at(-1).state
      assert.deepEqual(
        end.fields[0].rows.map((r) => r.state),
        ['tilled', 'tilled', 'soil', 'soil', 'soil', 'soil'],
      )
      assert.equal(end.stock.wheat, 1)
    })

    test(`${inner} scripts called from ${outer} get a fresh scope, a crop and a result`, () => {
      const show = {
        python: `seen = job.crop
def run(crop):
    print(seen, crop, machine.id, machine.kind, machine.tank, machine.minutes_left)`,
        typescript: `const seen = job.crop
function run(crop: string) {
  print(seen, crop, machine.id, machine.kind, machine.tank, machine.minutesLeft)
}`,
      }
      const check = {
        python: `try:
    print(seen)
except NameError:
    print("fresh")`,
        typescript: `print(typeof seen === "undefined" ? "fresh" : "leaked")`,
      }
      const code = [
        `print(${job('tractor', '', 'Show', 'corn')})`,
        job('harvester', 'grain', 'Show'),
        job('tractor', '', 'Check'),
        outer === 'python'
          ? `print("worked" if ${job('tractor', '', 'Cultivate')} else "idle")`
          : `print(${job('tractor', '', 'Cultivate')} ? "worked" : "idle")`,
        outer === 'python'
          ? 'run = lambda crop: print("called")'
          : 'function run() { print("called") }',
      ].join('\n')
      const steps = run(farm(), fieldPlan('Plan', outer, code), [
        script('Show', inner, show),
        script('Check', inner, check),
        script('Cultivate', inner, cultivate),
      ])
      assert.deepEqual(
        steps.filter((s) => s.kind === 'print').map((s) => s.message),
        [
          'corn corn tractor-1 tractor 60 720',
          outer === 'python' ? 'False' : 'false',
          'wheat wheat harvester-grain harvester 72 720',
          'fresh',
          'worked',
        ],
      )
    })
  }

  test(`${outer}: two tractors on one field keep separate tanks, shifts and poses`, () => {
    const state = renameMachine(buyMachine(farm(2), 'a84', 0), spareId, 'Blue tractor')
    const before = structuredClone(state)
    const code = [
      job('tractor', spareId, 'Cultivate'),
      job('tractor', '', 'Cultivate'),
      job('tractor', 'blue TRACTOR', 'Cultivate'),
    ].join('\n')
    const steps = run(state, fieldPlan('Plan', outer, code), [
      script('Cultivate', other(outer), cultivate, ['tractor-1', spareId]),
    ])
    assert.deepEqual(state, before)
    const last = new Map()
    for (const step of steps) {
      const pose = last.get(step.machineId)
      if (pose) assert.deepEqual(step.vehicle.from, pose)
      last.set(step.machineId, { ...step.vehicle.to })
      // Every snapshot is the true farm. Only its own machine differs from the last one.
      const unit = machineById(step.state, step.machineId)
      assert.equal(unit.minutes, step.vehicle.to.minutes)
      assert.equal(unit.fuel, step.vehicle.to.fuel)
      assert.equal(step.state.fields[0].tractorNumber, undefined)
      // The next job changes rows that this machine's last pose cannot know about.
      for (const [id, field] of last)
        last.set(id, {
          ...field,
          rows: step.state.fields[0].rows,
          stubble: step.state.fields[0].stubble,
        })
    }
    const end = steps.at(-1).state
    assert.equal(machineById(end, 'tractor-1').metres, 40)
    assert.equal(machineById(end, spareId).metres, 80)
    assert.equal(machineById(end, 'tractor-1').fuel, 58)
    assert.equal(machineById(end, spareId).fuel, 56)
    assert.equal(end.fields[0].rows.filter((r) => r.state === 'tilled').length, 3)
    assert.deepEqual(end.fields[1], state.fields[1])
  })

  test(`${outer}: duplicate harvesters keep their own logs`, () => {
    const state = buyMachine(ripe(farm(), 0, [0, 1, 2]), 'grain', 0)
    const one = {
      python: `harvester.harvest(next(r for r in field.rows if harvester.can_harvest(r)))
print(harvester.crops[0], harvester.metres)`,
      typescript: `harvester.harvest(field.rows.find((r) => harvester.canHarvest(r))!)
print(harvester.crops[0], harvester.metres)`,
    }
    const code = [
      job('harvester', 'Grain combine 2', 'One'),
      job('harvester', 'harvester-grain-2', 'One'),
      job('harvester', 'grain', 'One'),
    ].join('\n')
    const steps = run(state, fieldPlan('Plan', outer, code), [script('One', other(outer), one)])
    const end = steps.at(-1).state
    assert.deepEqual(
      steps.filter((s) => s.kind === 'print').map((s) => s.message),
      ['wheat 40', 'wheat 80', 'wheat 40'],
    )
    // Each trip leaves its own bay and returns.
    assert.equal(steps.filter((s) => s.kind === 'drive').length, 3)
    assert.equal(steps.filter((s) => s.kind === 'park').length, 3)
    assert.equal(machineLog(end.fleet, 'grain').metres, 40)
    assert.equal(machineById(end, 'harvester-grain-2').metres, 80)
    assert.equal(machineById(end, 'harvester-grain-2').minutes, 42)
    assert.equal(end.fields[0].minutes, 0)
    // Even a printed line keeps the harvester in its bay instead of drawing a tractor.
    assert.ok(steps.every((s) => s.vehicle.from.activeHarvester && s.vehicle.to.activeHarvester))
  })
}

test('harvester trips keep the requested row order and ignore an empty selection', () => {
  const state = ripe(farm(), 0, [0, 2, 4])
  const code = 'harvester.harvest([])\nharvester.harvest([field.rows[4], field.rows[0]])'
  const program = script('Ordered', 'python', code)
  const steps = run(state, program, [], { machineId: 'harvester-grain', fieldId: 0 })
  assert.deepEqual(
    steps.filter((s) => s.kind === 'work').map((s) => s.worked[0]),
    [4, 4, 4, 4, 4, 0, 0, 0, 0, 0],
  )
  assert.equal(steps.filter((s) => s.kind === 'drive').length, 1)
  assert.ok(steps.every((s) => s.program === 'Ordered' && s.jobId === 1 && !s.planName))
  assert.equal(steps.at(-1).state.fields[0].rows[2].state, 'ripe')
})

// Each call needs a different actor. The planner must stop it in both languages.
const blocked = {
  tractor: [
    ['harvester.harvest(field.rows[0])', /harvester commands in a harvester script/],
    ['tractor.attach(Attachment.Harvester)', /tractor cannot harvest/],
    ['tractor.harvest(field.rows[0])', /tractor cannot harvest/],
    ['farm.harvest(Crop.Wheat)', /harvester script from a field plan/],
    ['machines.tractor().run("Cultivate")', /machine script cannot run another machine/],
  ],
  harvester: [
    ['tractor.attach(Attachment.Seeder)', /Grain combine is a harvester/],
    ['tractor.park()', /Grain combine is a harvester/],
    ['tractor.work(field.rows[0])', /Grain combine is a harvester/],
    ['print(tractor.fuel)', /Grain combine is a harvester/],
    ['farm.harvest(Crop.Wheat)', /harvester script from a field plan/],
    ['machines.harvester("grain").run("Harvest")', /cannot run another machine/],
    ['harvester.harvest(field.rows[0])', /Row 1 is not ready to harvest/],
  ],
  field: [
    ['tractor.attach(Attachment.Seeder)', /plan cannot drive/],
    ['harvester.harvest(field.rows[0])', /harvester commands in a harvester script/],
    ['farm.harvest(Crop.Wheat)', /harvester script from a field plan/],
    ['machines.tractor("A84–02").run("Cultivate")', /assigned to East Field\. Transfer it first/],
    ['machines.tractor("Red").run("Cultivate")', /No tractor named “Red”/],
    ['machines.tractor("Grain combine").run("Cultivate")', /Grain combine is a harvester/],
    ['machines.tractor("grain").run("Cultivate")', /No tractor named “grain”/],
    ['machines.harvester("").run("Harvest")', /Name a harvester/],
    ['machines.harvester("carrot").run("Harvest")', /Buy the Carrot top-lifter first/],
    ['machines.tractor().run("Missing")', /No saved script named “Missing”/],
    ['machines.tractor().run("Plan")', /not a machine script/],
    ['machines.tractor().run("Cultivate", "moss")', /Choose Crop\.Wheat/],
    ['machines.tractor().run("Other")', /Link “Other” to A84–01/],
    ['fields.north.priority = 2', /priorities from a farm plan/],
  ],
  farm: [
    ['tractor.attach(Attachment.Seeder)', /plan cannot drive/],
    ['machines.tractor().run("Cultivate")', /Run machines from a field plan/],
    ['farm.harvest(Crop.Wheat)', /harvester script from a field plan/],
  ],
  free: [
    ['machines.tractor().run("Other")', /Link “Other” to A84–01/],
    ['harvester.harvest(field.rows[0])', /harvester commands in a harvester script/],
    ['print(machine.fuel)', /in a machine script/],
  ],
}
for (const language of languages) {
  for (const [actor, cases] of Object.entries(blocked)) {
    test(`${language}: a ${actor} script cannot use another actor's commands`, () => {
      const role =
        actor === 'free' ? undefined : actor === 'field' || actor === 'farm' ? actor : 'machine'
      for (const [code, message] of cases) {
        const source = '\n' + code
        assert.throws(
          () =>
            plan(farm(2), source, {
              language,
              fieldId: 0,
              program: role && { name: 'Plan', role, code: source, fields: [] },
              machineId: { tractor: 'tractor-1', harvester: 'harvester-grain' }[actor],
              programs: [
                script('Cultivate', language, cultivate),
                script('Harvest', language, harvest),
                script('Other', language, cultivate, ['tractor-2']),
                fieldPlan('Plan', language, source),
              ],
            }),
          (error) => message.test(error.message) && /^Line 2 · /.test(error.message),
          actor + ': ' + code,
        )
      }
    })
  }

  test(`${language}: plans and machine scripts never wait`, () => {
    const code = '\nfarm.wait(1)'
    for (const [role, machineId] of [['machine', 'tractor-1'], ['field'], ['farm']]) {
      assert.throws(
        () => run(farm(), { name: 'Plan', role, language, code, fields: [] }, [], { machineId }),
        /^Error: Line 2 · .*cannot call farm\.wait/,
      )
    }
    const steps = morning(farm(), [
      fieldPlan('Plan', language, job('tractor', '', 'Nap'), [0]),
      script('Nap', language, code),
    ])
    assert.match(errors(steps)[0], /^Line 1 · .*Nap · Line 2 · .*cannot call farm\.wait/)
    assert.equal(steps.at(-1).state.day, 2)
  })

  test(`${language}: errors name the script and line that failed, through helpers`, () => {
    const bad =
      '\n\n' +
      (language === 'python' ? 'tractor.move("sideways")' : 'tractor.move("sideways" as never)')
    const programs = [
      script('Broken', language, bad),
      script('Syntax', language, 'print("fine")\nprint(('),
      script('Assisted', language, 'use("Shared")\nfail()'),
      {
        name: 'Shared',
        helper: true,
        language,
        fields: [],
        code:
          language === 'python'
            ? 'def fail():\n    tractor.attach("rake")'
            : 'function fail() {\n  tractor.attach("rake" as never)\n}',
      },
    ]
    const call = (name) => () =>
      run(farm(), fieldPlan('Plan', other(language), '\n' + job('tractor', '', name)), programs)
    assert.throws(call('Broken'), /^Error: Line 2 · .*Broken · Line 3 · .*Choose Direction/)
    assert.throws(call('Syntax'), /^Error: Line 2 · .*Syntax · Line \d · Check/)
    assert.throws(
      call('Assisted'),
      /^Error: Line 2 · .*Assisted · Shared · Line 2 · .*Choose Attachment/,
    )
  })

  test(`${language}: a plan can catch a failed job without keeping its work`, () => {
    const state = buyMachine(farm(), 'a84', 0)
    const broken = cultivate[language] + '\ntractor.attach("rake")'
    const [spare, primary] = [job('tractor', spareId, 'Broken'), job('tractor', '', 'Cultivate')]
    const code =
      language === 'python'
        ? `try:\n    ${spare}\nexcept ValueError:\n    print("skipped")\n${primary}`
        : `try { ${spare} } catch { print("skipped") }\n${primary}`
    const steps = run(state, fieldPlan('Plan', language, code), [
      script('Broken', language, broken),
      script('Cultivate', language, cultivate),
    ])
    assert.deepEqual(names(steps), ['Plan', 'Cultivate'])
    const end = steps.at(-1).state
    assert.deepEqual(machineById(end, spareId), machineById(state, spareId))
    assert.equal(end.fields[0].rows.filter((r) => r.state === 'tilled').length, 1)
  })

  test(`${language}: a failed field plan restores every machine it used and nothing else`, () => {
    let state = ripe(ripe(farm(3), 0, [0]), 1, [0, 1])
    state = buyMachine(state, 'a84', 1)
    const work = [job('harvester', 'grain', 'Harvest'), job('tractor', '', 'Cultivate')]
    const broken = [...work, job('tractor', spareId, 'Cultivate'), 'farm.sell(Crop.Wheat, 999)']
    const programs = [
      script('Harvest', other(language), harvest),
      script('Cultivate', language, cultivate),
      fieldPlan('North plan', language, work.join('\n'), [0]),
      fieldPlan('East plan', language, broken.join('\n'), [1]),
      { name: 'South legacy', language, code: 'print("legacy")', fields: [2] },
    ]
    const steps = morning(state, programs, { language })
    assert.deepEqual(names(steps), ['Harvest', 'Cultivate', 'East plan', 'South legacy'])
    const [issue] = errors(steps)
    assert.match(issue, /^Line 4 · /)
    const end = steps.at(-1).state
    const grown = steps.find((s) => s.kind === 'wait').state
    assert.deepEqual(end.fields[1], grown.fields[1])
    assert.deepEqual(end.extraTractors, grown.extraTractors)
    assert.equal(machineLog(end.fleet, 'grain').metres, 40)
    assert.equal(end.stock.wheat, 1)
    assert.equal(end.fields[0].rows[0].state, 'tilled')
    // An old routine keeps its original, unscoped steps.
    const legacy = steps.find((s) => s.program === 'South legacy')
    for (const key of ['machineId', 'jobId', 'planName', 'planLine', 'vehicle'])
      assert.ok(!(key in legacy), key)
  })

  test(`${language}: a farm plan orders the morning and runs each field once`, () => {
    const mark = (id, name) => fieldPlan(name, other(language), `print("${name}")`, [id])
    const programs = [
      mark(0, 'North plan'),
      mark(1, 'East plan'),
      { name: 'South legacy', language, code: 'print("South legacy")', fields: [2] },
    ]
    const order = (code, state = farm(3)) => {
      const all = code ? [...programs, farmPlan('Priorities', language, code.join('\n'))] : programs
      const steps = morning(state, all, { language })
      return {
        steps,
        order: steps.filter((s) => s.kind === 'print').map((s) => s.message),
        end: steps.at(-1).state,
      }
    }
    assert.deepEqual(order().order, ['North plan', 'East plan', 'South legacy'])
    const saved = farm(3)
    saved.fields[2].priority = 1
    saved.fields[1].priority = 1
    assert.deepEqual(order(undefined, saved).order, ['North plan', 'East plan', 'South legacy'])
    saved.fields[0].priority = 9
    assert.deepEqual(order(undefined, saved).order, ['East plan', 'South legacy', 'North plan'])

    const call = language === 'python' ? 'run_plan()' : 'runPlan()'
    const ranked = order(['fields.south.priority = 1', 'fields.north.priority = 50'])
    assert.deepEqual(ranked.order, ['South legacy', 'East plan', 'North plan'])
    assert.deepEqual(
      ranked.end.fields.map((f) => f.priority),
      [50, undefined, 1],
    )
    const shared = ranked.steps.find((s) => s.message === 'South Field · Priority 1')
    assert.deepEqual(
      [shared.program, shared.planName, shared.line],
      ['Priorities', 'Priorities', 1],
    )

    const explicit = order(['fields.get(1).' + call, 'fields.east.' + call, 'print("done")'])
    assert.deepEqual(explicit.order, ['East plan', 'done', 'North plan', 'South legacy'])

    // A farm plan that fails leaves no trace, and every field still gets its morning.
    const failed = order([
      'fields.east.priority = 1',
      'fields.east.' + call,
      'farm.accept("nobody")',
    ])
    assert.deepEqual(failed.order, ['North plan', 'East plan', 'South legacy'])
    assert.match(errors(failed.steps)[0], /^Line 3 · /)
    assert.equal(failed.steps.find((s) => s.error).program, 'Priorities')
    assert.equal(failed.end.fields[1].priority, undefined)
  })

  test(`${language}: a manual farm plan runs only the plans it asks for`, () => {
    const call = language === 'python' ? 'run_plan()' : 'runPlan()'
    const programs = [
      fieldPlan('North plan', other(language), 'print("north")', [0]),
      fieldPlan('East plan', other(language), '\nfarm.accept("nobody")', [1]),
      farmPlan('Scheduled', language, 'print("scheduled")'),
    ]
    const only = farmPlan('Mine', language, `fields.north.${call}\nfields.south.${call}`, false)
    const steps = run(farm(3), only, programs)
    assert.deepEqual(
      steps.map((s) => s.message),
      ['north', 'South Field · No plan assigned'],
    )
    assert.ok(steps.every((s) => s.state.day === 1 && !s.error))
    const broken = farmPlan('Mine', language, `fields.north.${call}\nfields.east.${call}`, false)
    assert.throws(() => run(farm(3), broken, programs), /^Error: Line 2 · .*East plan · Line 2 · /)
  })
}

test('automatic harvesters stand aside only where a field plan is in charge', () => {
  let state = ripe(ripe(farm(2), 0, [0]), 1, [0])
  state = { ...state, ownedHarvesters: ['grain', 'carrot'] }
  state = ripe(state, 1, [1], 'carrot')
  state = assignHarvester(assignHarvester(state, 'grain', 0), 'carrot', 1)
  const steps = morning(state, [
    fieldPlan('North plan', 'python', 'print("mine")', [0]),
    { name: 'East legacy', code: 'print("old")', fields: [1] },
  ])
  assert.deepEqual(names(steps), ['Carrot top-lifter', 'North plan', 'East legacy'])
  assert.equal(steps.at(-1).state.fields[0].rows[0].state, 'ripe')
  assert.equal(steps.at(-1).state.stock.carrot, 1)
})

test('an idle machine explains itself without stopping a plan that did work', () => {
  const state = ripe(farm(), 0, [0])
  state.fleet = { grain: { ...machineLog(undefined, 'grain'), minutes: SHIFT_MINUTES } }
  const programs = [script('Harvest', 'python', harvest), script('Cultivate', 'python', cultivate)]
  const calls = [job('harvester', 'grain', 'Harvest'), job('tractor', '', 'Cultivate')]
  const both = run(state, fieldPlan('Plan', 'python', calls.join('\n')), programs)
  const wait = both.find((s) => s.kind === 'notice')
  assert.match(wait.message, /No passes · Grain combine is out of shift time/)
  assert.equal(wait.machineId, 'harvester-grain')
  assert.deepEqual(errors(both), [])
  // Nothing else happened, so the plan itself needs attention.
  const idle = run(state, fieldPlan('Plan', 'python', calls[0]), programs)
  assert.equal(errors(idle).length, 1)
  assert.equal(idle.at(-1).program, 'Plan')
})

test('a manual run brings each tractor it drives home once and parks it at the end', () => {
  let state = buyMachine(farm(2), 'a84', 0)
  const out = { last: 2, position: 3, minutes: 50 }
  Object.assign(state.fields[0], out)
  Object.assign(state.fields[1], out)
  Object.assign(state.extraTractors[0], out)
  const stay = cultivate.python.replace('\ntractor.park()', '')
  const programs = [script('Stay', 'python', stay), script('Look', 'python', 'print(machine.fuel)')]
  const code = [job('tractor', spareId, 'Stay'), job('tractor', '', 'Look')].join('\n')
  const steps = run(state, fieldPlan('Plan', 'python', code), programs, { fromGarage: true })
  const trips = steps.filter((s) => s.kind === 'park')
  assert.deepEqual(
    trips.map((s) => [s.machineId, s.jobId, s.program, s.message]),
    [
      [spareId, 1, 'Stay', 'Returned to the garage for a new run'],
      [spareId, 1, 'Stay', 'Returned to the garage'],
    ],
  )
  const end = steps.at(-1).state
  assert.ok(machineById(end, spareId).parked)
  // The second job only read its fuel gauge, and no script touched East.
  assert.deepEqual(
    end.fields.map((f) => [f.last, f.minutes]),
    [
      [2, 50],
      [2, 50],
    ],
  )
})

test('empty job loops and long scripts stop at the command limit', () => {
  const programs = [script('Nothing', 'python', 'pass')]
  const loop = 'while True:\n    ' + job('tractor', '', 'Nothing')
  assert.throws(() => run(farm(), fieldPlan('Plan', 'python', loop), programs), /300 commands/)
  const talk = script('Talk', 'python', 'for i in range(301):\n    print(i)')
  assert.throws(() => run(farm(), talk, [], { machineId: 'tractor-1' }), /300 commands/)
  // A machine has its own budget, separate from the plan that directs it.
  const half = script('Half', 'python', 'for i in range(200):\n    print(i)')
  const code = [
    'for i in range(200):\n    print(i)',
    job('tractor', '', 'Half'),
    job('harvester', 'grain', 'Half'),
  ]
  assert.equal(run(farm(), fieldPlan('Plan', 'python', code.join('\n')), [half]).length, 600)
})

test('the compact cap measures each saved script on its own', () => {
  const state = { ...farm(), season: 2, rules: ['compact'] }
  const long = Array.from({ length: 200 }, (_, i) => `a${i} = ${i}`).join('\n')
  const programs = [script('Long', 'python', long), script('Short', 'python', 'pass')]
  const call = (name) => fieldPlan('Plan', 'python', job('tractor', '', name))
  assert.deepEqual(run(state, call('Short'), programs), [])
  assert.throws(
    () => run(state, call('Long'), programs),
    /^Error: Line 1 · .*Long · Compact code limit/,
  )
})

test('manual machine runs use the draft on the chosen unit', () => {
  const state = buyMachine(farm(2), 'a84', 1)
  const program = {
    ...script('Cultivate', 'python', 'print("saved")', [spareId]),
    draft: cultivate.python,
  }
  const steps = plan(state, cultivate.python, manual(program, { machineId: spareId }))
  assert.ok(
    steps.every((s) => s.field === 1 && s.machineId === spareId && s.program === 'Cultivate'),
  )
  assert.equal(steps.at(-1).state.fields[1].rows[0].state, 'tilled')
  assert.equal(steps.at(-1).state.fields[1].distance, 0)
  const start = (options) => () => plan(state, 'pass', manual(program, options))
  assert.throws(start({}), /Choose a machine/)
  assert.throws(start({ machineId: 'tractor-99' }), /in your fleet/)
  assert.throws(start({ machineId: spareId, fieldId: 0 }), /Transfer it first/)
  assert.throws(start({ machineId: 'tractor-2' }), /Link “Cultivate” to A84–02 in Machines/)
  assert.throws(
    () => run(state, { ...program, machines: [] }, [], { machineId: spareId }),
    /Link “Cultivate”/,
  )
})

test('a manual plan can stop inside a machine job between a move and its matching work', () => {
  const program = fieldPlan(
    'Plan',
    'python',
    'n = 1\n' + job('tractor', '', 'Cultivate') + '\nprint(n)',
  )
  const options = manual(program, { programs: [script('Cultivate', 'typescript', cultivate)] })
  const trace = { frames: [] }
  const steps = plan(farm(), program.code, options)
  assert.deepEqual(compilePlan(runners, program.code, farm(), options, trace), steps)
  assert.deepEqual(
    trace.frames.filter((f) => !f.script).map((f) => [f.line, f.actions]),
    [
      [1, 0],
      [2, 0],
      [3, steps.length - 1],
    ],
  )
  const firstWork = trace.frames.find((f) => f.script === 'Cultivate' && f.line === 6)
  assert.equal(firstWork.fieldId, 0)
  assert.equal(steps[firstWork.actions - 1].kind, 'move')
  assert.equal(steps[firstWork.actions].kind, 'work')
  assert.equal(Object.fromEntries(firstWork.variables).row, 'Row(0)')
})

for (const language of languages) {
  test(language + ' farm plan traces a remote field, machine and helper', () => {
    const py = language === 'python'
    const start = farm(2)
    const program = farmPlan(
      'Manager',
      language,
      py ? 'fields.east.run_plan()\nprint("done")' : 'fields.east.runPlan();\nprint("done");',
    )
    const east = fieldPlan(
      'East',
      other(language),
      (py ? 'const count = 7;' : 'count = 7') + '\n' + job('tractor', '', 'Prepare'),
      [1],
    )
    const helper = {
      name: 'Pieces',
      language,
      fields: [],
      helper: true,
      code: py
        ? 'def probe(n):\n    print(n)\n    tractor.drive_to_field()'
        : 'function probe(n: number) {\n print(n);\n tractor.driveToField(); }',
    }
    const prepare = {
      ...script(
        'Prepare',
        language,
        py
          ? 'use("Pieces")\nvalue = 42\nprobe(value)'
          : 'use("Pieces");\nconst value = 42;\nprobe(value);',
        ['tractor-2'],
      ),
      draft: 'print("draft")',
    }
    const reached = []
    const options = manual(program, {
      programs: [east, helper, prepare, script('Idle', language, 'print(1)')],
      onBundle(bundle, file) {
        reached.push([file, bundle.uses('Pieces')])
      },
    })
    const steps = plan(start, program.code, options)
    assert.deepEqual(reached, [
      [undefined, false],
      ['East', false],
      ['Prepare', true],
    ])
    const trace = { frames: [] }
    assert.deepEqual(compilePlan(runners, program.code, start, options, trace), steps)
    const stop = (file, line) => trace.frames.find((f) => f.script === file && f.line === line)
    assert.equal(Object.fromEntries(stop('East', 2).variables).count, '7')
    assert.equal(Object.fromEntries(stop('Prepare', 3).variables).value, '42')
    const nested = stop('Pieces', 3)
    assert.equal(nested.fieldId, 1)
    assert.equal(nested.fn, 'probe')
    assert.equal(nested.actions, 1)
    assert.equal(Object.fromEntries(nested.variables).n, '42')
    assert.equal(trace.frames.at(-1).script, undefined)
    assert.equal(trace.frames.at(-1).actions, 2)

    helper.code = helper.code.replace(/tractor\.drive(?:_to_field|ToField)\(\)/, 'print(missing)')
    const failure = { frames: [] }
    assert.throws(
      () => plan(start, program.code, options),
      (error) => {
        failure.failure = error.message
        return /Prepare · Pieces · Line 3/.test(error.message)
      },
    )
    assert.throws(
      () => compilePlan(runners, program.code, start, options, failure),
      (error) => error.message === failure.failure,
    )
    assert.deepEqual(failure.frames, [nested])
  })
}

test('debug playback skips rolled-back actions and automatic morning programs', () => {
  const start = farm()
  const program = fieldPlan(
    'Plan',
    'python',
    'try:\n    machines.tractor().run("Bad")\nexcept ValueError:\n    print("recovered")',
    [0],
  )
  const bad = script('Bad', 'typescript', 'print(123);\nprint(456);\nprint(missing);')
  const programs = [program, bad]
  const trace = { frames: [] }
  const steps = compilePlan(runners, program.code, start, manual(program, { programs }), trace)
  assert.deepEqual(
    steps.map((s) => s.value),
    ['recovered'],
  )
  assert.ok(trace.frames.every((f) => !f.script && !f.actions))
  assert.equal(trace.frames.at(-1).line, 4)
  const morning = { frames: [] }
  const files = []
  compilePlan(
    runners,
    'farm.wait()\nprint("awake")',
    start,
    { programs, onBundle: (_, file) => files.push(file) },
    morning,
  )
  assert.deepEqual(
    morning.frames.map((f) => [f.script, f.line, f.actions]),
    [
      [undefined, 1, 0],
      [undefined, 2, 2],
    ],
  )
  plan(start, 'farm.wait()', { programs, onBundle: (_, file) => files.push(file) })
  assert.deepEqual(files, [undefined])
})

test('a late breakpoint retains its trace budget after an unrelated long job', () => {
  const program = fieldPlan(
    'Plan',
    'python',
    'machines.tractor().run("Scan")\nmachines.tractor().run("Late")\nprint("done")',
  )
  const options = manual(program, {
    programs: [
      script('Scan', 'python', 'for i in range(2200):\n    count = i'),
      script('Late', 'typescript', 'const found = 3;\nprint(found);'),
    ],
    debugHelpers: ['Late'],
  })
  const trace = { frames: [] }
  const steps = compilePlan(runners, program.code, farm(), options, trace)
  assert.deepEqual(steps, plan(farm(), program.code, options))
  assert.ok(!trace.truncated)
  assert.deepEqual(
    trace.frames.map((f) => [f.script, f.line, f.actions]),
    [
      ['Late', 1, 0],
      ['Late', 2, 0],
      [undefined, 3, 1],
    ],
  )
})

test('only the interpreters a run can reach are loaded', () => {
  const programs = [
    script('Cultivate', 'typescript', cultivate),
    farmPlan('Priorities', 'typescript', 'print(1)'),
  ]
  const needs = (options) => [...runLanguages(options)].sort()
  const scheduled = fieldPlan('North plan', 'python', 'pass', [0])
  assert.deepEqual(needs({}), ['python'])
  assert.deepEqual(needs({ programs: [programs[0], scheduled] }), languages)
  assert.deepEqual(needs({ programs: [programs[0]] }), languages)
  assert.deepEqual(needs({ programs: [{ ...programs[0], machines: [] }] }), ['python'])
  assert.deepEqual(needs({ programs: [programs[1]] }), languages)
  assert.deepEqual(needs({ programs: [{ ...programs[1], enabled: false }] }), ['python'])
  assert.deepEqual(needs({ programs, program: programs[0], language: 'typescript' }), [
    'typescript',
  ])
  assert.deepEqual(needs({ programs: [programs[0]], program: scheduled }), languages)
  assert.deepEqual(needs({ programs: [{ fields: [0], language: 'typescript' }] }), languages)
})

test('a renamed combine still answers to its model, and developer limits reach every unit', () => {
  const named = renameMachine(buyMachine(farm(), 'a84', 0), 'harvester-grain', 'Goldie')
  const state = withRunLimits(ripe(named, 0, [0]), { fuel: true, shift: true })
  const calls = [
    job('harvester', 'grain combine', 'Harvest'),
    job('tractor', spareId, 'Cultivate'),
    job('tractor', '', 'Cultivate'),
  ]
  const programs = [script('Harvest', 'python', harvest), script('Cultivate', 'python', cultivate)]
  const steps = run(state, fieldPlan('Plan', 'python', calls.join('\n')), programs)
  assert.equal(steps[0].machineName, 'Goldie')
  const fleet = machines(steps.at(-1).state)
  assert.deepEqual(
    fleet.map((m) => [m.minutes, m.fuel, m.metres]),
    fleet.map((m) => [0, m.tank, 40]),
  )
})

test('an unscoped script plans exactly as it did before machines', () => {
  const state = ripe(farm(), 0, [0])
  const code = 'farm.harvest(Crop.Wheat)\n' + cultivate.python
  const steps = plan(state, code, { fromGarage: true })
  for (const step of steps)
    for (const key of ['program', 'machineId', 'jobId', 'planName', 'planLine'])
      assert.ok(!(key in step), key)
  assert.deepEqual(
    plan(state, code, { fromGarage: true, program: { name: 'Free', code, fields: [] } }),
    steps,
  )
  assert.equal(machines(steps.at(-1).state).length, 2)
})

for (const language of languages) {
  test(language + ' discovers every owned vehicle and calls the exact unit from the list', () => {
    const state = renameMachine(buyMachine(buyMachine(farm(2), 'a84', 0), 'grain', 0), spareId, 'Blue')
    const programs = [
      script('Check', language, 'print(machine.id)', [spareId]),
      script('Other', language, 'print(machine.id)', ['tractor-2']),
      script('Shared', language, 'print(machine.id)', ['tractor-1', spareId]),
      script('Loose', language, 'print(1)', []),
    ]
    const code = language === 'python' ? `
print(len(machines.all), len(machines.tractors), len(machines.harvesters))
for unit in machines.all:
    print(unit.id, unit.kind, unit.model, unit.field)
    if unit.name == "Blue":
        print(",".join(unit.scripts))
        unit.run("Check")
print(machines.tractor("Blue").id)
print(machines.harvester("grain").name)` : `
print(machines.all.length, machines.tractors.length, machines.harvesters.length)
for (const unit of machines.all) {
  print(unit.id, unit.kind, unit.model, unit.field)
  if (unit.name === "Blue") {
    print(unit.scripts.join(","))
    unit.run("Check")
  }
}
print(machines.tractor("Blue").id)
print(machines.harvester("grain").name)`
    const steps = plan(state, code, { language, programs })
    const messages = steps.map((step) => step.message)
    assert.equal(messages[0], '5 3 2')
    assert.ok(messages.includes('tractor-2 tractor a84 East Field'))
    assert.ok(messages.includes('Check,Shared'))
    assert.ok(messages.includes('harvester-grain-2 harvester grain ' + (language === 'python' ? 'None' : 'null')))
    assert.equal(steps.find((s) => s.program === 'Check').machineId, spareId)
    assert.deepEqual(messages.slice(-2), [spareId, 'Grain combine'])
  })
}

for (const language of languages) {
  test(language + ' resolves several explicit IDs and still enforces vehicle links', () => {
    const programs = [
      { ...script('Renamed', language, 'print(1)', ['tractor-1']), scriptId: '#K7NP2X' },
      { ...script('Second', language, 'print(2)', ['tractor-1']), scriptId: '#C4M6RH' },
    ]
    const first = job('tractor', 'tractor-1', '#K7NP2X')
    const second = job('tractor', 'tractor-1', '#C4M6RH')
    const source = language === 'python'
      ? 'if field.has_soil:\n    ' + first + '\n    ' + second
      : 'if (field.hasSoil) {\n  ' + first + ';\n  ' + second + ';\n}'
    assert.deepEqual(names(plan(farm(), source, { programs, language })), ['Renamed', 'Second'])
    const lookup = language === 'python' ? 'script_ids' : 'scriptIds'
    const dynamic = 'machines.tractor().run(machines.tractor().' + lookup + '["Renamed"])'
    assert.deepEqual(names(plan(farm(), dynamic, { programs, language })), ['Renamed'])
    assert.throws(() => plan(farm(), first, { programs: [], language }), /No machine script with ID/)
    assert.throws(() => plan(farm(), job('harvester', 'grain', '#C4M6RH'), { programs, language }), /Link “Second”/)
  })
}

test('machine entry starts a fresh call stack after top-level setup', () => {
  const code = 'seen = job.crop\ndef run(crop):\n    print(seen, crop)'
  const program = script('Setup', 'python', code, ['tractor-1'])
  const trace = { frames: [] }
  compilePlan(runners, code, farm(), manual(program, { machineId: 'tractor-1' }), trace)
  const entry = trace.frames.at(-1)
  assert.equal(entry.fn, 'run')
  assert.deepEqual(entry.callers ?? [], [])
})
