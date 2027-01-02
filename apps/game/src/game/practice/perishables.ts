import { initial, plan, type Farm } from '../farm.ts'
import { bareRow, type Row } from '../growing.ts'
import type { Crop, Soil } from '../crops.ts'

const START_DAY = 6
const TOTAL_ROWS = 6

// Lettuce ripened on day 5 with a 2-day shelf life (pick_by = 6 -> spoils tonight).
// Onions have a 6-day shelf life (pick_by = 10 -> safe until tomorrow).
const LAYOUT: readonly { crop: Crop; soil: Soil }[] = [
  { crop: 'onion', soil: 'loam' },
  { crop: 'lettuce', soil: 'loam' },
  { crop: 'onion', soil: 'sand' },
  { crop: 'lettuce', soil: 'loam' },
  { crop: 'onion', soil: 'clay' },
  { crop: 'lettuce', soil: 'loam' },
]

function start(): Farm {
  const farm = initial()
  farm.ownedHarvesters.push('sieve', 'lettuce')
  farm.day = START_DAY
  farm.balance = 2000
  farm.contract = null
  farm.deliveries = 4
  farm.served = ['bakery', 'grocer', 'bistro', 'stand']
  const field = farm.fields[0]
  field.tool = 'harvester'
  // Driving out takes 8 minutes -> clock lands at 16:00 (120 minutes left = 3 passes today).
  field.minutes = 592
  field.rows = LAYOUT.map(
    ({ crop, soil }, index): Row => ({
      ...bareRow(0, index),
      soil,
      state: 'ripe',
      crop,
      readyDay: START_DAY - 1,
      moisture: 35,
    }),
  )
  return plan(farm, 'drive', '', 0).state
}

function check(farm: Farm) {
  const field = farm.fields[0]
  if (
    !field ||
    farm.fields.length !== 1 ||
    field.rows.length !== TOTAL_ROWS ||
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
  if (farm.spoiled > 0) {
    return {
      done: false,
      progress: `${farm.spoiled} crates spoiled`,
      feedback: `${farm.spoiled} crates spoiled overnight. Harvest rows with the earliest pick-by day before waiting.`,
    }
  }
  if (farm.day > START_DAY + 1) {
    return {
      done: false,
      progress: `Day ${farm.day} · too late`,
      feedback: 'Finish harvesting by day 7 before stored lettuce spoils.',
    }
  }

  const remaining = field.rows.filter((row) => row.state === 'ripe').length
  const harvested = Math.min(TOTAL_ROWS, farm.harvests)
  const progress = `${harvested}/${TOTAL_ROWS} rows harvested`

  if (remaining === 0 && farm.harvests >= TOTAL_ROWS) {
    return {
      done: true,
      progress,
      feedback: 'All 6 rows harvested over two days with zero spoilage.',
    }
  }
  if (farm.day === START_DAY && remaining > 0) {
    return {
      done: false,
      progress,
      feedback: `${remaining} ripe ${remaining === 1 ? 'row remains' : 'rows remain'}. Wait 1 day after saving the lettuce and harvest the rest tomorrow.`,
    }
  }
  return {
    done: false,
    progress,
    feedback: `${remaining} ripe ${remaining === 1 ? 'row remains' : 'rows remain'}. Harvest all 6 rows before day 7 ends.`,
  }
}

export const perishables = {
  id: 'perishables' as const,
  title: 'Save fresh greens',
  goal: 'Harvest all 6 ripe rows over two days with zero spoilage. Pick today’s expiring lettuce first.',
  start,
  starter: {
    python: `def harvest_ready():
    for row in field.rows:
        if row.is_ready:
            tractor.move(row)
            if tractor.can_work(row):
                for direction in tractor.route:
                    tractor.move(direction)
                    tractor.harvest(row)

harvest_ready()
farm.sleep()
harvest_ready()`,
    typescript: `function harvestReady() {
  for (const row of field.rows) {
    if (row.isReady) {
      tractor.move(row);
      if (tractor.canWork(row)) {
        for (const direction of tractor.route) {
          tractor.move(direction);
          tractor.harvest(row);
        }
      }
    }
  }
}

harvestReady();
farm.sleep();
harvestReady();`,
  },
  hints: {
    python: [
      'Rows with row.pick_by == farm.day spoil tonight if left in the field. Which rows should harvest_ready() visit first?',
      'Loop over sorted([r for r in field.rows if r.is_ready], key=lambda r: r.pick_by) so expiring lettuce is picked before farm.sleep().',
    ] as [string, string],
    typescript: [
      'Rows with row.pickBy === farm.day spoil tonight if left in the field. Which rows should harvestReady() visit first?',
      'Loop over field.rows.filter((r) => r.isReady).sort((a, b) => a.pickBy - b.pickBy) so expiring lettuce is picked before farm.sleep().',
    ] as [string, string],
  },
  check,
}
