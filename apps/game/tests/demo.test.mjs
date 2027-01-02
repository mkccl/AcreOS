import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { buyerProgress } from '../src/game/buyerProgress.ts'
import { cashStatement } from '../src/game/cashFlow.ts'
import { validCoachContext } from '../src/game/coachContext.ts'
import { coachHint, diagnosis } from '../src/game/coachRequest.ts'
import { cropInfo, crops, emptyStock, inSeason } from '../src/game/crops.ts'
import { demoProgress } from '../src/game/demo.ts'
import { loadDraft, selectDraft } from '../src/game/drafts.ts'
import { newGame, tomorrow } from '../src/game/farm.ts'
import { harvesterFor } from '../src/game/harvesters.ts'
import { productInfo } from '../src/game/industry.ts'
import { machines } from '../src/game/machines.ts'
import { offers } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { newReport, recordCommit, reportTotals } from '../src/game/runReport.ts'
import { collectBundle } from '../src/game/scriptBundle.ts'
import { addBundleToDemo } from '../src/game/scriptShare.ts'
import { initialScripts } from '../src/game/starterScripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { spotsOf, toolSpots } from '../src/game/yard.ts'
import { parseFarm } from '../src/lib/saves.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

const run = ({ farm, programs, fieldId }, code = 'farm.wait(1)', language = 'python') =>
  compilePlan(runners, code, farm, {
    programs,
    language,
    fieldId,
    fromGarage: true,
  })

test('the demo farm is a consistent mid-game farm', () => {
  const progress = demoProgress()
  const { farm, programs } = progress
  assert.equal(farm.seed, undefined)
  assert.equal(farm.events, undefined)

  farm.served.forEach((id, count) => {
    const offer = offers.find((o) => o.id === id)
    assert.ok(offer.unlock <= count, id + ' was unlocked when supplied')
    for (const item of Object.keys(offer.needs))
      assert.ok(farm.ownedHarvesters.includes(harvesterFor[item]), 'could harvest ' + item)
  })
  for (const crop of crops)
    if (farm.stock[crop]) assert.ok(farm.ownedHarvesters.includes(harvesterFor[crop]), crop)
  for (const product of Object.keys(farm.plants))
    assert.ok(productInfo[product].unlock <= farm.served.length)

  const growing = new Set()
  for (const field of farm.fields) {
    for (const { crop, readyDay } of field.rows) {
      const { unlock, days, regrow } = cropInfo[crop]
      growing.add(crop)
      assert.ok(unlock <= farm.served.length, crop)
      assert.ok(farm.ownedHarvesters.includes(harvesterFor[crop]), crop)
      assert.ok(readyDay - (regrow ?? days) <= farm.day, crop + ' was sown by today')
      if (!regrow) assert.ok(inSeason(crop, readyDay - days), crop + ' was sown in season')
    }
    assert.equal(field.tool, 'none')
    assert.equal(field.last, -1)
    assert.deepEqual(toolSpots(farm, field.id), toolSpots(farm, 0))
    const parked = spotsOf(farm, field.id).filter((spot) => spot.machine)
    assert.equal(
      parked.length,
      machines(farm).filter((m) => m.kind === 'harvester' || m.fieldId === field.id).length,
    )
  }
  assert.ok([...growing].filter((crop) => cropInfo[crop].unlock >= 3).length >= 5)

  const roster = machines(farm)
  for (const unit of roster)
    assert.ok(
      programs.some((p) => p.machines?.includes(unit.id)),
      unit.name + ' has a job',
    )
  assert.deepEqual(
    programs.filter((p) => p.role === 'field').flatMap((p) => p.fields),
    [0, 1, 2],
  )
  assert.equal(programs.filter((p) => p.role === 'farm' && p.enabled).length, 1)
  assert.deepEqual(initialScripts(farm, progress).programs, programs)

  const [first] = cashStatement(farm).days
  assert.ok(first.closing - first.net >= 0, 'the cash history opens with a real balance')
  // Five batches and five shipments, then tonight's upkeep for 20 rows.
  const today = tomorrow(farm).cashFlow.find((d) => d.day === farm.day)
  assert.equal(today.operations, 325 + 320)
})

