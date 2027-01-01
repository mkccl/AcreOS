import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'

import {
  clockTime,
  forecast,
  initial,
  needsWater,
  purchase,
  SHIFT_MINUTES,
} from '../src/game/farm.ts'
import {
  accept,
  canDeliver,
  capacity,
  deliver,
  marketPrice,
  stored,
  storeCrop,
} from '../src/game/market.ts'
import { timeline } from '../src/game/playback.ts'
import { compile, prepare } from '../src/game/python.ts'
import { daily, mission, samples } from '../src/game/scripts.ts'

const mp = await loadMicroPython()
const play = (farm, code, options) => compile(mp, code, farm, options).at(-1)?.state ?? farm
const ready = () => ({
  ...initial(),
  deliveries: 4,
  served: ['bakery', 'stand', 'grocer', 'bistro'],
  balance: 30_000,
  contract: null,
})
const schedule = (code, id = 0) => ({ name: 'Routine ' + id, fields: [id], code })
const twoFields = () => purchase(ready(), 0, 'field')

test('the in-game hints can complete the first three orders from scratch, including mixed crops', () => {
  let farm = initial()
  for (const id of ['bakery', 'grocer', 'bistro']) {
    if (!farm.contract) farm = accept(farm, id)
    for (let i = 0; i < 18 && !canDeliver(farm); i++) {
      const job = mission(farm)
      const next = play(farm, job.code)
      assert.notDeepEqual(next, farm, 'Stuck at ' + job.title)
      farm = next
      assert.equal(farm.missed, 0)
    }
    assert.equal(mission(farm).action, 'deliver')
    const shipped = play(farm, mission(farm).code)
    if (id === 'bakery') {
      assert.equal(farm.day, 2)
      assert.equal(shipped.balance, 1900)
    }
    farm = shipped
  }
  assert.deepEqual(farm.served, ['bakery', 'grocer', 'bistro'])
})

test('tool changes and actual passes consume a shift, with no free overtime', () => {
  assert.equal(clockTime(0), '06:00')
  assert.equal(clockTime(SHIFT_MINUTES), '18:00')
  const nearEnd = initial()
  nearEnd.fields[0].minutes = SHIFT_MINUTES - 36
  const ended = play(nearEnd, 'tractor.work(field.rows[0])')
  assert.equal(ended.fields[0].minutes, SHIFT_MINUTES)
  assert.throws(() => play(ended, 'tractor.work(field.rows[1])'), /18:00/)
  assert.throws(() => play(ended, 'tractor.attach("seeder")'), /18:00/)
  assert.equal(mission(ended).title, 'Start the next shift')
  const morning = play(ended, 'farm.wait()')
  assert.equal(morning.fields[0].minutes, 0)
  assert.equal(morning.fields[0].rows[0].state, 'tilled')
  const attached = play(morning, 'tractor.attach("seeder")\ntractor.attach("seeder")')
  assert.equal(attached.fields[0].minutes, 12)
  const turbo = play(purchase(initial(), 0, 'turbo'), samples.Cultivate)
  assert.equal(turbo.fields[0].minutes, 6 * 24)
})

test('corn pauses on dry nights, the sensor unlocks readings, and irrigation avoids a spray pass', () => {
  const grow = 'tractor.plant(field.rows[0], "corn")\nfarm.wait(2)'
  assert.throws(() => play(initial(), grow), /unlock/)
  const dry = play(ready(), grow)
  const row = dry.fields[0].rows[0]
  assert.equal(row.crop, 'corn')
  assert.equal(row.readyDay, 4)
  assert.ok(needsWater(row))
  assert.equal(mission(dry).title, 'Water the corn')
  const sensor = 'print(field.rows[0].moisture)'
  assert.throws(() => play(dry, sensor), /Line 1 .*sensor/)
  assert.equal(compile(mp, sensor, purchase(dry, 0, 'sensor')).at(-1).message, '10')
  const delayed = play(dry, 'farm.wait(3)')
  assert.equal(delayed.fields[0].rows[0].readyDay, 7)
  const watered = play(delayed, samples['Water corn'] + '\nfarm.wait(1)')
  assert.equal(watered.fields[0].rows[0].state, 'ripe')
  const irrigated = play(purchase(ready(), 0, 'irrigation'), grow + '\nfarm.wait()')
  assert.equal(irrigated.day, 4)
  assert.equal(irrigated.fields[0].rows[0].state, 'ripe')
  assert.equal(irrigated.fields[0].distance, 80)
  assert.equal(watered.fields[0].distance, 120)
  assert.equal(row.moisture, 10)
})

