import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { guidance } from '../src/game/dayLesson.ts'
import { initial, newField, newGame, plan, SHIFT_MINUTES, tomorrow } from '../src/game/farm.ts'
import { careTools, sown } from '../src/game/growing.ts'
import { localLesson } from '../src/game/lesson.ts'
import { buyMachine, machines } from '../src/game/machines.ts'
import { accept, canDeliver, deliver } from '../src/game/market.ts'
import {
  ownCodeDraft,
  ownCodeLesson,
  ownCodeTask,
  readReadyMade,
  saveReadyMade,
  writesOwnCode,
} from '../src/game/ownCode.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { farmSamples, mission } from '../src/game/scripts.ts'
import { freshScripts, starterDoes } from '../src/game/starterScripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { settleYards, toolSpots } from '../src/game/yard.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const end = (steps, farm) => steps.at(-1)?.state ?? farm
const commands = (task) => [...task.hint.matchAll(/`([^`]+)`/g)].map(([, c]) => c)

function later(id = 'grain', farm = newGame()) {
  return accept(
    {
      ...farm,
      balance: 5000,
      contract: null,
      served: ['bakery', 'stand'],
      deliveries: 2,
      ownedHarvesters: ['grain', 'carrot', 'corn'],
    },
    id,
  )
}
const change = (farm, edit) => {
  edit(farm.fields[0], farm)
  return settleYards(farm)
}
const till = (field) => field.rows.forEach((row) => (row.state = 'tilled'))
const grow = (field, crop, extra) =>
  (field.rows = field.rows.map((row) => ({ ...sown(row, crop, 1, false), ...extra })))
const started = (field, extra) => (field.rows[0].progress = { sections: [0], ...extra })
const hold = (farm, tool) => {
  if (!farm.parking) return plan(farm, 'attach', tool, 0).state
  const there = plan(farm, 'park', String(toolSpots(farm, 0)[tool]), 0).state
  return plan(there, 'attach', '', 0).state
}

test('players write their own code after two buyers and in later seasons', () => {
  const farm = newGame()
  assert.equal(writesOwnCode(farm), false)
  assert.equal(writesOwnCode({ ...farm, served: ['bakery'], deliveries: 3 }), false)
  assert.equal(writesOwnCode({ ...farm, served: ['bakery', 'stand'] }), true)
  assert.equal(writesOwnCode({ ...farm, season: 2 }), true)
})

test('the ready-made setting is remembered in the browser', (t) => {
  const stored = new Map()
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const stub = (value) =>
    Object.defineProperty(globalThis, 'localStorage', { value, configurable: true })
  t.after(() =>
    before
      ? Object.defineProperty(globalThis, 'localStorage', before)
      : delete globalThis.localStorage,
  )
  stub({ getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) })
  assert.equal(readReadyMade(), false)
  saveReadyMade(true)
  assert.equal(readReadyMade(), true)
  saveReadyMade(false)
  assert.equal(readReadyMade(), false)
  stub(undefined)
  assert.equal(readReadyMade(), false)
  saveReadyMade(true)
})

const cases = [
  ['cultivate', 'cultivator', () => later()],
  [
    'finishCultivating',
    'cultivator',
    () =>
      change(later(), (f) => {
        f.drill = true
        started(f)
      }),
  ],
  ['plant', 'seeder', () => change(later(), till)],
  ['plant', 'seeder', () => change(later('bistro'), till)],
  ['plant', 'seeder', () => change(later('bistro'), (f) => (f.drill = f.wide = true))],
  [
    'resumePlanting',
    'seeder',
    () => change(later('grocer'), (f) => (till(f), started(f, { seed: 'carrot' }))),
  ],
  [
    'plantForCash',
    'seeder',
    () => change(later('grocer'), (f, farm) => (till(f), (farm.balance = 30))),
  ],
  ['water', 'sprayer', () => change(later(), (f) => grow(f, 'corn', { moisture: 0 }))],
  ['harvest', null, () => change(later(), (f) => grow(f, 'wheat', { state: 'ripe' }))],
  [
    'harvest',
    null,
    () =>
      change(later(), (f) => {
        grow(f, 'wheat', { state: 'ripe' })
        f.rows[1].crop = 'carrot'
      }),
  ],
  ...Object.entries(careTools).map(([care, tool]) => [
    care,
    tool,
    () =>
      change(later(), (f) => {
        grow(f, 'grape', { weeds: true })
        started(f, { care })
      }),
  ]),
]

for (const language of ['python', 'typescript']) {
  const py = language === 'python'
  const run = (code, farm, options = {}) =>
    compilePlan(runners, code, farm, { language, fromGarage: true, ...options })
  const taskFor = (farm, open) => ownCodeTask(farm, 0, language, guidance(farm, 0, language), open)

  // Do what a player following the hint would do on the first row.
  function follow(task) {
    const [first, second] = commands(task)
    const act = second ?? first
    const lines = []
    if (task.hint.startsWith('Detach')) lines.push('tractor.detach()')
    if (act.startsWith('farm.harvest')) {
      if (second) lines.push(`print(${first})`)
      return [...lines, act].join('\n')
    }
    if (first.includes('parking.get')) lines.push(first, 'tractor.attach()')
    else if (first.startsWith('tractor.attach')) lines.push(first)
    lines.push(py ? 'tractor.drive_to_field()' : 'tractor.driveToField()')
    lines.push((py ? '' : 'const ') + 'row = field.rows[0]', 'tractor.move(row)')
    if (!/^(tractor\.move|tractor\.attach)/.test(first)) lines.push(`print(${first})`)
    lines.push(
      py
        ? `for d in tractor.route:\n    tractor.move(d)\n    ${act}`
        : `for (const d of tractor.route) { tractor.move(d); ${act}; }`,
    )
    return lines.join('\n')
  }

  test(`${language} keeps guided scripts for two buyers, then asks for field work only`, () => {
    let farm = newGame()
    const seen = new Set()
    for (const id of ['bakery', 'stand', 'bistro']) {
      if (id === 'bistro') farm = { ...farm, ownedHarvesters: ['grain', 'carrot'] }
      if (!farm.contract) farm = accept(farm, id)
      for (let i = 0; i < 20 && !canDeliver(farm); i++) {
        const goal = guidance(farm, 0, language)
        const task = writesOwnCode(farm) ? taskFor(farm) : undefined
        if (id !== 'bistro') assert.equal(writesOwnCode(farm), false)
        else if (goal.code === farmSamples(farm, language).Grow) assert.equal(task, undefined)
        else seen.add(task.work)
        farm = goal.lesson === 'nextDay' ? tomorrow(farm) : end(run(goal.code, farm), farm)
      }
      assert.equal(guidance(farm, 0, language).action, 'deliver')
      assert.equal(taskFor(farm), undefined)
      farm = deliver(farm)
      assert.equal(guidance(farm, 0, language).action, 'contracts')
      assert.equal(taskFor(farm), undefined)
    }
    assert.deepEqual([...seen], ['cultivate', 'plant', 'harvest'])
    const shop = change(later('grocer'), (f, at) => {
      till(f)
      at.ownedHarvesters = ['grain']
    })
    assert.equal(guidance(shop, 0, language).action, 'shop')
    assert.equal(taskFor(shop), undefined)
    const two = change(later(), (_, farm) => {
      farm.fields.push(newField(1))
      grow(farm.fields[1], 'wheat', { state: 'ripe' })
    })
    assert.equal(guidance(two, 0, language).target, 1)
    assert.equal(taskFor(two), undefined)
    const lesson = change({ ...newGame(), served: ['bakery'] }, (f) => grow(f, 'wheat'))
    assert.equal(guidance(lesson, 0, language).lesson, 'wait')
    assert.equal(taskFor(lesson), undefined)
  })

  test(`${language} hints for every kind of field work run on a farm with a parking yard`, () => {
    for (const [work, tool, build] of cases) {
      const other = tool === 'sprayer' ? 'seeder' : 'sprayer'
      for (const farm of tool ? [build(), hold(build(), tool), hold(build(), other)] : [build()]) {
        const task = taskFor(farm)
        assert.equal(task?.work, work, guidance(farm, 0, language).title)
        assert.ok(task.goal && !/undefined|NaN/.test(task.goal + task.hint))
        const named = commands(task)
        assert.ok(named.length >= 1 && named.length <= 2, task.hint)
        assert.doesNotMatch(
          task.hint,
          /tractor\.attach\([^)]|Attachment\.Harvester|tractor\.harvest/,
        )
        if (!py) assert.doesNotMatch(named.join(), /_/)
        const steps = run(follow(task), farm)
        assert.ok(
          steps.some((s) => s.kind === 'work'),
          task.hint,
        )
        assert.ok(
          steps.every((s) => !s.error),
          task.hint,
        )
      }
    }
  })

  test(`${language} hints follow moved tools and name the planned crops`, () => {
    const farm = later('bistro')
    const moved = end(
      run('tractor.park(3)\ntractor.attach()\ntractor.park(8)\ntractor.detach()', farm),
    )
    assert.match(taskFor(moved).hint, /parking\.get\(8\)/)
    assert.equal(
      taskFor(change(later('bistro'), till)).goal,
      'Sow 4 rows of carrots and 2 of wheat for Harvest bistro.',
    )
    assert.ok(
      !starterDoes(
        guidance(moved, 0, language),
        moved,
        0,
        freshScripts(farm, language).programs,
        language,
        freshScripts(farm, language).editor.code,
      ),
    )
    const legacy = later('grain', initial())
    legacy.fields[0].tool = 'seeder'
    assert.ok(run(follow(taskFor(legacy)), legacy).some((s) => s.kind === 'work'))
  })

  test(`${language} hints suit the open script or point to the global one`, () => {
    const farm = buyMachine({ ...later(), balance: 50000 }, 'a84', 0)
    const roster = machines(farm)
    const extra = roster.find((m) => m.kind === 'tractor' && !m.primary)
    const combine = roster.find((m) => m.kind === 'harvester')
    const task = taskFor(farm, { role: 'machine', machine: extra })
    assert.equal(task.elsewhere, false)
    const job = { name: 'Job', code: '', fields: [], role: 'machine', machines: [extra.id] }
    const steps = run(follow(task), farm, { program: job, programs: [job], machineId: extra.id })
    assert.ok(steps.some((s) => s.kind === 'work'))
    for (const open of [
      { role: 'field' },
      { role: 'farm' },
      { role: 'machine', machine: combine },
    ]) {
      const away = taskFor(farm, open)
      assert.ok(away.elsewhere)
      assert.match(away.hint, py ? /farm\.py/ : /farm\.ts/)
    }
    const ripe = change(later(), (f) => grow(f, 'wheat', { state: 'ripe' }))
    assert.ok(taskFor(ripe, { role: 'machine', machine: machines(ripe)[0] }).elsewhere)
  })

  test(`${language} drafts and local hints keep the solution back`, () => {
    const farm = later()
    const goal = mission(farm, 0, language)
    const task = taskFor(farm)
    assert.ok(
      ownCodeDraft(task, language)
        .trim()
        .split('\n')
        .every((l) => l.startsWith(py ? '# ' : '// ')),
    )
    assert.deepEqual(run(ownCodeDraft(task, language), farm), [])
    const lesson = ownCodeLesson(localLesson(farm, 0, language, 'x', 'Line 1 · Oops'), goal, task)
    assert.ok(lesson.solution)
    assert.equal(lesson.note, `Line 1 · Oops ${task.goal} ${task.hint}`)
    assert.equal(lesson.code, goal.code)
    const quiz = { ...localLesson(farm, 0, language, '', ''), quiz: {} }
    assert.equal(ownCodeLesson(quiz, goal, task), quiz)
  })

  for (const [kind, make] of [
    ['parking yard', newGame],
    ['garage', initial],
  ]) {
    test(`${language} starter stands in for the cultivation suggestion (${kind})`, () => {
      const farm = make()
      const { editor, programs } = freshScripts(farm, language)
      const [job] = programs
      const does = (at, code = editor.code, open, files = programs) =>
        starterDoes(guidance(at, 0, language), at, 0, files, language, code, open)
      const open = { file: job, machineId: 'tractor-1' }
      assert.ok(does(farm))
      assert.ok(does(farm, job.code, open))
      assert.ok(!does(farm, editor.code + '\n'))
      assert.ok(!does(farm, job.code + '\n', open))
      assert.ok(!does(farm, job.code, { ...open, machineId: 'tractor-9' }))
      assert.ok(!does(farm, editor.code, undefined, [{ ...job, code: 'print(1)' }]))

      const done = end(run(editor.code, farm, { programs }))
      assert.ok(!does(done))
      const half = change(make(), (f) => (f.rows[0].state = 'tilled'))
      assert.ok(does(half))

      // Offer the starter only while it finishes every row without an error.
      const used = done.fields[0].minutes
      for (const spare of [used + 20, used, used - 4, used - 8, used - 12, 60]) {
        const at = change(make(), (f) => (f.minutes = SHIFT_MINUTES - spare))
        if (!does(at)) continue
        const after = end(run(editor.code, at, { programs }))
        assert.ok(after.fields[0].rows.every((r) => r.state === 'tilled'))
      }
      assert.ok(does(change(make(), (f) => (f.minutes = SHIFT_MINUTES - used))))
      assert.ok(!does(change(make(), (f) => (f.minutes = SHIFT_MINUTES - 100))))
      assert.equal(does(hold(make(), 'seeder')), !farm.parking)
      assert.ok(!does(change(make(), (f) => (f.wide = true))))
    })
  }
}
