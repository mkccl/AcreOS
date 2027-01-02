import test from 'node:test'
import assert from 'node:assert/strict'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { compile } from '../src/game/python.ts'
import { api } from '../src/game/api.ts'
import { pythonValues } from '../src/game/pythonValues.ts'
import { initial, purchase } from '../src/game/farm.ts'
import { advise, mission, samples, scriptFor } from '../src/game/scripts.ts'

const mp = await loadMicroPython()
const play = (code, f = initial()) => compile(mp, code, f).at(-1)?.state ?? f

test('the starter, examples and API teach named game values', () => {
  assert.match(samples.Cultivate, /tractor\.attach\(Attachment\.Cultivator\)/)
  assert.match(samples.Cultivate, /if row\.state == RowState\.Soil:/)
  const ids = Object.values(pythonValues).flat().join('|')
  const quoted = new RegExp(`["'](?:${ids})["']`)
  for (const text of [...Object.values(samples), ...api.flat()]) assert.doesNotMatch(text, quoted)
})

test('named values follow live changes and work alongside saved string-based scripts', () => {
  const farm = play(`row = field.rows[0]
if row.state == "soil":
    tractor.attach("cultivator")
    tractor.drive_to_field()
    for direction in tractor.route:
        tractor.move(direction)
        tractor.work(row)
assert row.state == RowState.Tilled
tractor.park()
tractor.attach(Attachment.Seeder)
tractor.drive_to_field()
assert tractor.tool == Attachment.Seeder
for direction in tractor.route:
    tractor.move(direction)
    tractor.work(row, Crop.Wheat)
assert row.crop == Crop.Wheat and row.state == RowState.Growing
farm.buy(Gear.Sensor)
farm.wait()
assert row.state == RowState.Ripe`)
  assert.ok(farm.fields[0].sensor)
  assert.throws(() => play('Attachment.Seeder = Attachment.Sprayer'), /read-only/)
  assert.throws(() => play('tractor.attach(Attachment.Seedr)'), /Line 1 .*Seedr/)
})

test('real MicroPython executes a whole season and stores wheat for delivery', () => {
  const f = play(samples['Full season'])
  assert.deepEqual(
    f.fields[0].rows,
    initial().fields[0].rows.map((r) => ({
      ...r,
      fertility: 50,
      previous: 'wheat',
    })),
  )
  assert.equal(f.balance, 1100)
  assert.equal(f.stock.wheat, 6)
  assert.equal(play('farm.deliver()', f).balance, 1900)
  assert.equal(f.harvests, 6)
  assert.equal(f.day, 2)
  assert.equal(f.fields[0].distance, 720)
})
test('skipped strips can be diagnosed and worked without repeating finished rows', () => {
  const skipped = play(samples['Debug skipped rows'])
  assert.equal(mission(skipped).count, 3)
  const tip = advise(skipped, samples['Debug skipped rows'], '')
  assert.match(tip.note, /2, 4, 6/)
  const fixed = compile(mp, tip.code, skipped)
  assert.deepEqual(
    fixed.filter((x) => x.kind === 'work' && x.section === 0).map((x) => x.value),
    ['1', '3', '5'],
  )
  assert.equal(mission(fixed.at(-1).state).stage, 'tilled')
})
test('partial planting charges once and partial harvest releases stock only at completion', () => {
  const tilled = play(samples.Cultivate)
  const part = play(
    'tractor.park()\ntractor.attach(Attachment.Seeder)\ntractor.drive_to_field()\ntractor.move(Direction.Right)\ntractor.work()',
    tilled,
  )
  assert.equal(part.balance, tilled.balance - 25)
  assert.equal(part.fields[0].rows[0].state, 'tilled')
  const finish = 'for d in tractor.route:\n    tractor.move(d)\n    tractor.work()'
  const sown = play(finish, part)
  assert.equal(sown.balance, part.balance)
  assert.equal(sown.fields[0].rows[0].crop, 'wheat')
  const cutting = play(
    'farm.wait(1)\ntractor.park()\ntractor.attach(Attachment.Harvester)\ntractor.drive_to_field()\ntractor.move(Direction.Right)\ntractor.work()',
    sown,
  )
  assert.equal(cutting.stock.wheat, 0)
  assert.equal(cutting.harvests, 0)
  const done = play(finish, cutting)
  assert.equal(done.stock.wheat, 1)
  assert.equal(done.harvests, 1)
  assert.deepEqual(done.fields[0].stubble, [0])
})

