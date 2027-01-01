import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'

import { beginEvents, eventTonight } from '../src/game/events.ts'
import { initial, plan, SHIFT_MINUTES } from '../src/game/farm.ts'
import { timeline } from '../src/game/playback.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { samplesFor } from '../src/game/scripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

// Two sections into row 1, with the cultivator still down.
function midRow(farm = initial()) {
  for (const [kind, value] of [
    ['drive', ''],
    ['move', 'right'],
    ['work', '0'],
    ['move', 'right'],
    ['work', '0'],
  ])
    farm = plan(farm, kind, value, 1).state
  return farm
}
const kinds = (steps) => steps.map((s) => s.kind)

for (const language of ['python', 'typescript']) {
  const py = language === 'python'
  const run = (code, farm, options = {}) =>
    compilePlan(runners, code, farm, { language, fromGarage: true, ...options })
  const minutesLeft = py ? 'farm.minutes_left' : 'farm.minutesLeft'
  const drive = py ? 'tractor.drive_to_field()' : 'tractor.driveToField()'

  test(language + ' runs start in the garage and change nothing but place and time', () => {
    const farm = midRow()
    const [step] = run('print(tractor.position)', farm)
    assert.equal(step.kind, 'park')
    const before = farm.fields[0]
    const after = step.state.fields[0]
    assert.equal(after.last, -1)
    assert.equal(after.position, 0)
    assert.equal(after.minutes, before.minutes + 8)
    assert.equal(after.fuel, before.fuel)
    assert.equal(after.tool, before.tool)
    assert.deepEqual(after.rows, before.rows)
    assert.equal(step.state.balance, farm.balance)
    assert.equal(step.state.day, farm.day)
  })

  test(
    language + ' repeated scripts take the same path and the starter finishes a partial row',
    () => {
      const code = [drive, 'tractor.move("right")', 'tractor.work()'].join('\n')
      let farm = initial()
      for (let n = 0; n < 7; n++) {
        const steps = run(code, farm)
        assert.deepEqual(kinds(steps), ['drive', 'move', 'work', 'park'])
        farm = timeline(farm, steps).at(-1).step.state
        assert.equal(farm.fields[0].last, -1)
        assert.deepEqual(farm.fields[0].rows[0].progress.sections, [0])
      }
      const done = run(samplesFor(language)['First row'], midRow()).at(-1).state
      assert.equal(done.fields[0].rows[0].state, 'tilled')
    },
  )

  test(language + ' the starter can run again on a cultivated row and always ends parked', () => {
    const code = samplesFor(language)['First row']
    const once = run(code, initial()).at(-1).state
    const steps = run(code, once)
    assert.equal(steps.at(-1).kind, 'park')
    assert.equal(steps.filter((s) => s.kind === 'work').length, 5)
    assert.match(steps.findLast((s) => s.kind === 'work').message, /Section 5 cultivated again/)
    const clips = timeline(once, steps)
    const twice = clips.at(-1).step.state
    assert.equal(twice.fields[0].last, -1)
    assert.deepEqual(twice.fields[0].rows, once.fields[0].rows)
    assert.equal(twice.balance, once.balance)
    assert.equal(twice.fields[0].minutes, 2 * (8 + 36 + 8))
    assert.ok(twice.fields[0].fuel < once.fields[0].fuel)

    // Scans still skip the row, and a tractor left out by a stopped run recovers.
    const scan = py ? 'print(tractor.can_work())' : 'print(tractor.canWork())'
    const check = run(drive + '\n' + scan, once).find((s) => s.kind === 'print')
    assert.match(check.message, /^false$/i)
    // Paid seed is never cultivated away.
    const sown = structuredClone(once)
    sown.fields[0].rows[0].progress = { sections: [0], seed: 'wheat' }
    assert.throws(() => run(code, sown), /Row 1 is tilled/)
    const late = { ...once, fields: [{ ...once.fields[0], minutes: SHIFT_MINUTES - 20 }] }
    assert.ok(run(drive + '\n' + scan, late).every((s) => !s.error))
    const stopped = { ...once, fields: [{ ...once.fields[0], last: 0, position: 5 }] }
    assert.equal(run(code, stopped).at(-1).state.fields[0].last, -1)
  })

  test(language + ' a wide pass can cover a cultivated row beside a bare one', () => {
    const farm = run(samplesFor(language)['First row'], initial()).at(-1).state
    farm.fields[0].wide = true
    const pair = py
      ? drive + '\nfor d in tractor.route:\n    tractor.move(d)\n    tractor.work_pair()'
      : drive + '\nfor (const d of tractor.route) { tractor.move(d); tractor.workPair() }'
    const rows = run(pair, farm).at(-1).state.fields[0].rows
    assert.deepEqual(
      rows.map((r) => r.state),
      ['tilled', 'tilled', 'soil', 'soil', 'soil', 'soil'],
    )
    assert.ok(rows.every((r) => !r.progress))
  })

  test(language + ' scripts that leave the tractor alone leave it in the field', () => {
    const farm = midRow()
    assert.deepEqual(kinds(run('print(farm.balance)\nfarm.wait(1)', farm)), ['print', 'wait'])
    // A plain wait must not rescue a tractor from a gale.
    const served = ['bakery', 'stand', 'grocer']
    const begun = beginEvents({ ...initial('CLOVER', 2), served, contract: null })
    const windy = Array.from({ length: 200 }, (_, n) => ({ ...begun, day: n + 1 })).find((f) =>
      eventTonight(f, 'gale'),
    )
    assert.ok(windy)
    const [night] = run('farm.wait(1)', midRow(windy))
    assert.equal(night.state.fields[0].minutes, 180)
    // Using it the next morning still brings it home first, after the repair.
    const morning = run('farm.wait(1)\nprint(tractor.position)', midRow(windy))
    assert.deepEqual(kinds(morning), ['wait', 'park', 'print'])
    assert.equal(morning[1].state.fields[0].minutes, 188)
  })

  test(language + ' location and time checks already include the trip', () => {
    const farm = midRow()
    const left = SHIFT_MINUTES - farm.fields[0].minutes - 8
    for (const code of [`print(${minutesLeft})`, `tractor.park()\nprint(${minutesLeft})`]) {
      const steps = run(code, farm)
      assert.deepEqual(kinds(steps), ['park', 'print'])
      assert.equal(steps[1].message, String(left))
    }
  })

  test(language + ' a late return uses up the shift instead of blocking the run', () => {
    const farm = midRow()
    farm.fields[0].minutes = SHIFT_MINUTES - 3
    const steps = run(`print(${minutesLeft})`, farm)
    assert.equal(steps[1].message, '0')
    assert.equal(steps[1].state.fields[0].last, -1)
    assert.throws(() => run(drive, farm), /Shift ends/)
  })

  test(
    language + ' only the selected tractor returns, and morning routines resume in place',
    () => {
      const farm = midRow()
      const code = py ? 'print(tractor.in_garage)' : 'print(tractor.inGarage)'
      const programs = [{ name: 'Morning', fields: [0], language, code }]
      const steps = run('farm.wait(1)', farm, { programs })
      assert.deepEqual(kinds(steps), ['wait', 'print'])
      assert.match(steps[1].message, /^false$/i)

      // A routine that drives last leaves the tractor out, even after a manual pass.
      const routine = [{ ...programs[0], code: drive + '\ntractor.move("right")' }]
      const manual = drive + '\ntractor.move("right")\ntractor.park()\nfarm.wait(1)'
      const left = run(manual, farm, { programs: routine })
      assert.equal(left.at(-1).kind, 'move')
      assert.equal(left.at(-1).state.fields[0].last, 0)

      const two = { ...farm, fields: [farm.fields[0], { ...farm.fields[0], id: 1 }] }
      const after = run('tractor.park()', two, { fieldId: 1 }).at(-1).state
      assert.equal(after.fields[1].last, -1)
      assert.equal(after.fields[0].last, 0)
    },
  )

  test(language + ' the debugger replays the same trip', () => {
    const farm = midRow()
    const code = 'print(1)\n' + drive + '\ntractor.move("right")'
    const trace = { frames: [] }
    const replay = run(code, farm, {})
    const traced = compilePlan(runners, code, farm, { language, fromGarage: true }, trace)
    assert.deepEqual(kinds(traced), kinds(replay))
    assert.deepEqual(
      trace.frames.map((f) => f.actions),
      [0, 1, 3],
    )
  })
}

test('practice, challenges and schedules keep the tractor where the farm puts it', () => {
  const steps = compilePlan(runners, 'print(tractor.position)', midRow())
  assert.deepEqual(kinds(steps), ['print'])
  assert.equal(steps[0].message, 'R1 C2')
})
