import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'

import {
  clockTime,
  equipTractor,
  tractorName,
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
import { parseFarm } from '../src/lib/saves.ts'

const mp = await loadMicroPython()
const play = (farm, code, options) => compile(mp, code, farm, options).at(-1)?.state ?? farm
const sow = (index, crop) =>
  [
    'row = field.rows[' + index + ']',
    'tractor.drive_to_field()',
    'tractor.move(row)',
    pass('tractor.cultivate(row)'),
    'tractor.park()',
    'tractor.attach(Attachment.Seeder)',
    'tractor.drive_to_field()',
    'tractor.move(row)',
    pass('tractor.plant(row, Crop.' + crop + ')'),
  ].join('\n')
const ready = () => ({
  ...initial(),
  deliveries: 4,
  served: ['bakery', 'stand', 'grocer', 'bistro'],
  balance: 30_000,
  contract: null,
})
const schedule = (code, id = 0) => ({ name: 'Routine ' + id, fields: [id], code })
const twoFields = () => purchase(ready(), 0, 'field')

const pass = (action = 'tractor.work()') =>
  'for direction in tractor.route:\n    tractor.move(direction)\n    ' + action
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
  const nearEnd = play(initial(), 'tractor.drive_to_field()')
  nearEnd.fields[0].minutes = SHIFT_MINUTES - 36
  const ended = play(nearEnd, pass())
  assert.equal(ended.fields[0].minutes, SHIFT_MINUTES)
  assert.throws(
    () => play(ended, 'tractor.move(Direction.Down)\ntractor.work(field.rows[1])'),
    /18:00/,
  )
  assert.throws(() => play(ended, 'tractor.park()'), /18:00/)
  assert.equal(mission(ended).title, 'Start the next shift')
  const morning = play(ended, 'farm.wait()')
  assert.equal(morning.fields[0].minutes, 0)
  assert.equal(morning.fields[0].rows[0].state, 'tilled')
  const attached = play(
    morning,
    'tractor.park()\ntractor.attach(Attachment.Seeder)\ntractor.attach(Attachment.Seeder)',
  )
  assert.equal(attached.fields[0].minutes, 12)
  const turbo = play(purchase(initial(), 0, 'turbo'), samples.Cultivate)
  assert.equal(turbo.fields[0].minutes, 8 + 6 * 24)
})

test('corn pauses on dry nights, the sensor unlocks readings, and irrigation avoids a spray pass', () => {
  const grow = sow(0, 'Corn') + '\nfarm.wait(2)'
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
  const pair = pass('tractor.work_pair(field.rows[0])')
  assert.throws(() => play(ready(), 'tractor.drive_to_field()\n' + pair), /wide implements/)
  const withGear = purchase(purchase(ready(), 0, 'wide'), 0, 'greenhouse')
  assert.throws(
    () => play(withGear, 'tractor.drive_to_field()\ntractor.work_pair(field.rows[-1])'),
    /adjacent/,
  )
  const prepped = play(withGear, samples['Wide passes'])
  assert.equal(prepped.fields[0].distance, 120)
  const ripe = play(
    prepped,
    'tractor.park()\ntractor.attach(Attachment.Seeder)\ntractor.drive_to_field()\n' +
      pair +
      '\nfarm.wait()\ntractor.park()\ntractor.attach(Attachment.Harvester)\ntractor.drive_to_field()',
  )
  assert.equal(ripe.balance, prepped.balance - 50)
  const full = { ...ripe, stock: { ...ripe.stock, corn: 21 } }
  assert.throws(() => play(full, pair), /Storage full/)
  assert.equal(full.harvests, 0)
  const harvested = play(ripe, pair)
  assert.equal(harvested.harvests, 2)
  assert.equal(harvested.stock.wheat, 4)
  assert.equal(harvested.fields[0].minutes, 56)
})

