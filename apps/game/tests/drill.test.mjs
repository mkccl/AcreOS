import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompletionContext } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'

import { apiReferenceFor, filterApiEntries } from '../src/game/apiSearch.ts'
import { cashStatement } from '../src/game/cashFlow.ts'
import { farmCompletions } from '../src/game/completions.ts'
import {
  initial,
  plan,
  purchase,
  quote,
  sectionResult,
  returnHome,
  SHIFT_MINUTES,
} from '../src/game/farm.ts'
import { mapSections, rowReport, rowStatus } from '../src/game/fieldReport.ts'
import { gameCompletions } from '../src/game/gameCompletions.ts'
import { accept, canDeliver } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { pythonRunner } from '../src/game/python.ts'
import { advise, mission, samplesFor } from '../src/game/scripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { parseBackup } from '../src/lib/backups.ts'
import { parseFarm } from '../src/lib/saves.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const ready = () => ({
  ...initial(),
  ownedHarvesters: ['grain', 'carrot', 'corn'],
  deliveries: 2,
  served: ['bakery', 'grocer'],
  contract: null,
  balance: 20000,
})
const withDrill = (...extras) =>
  ['drill', ...extras].reduce((farm, item) => purchase(farm, 0, item), ready())
const save = (farm) => ({
  name: 'Meadow',
  createdAt: 1,
  lastPlayedAt: 2,
  progress: { farm, code: '', speed: 5, follow: true },
})
// Saving drops absent optional values, such as a section that was already worked.
const plain = (farm) => JSON.parse(JSON.stringify(farm))
const reload = (farm) => parseFarm(JSON.stringify(save(farm))).progress.farm
const restore = (farm) =>
  parseBackup(JSON.stringify({ format: 'acreos-farm-backup', version: 1, farm: save(farm) }))
    .progress.farm
const command = (farm, kind, value = '', crop, pair) =>
  plan(farm, kind, value, 1, 0, crop, pair).state
const pass = (farm, row, count, crop, pair, direction = 'right') => {
  for (let i = 0; i < count; i++)
    farm = command(command(farm, 'move', direction), 'work', String(row), crop, pair)
  return farm
}
const inField = (farm, tool) => command(command(farm, 'attach', tool), 'drive')
const swap = (farm, tool) => inField(command(farm, 'park'), tool)
const states = (farm) => farm.fields[0].rows.map((row) => row.state)

test('the Direct drill needs two different buyers, $2,100 and the full seed reserve', () => {
  const offer = (farm) => quote(farm, farm.fields[0], 'drill')
  const once = { ...ready(), deliveries: 9, served: ['bakery'] }
  assert.equal(offer(once).reason, 'Supply 2 different buyers to unlock')
  assert.throws(() => purchase(once, 0, 'drill'), /2 different buyers/)
  assert.match(offer({ ...ready(), balance: 2249 }).reason, /Need \$1 more/)
  const farm = purchase(purchase({ ...ready(), balance: 30000 }, 0, 'field'), 0, 'drill')
  assert.equal(farm.balance, 30000 - 2400 - 2100)
  assert.deepEqual(
    farm.fields.map((f) => f.drill),
    [true, false],
  )
  assert.equal(purchase({ ...ready(), balance: 2250 }, 0, 'drill').balance, 150)
  assert.throws(() => purchase(farm, 0, 'drill'), /Already installed/)
})

test('a section drawn during playback matches the one committed by the same tool', () => {
  const soil = initial().fields[0].rows[0]
  const draw = (row, tool) => sectionResult(row, 'corn', 1, false, tool).state
  assert.equal(draw(soil, 'seeder'), 'growing')
  assert.equal(draw(soil, 'cultivator'), 'tilled')
  // Cultivating a finished row again must not draw a crop on it.
  assert.equal(draw({ ...soil, state: 'tilled' }, 'cultivator'), 'tilled')
  // Attaching the seeder never repaints sections that were only cultivated.
  const cultivated = { ...soil, progress: { sections: [0] } }
  assert.equal(draw(cultivated, 'seeder'), 'tilled')
  assert.equal(mapSections(cultivated, 1, false)[0].state, 'tilled')
  const sown = { ...soil, progress: { sections: [0], seed: 'corn' } }
  assert.equal(draw(sown, 'cultivator'), 'growing')
  assert.deepEqual(
    mapSections(sown, 1, false).map((s) => [s.state, s.gap]),
    [['growing', false], ...Array(4).fill(['soil', true])],
  )
})

