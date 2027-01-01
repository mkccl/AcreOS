import { initial, plan, purchase, type Farm } from '../farm.ts'
import { bareRow, type Row } from '../growing.ts'

const START_DAY = 6 // calendar(6).rain is true (+50 moisture overnight)
const WEED_ROWS = [1, 3] as const
const LOW_FERTILITY_ROWS = [5, 7] as const
const DRY_ROWS = [0, 2, 4, 6] as const

function start(): Farm {
  let farm = initial()
  farm.day = START_DAY
  farm.balance = 2600
  farm.contract = null
  farm.deliveries = 3
  farm.served = ['bakery', 'grocer', 'bistro']
  farm = purchase(farm, 0, 'expand')
  farm.balance = 2000
  const field = farm.fields[0]
  field.sensor = true
  field.tool = 'sprayer'
  // Driving out takes 8 minutes -> clock lands at 15:30 (150 minutes left = 4 passes max).
  field.minutes = 562
  field.rows = field.rows.map((_, index): Row => {
    const dry = DRY_ROWS.includes(index as (typeof DRY_ROWS)[number])
    const weeds = WEED_ROWS.includes(index as (typeof WEED_ROWS)[number])
    const lowFert = LOW_FERTILITY_ROWS.includes(index as (typeof LOW_FERTILITY_ROWS)[number])
    return {
      ...bareRow(0, index),
      state: 'growing',
      crop: 'soybean',
      readyDay: START_DAY + 2,
      moisture: dry ? 15 : 60,
      weeds,
      fertility: lowFert ? 30 : 60,
    }
  })
  return plan(farm, 'drive', '', 0).state
}

function check(farm: Farm) {
  const before = start()
  const field = farm.fields[0]
  if (
    !field ||
    farm.fields.length !== 1 ||
    field.rows.length !== before.fields[0].rows.length ||
    field.wide ||
    field.turbo ||
    field.irrigation ||
    field.tractor !== 'a84'
  ) {
    return {
      done: false,
      progress: 'Equipment changed',
      feedback: 'Keep the starting A84 and 8-row field without buying upgrades.',
    }
  }
  if (farm.day !== START_DAY) {
    return {
      done: false,
      progress: `Wrong day · stay on day ${START_DAY}`,
      feedback: 'Finish weeding and fertilizing today without calling farm.wait().',
    }
  }
  if (field.rows.some((row) => row.state !== 'growing' || row.crop !== 'soybean')) {
    return {
      done: false,
      progress: 'Crop state changed',
      feedback: 'Keep all 8 soybean rows growing while removing weeds and fertilizing.',
    }
  }

  const weeded = WEED_ROWS.filter((i) => !field.rows[i].weeds).length
  const fertilized = LOW_FERTILITY_ROWS.filter((i) => field.rows[i].fertility >= 60).length
  const doneCount = weeded + fertilized
  const total = WEED_ROWS.length + LOW_FERTILITY_ROWS.length
  const wateredDry = DRY_ROWS.filter((i) => field.rows[i].moisture > before.fields[0].rows[i].moisture).length
  const progress = `${doneCount}/${total} care passes done`

  if (doneCount === total) {
    return {
      done: true,
      progress,
      feedback: 'Weeds cleared and low-fertility rows fertilized. Rain tonight covers the dry rows.',
    }
  }
  if (wateredDry > 0) {
    return {
      done: false,
      progress,
      feedback:
        'Shift time went to watering dry rows even though rain is forecast tonight. Check the rain forecast first.',
    }
  }
  if (weeded < WEED_ROWS.length) {
    return {
      done: false,
      progress,
      feedback: `${WEED_ROWS.length - weeded} weedy ${WEED_ROWS.length - weeded === 1 ? 'row remains' : 'rows remain'}. Weed every row with row.weeds before 18:00.`,
    }
  }
  return {
    done: false,
    progress,
    feedback: `${LOW_FERTILITY_ROWS.length - fertilized} low-fertility ${LOW_FERTILITY_ROWS.length - fertilized === 1 ? 'row remains' : 'rows remain'}. Fertilize rows below 50 fertility.`,
  }
}

export const care = {
  id: 'care' as const,
  title: 'Skip rainy spray',
  goal: 'Weed and fertilize the soybeans needing care before 18:00. Rain tonight covers the dry rows.',
  start,
  starter: {
    python: `for row in field.rows:
    if row.needs_water:
        tractor.move(row)
        if tractor.can_work(row):
            for direction in tractor.route:
                tractor.move(direction)
                tractor.water(row)

for row in field.rows:
    if row.weeds:
        tractor.move(row)
        if tractor.can_work(row):
            for direction in tractor.route:
                tractor.move(direction)
                tractor.weed(row)

for row in field.rows:
    if row.fertility < 50:
        tractor.move(row)
        if tractor.can_work(row):
            for direction in tractor.route:
                tractor.move(direction)
                tractor.fertilize(row)`,
    typescript: `for (const row of field.rows) {
  if (row.needsWater) {
    tractor.move(row);
    if (tractor.canWork(row)) {
      for (const direction of tractor.route) {
        tractor.move(direction);
        tractor.water(row);
      }
    }
  }
}

for (const row of field.rows) {
  if (row.weeds) {
    tractor.move(row);
    if (tractor.canWork(row)) {
      for (const direction of tractor.route) {
        tractor.move(direction);
        tractor.weed(row);
      }
    }
  }
}

for (const row of field.rows) {
  if (row.fertility < 50) {
    tractor.move(row);
    if (tractor.canWork(row)) {
      for (const direction of tractor.route) {
        tractor.move(direction);
        tractor.fertilize(row);
      }
    }
  }
}`,
  },
  hints: {
    python: [
      'Only 4 passes fit before 18:00. Check weather.rain_expected — tonight’s rain adds 50 moisture automatically.',
      'Guard the watering loop with if not weather.rain_expected: so all 4 passes go to weeding and fertilizing.',
    ] as [string, string],
    typescript: [
      'Only 4 passes fit before 18:00. Check weather.rainExpected — tonight’s rain adds 50 moisture automatically.',
      'Guard the watering loop with if (!weather.rainExpected) so all 4 passes go to weeding and fertilizing.',
    ] as [string, string],
  },
  check,
}