test('Python can route stock to the market and read a live deadline and outstanding order', () => {
  const source = [
    samples['Full season'],
    'assert farm.can_deliver and farm.due == 3',
    'assert farm.need(Crop.Wheat) == 0',
    'assert farm.stock(Crop.Wheat) == 6',
    'assert farm.storage_left == 18',
    'balance = farm.balance',
    'farm.sell(Crop.Wheat, 2)',
    'assert farm.balance == balance + 2 * farm.price(Crop.Wheat)',
    'assert not farm.can_deliver and farm.need(Crop.Wheat) == 2',
  ].join('\n')
  const farm = play(initial(), source)
  assert.equal(farm.balance, 1100 + 2 * marketPrice('wheat', 2))
  assert.throws(() => play(farm, 'farm.deliver()'), /need 2 more/i)
  assert.throws(() => play(farm, 'farm.sell(Crop.Wheat, -1)'), /positive/)
  assert.throws(() => play(farm, 'print(farm.price("pea"))'), /Crop\.Carrot/)
  assert.equal(compile(mp, 'print(farm.stock(Crop.Wheat))', farm)[0].message, '4')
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
      schedule('tractor.drive_to_field()\n' + pass() + '\n' + bad),
      schedule('tractor.drive_to_field()\ntractor.move(Direction.Down)\n' + pass(), 1),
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
    [8, 0],
  )
  assert.deepEqual(
    passes[1].step.state.fields.map((f) => f.distance),
    [8, 8],
  )
  assert.deepEqual(clips.at(-1).step.state, steps.at(-1).state)
  assert.deepEqual(
    farm.fields.map((f) => f.distance),
    [0, 0],
  )
})

test('a farm funded by playing can meet the 100-crate deadline and supply all seven buyers', () => {
  let farm = initial()
  const programs = ['Wheat', 'Carrot', 'Corn'].map((crop, i) =>
    schedule(daily.replace('crop = Crop.Wheat', 'crop = Crop.' + crop), i),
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
    '\nif farm.stock(Crop.Wheat) > limit:\n    farm.sell(Crop.Wheat, farm.stock(Crop.Wheat) - limit)'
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
      'tractor.drive_to_field()',
      'try:',
      '    tractor.harvest(field.rows[0])',
      'except ValueError:',
      '    for direction in tractor.route:',
      '        tractor.move(direction)',
      '        tractor.cultivate(field.rows[0])',
      'try:',
      '    print(farm.price("bad"))',
      'except ValueError:',
      '    print(farm.day)',
    ].join('\n'),
  )
  assert.equal(farm.fields[0].rows[0].state, 'tilled')
  assert.throws(() => play(farm, 'for row in field.rows: tractor.work(row)'), /Line 1 .*tilled/)
  const till = compile(
    mp,
    'for direction in tractor.route: tractor.move(direction); tractor.work()',
    play(initial(), 'tractor.drive_to_field()'),
  )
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
  const waiting = play(sown, 'farm.wait(2)\n' + sow(0, 'Wheat'))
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
  const sown = play(farm, sow(0, 'Corn'), { fieldId: 1 })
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
  const onTime = play(
    dry,
    'tractor.park()\ntractor.attach(Attachment.Sprayer)\ntractor.drive_to_field()\n' +
      pass('tractor.water(field.rows[0])') +
      '\nfarm.wait()',
    { fieldId: 1 },
  )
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
    'tractor.park()',
    'tractor.attach(Attachment.Harvester)',
    'tractor.drive_to_field()',
    'for row in field.rows:',
    '    tractor.move(row)',
    '    if tractor.can_work(row):',
    '        for direction in tractor.route:',
    '            tractor.move(direction)',
    '            tractor.work(row)',
  ].join('\n')
  const sown = play(ready(), sow(1, 'Carrot'))
  const steps = compile(mp, 'farm.wait(2)', sown, { programs: [schedule(code)] })
  assert.ok(!steps.some((s) => s.error))
  assert.equal(steps.at(-1).state.stock.carrot, 1)
  assert.throws(
    () =>
      play(
        sown,
        'tractor.park()\ntractor.attach(Attachment.Harvester)\ntractor.drive_to_field()\ntractor.harvest(field.rows[0])',
      ),
    /Row 1 is soil/,
  )
})