test('wide passes charge for both rows, use one pass, and harvest both or neither', () => {
  const pair = 'tractor.work_pair(field.rows[0])'
  assert.throws(() => play(ready(), pair), /wide implements/)
  const withGear = purchase(purchase(ready(), 0, 'wide'), 0, 'greenhouse')
  assert.throws(() => play(withGear, 'tractor.work_pair(field.rows[-1])'), /adjacent/)
  const prepped = play(withGear, samples['Wide passes'])
  assert.equal(prepped.fields[0].distance, 120)
  const ripe = play(
    prepped,
    'tractor.attach("seeder")\n' + pair + '\nfarm.wait()\ntractor.attach("harvester")',
  )
  assert.equal(ripe.balance, prepped.balance - 50)
  const full = { ...ripe, stock: { ...ripe.stock, corn: 21 } }
  assert.throws(() => play(full, pair), /Storage full/)
  assert.equal(full.harvests, 0)
  const harvested = play(ripe, pair)
  assert.equal(harvested.harvests, 2)
  assert.equal(harvested.stock.wheat, 4)
  assert.equal(harvested.fields[0].minutes, 48)
})

test('Python can route stock to the market and read a live deadline and outstanding order', () => {
  const source = [
    samples['Full season'],
    'assert farm.can_deliver and farm.due == 3',
    'assert farm.need("wheat") == 0',
    'assert farm.stock("wheat") == 6',
    'assert farm.storage_left == 18',
    'balance = farm.balance',
    'farm.sell("wheat", 2)',
    'assert farm.balance == balance + 2 * farm.price("wheat")',
    'assert not farm.can_deliver and farm.need("wheat") == 2',
  ].join('\n')
  const farm = play(initial(), source)
  assert.equal(farm.balance, 1100 + 2 * marketPrice('wheat', 2))
  assert.throws(() => play(farm, 'farm.deliver()'), /need 2 more/i)
  assert.throws(() => play(farm, 'farm.sell("wheat", -1)'), /positive/)
  assert.throws(() => play(farm, 'print(farm.price("pea"))'), /carrot/)
  assert.equal(compile(mp, 'print(farm.stock("wheat"))', farm)[0].message, '4')
})
test('each morning runs assigned code once in field order without changing the caller’s scope', () => {
  const programs = [
    schedule('x = 50\nprint(field.index, farm.day, farm.minutes_left)'),
    schedule('print(field.index, farm.day, farm.minutes_left)', 1),
  ]
  const steps = compile(mp, 'x = 7\nfarm.wait(2)\nprint(field.index, x)', twoFields(), {
    programs,
    fieldId: 1,
  })
  assert.deepEqual(
    steps.filter((s) => s.kind === 'print').map((s) => s.message),
    ['0 2 720', '1 2 720', '0 3 720', '1 3 720', '1 7'],
  )
  assert.deepEqual(
    steps.filter((s) => s.program).map((s) => s.field),
    [0, 1, 0, 1],
  )
})