for (const language of ['python', 'typescript']) {
  test(language + ' demo supplies the co-op in one morning of fleet work', () => {
    const progress = demoProgress()
    const { farm, programs } = progress
    const { code } = selectDraft(progress, language, '')
    const opening = buyerProgress(farm)
    assert.equal(opening.count, 8)
    assert.ok(opening.left.some(({ offer }) => offer.id === 'cooperative'))
    assert.deepEqual(
      farm.net,
      cashStatement(farm)
        .days.slice(0, -1)
        .map((d) => d.net),
    )
    const steps = run(progress, code, language)
    const clips = timeline(farm, steps)
    assert.deepEqual(progress, demoProgress(), 'preview must not change the starting farm')
    assert.deepEqual(
      clips
        .filter(({ step }) => !step.program && step.kind === 'print')
        .map(({ step }) => step.message),
      ['Missing soybeans 3', 'Missing sunflowers 4', 'Oil pressing 3', 'Balance 23645'],
    )
    const seconds = clips.at(-1).end / progress.speed / 1000
    assert.ok(seconds > 10 && seconds < 60, 'playback lasts ' + seconds + ' s')

    let playing = farm
    const report = newReport()
    for (const { step } of clips) {
      assert.ok(!step.error, step.message)
      recordCommit(report, playing, step)
      playing = step.state
    }
    assert.equal(playing.day, 40)
    assert.equal(playing.missed, 0)
    assert.equal(playing.deliveries, farm.deliveries + 1)
    assert.equal(playing.balance, 23645)
    const finished = buyerProgress(playing)
    assert.equal(finished.complete, false)
    assert.equal(finished.count, 9)
    assert.equal(finished.left.length, 10)
    assert.deepEqual(playing.served, [...farm.served, 'cooperative'])
    assert.equal(playing.contract, null)
    assert.deepEqual(playing.stock, {
      ...emptyStock(),
      carrot: 6,
      corn: 6,
      soybean: 1,
      sunflower: 1,
      oats: 6,
      cotton: 1,
      grape: 7,
    })
    assert.deepEqual(reportTotals(report.days), {
      crates: 37,
      deliveries: 1,
      net: 5185,
    })
    assert.equal(cashStatement(playing).days.at(-1).seed, 820)
    assert.deepEqual(playing, steps.at(-1).state)

    // Every saved job runs from a field plan, in both languages.
    const worked = steps.filter((s) => s.kind === 'work')
    const used = programs.filter((p) => worked.some((s) => s.program === p.name))
    assert.deepEqual(
      used.map((p) => p.name),
      programs.filter((p) => p.role === 'machine').map((p) => p.name),
    )
    const plans = programs.filter((p) => worked.some((s) => s.planName === p.name))
    assert.equal(plans.length, 3)
    for (const group of [used, plans])
      assert.deepEqual(new Set(group.map((p) => p.language)), new Set(['python', 'typescript']))
    assert.equal(new Set(worked.filter((s) => s.field === 0).map((s) => s.machineId)).size, 4)

    // Both plants sell, process and receive a new shipment.
    for (const kind of ['process', 'ship'])
      assert.equal(steps.filter((s) => s.kind === kind).length, 2, kind)
    assert.deepEqual(playing.plants, {
      oil: { incoming: 2, inputs: 0, queue: [3], stock: 0 },
      fabric: { incoming: 3, inputs: 0, queue: [2, 2], stock: 0 },
    })

    for (const field of playing.fields)
      assert.ok(
        field.rows.every((row) => row.state === 'growing'),
        field.name,
      )
    assert.deepEqual(playing.parking, farm.parking, 'every machine and tool is back in its spot')
  })
}

test('the schedule keeps working through the following seasons', () => {
  const progress = demoProgress()
  let { farm } = progress
  for (let i = 0; i < 28; i++) {
    const steps = run({ ...progress, farm })
    for (const step of steps) assert.ok(!step.error, 'Day ' + (farm.day + 1) + ' ' + step.message)
    farm = steps.at(-1).state
  }
  assert.equal(farm.spoiled, 0)
  assert.ok(farm.balance > progress.farm.balance)
})

test('each demo script also runs on its own', () => {
  const { farm, programs } = demoProgress()
  const morning = tomorrow(farm)
  const roster = machines(farm)
  for (const program of programs) {
    const units = program.machines ?? [undefined]
    for (const machineId of units) {
      const unit = roster.find((m) => m.id === machineId)
      const places =
        unit?.kind === 'tractor'
          ? [unit.fieldId]
          : program.fields.length
            ? program.fields
            : [0, 1, 2]
      for (const fieldId of places)
        for (const state of [farm, morning]) {
          const steps = compilePlan(runners, program.code, state, {
            programs,
            program,
            machineId,
            fieldId,
            language: program.language,
          })
          for (const step of steps) assert.ok(!step.error, program.name + ' ' + step.message)
        }
    }
  }
})