test('one A84 needs explicit trips and the entrance is a resumable stop before any pass', () => {
  const farm = initial()
  assert.equal(farm.fields.length, 1)
  const steps = compile(
    mp,
    [
      'assert tractor.in_garage and not tractor.in_field',
      'assert tractor.change_minutes == 4',
      'tractor.drive_to_field()',
      'assert tractor.in_field and not tractor.in_garage',
      'tractor.drive_to_field()',
      'tractor.move(field.rows[2])',
      pass(),
      'assert tractor.change_minutes == 12',
      'tractor.park()',
      'tractor.attach(Attachment.Seeder)',
      'tractor.drive_to_field()',
      'tractor.move(field.rows[2])',
      pass(),
    ].join('\n'),
    farm,
  ).filter((s) => s.kind !== 'move' && (s.kind !== 'work' || !s.state.fields[0].rows[2].progress))
  assert.deepEqual(
    steps.map((s) => s.kind),
    ['drive', 'work', 'park', 'attach', 'drive', 'work'],
  )
  const [arrived, outside, parked, changed, returned, planted] = steps.map((s) => s.state.fields[0])
  assert.deepEqual(
    [arrived.last, outside.last, parked.last, changed.last, returned.last, planted.last],
    ['entrance', 2, -1, -1, 'entrance', 2],
  )
  assert.deepEqual(arrived.rows, farm.fields[0].rows)
  assert.equal(parked.tool, 'cultivator')
  assert.equal(changed.tool, 'seeder')
  assert.deepEqual(parked.rows, outside.rows)
  assert.deepEqual(
    steps.map((s) => s.state.fields[0].minutes),
    [8, 44, 52, 56, 64, 100],
  )
  assert.equal(planted.lastDirection, 1)
  assert.equal(planted.rows[2].state, 'growing')
  assert.deepEqual(play(steps[4].state, 'tractor.move(field.rows[2])\n' + pass()), steps[5].state)
  assert.throws(() => play(steps[3].state, 'tractor.plant(field.rows[2])'), /drive_to_field/)
})

test('parked tractors cannot work, and one field cannot dispatch another tractor', () => {
  const farm = purchase(twoFields(), 0, 'wide')
  for (const command of ['work', 'work_pair', 'cultivate']) {
    assert.throws(() => play(farm, 'tractor.' + command + '(field.rows[0])'), /drive_to_field/)
  }
  play(farm, 'assert not tractor.can_work(field.rows[0], pair=True)')
  const away = play(farm, 'tractor.drive_to_field()', { fieldId: 1 })
  assert.deepEqual(
    away.fields.map((f) => f.last),
    [-1, 'entrance'],
  )
  assert.throws(() => play(away, 'tractor.work(field.rows[0])'), /drive_to_field/)
  assert.throws(() => play(away, 'tractor.attach(Attachment.Seeder)', { fieldId: 1 }), /park/)
  assert.equal(play(away, 'tractor.park()', { fieldId: 1 }).fields[1].last, -1)
  farm.fields[0].minutes = SHIFT_MINUTES - 7
  assert.throws(() => play(farm, 'tractor.drive_to_field()'), /18:00/)
})

test('parking folds wide implements and neither repeat parking nor the current tool causes another trip', () => {
  const wide = purchase(ready(), 0, 'wide')
  const outside = play(
    wide,
    'tractor.drive_to_field()\ntractor.move(field.rows[2])\n' +
      pass('tractor.work_pair(field.rows[2])'),
  )
  assert.deepEqual(play(outside, 'tractor.attach("cultivator")'), outside)
  const steps = compile(mp, 'tractor.park()\ntractor.park()\ntractor.attach("sprayer")', outside)
  assert.deepEqual(
    steps.map((s) => s.kind),
    ['park', 'attach'],
  )
  assert.equal(steps[0].state.fields[0].lastPair, false)
  assert.equal(steps[1].state.fields[0].minutes, 56)
  assert.equal(steps[1].state.fields[0].wide, true)
})

test('switches in the field require an explicit park, even in helpers and scheduled scripts', () => {
  const farm = play(initial(), 'tractor.drive_to_field()\n' + pass())
  for (const command of [
    'tractor.attach("seeder")',
    'tractor.plant(field.rows[0])',
    'tractor.harvest(field.rows[0])',
    'tractor.water(field.rows[0])',
  ]) {
    assert.throws(() => play(farm, command), /Line 1 .*tractor\.park\(\)/)
  }
  const scheduled = compile(mp, 'farm.wait()', farm, {
    programs: [schedule('tractor.attach("seeder")')],
  })
  assert.equal(scheduled.at(-1).error, true)
  assert.match(scheduled.at(-1).message, /tractor\.park\(\)/)
  assert.equal(scheduled.at(-1).state.fields[0].last, 0)
  assert.equal(scheduled.at(-1).state.fields[0].tool, 'cultivator')
  assert.throws(() => play(initial(), 'tractor.plant(field.rows[0])'), /Cultivate the row first/)
  const seeded = play(
    farm,
    'tractor.park()\ntractor.attach(Attachment.Seeder)\ntractor.drive_to_field()\n' +
      pass('tractor.plant(field.rows[0])'),
  )
  assert.throws(() => play(seeded, 'tractor.cultivate(field.rows[1])'), /tractor\.park\(\)/)
  const continued = compile(mp, samples['Plant wheat'], seeded)
  assert.ok(!continued.some((step) => step.kind === 'park'))
})

