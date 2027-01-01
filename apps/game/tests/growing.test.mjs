import { harvesterIds } from '../src/game/harvesters.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { calendar, cropInfo, crops, inSeason, nextSeasonDay } from '../src/game/crops.ts'
import { forecast, initial, purchase, tomorrow } from '../src/game/farm.ts'
import { rowYield } from '../src/game/growing.ts'
import { accept, deliver, sell, storeCrop, stored } from '../src/game/market.ts'
import { compile } from '../src/game/python.ts'
import { timeline } from '../src/game/playback.ts'
import { careScript, plantingScript, samples } from '../src/game/scripts.ts'

const mp = await loadMicroPython()
const play = (farm, script, options) => compile(mp, script, farm, options).at(-1)?.state ?? farm
const advanced = () => ({
  ...initial(),
  ownedHarvesters: [...harvesterIds],
  contract: null,
  served: ['bakery', 'stand', 'grocer', 'bistro', 'grain', 'distributor'],
  deliveries: 6,
  balance: 50_000,
})
const tool = (id) =>
  'tractor.park()\ntractor.attach(Attachment.' + id + ')\ntractor.drive_to_field()'
const pass = (action, index = 0) =>
  'tractor.move(field.rows[' +
  index +
  '])\nfor d in tractor.route:\n    tractor.move(d)\n    ' +
  action
const plant = (crop, index = 0) =>
  [
    tool('Cultivator'),
    pass('tractor.cultivate(field.rows[' + index + '])', index),
    tool('Seeder'),
    pass('tractor.plant(field.rows[' + index + '], "' + crop + '")', index),
  ].join('\n')

test('all twenty crop IDs have a natural planting window, grow, yield and sell in real Python', () => {
  for (const crop of crops) {
    const { header, days, regrow, seed } = cropInfo[crop]
    const day = nextSeasonDay(crop, 1)
    assert.ok(day <= 28 && inSeason(crop, day))
    let farm = purchase({ ...advanced(), day }, 0, 'irrigation')
    if (header) {
      assert.throws(() => play(farm, plant(crop)), /Buy the/)
      farm = purchase(farm, 0, header)
    }
    const field = play(farm, plant(crop)).fields[0]
    const count = rowYield(field.rows[0], field)
    const result = play(
      farm,
      [
        'assert farm.can_plant("' + crop + '")',
        plant(crop),
        'row = field.rows[0]',
        'assert row.crates == ' + count,
        'farm.wait(' + days + ')',
        'assert row.is_ready',
        tool('Harvester'),
        pass('tractor.harvest(row)'),
        'assert farm.stock("' + crop + '") == ' + count,
        'farm.sell("' + crop + '", ' + count + ')',
      ].join('\n'),
    )
    assert.equal(result.harvests, 1, crop)
    assert.equal(stored(result), 0)
    assert.ok(result.balance > farm.balance - seed - 6 * (16 + 8) * days)
    const row = result.fields[0].rows[0]
    assert.equal(row.previous, crop)
    assert.equal(row.state, regrow ? 'growing' : 'soil')
    if (regrow) {
      const second = play(
        result,
        'farm.wait(' + regrow + ')\n' + pass('tractor.harvest(field.rows[0])'),
      )
      assert.equal(second.harvests, 2)
      assert.equal(second.balance, result.balance - 6 * (16 + 8) * regrow)
      assert.equal(play(second, careScript('clear')).fields[0].rows[0].crop, null)
    }
  }
})

test('the weather forecast matches rain before growth, season boundaries and greenhouse exceptions', () => {
  assert.equal(calendar(7).season, 'spring')
  assert.equal(calendar(8).season, 'summer')
  assert.equal(calendar(28).season, 'winter')
  assert.deepEqual(calendar(29), { season: 'spring', seasonDay: 1, year: 2, rain: false })
  const wet = play(
    { ...advanced(), day: 4 },
    [
      plant('corn'),
      'farm.wait(2)',
      'assert weather.rain_expected and field.rows[0].needs_water',
      'farm.wait()',
      'assert field.rows[0].is_ready',
    ].join('\n'),
  )
  assert.equal(wet.day, 7)
  assert.equal(wet.fields[0].rows[0].moisture, 35)
  assert.throws(() => play(wet, plant('rice', 1)), /day 8/)
  const early = play(
    purchase(wet, 0, 'greenhouse'),
    [
      'assert not farm.in_season("rice") and farm.can_plant("rice")',
      plant('rice', 1),
      'farm.wait(1)',
      'assert weather.season == "summer"',
      'assert field.rows[1].needs_water',
    ].join('\n'),
  )
  assert.equal(early.fields[0].rows[1].moisture, 15)
  assert.equal(nextSeasonDay('rice', 15), 36)
})

