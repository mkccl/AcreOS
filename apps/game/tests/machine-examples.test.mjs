import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { initial, SHIFT_MINUTES } from '../src/game/farm.ts'
import { createFleetFile, wheatRotation } from '../src/game/fleetPrograms.ts'
import { sown } from '../src/game/growing.ts'
import { fleetExamples } from '../src/game/machineExamples.ts'
import { compilePlan } from '../src/game/planner.ts'
import { firstRowStarter, initialScripts, starterFits, starterJobScripts, tractorStarter } from '../src/game/starterScripts.ts'
import { renameMachine } from '../src/game/machines.ts'
import { parseFarm } from '../src/lib/saves.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

function play(farm, language, morning = false) {
  const { name, programs } = wheatRotation(farm, [], 0, language, true)
  const program = programs.find((p) => p.name === name)
  const manager = fleetExamples('farm', language)[0]
  const saved = createFleetFile(
    farm,
    programs,
    { role: 'farm', fieldId: 0 },
    language,
    manager.name,
    manager.code,
    true,
  )
  const steps = compilePlan(runners, morning ? 'farm.wait(1)' : program.code, farm, {
    language,
    program: morning ? undefined : program,
    programs: saved,
    fromGarage: !morning,
  })
  assert.deepEqual(
    steps.filter((s) => s.error).map((s) => s.message),
    [],
  )
  const played = timeline(farm, steps).at(-1)?.step.state ?? farm
  assert.deepEqual(played, steps.at(-1)?.state ?? farm)
  return played
}

for (const language of ['python', 'typescript']) {
  test(language + ' starter jobs seed, deliver the bakery order and keep replanting', () => {
    const first = play(initial(), language)
    assert.ok(first.fields[0].rows.every((r) => r.state === 'growing' && r.crop === 'wheat'))
    const second = play(first, language, true)
    assert.equal(second.deliveries, 1)
    assert.equal(second.stock.wheat, 0)
    assert.equal(second.fleet.grain.minutes, 46)
    const third = play(second, language, true)
    assert.equal(third.harvests, 12)
    assert.equal(third.stock.wheat, 6)
    assert.equal(third.fields[0].last, -1)
    assert.ok(third.fields[0].rows.every((r) => r.state === 'growing'))
  })

  test(language + ' handles mixed crops, partial drilling and tonight’s rain', () => {
    for (const [day, expected] of [
      [1, 100],
      [6, 0],
    ]) {
      const farm = initial()
      farm.day = day
      farm.contract = null
      farm.ownedHarvesters.push('carrot')
      const field = farm.fields[0]
      field.drill = true
      const rows = field.rows
      rows[0] = { ...sown(rows[0], 'wheat', 1, false), state: 'ripe' }
      rows[1] = { ...sown(rows[1], 'carrot', 1, false), state: 'ripe' }
      rows[2] = { ...sown(rows[2], 'carrot', day, false), moisture: 0 }
      rows[3].progress = { sections: [0, 1] }
      rows[4].progress = { sections: [0, 1], seed: 'carrot' }
      rows[5].state = 'tilled'
      const after = play(farm, language)
      const result = after.fields[0].rows
      assert.equal(after.balance, farm.balance - 3 * 25)
      assert.deepEqual(result[1], rows[1])
      assert.equal(result[2].moisture, expected)
      assert.equal(result[4].crop, 'carrot')
      assert.ok([0, 3, 5].every((i) => result[i].crop === 'wheat'))
      assert.ok(result.every((r) => !r.progress))
    }
  })

  test(language + ' leaves uncollected rows ripe and avoids a trip past the tractor shift', () => {
    const farm = initial()
    farm.contract = null
    farm.stock.wheat = 22
    const field = farm.fields[0]
    field.minutes = 706
    field.rows = field.rows.map((r) => ({ ...sown(r, 'wheat', 1, false), state: 'ripe' }))
    const after = play(farm, language)
    assert.equal(after.stock.wheat, 24)
    assert.equal(after.fields[0].minutes, field.minutes)
    assert.equal(after.fields[0].rows.filter((r) => r.state === 'ripe').length, 4)
  })
}

for (const language of Object.keys(runners)) {
  test(
    language + ' starting a rotation on a second field never calls a same-named player file',
    () => {
      const farm = initial()
      farm.fields.push({ ...initial().fields[0], id: 1, name: 'East Field' })
      const existing = [{ name: 'Plant', code: 'print("wrong")', fields: [0] }]
      const { programs, name } = wheatRotation(farm, existing, 1, language, true)
      assert.equal(name, 'East rotation')
      assert.deepEqual(existing[0], programs[0])
      const plan = programs.at(-1)
      assert.deepEqual(plan.fields, [1])
      const steps = compilePlan(runners, plan.code, farm, {
        programs,
        program: plan,
        fieldId: 1,
        language,
      })
      assert.ok(steps.every((s) => s.machineId === 'tractor-2'))
      assert.ok(steps.at(-1).state.fields[1].rows.every((row) => row.state === 'growing'))
      assert.deepEqual(steps.at(-1).state.fields[0], farm.fields[0])
    },
  )
}