test('catching a tool error leaves the tractor outside with the full return trip still available', () => {
  const farm = play(initial(), 'tractor.drive_to_field()\n' + pass())
  farm.fields[0].minutes = SHIFT_MINUTES - 8
  const script =
    'try:\n    tractor.attach("seeder")\nexcept ValueError:\n    print(tractor.in_garage)'
  const steps = compile(mp, script, farm)
  assert.deepEqual(
    steps.map((s) => s.message),
    ['False'],
  )
  assert.deepEqual(steps[0].state, farm)
  assert.equal(play(farm, 'tractor.park()').fields[0].minutes, SHIFT_MINUTES)
})

test('model unlocks respect the whole seed reserve and are shared across independent fields', () => {
  const farm = { ...twoFields(), balance: 2799 }
  assert.throws(() => equipTractor(farm, 1, 'compact'), /Keep \$300.*\$1 more/)
  assert.throws(() => equipTractor(farm, 2, 'a84'), /owned field/)
  assert.throws(() => equipTractor(farm, 0, 'unknown'), /tractor/)
  const bought = equipTractor({ ...farm, balance: 2800 }, 1, 'compact')
  assert.equal(bought.balance, 300)
  assert.equal(tractorName(bought.fields[0]), 'A84–01')
  assert.equal(tractorName(bought.fields[1]), 'C65–02')
  const shared = equipTractor({ ...bought, balance: 0 }, 0, 'compact')
  assert.equal(shared.balance, 0)
  assert.deepEqual(shared.ownedTractors, ['a84', 'compact'])
  assert.equal(tractorName(shared.fields[0]), 'C65–01')
  assert.equal(equipTractor(shared, 1, 'a84').balance, 0)
  const heavy = equipTractor(ready(), 0, 'heavy')
  assert.equal(heavy.balance, 18000)
  assert.equal(purchase(heavy, 0, 'field').fields[1].tractor, 'a84')
})

test('Python reads actual model, pass, fuel and tool-change costs before and after upgrades', () => {
  for (const [model, code, minutes, travel, attach, litres, turbo] of [
    ['a84', 'A84', 36, 8, 4, 2, 24],
    ['compact', 'C65', 30, 4, 2, 1, 20],
    ['heavy', 'H180', 24, 10, 5, 4, 16],
  ]) {
    const farm = equipTractor(ready(), 0, model)
    const result = play(
      farm,
      [
        'assert tractor.model == TractorModel.' + code,
        'assert tractor.attach_minutes == ' + attach,
        'assert tractor.pass_minutes == ' + minutes,
        'assert tractor.fuel_per_pass == ' + litres,
        'tractor.drive_to_field()',
        pass(),
        'assert tractor.travel_minutes == ' + travel,
        'tractor.park()',
        'tractor.attach(Attachment.Seeder)',
        'tractor.attach(Attachment.Seeder)',
        'assert tractor.fuel == ' + (60 - litres),
        'farm.upgrade()',
        'assert tractor.pass_minutes == ' + turbo,
        'tractor.drive_to_field()',
        pass(),
      ].join('\n'),
    )
    assert.equal(result.fields[0].minutes, minutes + attach + 3 * travel + turbo)
    assert.equal(result.fields[0].fuel, 60 - litres * 2)
  }
})

