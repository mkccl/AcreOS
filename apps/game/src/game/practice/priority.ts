import { initial, plan, type Farm } from '../farm.ts'
import { bareRow, type Row } from '../growing.ts'
import { stored, type Crop } from '../market.ts'

const TARGET_CRATES = 12

// Yields by row: [1, 5, 1, 4, 1, 3]. Three passes fit before 18:00; the best three sum to 12.
const LAYOUT: readonly { crop: Crop; fertility: number; weeds: boolean }[] = [
  { crop: 'wheat', fertility: 60, weeds: false },
  { crop: 'potato', fertility: 90, weeds: false },
  { crop: 'soybean', fertility: 60, weeds: true },
  { crop: 'soybean', fertility: 90, weeds: false },
  { crop: 'wheat', fertility: 60, weeds: false },
  { crop: 'barley', fertility: 60, weeds: false },
]

function start(): Farm {
  const farm = initial()
  farm.ownedHarvesters.push('sieve')
  farm.day = 4
  farm.balance = 2000
  farm.contract = null
  farm.deliveries = 3
  farm.served = ['bakery', 'grocer', 'bistro']
  const field = farm.fields[0]
  field.tool = 'harvester'
  field.lifter = true
  field.minutes = 592
  field.rows = LAYOUT.map(
    ({ crop, fertility, weeds }, index): Row => ({
      ...bareRow(0, index),
      state: 'ripe',
      crop,
      readyDay: farm.day,
      moisture: 35,
      fertility,
      weeds,
    }),
  )
  // Driving out takes 8 minutes -> clock lands at 16:00 (120 minutes left = 3 passes).
  return plan(farm, 'drive', '', 0).state
}

function check(farm: Farm) {
  const before = start()
  const field = farm.fields[0]
  if (
    !field ||
    farm.fields.length !== 1 ||
    field.rows.length !== LAYOUT.length ||
    field.wide ||
    field.turbo ||
    field.tractor !== 'a84'
  ) {
    return {
      done: false,
      progress: 'Equipment changed',
      feedback: 'Keep the starting A84 and 6-row field without buying upgrades.',
    }
  }
  if (farm.day !== before.day) {
    return {
      done: false,
      progress: 'Wrong day · stay on day 4',
      feedback: 'Harvest the 3 highest-yielding rows today without calling farm.wait().',
    }
  }

  const crates = stored(farm)
  const progress = `${crates}/${TARGET_CRATES} crates harvested`
  if (crates >= TARGET_CRATES) {
    return {
      done: true,
      progress,
      feedback: '12 crates harvested in 3 passes by picking the highest-yielding rows first.',
    }
  }
  if (farm.harvests >= 3 && crates < TARGET_CRATES && Object.values(farm.sold).some((n) => (n ?? 0) > 0)) {
    return {
      done: false,
      progress,
      feedback: 'Keep your harvested crates in storage instead of selling them.',
    }
  }
  if (crates === 0) {
    return {
      done: false,
      progress,
      feedback: 'No crates harvested yet. Sort field.rows by row.crates and harvest the best 3.',
    }
  }
  return {
    done: false,
    progress,
    feedback: `Harvested ${crates} crates. Sort ripe rows by row.crates from highest to lowest to reach ${TARGET_CRATES}.`,
  }
}

export const priority = {
  id: 'priority' as const,
  title: 'Pick best yields',
  goal: 'Harvest 12 crates before 18:00. Only three passes fit, so sort the ripe rows by yield.',
  start,
  starter: {
    python: `ripe = [row for row in field.rows if row.is_ready]

for row in ripe:
    tractor.move(row)
    if tractor.can_work(row):
        for direction in tractor.route:
            tractor.move(direction)
            tractor.harvest(row)`,
    typescript: `const ripe = field.rows.filter((row) => row.isReady);

for (const row of ripe) {
  tractor.move(row);
  if (tractor.canWork(row)) {
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.harvest(row);
    }
  }
}`,
  },
  hints: {
    python: [
      'Each row exposes row.crates. Only three passes fit before 18:00, so harvest the biggest yields first.',
      'Sort the list before the loop: ripe.sort(key=lambda row: row.crates, reverse=True).',
    ] as [string, string],
    typescript: [
      'Each row exposes row.crates. Only three passes fit before 18:00, so harvest the biggest yields first.',
      'Sort the list before the loop: ripe.sort((a, b) => b.crates - a.crates).',
    ] as [string, string],
  },
  check,
}