test('soil, rotation, weeds, fertilizer and the harvest preview use the same yield', () => {
  const start = accept(advanced(), 'cooperative')
  const sown = play(start, plantingScript('soybean', false))
  const { rows } = sown.fields[0]
  assert.equal(rows[0].soil, 'loam')
  assert.equal(rows[0].weeds, false)
  assert.equal(rows[1].weeds, true)
  assert.equal(forecast(sown, 'soybean').growing, 10)
  const tended = play(
    sown,
    [
      'row = field.rows[1]',
      'assert row.weeds and row.crates == 1',
      tool('Sprayer'),
      pass('tractor.weed(row)', 1),
      'assert not row.weeds and row.crates == 2',
      pass('tractor.fertilize(row)', 1),
      'assert row.fertility == 100 and row.crates == 3',
    ].join('\n'),
  )
  assert.equal(tended.balance, sown.balance - 20)
  assert.equal(forecast(tended, 'soybean').growing, 12)
  const picked = play(tended, 'farm.wait(2)\n' + samples.Harvest)
  assert.equal(picked.stock.soybean, 12)
  assert.equal(picked.fields[0].rows[0].fertility, 90)
  const rotated = play(picked, plant('wheat'))
  assert.equal(rowYield(rotated.fields[0].rows[0], rotated.fields[0]), 2)
  assert.equal(play(picked, plant('soybean')).fields[0].rows[0].weeds, true)
  assert.equal(sown.fields[0].rows[1].fertility, 60)
})

test('paired harvest checks both variable yields before changing either row', () => {
  const farm = purchase(advanced(), 0, 'wide')
  const ripe = play(farm, plantingScript('soybean', true) + '\nfarm.wait(2)\n' + tool('Harvester'))
  const pair = pass('tractor.work_pair(field.rows[0])')
  const tight = storeCrop(ripe, 'wheat', 21)
  assert.throws(() => play(tight, pair), /Storage full/)
  assert.equal(tight.fields[0].rows[0].state, 'ripe')
  assert.equal(play(storeCrop(ripe, 'wheat', 20), pair).stock.soybean, 4)
})

test('perishables leave oldest first on sales and mixed deliveries, then expire exactly at dawn', () => {
  let farm = storeCrop(advanced(), 'lettuce', 5)
  farm = storeCrop(farm, 'lettuce', 3)
  assert.deepEqual(farm.lots, [{ crop: 'lettuce', count: 8, expires: 3 }])
  farm = storeCrop(tomorrow(farm), 'lettuce', 5)
  farm = sell(farm, 'lettuce', 3)
  farm = storeCrop(storeCrop(accept(farm, 'salad'), 'tomato', 6), 'onion', 4)
  const shipped = deliver(farm)
  assert.deepEqual(shipped.lots, [{ crop: 'lettuce', count: 4, expires: 4 }])
  const result = play(
    shipped,
    [
      'farm.wait()',
      'assert farm.expires("lettuce") == 4',
      'assert farm.stock("lettuce") == 4',
      'farm.wait()',
      'assert farm.expires("lettuce") == None',
    ].join('\n'),
  )
  assert.equal(result.spoiled, 4)
  assert.equal(stored(result), 0)
  assert.equal(farm.stock.lettuce, 10)
})

test('two scheduled care scripts replay in parallel without dropping the care action', () => {
  const farm = purchase(advanced(), 0, 'field')
  const programs = [{ name: 'Feed', fields: [0, 1], code: careScript('fertilize') }]
  const steps = compile(mp, 'farm.wait()', farm, { programs })
  assert.ok(!steps.some((s) => s.error))
  const final = timeline(farm, steps).at(-1).step.state
  assert.deepEqual(final, steps.at(-1).state)
  assert.equal(final.balance, farm.balance - 12 * (20 + 16))
  assert.ok(final.fields.every((f) => f.rows.every((r) => r.fertility === 100)))
})