test('compact stores wide gear and leaves the shift, tool, engine and previously worked pair intact', () => {
  const compact = equipTractor(ready(), 0, 'compact')
  assert.throws(() => purchase(compact, 0, 'wide'), /Equip/)
  const farm = purchase(purchase({ ...initial(), balance: 10000 }, 0, 'turbo'), 0, 'wide')
  const pair = pass('tractor.work_pair(field.rows[0])')
  const prepared = play(farm, 'tractor.drive_to_field()\n' + pair)
  const switched = equipTractor(prepared, 0, 'compact')
  assert.deepEqual(switched.fields[0], { ...prepared.fields[0], tractor: 'compact' })
  assert.throws(() => play(switched, pair), /cannot use wide/)
  play(switched, 'assert not field.wide\nassert not tractor.can_work(field.rows[0], pair=True)')
  assert.doesNotMatch(mission(switched).code, /work_pair/)
  const restored = equipTractor(switched, 0, 'a84')
  assert.deepEqual(restored.fields, prepared.fields)
  const after = play(
    restored,
    'assert field.wide\ntractor.park()\ntractor.attach(Attachment.Seeder)\ntractor.drive_to_field()\n' +
      pair,
  )
  assert.equal(after.fields[0].minutes, 76)
  assert.equal(after.fields[0].fuel, 56)
})

test('a fuel stop counts toward shift limits, previews and playback, even after switching models', () => {
  const farm = play({ ...initial(), balance: 15000 }, 'tractor.drive_to_field()')
  farm.fields[0].fuel = 3
  farm.fields[0].minutes = SHIFT_MINUTES - 35
  const heavy = equipTractor(farm, 0, 'heavy')
  const work = pass()
  play(heavy, 'assert tractor.pass_minutes == 36\nassert not tractor.can_work(field.rows[0])')
  assert.throws(() => play(heavy, work), /18:00/)
  assert.equal(mission(heavy).title, 'Start the next shift')
  heavy.fields[0].minutes--
  const steps = compile(mp, work, heavy)
  const result = steps.at(-1).state
  assert.match(steps[0].message, /Refueled/)
  assert.equal(timeline(heavy, steps).at(-1).end, 3600)
  assert.equal(result.fields[0].minutes, SHIFT_MINUTES)
  assert.equal(result.fields[0].fuel, 56)
  assert.equal(result.balance, heavy.balance)
  assert.equal(play(result, 'farm.wait()').fields[0].fuel, 60)
})

test('scheduled compact and heavy tractors use their own fuel and wide capability in parallel', () => {
  let farm = purchase(purchase(twoFields(), 0, 'wide'), 1, 'wide')
  farm = equipTractor(equipTractor(farm, 0, 'compact'), 1, 'heavy')
  const steps = compile(mp, 'farm.wait()', farm, {
    programs: [schedule(daily), schedule(daily, 1)],
  })
  const clips = timeline(farm, steps)
  assert.ok(steps.every((step) => !step.error))
  const result = steps.at(-1).state
  assert.deepEqual(clips.at(-1).step.state, result)
  const [small, large] = result.fields
  assert.equal(small.minutes, 12 * 30 + 14)
  assert.equal(small.fuel, 48)
  assert.equal(large.minutes, 6 * 24 + 35)
  assert.equal(large.fuel, 36)
  assert.equal(large.lastPair, true)
  assert.equal(small.lastPair, false)
  assert.ok(result.fields.every((f) => f.rows.every((row) => row.state === 'growing')))
})