test('shared scripts and bundles can be tried in the demo', () => {
  const base = demoProgress()
  const shared = 'console.log(farm.day);'
  const draft = loadDraft(selectDraft(base, 'typescript', shared), shared)
  assert.deepEqual(
    run(base, draft.code, draft.language).map((s) => s.message),
    ['39'],
  )

  // A plan from a new farm, with a job named like one of the demo's.
  const sender = newGame()
  const job = {
    name: 'Harvest',
    role: 'machine',
    scriptId: '#BBBBBB',
    machines: ['harvester-grain'],
    language: 'typescript',
    fields: [],
    code: 'const rows = field.rows.filter((row) => harvester.canHarvest(row));\nif (rows.length) harvester.harvest(rows);',
  }
  const file = {
    name: 'Sender plan',
    role: 'field',
    language: 'typescript',
    fields: [0],
    code: 'machines.harvester("grain").run("Harvest");',
  }
  const own = base.programs.find((p) => p.role === 'field')
  for (const bundle of [
    collectBundle(sender, [file, job], {
      code: file.code,
      language: 'typescript',
      file,
    }),
    collectBundle(base.farm, base.programs, {
      code: own.code,
      language: 'python',
      file: own,
    }),
  ]) {
    const demo = addBundleToDemo(base, bundle)
    const program = demo.programs.find((p) => p.name === demo.activeFile)
    assert.equal(demo.programs.length, base.programs.length + bundle.scripts.length)
    const steps = compilePlan(runners, program.code, tomorrow(demo.farm), {
      programs: demo.programs,
      program,
      fieldId: demo.fieldId,
      language: program.language,
    })
    assert.ok(steps.some((s) => s.kind === 'work' && s.machineId))
    // The demo's own morning is unaffected by the imported copies.
    assert.equal(run(demo).at(-1).state.balance, 23645)
  }
})

test('the coach has advice for every demo field and script', () => {
  const progress = demoProgress()
  const { farm, code, programs } = progress
  const snap = (state, fieldId, last) => ({
    farm: state,
    field: state.fields[fieldId],
    fieldId,
    logs: [],
    lastRun: () => last,
  })
  for (const { id } of farm.fields) {
    const hint = coachHint(snap(farm, id), code, 'python', '', false, {
      programs,
    })
    assert.ok(hint.note && hint.code)
    assert.deepEqual(hint.rows, [])
  }

  const steps = run(progress, code)
  const after = steps.at(-1).state
  const last = {
    code,
    fieldId: 0,
    scheduled: false,
    outcome: 'finished',
    before: farm,
    after,
    steps,
  }
  const ask = (sim, source, language, library) => {
    const { request } = diagnosis(sim, source, language, '', '', library)
    assert.ok(validCoachContext(JSON.parse(JSON.stringify(request.context))), library.file)
    return request
  }
  assert.equal(
    JSON.parse(ask(snap(after, 0, last), code, 'python', { programs }).report).run.outcome,
    'finished',
  )
  for (const program of programs) {
    const machineId = program.machines?.[0]
    const fieldId =
      machines(farm).find((m) => m.id === machineId)?.fieldId ?? program.fields[0] ?? 0
    const library = { programs, file: program.name, machineId }
    const sim = snap(farm, fieldId)
    assert.ok(coachHint(sim, program.code, program.language, '', false, library).note, program.name)
    const { context } = ask(sim, program.code, program.language, library)
    // The farm plan calls every other demo script.
    if (program.role === 'farm') assert.equal(context.files.length, programs.length - 1)
  }
})

test('restarting rebuilds independent fields, assignments, drafts and cash history', () => {
  const first = demoProgress()
  const fresh = demoProgress()
  const copy = parseFarm(
    JSON.stringify({
      name: 'Clover Steps',
      createdAt: 1,
      lastPlayedAt: 2,
      progress: first,
    }),
  )
  first.programs.find((p) => p.role === 'field').fields.pop()
  first.programs.find((p) => p.role === 'machine').machines.pop()
  first.farm.fields[1].rows[2].state = 'ripe'
  first.farm.plants.oil.queue[0] = 0
  first.otherDrafts.typescript.code = 'console.log(1)'
  first.farm.cashFlow[0].orders = 1
  assert.deepEqual(fresh, copy.progress)
  assert.deepEqual(demoProgress(), fresh)
})