test('a sensor error in a scheduled condition points to the condition, not the preceding command', () => {
  const code = [
    'print("Checking moisture")',
    'for row in field.rows:',
    '    if row.moisture < 30:',
    '        tractor.water(row)',
  ].join('\n')
  const result = compile(mp, 'farm.wait()', initial(), { programs: [schedule(code)] })
  assert.match(result.at(-1).message, /^Line 3 .*moisture sensor/)
  assert.throws(() => play(initial(), code), /^Error: Line 3 .*moisture sensor/)
})

test('broken daily scripts roll back independently, avoid nested waits, and keep the other tractor running', () => {
  for (const bad of [
    'farm.wait()',
    '1/0',
    'missing + 1',
    'tractor.work(field.rows[0])',
    'import js',
    'a =',
  ]) {
    const programs = [
      schedule('tractor.work(field.rows[0])\n' + bad),
      schedule('tractor.work(field.rows[1])', 1),
    ]
    const steps = compile(mp, 'farm.wait()\nprint(farm.day)', twoFields(), { programs })
    const after = steps.at(-1).state
    assert.equal(after.day, 2)
    assert.equal(after.fields[0].rows[0].state, 'soil')
    assert.equal(after.fields[1].rows[1].state, 'tilled')
    assert.equal(steps.filter((s) => s.error).length, 1)
    assert.equal(steps.find((s) => s.error).program, programs[0].name)
    assert.equal(steps.at(-1).message, '2')
  }
})

test('parallel replay saves only completed passes and matches the reserved budget at every day end', () => {
  const farm = purchase(twoFields(), 0, 'turbo')
  const programs = [schedule(samples.Cultivate), schedule(samples.Cultivate, 1)]
  const steps = compile(mp, 'farm.wait()', farm, { programs })
  const clips = timeline(farm, steps)
  const serial = timeline(
    farm,
    steps.map((s) => ({ ...s, program: undefined })),
  )
  assert.ok(clips.at(-1).end < serial.at(-1).end)
  const passes = clips.filter((c) => c.step.kind === 'work')
  assert.equal(passes[0].start, passes[1].start)
  assert.equal(passes[0].step.field, 0)
  assert.equal(passes[1].step.field, 1)
  assert.deepEqual(
    passes[0].step.state.fields.map((f) => f.distance),
    [40, 0],
  )
  assert.deepEqual(
    passes[1].step.state.fields.map((f) => f.distance),
    [40, 40],
  )
  assert.deepEqual(clips.at(-1).step.state, steps.at(-1).state)
  assert.deepEqual(
    farm.fields.map((f) => f.distance),
    [0, 0],
  )
})