test('wide harvester reports actual mixed, same-crop and single-row yields with and without greenhouse', () => {
  function ripePair(first, second, { greenhouse = false } = {}) {
    let farm = purchase(ready(), 0, 'wide')
    if (greenhouse) farm = purchase(farm, 0, 'greenhouse')
    const waitDays = first === 'Corn' || second === 'Corn' ? 3 : 2
    if (waitDays === 3) farm = purchase(farm, 0, 'irrigation')
    return play(
      farm,
      [
        'tractor.drive_to_field()',
        pass('tractor.work_pair(field.rows[0])'),
        'tractor.park()',
        'tractor.attach(Attachment.Seeder)',
        'tractor.drive_to_field()',
        pass('tractor.plant(field.rows[0], Crop.' + first + ')'),
        'tractor.move(field.rows[1])',
        pass('tractor.plant(field.rows[1], Crop.' + second + ')'),
        'farm.wait(' + waitDays + ')',
        'tractor.park()',
        'tractor.attach(Attachment.Harvester)',
        'tractor.drive_to_field()',
        'tractor.move(field.rows[0])',
      ].join('\n'),
    )
  }

  const pairCode = pass('tractor.work_pair(field.rows[0])')
  const singleCode = pass('tractor.work(field.rows[0])')

  // Mixed crops without greenhouse.
  const mixed = ripePair('Wheat', 'Carrot')
  const mixedSteps = compile(mp, pairCode, mixed)
  const mixedClips = timeline(mixed, mixedSteps)
  assert.deepEqual(
    mixedClips.map((c) => c.step.message),
    [
      'Rows 1–2 · 1/5 sections',
      'Rows 1–2 · 2/5 sections',
      'Rows 1–2 · 3/5 sections',
      'Rows 1–2 · 4/5 sections',
      'Rows 1–2 · +1 Wheat, +1 Carrots',
    ],
  )
  for (const clip of mixedClips.slice(0, -1)) {
    assert.deepEqual(clip.step.state.stock, { wheat: 0, carrot: 0, corn: 0 })
    assert.equal(clip.step.state.harvests, 0)
  }
  const mixedFinal = mixedClips.at(-1).step.state
  assert.deepEqual(mixedFinal, mixedSteps.at(-1).state)
  assert.deepEqual(mixedFinal.stock, { wheat: 1, carrot: 1, corn: 0 })
  assert.equal(mixedFinal.harvests, 2)
  assert.equal(mixedFinal.balance, mixed.balance)
  assert.deepEqual(mixedFinal.fields[0].stubble, [0])
  assert.equal(mixedFinal.fields[0].minutes, mixed.fields[0].minutes + 36)

  // Mixed crops in another order with greenhouse.
  const mixedGh = ripePair('Carrot', 'Corn', { greenhouse: true })
  const mixedGhSteps = compile(mp, pairCode, mixedGh)
  const mixedGhClips = timeline(mixedGh, mixedGhSteps)
  assert.equal(mixedGhSteps.at(-1).message, 'Rows 1–2 · +2 Carrots, +2 Corn')
  assert.equal(mixedGhClips.at(-1).step.message, 'Rows 1–2 · +2 Carrots, +2 Corn')
  assert.deepEqual(mixedGhClips.at(-1).step.state.stock, { wheat: 0, carrot: 2, corn: 2 })
  assert.equal(mixedGhClips.at(-1).step.state.harvests, 2)
  assert.deepEqual(mixedGhClips.at(-1).step.state.fields[0].stubble, [1])

  // Same-crop wide passes preserve existing reporting.
  const same = ripePair('Wheat', 'Wheat')
  const sameClips = timeline(same, compile(mp, pairCode, same))
  assert.equal(sameClips.at(-1).step.message, 'Rows 1–2 · +2 Wheat')
  assert.deepEqual(sameClips.at(-1).step.state.stock, { wheat: 2, carrot: 0, corn: 0 })

  const sameGh = ripePair('Wheat', 'Wheat', { greenhouse: true })
  const sameGhClips = timeline(sameGh, compile(mp, pairCode, sameGh))
  assert.equal(sameGhClips.at(-1).step.message, 'Rows 1–2 · +4 Wheat')
  assert.deepEqual(sameGhClips.at(-1).step.state.stock, { wheat: 4, carrot: 0, corn: 0 })

  // Single-row harvests preserve existing reporting.
  const oneClips = timeline(mixed, compile(mp, singleCode, mixed))
  assert.equal(oneClips.at(-1).step.message, 'Row 1 · +1 Wheat')
  assert.deepEqual(oneClips.at(-1).step.state.stock, { wheat: 1, carrot: 0, corn: 0 })

  const oneGhClips = timeline(mixedGh, compile(mp, singleCode, mixedGh))
  assert.equal(oneGhClips.at(-1).step.message, 'Row 1 · +2 Carrots')
  assert.deepEqual(oneGhClips.at(-1).step.state.stock, { wheat: 0, carrot: 2, corn: 0 })
})

