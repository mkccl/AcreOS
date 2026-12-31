import test from 'node:test'
import assert from 'node:assert/strict'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { compile } from '../src/game/python.ts'
import { advise, initial, mission, plan, samples, scriptFor } from '../src/game/farm.ts'

const mp = await loadMicroPython()
const play = (code, f = initial()) => compile(mp, code, f).at(-1)?.state ?? f

test('real MicroPython executes a whole season and sells wheat', () => {
  const f = play(samples['Full season'])
  assert.deepEqual(f.rows, initial().rows)
  assert.equal(f.balance, 1850)
  assert.equal(f.harvests, 6)
  assert.equal(f.day, 2)
  assert.equal(f.distance, 720)
})
test('skipped strips can be diagnosed and worked without repeating finished rows', () => {
  const skipped = play(samples['Debug skipped rows'])
  assert.equal(mission(skipped).count, 3)
  const tip = advise(skipped, samples['Debug skipped rows'], '')
  assert.match(tip.note, /2, 4, 6/)
  const fixed = compile(mp, tip.code, skipped)
  assert.deepEqual(
    fixed.filter((x) => x.kind === 'work').map((x) => x.value),
    ['1', '3', '5'],
  )
  assert.equal(mission(fixed.at(-1).state).stage, 'tilled')
})
test('a stopped harvest can resume from its first completed row', () => {
  const f = play([samples.Cultivate, samples['Plant wheat'], samples.Grow].join('\n'))
  const one = compile(mp, samples.Harvest, f).find((s) => s.kind === 'work').state
  assert.deepEqual(one.stubble, [0])
  assert.equal(one.rows[0], 'soil')
  const cultivated = play(samples.Cultivate, one)
  assert.deepEqual(cultivated.stubble, [])
  assert.deepEqual(one.stubble, [0])
  assert.equal(mission(one).stage, 'ripe')
  assert.equal(mission(one).count, 1)
  assert.equal(play(scriptFor(mission(one).stage), one).balance, 1850)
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
  assert.equal(farm.rows.length, 8)
  assert.equal(farm.balance, 650)
  assert.throws(() => play(samples['Engine upgrade'], farm))
  farm = play(samples['Full season'], farm)
  assert.equal(farm.balance, 1450)
  farm = play(samples['Engine upgrade'], farm)
  assert.ok(farm.turbo)
  assert.throws(() => play(samples['Engine upgrade'], farm))
  assert.throws(() => plan({ ...farm, balance: 600 }, 'expand', '', 1))
  assert.throws(() => plan({ ...farm, rows: Array(12).fill('soil'), balance: 2000 }, 'expand', '', 1))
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
  assert.equal(f.balance, 3050)
})

test('coach sends the snapshot and script, then returns an editable proposal', async () => {
  const { getAdvice } = await import('../src/game/gemini.server.ts')
  const input = {
    code: samples['Debug skipped rows'],
    image: 'c25hcHNob3Q=',
    question: 'Why gaps?',
    report: 'Rows 2, 4 and 6',
  }
  const expected = { code: samples.Cultivate, note: 'Remove the slice.' }
  const answer = await getAdvice(input, 'test-value', 'example', async (url, options) => {
    assert.ok(url.endsWith('/models/example:generateContent'))
    const parts = JSON.parse(options.body).contents[0].parts
    assert.equal(JSON.parse(parts[0].text).script, input.code)
    assert.deepEqual(parts[1].inlineData, { mimeType: 'image/jpeg', data: input.image })
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(expected) }] } }] })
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