for (const language of ['python', 'typescript']) {
  test(language + ' starts with a global caller and a separate runnable Whole field job', () => {
    const farm = renameMachine(initial(), 'tractor-1', 'Blue')
    const { editor, programs } = initialScripts(farm)
    const source = language === 'python' ? editor.code : editor.otherDrafts.typescript.code
    assert.match(source, /machines.all/)
    assert.match(programs[0].scriptId, /^#[A-Z2-9]{6}$/)
    assert.ok(source.includes('machines.tractor("tractor-1").run("' + programs[0].scriptId + '")'))
    assert.doesNotMatch(source, /tractor\.(?:route|move|work|drive|park)/)
    assert.equal(programs.length, 1)
    const [job] = programs
    assert.deepEqual(job.machines, ['tractor-1'])
    assert.equal(job.role, 'machine')
    assert.match(job.code, /tractor.route/)
    const steps = compilePlan(runners, source, farm, { programs, language, fromGarage: true })
    assert.match(steps[0].message, /Blue tractor-1 .*Whole field/)
    assert.ok(steps[0].message.includes(job.scriptId))
    assert.match(steps[1].message, /Grain combine harvester-grain/)
    assert.ok(steps.slice(2).every((s) => s.machineId === 'tractor-1' && s.program === 'Whole field'))
    const after = timeline(farm, steps).at(-1).step.state
    assert.ok(after.fields[0].rows.every((r) => r.state === 'tilled'))
    assert.equal(after.fields[0].last, -1)
    const direct = starterJobScripts(farm, 0, language, []).programs[0]
    const manual = compilePlan(runners, direct.code, farm, {
      language,
      program: direct,
      machineId: 'tractor-1',
    })
    assert.deepEqual(manual.at(-1).state, after)
    const progress = { farm, ...editor, programs, speed: 5, follow: true }
    const restored = parseFarm(
      JSON.stringify({ name: 'Test', createdAt: 1, lastPlayedAt: 1, progress }),
    ).progress
    assert.deepEqual(initialScripts(farm, restored), { editor, programs })
  })

  test(language + ' starter is offered only while the whole trip fits in the shift', () => {
    const { programs, code } = starterJobScripts(initial(), 0, language, [])
    const play = (farm) =>
      compilePlan(runners, code, farm, { programs, language, fromGarage: true }).at(-1).state
    const used = play(initial()).fields[0].minutes
    const farm = initial()
    farm.fields[0].minutes = SHIFT_MINUTES - used
    assert.ok(starterFits(farm.fields[0]))
    const done = play(farm)
    assert.ok(done.fields[0].rows.every((row) => row.state === 'tilled'))
    assert.equal(done.fields[0].last, -1)
    assert.ok(!starterFits(done.fields[0]))
    farm.fields[0].minutes++
    assert.ok(!starterFits(farm.fields[0]))
  })

  test(language + ' migrates only untouched starters, preserving names and drafts', () => {
    const farm = initial()
    const previous = { name: 'First row', code: 'print(1)', draft: 'print(', fields: [] }
    const progress = {
      language,
      code: firstRowStarter[language],
      programs: [previous],
      backup: 'original',
    }
    const { editor, programs } = initialScripts(farm, progress)
    assert.equal(programs[0], previous)
    assert.equal(editor.backup, 'original')
    assert.equal(programs[1].code, tractorStarter(language))
    assert.ok(editor.code.includes(JSON.stringify(programs[1].scriptId)))
    assert.equal(starterJobScripts(farm, 0, language, programs).programs, programs)
    const custom = initialScripts(farm, { ...progress, code: 'print(42)' })
    assert.equal(custom.editor.code, 'print(42)')
    assert.deepEqual(custom.programs, [previous])
  })

  test(language + ' upgrades an untouched first-row job and keeps its ID', () => {
    const farm = initial()
    const fresh = starterJobScripts(farm, 0, language, [])
    const [job] = fresh.programs
    const end = language === 'python' ? '\ntractor.park()' : '\ntractor.park();'
    const old = { ...job, name: 'First row', code: firstRowStarter[language] + end }
    const progress = {
      farm,
      language,
      code: fresh.code,
      programs: [old],
      activeFile: old.name,
      machineId: 'tractor-1',
      machineFiles: { 'tractor-1': old.name },
      speed: 5,
      follow: true,
    }
    const upgraded = initialScripts(farm, progress)
    assert.deepEqual(upgraded.programs, [job])
    assert.equal(upgraded.editor.code, fresh.code)
    assert.equal(upgraded.activeFile, job.name)
    assert.deepEqual(upgraded.machineFiles, { 'tractor-1': job.name })
    const { editor, ...rest } = upgraded
    parseFarm(
      JSON.stringify({
        name: 'Test',
        createdAt: 1,
        lastPlayedAt: 1,
        progress: { ...progress, ...editor, ...rest },
      }),
    )

    for (const edited of [{ ...old, draft: 'print(' }, { ...old, code: old.code + '\nprint(1)' }])
      assert.deepEqual(initialScripts(farm, { ...progress, programs: [edited] }).programs, [edited])
    for (const name of ['Till', 'First row']) {
      const code = 'machines.tractor("tractor-1").run("' + name + '")'
      const kept = initialScripts(farm, { ...progress, code, programs: [{ ...old, name }] })
      assert.deepEqual(kept.programs, [{ ...job, name }])
      assert.equal(kept.editor.code, code)
    }
  })
}