test('drilling stubble charges once, grows only when complete and then clears the stubble', () => {
  let farm = withDrill()
  farm.fields[0].stubble = [0, 3]
  farm = inField(farm, 'seeder')
  const { balance } = farm
  const before = farm.fields[0].minutes
  const part = pass(farm, 0, 4, 'carrot')
  assert.equal(part.balance, balance - 40)
  assert.equal(part.fields[0].rows[0].state, 'soil')
  assert.deepEqual(part.fields[0].rows[0].progress, { sections: [0, 1, 2, 3], seed: 'carrot' })
  assert.deepEqual(part.fields[0].stubble, [0, 3])
  // An unfinished row waits through the night without ripening.
  const night = command(part, 'wait', '1')
  assert.deepEqual(night.fields[0].rows[0], part.fields[0].rows[0])
  const done = pass(part, 0, 1, 'carrot')
  assert.equal(done.balance, balance - 40)
  assert.deepEqual(done.fields[0].rows[0], {
    ...farm.fields[0].rows[0],
    state: 'growing',
    crop: 'carrot',
    readyDay: 3,
    moisture: 60,
  })
  assert.deepEqual(done.fields[0].stubble, [3])
  assert.equal(done.fields[0].minutes - before, 36)
  assert.deepEqual(reload(done), plain(done))
})

test('partial cultivation and paid seed are each protected from the other tool', () => {
  const cultivated = pass(inField(withDrill(), 'cultivator'), 0, 2)
  const seeder = command(swap(cultivated, 'seeder'), 'move', 'right')
  assert.throws(() => command(seeder, 'work', '0'), /partly cultivated. Finish it with the cult/)
  const sown = pass(inField(withDrill(), 'seeder'), 0, 2, 'corn')
  for (const tool of ['cultivator', 'harvester', 'sprayer']) {
    const other = command(swap(sown, tool), 'move', 'right')
    assert.throws(() => command(other, 'work', '0'), /partly sown. Finish it with the seeder/)
  }
  const resumed = command(command(swap(sown, 'seeder'), 'move', 'right'), 'move', 'right')
  assert.throws(
    () => command(command(resumed, 'move', 'right'), 'work', '0', 'wheat'),
    /Finish this row with Corn/,
  )
})

test('wide drilling sows soil and cultivated rows together and pays for both once', () => {
  let farm = withDrill('wide')
  farm.fields[0].rows[1] = { ...farm.fields[0].rows[1], state: 'tilled' }
  farm.fields[0].stubble = [0]
  farm.balance = 120
  farm = inField(farm, 'seeder')
  const broke = command({ ...farm, balance: 119 }, 'move', 'right')
  assert.throws(() => command(broke, 'work', '0', 'corn', true), /Not enough cash/)
  const part = reload(pass(farm, 0, 3, 'corn', true))
  assert.equal(part.balance, 0)
  const done = pass(part, 0, 2, 'corn', true)
  assert.equal(done.balance, 0)
  assert.deepEqual(states(done).slice(0, 2), ['growing', 'growing'])
  assert.deepEqual(done.fields[0].stubble, [])
  // One of the two rows moves ahead, so the pair waits until they match again.
  const uneven = command(command(pass(part, 0, 1, 'corn'), 'move', 'right'), 'move', 'left')
  assert.throws(() => command(uneven, 'work', '0', 'corn', true), /uneven rows/)
})