test('unpicked perishables spoil after the last harvest day and berries regrow', () => {
  const farm = purchase(advanced(), 0, 'irrigation')
  const sown = play(farm, plant('lettuce') + '\n' + plant('strawberry', 1))
  const last = play(sown, 'farm.wait(2)\nassert field.rows[0].pick_by == farm.day')
  assert.equal(last.fields[0].rows[0].state, 'ripe')
  const late = tomorrow(last)
  assert.equal(late.fields[0].rows[0].state, 'soil')
  assert.equal(late.spoiled, 3)
  const next = play(late, 'farm.wait(2)')
  assert.equal(next.fields[0].rows[1].state, 'growing')
  assert.equal(next.fields[0].rows[1].readyDay, next.day + 2)
  assert.equal(next.spoiled, 6)
  assert.equal(next.harvests, 0)
  assert.equal(stored(next), 0)
})

test('a wide implement cannot lift roots and harvest grain in one pass', () => {
  let farm = advanced()
  for (const item of ['lifter', 'irrigation', 'wide']) farm = purchase(farm, 0, item)
  const ripe = play(
    farm,
    [
      plant('potato'),
      plant('wheat', 1),
      'farm.wait(3)',
      tool('Harvester'),
      'assert not tractor.can_work(field.rows[0], pair=True)',
    ].join('\n'),
  )
  assert.throws(() => play(ripe, 'tractor.work_pair(field.rows[0])'), /different attachments/)
  const after = play(ripe, samples.Harvest)
  assert.equal(after.harvests, 2)
  assert.ok(after.stock.potato > 0 && after.stock.wheat > 0)
})

test('partial sowing charges once and the paid row can finish outside its window', () => {
  const ready = { ...advanced(), day: 7 }
  const partial = play(
    ready,
    [
      tool('Cultivator'),
      pass('tractor.cultivate(tractor.row)'),
      tool('Seeder'),
      'tractor.move(Direction.Right)',
      'tractor.work(tractor.row, Crop.Oats)',
      'assert tractor.row.completed == 1 and tractor.row.seed == Crop.Oats',
    ].join('\n'),
  )
  assert.equal(partial.balance, ready.balance - cropInfo.oats.seed)
  const summer = tomorrow(partial)
  assert.equal(calendar(summer.day).season, 'summer')
  assert.throws(
    () => play(summer, pass('tractor.work(tractor.row, Crop.Wheat)')),
    /Finish this row/,
  )
  const finished = play(summer, pass('tractor.plant(tractor.row, Crop.Oats)'))
  assert.equal(finished.balance, summer.balance)
  assert.equal(finished.fields[0].rows[0].crop, 'oats')
  assert.equal(finished.fields[0].rows[0].progress, undefined)
  assert.throws(() => play(finished, plant('oats', 1)), /day 15/)
})

test('interrupted row care cannot be counted as planting, watering or another care action', () => {
  const field = play(advanced(), plant('soybean', 1))
  const partial = play(
    field,
    [
      tool('Sprayer'),
      'tractor.move(field.rows[1])',
      'tractor.move(Direction.Right)',
      'tractor.weed(tractor.row)',
    ].join('\n'),
  )
  assert.equal(partial.fields[0].rows[1].progress.care, 'weed')
  assert.throws(
    () => play(partial, 'tractor.move(Direction.Right)\ntractor.water(tractor.row)'),
    /Finish the current task/,
  )
  assert.throws(
    () => play(partial, 'tractor.move(Direction.Right)\ntractor.fertilize(tractor.row)'),
    /Finish the current task/,
  )
  const done = play(partial, careScript('weed'))
  assert.equal(done.fields[0].rows[1].weeds, false)
  assert.equal(done.fields[0].rows[1].progress, undefined)
  const ripe = tomorrow(tomorrow(partial))
  assert.equal(ripe.fields[0].rows[1].state, 'ripe')
  assert.equal(ripe.fields[0].rows[1].progress, undefined)
})

test('spending the last seed reserve cannot overtake a funded care pass during replay', () => {
  const farm = purchase(advanced(), 0, 'field')
  farm.balance = 45
  farm.fields[1].rows[0].state = 'tilled'
  farm.fields[1].tool = 'seeder'
  const programs = [
    { name: 'Feed', fields: [0], code: tool('Sprayer') + '\n'+pass('tractor.fertilize(field.rows[0])') },
    { name: 'Sow', fields: [1], code: 'tractor.drive_to_field()\n'+pass('tractor.work(field.rows[0])') },
  ]
  const steps = compile(mp, 'farm.wait()', farm, { programs })
  assert.equal(steps.at(-1).state.balance, 0)
  assert.deepEqual(timeline(farm, steps).at(-1).step.state, steps.at(-1).state)
})