test('a farm funded by playing can meet the 100-crate deadline and supply all seven buyers', () => {
  let farm = initial()
  const programs = ['wheat', 'carrot', 'corn'].map((crop, i) =>
    schedule(daily.replace('crop = "wheat"', 'crop = "' + crop + '"'), i),
  )
  function next() {
    const steps = compile(mp, 'farm.wait(1)', farm, {
      programs: programs.slice(0, farm.fields.length),
    })
    const clips = timeline(farm, steps)
    for (const { step } of clips) {
      assert.ok(!step.error, step.message)
      assert.ok(step.state.balance >= 0)
      assert.ok(stored(step.state) <= capacity(step.state))
    }
    assert.deepEqual(clips.at(-1).step.state, steps.at(-1).state)
    farm = clips.at(-1).step.state
  }
  // Start with the same four orders and suggested scripts available in the UI.
  for (const id of ['bakery', 'grocer', 'bistro', 'stand']) {
    if (!farm.contract) farm = accept(farm, id)
    for (let i = 0; i < 18 && !canDeliver(farm); i++) farm = play(farm, mission(farm).code)
    farm = deliver(farm)
  }
  assert.equal(farm.day, 9)
  assert.equal(farm.balance, 4910)
  assert.throws(() => purchase(initial(), 0, 'field'), /2 different buyers/)
  for (const item of ['silo', 'wide', 'expand']) farm = purchase(farm, 0, item)

  // Keep the grain buyer's quota in reserve and sell the excess for land and equipment.
  const sellSurplus = (target) =>
    daily +
    '\nlimit = ' +
    target +
    '\nif farm.stock("wheat") > limit:\n    farm.sell("wheat", farm.stock("wheat") - limit)'
  programs[0].code = sellSurplus(30)
  for (let day = 0; day < 15; day++) {
    if (day === 5) farm = purchase(purchase(farm, 0, 'expand'), 0, 'expand')
    if (!farm.contract && (farm.availableFrom.grain ?? 0) <= farm.day) farm = accept(farm, 'grain')
    next()
  }
  assert.equal(farm.deliveries, 7)
  assert.equal(farm.served.length, 5)
  for (const item of ['field', 'field', 'expand', 'turbo']) {
    farm = purchase(farm, farm.fields.length - 1, item)
  }
  programs[0].code = sellSurplus(40)
  farm = accept(farm, 'distributor')
  const due = farm.contract.due
  for (let day = 1; day < 14; day++) next()
  assert.equal(farm.day, due)
  assert.equal(farm.contract, null)
  assert.equal(farm.deliveries, 8)
  assert.equal(farm.balance, 29322)
  assert.deepEqual(farm.stock, { wheat: 0, carrot: 6, corn: 2 })

  // The new fleet can also sustain an automatic pickup every three days.
  farm = accept(farm, 'supermarket')
  for (let day = 0; day < 6; day++) next()
  assert.equal(farm.served.length, 7)
  assert.equal(farm.deliveries, 10)
  assert.equal(farm.missed, 0)
  assert.equal(farm.contract.due, farm.day + 3)
})
test('command limits abort the entire manual plan, even when a scheduled script hits the limit', () => {
  const farm = purchase(twoFields(), 0, 'silo')
  const programs = [schedule(daily), schedule(daily, 1)]
  assert.throws(() => compile(mp, 'farm.wait(12)', farm, { programs }), /300 commands/)
  assert.equal(farm.day, 1)
  assert.equal(farm.harvests, 0)
  assert.throws(
    () =>
      compile(
        mp,
        'try:\n    for i in range(310):\n        print(i)\nexcept ValueError:\n    pass',
        farm,
      ),
    /300 commands/,
  )
})

test('farm errors can be handled in Python and line numbers include inline loops', () => {
  const farm = play(
    initial(),
    [
      'try:',
      '    tractor.harvest(field.rows[0])',
      'except ValueError:',
      '    tractor.cultivate(field.rows[0])',
      'try:',
      '    print(farm.price("bad"))',
      'except ValueError:',
      '    print(farm.day)',
    ].join('\n'),
  )
  assert.equal(farm.fields[0].rows[0].state, 'tilled')
  assert.throws(() => play(farm, 'for row in field.rows: tractor.work(row)'), /Line 1 .*tilled/)
  const till = compile(mp, 'for row in field.rows: tractor.work(row)', initial())
  assert.ok(till.every((step) => step.line === 1))
})

test('a blocked routine names the constraint instead of reporting idle success', () => {
  const full = play(initial(), [samples.Cultivate, samples['Plant wheat']].join('\n'))
  full.stock.wheat = 24
  full.contract = null
  const steps = compile(mp, 'farm.wait()', full, { programs: [schedule(daily)] })
  assert.match(steps.at(-1).message, /Storage full/)
  assert.ok(steps.at(-1).error)
  const tilled = play(initial(), samples.Cultivate)
  const locked = compile(mp, samples['Plant corn'], tilled)
  assert.match(locked.at(-1).message, /Supply 2 different buyers/)
})

test('a pending deadline sends the player to a different field with ready crates', () => {
  const farm = accept(twoFields(), 'bakery')
  const sown = play(farm, [samples.Cultivate, samples['Plant wheat']].join('\n'), { fieldId: 1 })
  const waiting = play(sown, 'farm.wait(2)\ntractor.plant(field.rows[0])')
  assert.equal(waiting.day, waiting.contract.due)
  assert.equal(mission(waiting, 0).target, 1)
  const harvested = play(waiting, mission(waiting, 1).code, { fieldId: 1 })
  assert.equal(mission(harvested, 0).action, 'deliver')
})