test('cash flow records the drill and each bare or cultivated row of seed once', () => {
  let farm = withDrill('wide')
  const { rows } = farm.fields[0]
  for (const i of [1, 2]) rows[i] = { ...rows[i], state: 'tilled' }
  farm = inField(farm, 'seeder')
  const today = (farm) => {
    const { totals, net } = cashStatement(farm)
    assert.equal(net, farm.balance - 20000)
    return [totals.purchases, totals.seed]
  }
  const upgrades = 2100 + 1100
  assert.deepEqual(today(farm), [upgrades, 0])
  // A bare and a cultivated row, drilled as a pair across a reload.
  farm = reload(pass(farm, 0, 2, 'corn', true))
  assert.deepEqual(today(farm), [upgrades, 120])
  farm = pass(farm, 0, 3, 'corn', true)
  assert.deepEqual(today(farm), [upgrades, 120])
  // Then one of each on their own, and plain cultivation, which costs nothing.
  farm = pass(command(farm, 'move', '2'), 2, 5, 'carrot', false, 'left')
  assert.deepEqual(today(farm), [upgrades, 160])
  farm = restore(pass(command(farm, 'move', '3'), 3, 2, 'wheat'))
  assert.deepEqual(today(farm), [upgrades, 185])
  farm = pass(farm, 3, 3, 'wheat')
  assert.deepEqual(today(farm), [upgrades, 185])
  farm = pass(command(swap(farm, 'cultivator'), 'move', '4'), 4, 5)
  assert.deepEqual(today(farm), [upgrades, 185])
  assert.deepEqual(states(farm), ['growing', 'growing', 'growing', 'growing', 'tilled', 'soil'])
})

test('saves and backups keep unfinished drilled rows, and older saves start without a drill', () => {
  const part = pass(inField(withDrill(), 'seeder'), 0, 3, 'carrot')
  for (const copy of [reload(part), restore(part)]) assert.deepEqual(copy, plain(part))
  const old = structuredClone(pass(inField(ready(), 'cultivator'), 0, 2))
  delete old.fields[0].drill
  const opened = reload(old)
  assert.equal(opened.fields[0].drill, false)
  assert.deepEqual(opened.fields[0].rows, old.fields[0].rows)
  for (const change of [
    (field) => (field.drill = false),
    (field) => (field.drill = 'yes'),
    (field) => (field.rows[0].progress.seed = 'pear'),
    (field) => (field.rows[0].progress.seed = 'pea'), // still locked at two buyers
    (field) => (field.rows[0].progress.seed = null),
  ]) {
    const broken = structuredClone(part)
    change(broken.fields[0])
    assert.throws(() => reload(broken), /Invalid save/)
    assert.throws(() => restore(broken), /damaged/)
  }
})

test('the field map estimates drill work for every kind of bare row', () => {
  const soil = initial().fields[0].rows[0]
  const progress = (seed) =>
    Array.from({ length: 30 }, (_, i) => ({
      sections: [0, 1, 2, 3, 4].filter((n) => (i + 1) & (1 << n)),
      ...(seed && { seed }),
    }))
  const rows = [undefined, ...progress(), ...progress('corn')]
  for (const tool of ['cultivator', 'seeder'])
    for (const value of rows) {
      const farm = withDrill()
      Object.assign(farm.fields[0], { tool, last: 2, position: 3, facesRight: true })
      farm.fields[0].rows[1] = { ...soil, ...(value && { progress: value }) }
      const report = rowReport(farm, farm.fields[0], 1)
      assert.equal(report.blocker, '')
      let state = returnHome(farm, 0).state
      for (const { kind, value: target } of report.commands)
        state = command(state, kind, target, value?.seed ?? 'wheat')
      const expected = value && !value.seed ? 'tilled' : 'growing'
      assert.equal(state.fields[0].rows[1].state, expected)
      assert.equal(farm.balance - state.balance, value ? 0 : 25)
    }
  const farm = withDrill()
  const [field] = farm.fields
  assert.equal(rowStatus(field, soil).text, 'Plant')
  assert.equal(rowStatus({ ...field, drill: false }, soil).text, 'Cultivate')
  const text = rowReport(farm, field, 0).facts.join(' ')
  assert.match(text, /prepares and sows each section in one pass/)
  field.rows[0] = { ...soil, progress: { sections: [1] } }
  assert.match(rowReport(farm, field, 0).facts.join(' '), /Finish cultivating first/)
})