test('mixed wide harvest preserves counts across retraced sections, mid-pair reload and final timeline', () => {
  const farm = purchase(purchase(ready(), 0, 'wide'), 0, 'greenhouse')
  const ripe = play(
    farm,
    [
      'tractor.drive_to_field()',
      pass('tractor.work_pair(field.rows[0])'),
      'tractor.park()',
      'tractor.attach(Attachment.Seeder)',
      'tractor.drive_to_field()',
      pass('tractor.plant(field.rows[0], Crop.Wheat)'),
      'tractor.move(field.rows[1])',
      pass('tractor.plant(field.rows[1], Crop.Carrot)'),
      'farm.wait(2)',
      'tractor.park()',
      'tractor.attach(Attachment.Harvester)',
      'tractor.drive_to_field()',
      'tractor.move(field.rows[0])',
    ].join('\n'),
  )

  const partialSteps = compile(
    mp,
    [
      'tractor.move(Direction.Right)',
      'tractor.work_pair(field.rows[0])',
      'tractor.move(Direction.Right)',
      'tractor.work_pair(field.rows[0])',
      'tractor.move(Direction.Left)',
      'tractor.work_pair(field.rows[0])',
    ].join('\n'),
    ripe,
  )
  const partialClips = timeline(ripe, partialSteps)
  assert.deepEqual(
    partialClips.map((c) => c.step.message),
    ['Rows 1–2 · 1/5 sections', 'Rows 1–2 · 2/5 sections', 'Rows 1–2 · Section 2 already worked'],
  )
  const mid = partialClips.at(-1).step.state
  assert.deepEqual(mid.stock, { wheat: 0, carrot: 0, corn: 0 })
  assert.equal(mid.harvests, 0)

  // Save and reload mid-pair, then retrace once more before finishing the route.
  const reloaded = parseFarm(
    JSON.stringify({
      name: 'Meadow',
      createdAt: 1,
      lastPlayedAt: 2,
      progress: { farm: mid, code: '', speed: 5, follow: true },
    }),
  ).progress.farm

  const resumeSteps = compile(
    mp,
    [
      'tractor.move(Direction.Right)',
      'tractor.work_pair(field.rows[0])',
      pass('tractor.work_pair(field.rows[0])'),
    ].join('\n'),
    reloaded,
  )
  const resumeClips = timeline(reloaded, resumeSteps)
  assert.deepEqual(
    resumeClips.map((c) => c.step.message),
    [
      'Rows 1–2 · Section 2 already worked',
      'Rows 1–2 · 3/5 sections',
      'Rows 1–2 · 4/5 sections',
      'Rows 1–2 · +2 Wheat, +2 Carrots',
    ],
  )
  for (const clip of resumeClips.slice(0, -1)) {
    assert.deepEqual(clip.step.state.stock, { wheat: 0, carrot: 0, corn: 0 })
    assert.equal(clip.step.state.harvests, 0)
  }
  const done = resumeClips.at(-1).step.state
  assert.deepEqual(done, resumeSteps.at(-1).state)
  assert.deepEqual(done.stock, { wheat: 2, carrot: 2, corn: 0 })
  assert.equal(done.harvests, 2)
  assert.equal(done.balance, ripe.balance)
  assert.deepEqual(done.fields[0].stubble, [0])

  // Parallel scheduled timeline also preserves mixed wide harvest messages and state.
  const two = purchase(twoFields(), 0, 'wide')
  const growing = play(
    two,
    [
      'tractor.drive_to_field()',
      pass('tractor.work_pair(field.rows[0])'),
      'tractor.park()',
      'tractor.attach(Attachment.Seeder)',
      'tractor.drive_to_field()',
      pass('tractor.plant(field.rows[0], Crop.Wheat)'),
      'tractor.move(field.rows[1])',
      pass('tractor.plant(field.rows[1], Crop.Carrot)'),
      'farm.wait(1)',
    ].join('\n'),
  )
  const scheduledSteps = compile(mp, 'farm.wait(1)', growing, {
    programs: [
      schedule(
        [
          'tractor.park()',
          'tractor.attach(Attachment.Harvester)',
          'tractor.drive_to_field()',
          'tractor.move(field.rows[0])',
          pass('tractor.work_pair(field.rows[0])'),
        ].join('\n'),
        0,
      ),
      schedule('tractor.drive_to_field()\n' + pass(), 1),
    ],
  })
  const scheduledClips = timeline(growing, scheduledSteps)
  const harvestClip = scheduledClips.find(
    (c) => c.step.field === 0 && c.step.message.includes('+1 Wheat'),
  )
  assert.equal(harvestClip?.step.message, 'Rows 1–2 · +1 Wheat, +1 Carrots')
  assert.deepEqual(scheduledClips.at(-1).step.state, scheduledSteps.at(-1).state)
  assert.deepEqual(scheduledClips.at(-1).step.state.stock, { wheat: 1, carrot: 1, corn: 0 })
})