test('wide implements increase actual suggested and automated throughput, including mixed sowing', () => {
  const farm = purchase(accept(ready(), 'bistro'), 0, 'wide')
  const prepared = play(farm, mission(farm).code)
  assert.equal(prepared.fields[0].distance, 120)
  const sown = play(prepared, mission(prepared).code)
  assert.equal(sown.fields[0].distance, 240)
  assert.deepEqual(
    sown.fields[0].rows.map((r) => r.crop),
    ['carrot', 'carrot', 'carrot', 'carrot', 'wheat', 'wheat'],
  )
  let large = purchase(ready(), 0, 'wide')
  for (let i = 0; i < 3; i++) large = purchase(large, 0, 'expand')
  const result = play(large, 'farm.wait(3)', { programs: [schedule(daily)] })
  assert.equal(result.harvests, 24)
  assert.ok(result.fields[0].minutes <= SHIFT_MINUTES)
})
test('forecasts count actual yields across fields and separate dry or late crops from stored crates', () => {
  const farm = accept(purchase(twoFields(), 1, 'greenhouse'), 'supermarket')
  const sown = play(farm, 'tractor.plant(field.rows[0], "corn")', { fieldId: 1 })
  const one = storeCrop(sown, 'corn', 1)
  const dry = play(one, 'farm.wait(2)')
  assert.deepEqual(forecast(dry, 'corn'), {
    needed: 5,
    packed: 1,
    ripe: 0,
    growing: 2,
    dry: 1,
    late: 0,
    shortage: 2,
    sowBy: 1,
  })
  assert.equal(mission(dry, 1).title, 'Water the corn')
  const wilted = play(dry, 'farm.wait()')
  assert.equal(forecast(wilted, 'corn').late, 2)
  assert.equal(forecast(wilted, 'corn').shortage, 4)
  const onTime = play(dry, 'tractor.water(field.rows[0])\nfarm.wait()', { fieldId: 1 })
  assert.equal(forecast(onTime, 'corn').ripe, 2)
  assert.equal(forecast(onTime, 'corn').packed, 1)
})

test('a fully stocked recurring order waits for its next window instead of planting surplus', () => {
  const f = accept(ready(), 'supermarket')
  const next = deliver(storeCrop(storeCrop(f, 'carrot', 10), 'corn', 10))
  assert.equal(mission(next).title, 'Wait for pickup')
  assert.equal(mission(next).code, samples.Grow)
  assert.equal(mission(play(next, 'farm.wait(4)')).action, 'deliver')
})

test('the assignment check recognizes a wait call, including whitespace, but allows comments and strings', () => {
  assert.throws(() => prepare(samples['Full season'], true), /Daily scripts cannot/)
  assert.throws(() => prepare('farm . wait(1)', true), /Daily scripts cannot/)
  assert.doesNotThrow(() => prepare('print("farm.wait(1)")\n# farm.wait(1)', true))
  assert.doesNotThrow(() => prepare(samples['Full season']))
})
test('scanning with can_work skips ineligible rows without stopping the morning schedule', () => {
  const code = [
    'tractor.attach("harvester")',
    'for row in field.rows:',
    '    if tractor.can_work(row):',
    '        tractor.work(row)',
  ].join('\n')
  const sown = play(ready(), 'tractor.plant(field.rows[1], "carrot")')
  const steps = compile(mp, 'farm.wait(2)', sown, { programs: [schedule(code)] })
  assert.ok(!steps.some((s) => s.error))
  assert.equal(steps.at(-1).state.stock.carrot, 1)
  assert.throws(() => play(sown, 'tractor.harvest(field.rows[0])'), /Row 1 is soil/)
})