for (const language of ['python', 'typescript']) {
  const python = language === 'python'
  const run = (code, farm, programs) => compilePlan(runners, code, farm, { language, programs })
  const play = (code, farm, programs) => run(code, farm, programs).at(-1)?.state ?? farm
  const drive = 'tractor.' + (python ? 'drive_to_field()' : 'driveToField()')
  const resume = (action) =>
    python
      ? `for d in tractor.route:\n    tractor.move(d)\n    ${action}`
      : `for (const d of tractor.route) { tractor.move(d); ${action}; }`
  const seeder = 'tractor.attach(Attachment.Seeder)\n' + drive
  const next = (farm) => mission(farm, 0, language)

  test(language + ' sows bare soil with one explicit move and work pair per section', () => {
    const farm = withDrill()
    const steps = run(seeder + '\ntractor.move(Direction.Right)\ntractor.work()', farm)
    assert.deepEqual(
      steps.map((s) => s.kind),
      ['attach', 'drive', 'move', 'work'],
    )
    assert.equal(steps.at(-1).state.fields[0].distance, 8)
    const read = 'print(field.drill, tractor.row.seed, tractor.row.completed)'
    assert.match(run(read, steps.at(-1).state)[0].message, /^true wheat 1$/i)
    const full = play(resume('tractor.plant(tractor.row)'), reload(steps.at(-1).state))
    assert.equal(full.fields[0].rows[0].state, 'growing')
    assert.equal(full.balance, farm.balance - 25)
    assert.equal(full.fields[0].distance, 40)
    assert.throws(() => run('tractor.work()', full), /Row 1 is growing/)
    assert.throws(() => run(drive + '\ntractor.move("right")\ntractor.plant(tractor.row)', farm))
  })

  test(language + ' fields without the drill keep the cultivate, plant and harvest loop', () => {
    const farm = ready()
    assert.match(run('print(field.drill)', farm)[0].message, /^false$/i)
    const arrived = play(seeder + '\ntractor.move("right")', farm)
    assert.throws(() => run('tractor.plant(tractor.row)', arrived), /Cultivate the row first/)
    assert.throws(() => run('tractor.work()', arrived), /Row 1 is soil. Cultivate it/)
    assert.equal(next({ ...farm, contract: { id: 'grain', due: 9 } }).stage, 'soil')
    const daily = samplesFor(language)['Daily routine']
    const after = play(daily, initial())
    assert.deepEqual(states(after), Array(6).fill('growing'))
    assert.equal(after.fields[0].distance, 480)
  })

  test(language + ' hints finish cultivation, then drill an exact mixed order from any gap', () => {
    let farm = accept(withDrill('wide'), 'bistro')
    farm.stock.wheat = 4
    // Two cultivated rows were left unfinished, and a third already holds paid carrots.
    farm = pass(inField(farm, 'cultivator'), 0, 2)
    farm = pass(command(command(command(farm, 'move', 'left'), 'move', 'left'), 'move', '1'), 1, 2)
    farm = swap(farm, 'seeder')
    farm = pass(command(farm, 'move', '4'), 4, 1, 'carrot')
    farm = reload({ ...farm, balance: 3 * 40 + 2 * 25 })
    for (let turn = 0; turn < 12 && !canDeliver(farm); turn++) {
      const steps = run(next(farm).code, farm)
      assert.ok(
        steps.every((s) => !s.error),
        next(farm).title,
      )
      // Every clip boundary is a stop point that must save and load unchanged.
      for (const { step } of timeline(farm, steps))
        assert.deepEqual(reload(step.state), plain(step.state))
      const after = steps.at(-1).state
      assert.notDeepEqual(after, farm, 'Stuck at ' + next(farm).title)
      farm = after
    }
    assert.ok(canDeliver(farm))
    assert.equal(farm.balance, 0)
    assert.deepEqual(farm.stock, { ...initial().stock, wheat: 6, carrot: 4, corn: 0 })
  })

  test(language + ' suggestions skip the cultivator and name unsown rows', () => {
    const farm = accept(withDrill(), 'grain')
    const job = next(farm)
    assert.equal(job.stage, 'tilled')
    assert.match(job.title, /Plant wheat/)
    assert.match(job.description, /Direct drill/)
    assert.doesNotMatch(job.code, /Cultivator/)
    const steps = run(job.code, farm)
    assert.equal(steps.filter((s) => s.kind === 'attach').length, 1)
    assert.equal(farm.balance - steps.at(-1).state.balance, 6 * 25)
    const one = steps.find((s) => s.state.fields[0].rows[0].crop).state
    assert.match(advise(one, '', '', 0, language).note, /Rows 2, 3, 4, 5, 6 are still unsown/)
    const cultivated = pass(inField(farm, 'cultivator'), 2, 0)
    cultivated.fields[0].rows[2].progress = { sections: [4] }
    const finish = next(cultivated)
    assert.equal(finish.title, 'Finish cultivating')
    const after = play(finish.code, cultivated)
    assert.deepEqual(states(after), ['soil', 'soil', 'tilled', 'soil', 'soil', 'soil'])
    assert.ok(after.fields[0].rows.every((r) => !r.progress))
  })

  test(language + ' daily routine resumes paid rows on no cash and replants stubble', () => {
    const code = samplesFor(language)['Daily routine']
    const programs = [{ name: 'Morning', fields: [0], language, code }]
    let farm = pass(inField(withDrill(), 'seeder'), 0, 2, 'carrot')
    farm.balance = 0
    farm.fields[0].rows[3].progress = { sections: [0, 1] }
    const steps = run('farm.wait(1)', farm, programs)
    assert.ok(steps.every((s) => !s.error))
    const after = timeline(farm, steps).at(-1).step.state
    assert.equal(after.balance, 0)
    assert.deepEqual(states(after), ['growing', 'soil', 'soil', 'tilled', 'soil', 'soil'])
    assert.equal(after.fields[0].rows[0].crop, 'carrot')

    const fresh = { ...withDrill('turbo'), balance: 1000 }
    const week = run('farm.wait(3)', fresh, programs)
    assert.ok(week.every((s) => !s.error && s.state.fields[0].minutes <= SHIFT_MINUTES))
    assert.ok(!week.some((s) => s.kind === 'attach' && s.value === 'cultivator'))
    const end = week.at(-1).state
    assert.equal(end.stock.wheat, 12)
    assert.equal(end.balance, 1000 - 3 * 150)
    assert.deepEqual(states(end), Array(6).fill('growing'))
    assert.deepEqual(end.fields[0].stubble, [])
  })

  test(language + ' finishes a paid drilled row in the last minutes of the shift', () => {
    const farm = pass(inField(withDrill(), 'seeder'), 0, 2, 'carrot')
    // A scheduled routine resumes in place. A manual run needs 16 minutes of
    // travel and crosses the two finished sections again.
    for (const [minutes, fromGarage] of [
      [22, false],
      [52, true],
    ]) {
      farm.fields[0].minutes = SHIFT_MINUTES - minutes
      const code = fromGarage ? next(farm).code : samplesFor(language)['Daily routine']
      const after = compilePlan(runners, code, farm, { language, fromGarage }).at(-1).state
      assert.equal(after.fields[0].rows[0].crop, 'carrot')
      assert.equal(after.balance, farm.balance)
      assert.ok(after.fields[0].minutes <= SHIFT_MINUTES)
      assert.equal(after.fields[0].rows[1].state, 'soil')
    }
  })

  test(language + ' completes and documents field.drill and Gear.Drill', () => {
    const suggest = (doc, source) => {
      const state = EditorState.create({ doc })
      return source(new CompletionContext(state, doc.length, true)).options.map((o) => o.label)
    }
    assert.ok(suggest('field.', farmCompletions(language)).includes('drill'))
    assert.ok(suggest('Gear.', gameCompletions).includes('Drill'))
    assert.deepEqual(suggest('farm.buy(Dr', gameCompletions), ['Gear.Drill'])
    const entries = apiReferenceFor(language)
    assert.equal(filterApiEntries(entries, 'field.drill', 'property')[0].heading, 'field.drill')
    assert.ok(filterApiEntries(entries, 'Gear.Drill', 'enum')[0].enumValues.includes('Gear.Drill'))
    const bought = play('farm.buy(Gear.Drill)', ready())
    assert.ok(bought.fields[0].drill)
    assert.equal(bought.balance, 17900)
  })
}