test('a stopped harvest can resume from its first completed row', () => {
  const f = play([samples.Cultivate, samples['Plant wheat'], samples.Grow].join('\n'))
  const one = compile(mp, samples.Harvest, f).find((s) => s.state.harvests === 1).state
  assert.deepEqual(one.fields[0].stubble, [0])
  assert.equal(one.fields[0].rows[0].state, 'soil')
  const cultivated = play(samples.Cultivate, one)
  assert.deepEqual(cultivated.fields[0].stubble, [])
  assert.deepEqual(one.fields[0].stubble, [0])
  assert.equal(mission(one).stage, 'ripe')
  assert.equal(mission(one).count, 1)
  assert.equal(play(scriptFor(mission(one).stage), one).stock.wheat, 6)
})
test('bad tools, wrong stages, out-of-bounds indices and invalid code fail before committing', () => {
  const f = initial()
  for (const script of [
    'tractor.attach("wrong")',
    samples['Full season'] + '\ntractor.work(field.rows[0])',
    'tractor.work(field.rows[12])',
    'farm.wait(0)',
    'import js',
    'a =',
    'for x in range(310):\n    print("loop")',
  ]) {
    assert.throws(() => compile(mp, script, f))
    assert.deepEqual(f, initial())
  }
})
test('field and engine upgrades charge once, enforce field limits and preserve seed money', () => {
  let farm = play(samples['Expand field'])
  assert.equal(farm.fields[0].rows.length, 8)
  assert.equal(farm.balance, 650)
  assert.throws(() => play(samples['Engine upgrade'], farm))
  farm = play(samples['Full season'], farm)
  farm = play('farm.deliver()', farm)
  assert.equal(farm.balance, 1250)
  farm = play(samples['Engine upgrade'], farm)
  assert.ok(farm.fields[0].turbo)
  assert.throws(() => play(samples['Engine upgrade'], farm))
  assert.throws(() => purchase({ ...farm, balance: 600 }, 0, 'expand'))
  farm = { ...farm, balance: 5000 }
  farm = purchase(purchase(farm, 0, 'expand'), 0, 'expand')
  assert.throws(() => purchase(farm, 0, 'expand'), /Maximum/)
})
test('Python can branch on live game state', () => {
  const steps = compile(
    mp,
    'if farm.balance > 1000:\n    farm.expand()\nprint(len(field.rows), farm.balance)',
    initial(),
  )
  assert.equal(steps.at(-1).message, '8 650')
})

test('multi-season functions run against updated rows and cash', () => {
  const f = play(samples['Automate three seasons'])
  assert.equal(f.day, 4)
  assert.equal(f.harvests, 18)
  assert.equal(f.balance, 1600)
  assert.equal(f.deliveries, 1)
  assert.equal(f.stock.wheat, 12)
})

test('coach sends the snapshot and script, then returns an editable proposal', async () => {
  const { getAdvice } = await import('../src/game/gemini.server.ts')
  const input = {
    code: samples['Debug skipped rows'],
    image: 'c25hcHNob3Q=',
    report: JSON.stringify({ rows: Array(6).fill([]) }),
  }
  const expected = {
    code: samples.Cultivate,
    note: 'Three strips are still bare.',
    rows: [2, 4, 6],
    line: 3,
    quiz: {
      question: 'How far does the loop step?',
      choices: ['One row', 'Two rows'],
      correct: 1,
      explanation: 'Remove the slice to visit every row.',
    },
  }
  const answer = await getAdvice(input, 'test-value', 'example', async (url, options) => {
    assert.ok(url.endsWith('/models/example:generateContent'))
    const payload = JSON.parse(options.body)
    const parts = payload.contents[0].parts
    const schema = payload.generationConfig.responseSchema
    assert.deepEqual(new Set(schema.required), new Set(Object.keys(expected)))
    assert.equal(schema.properties.quiz.properties.choices.maxItems, 2)
    assert.equal(JSON.parse(parts[0].text).script, input.code)
    assert.deepEqual(parts[1].inlineData, { mimeType: 'image/jpeg', data: input.image })
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(expected) }] } }],
    })
  })
  assert.deepEqual(answer, expected)
  await assert.rejects(
    getAdvice(input, 'test-value', 'example', async () => new Response(null, { status: 429 })),
  )
})

test('Python accepts a single throwaway underscore but protects runtime helpers', () => {
  const commands = compile(mp, 'for _ in range(2):\n    print("ok")', initial())
  assert.deepEqual(
    commands.map((step) => step.message),
    ['ok', 'ok'],
  )
  for (const script of ['_mark(1)', '__import__("js")']) {
    assert.throws(() => compile(mp, script, initial()), /built-in farm API/)
  }
})
