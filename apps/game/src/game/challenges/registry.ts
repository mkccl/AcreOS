import { harvesterIds } from '../harvesters.ts'
import { initial, needsWater, type Farm, type Field } from '../farm.ts'
import { bareRow, type Row } from '../growing.ts'
import { cropInfo, type Crop } from '../crops.ts'
import type { Seed } from '../seeds.ts'
import type { Challenge, Result } from './score.ts'

// Every farm is fixed and has more cash than its seed can cost. No goal,
// limit or outcome depends on market prices, buyers or rewards.
export function farmWith(
  equipment: Partial<Field>,
  count: number,
  row: (index: number) => Partial<Row> = () => ({}),
  seed?: Seed,
): Farm {
  const farm = initial(seed)
  const rows = Array.from({ length: count }, (_, i) => ({ ...bareRow(0, i, seed), ...row(i) }))
  return {
    ...farm,
    tractorHarvest: true,
    ownedHarvesters: [...harvesterIds],
    balance: 20000,
    silo: true,
    contract: null,
    deliveries: 4,
    served: ['bakery', 'grocer', 'bistro', 'stand'],
    fields: [{ ...farm.fields[0], wide: true, ...equipment, rows }],
  }
}

export const sameDay = (farm: Farm, result: Result): Result =>
  farm.day === 1
    ? result
    : {
        done: false,
        progress: 'Night fell',
        feedback: 'This job has to be finished on day 1. Remove the command that advances the day.',
      }

// Counting stored crates keeps each crop's target visible in the feedback.
export function storage(farm: Farm, needs: Partial<Record<Crop, number>>): Result {
  const list = Object.entries(needs) as [Crop, number][]
  const total = list.reduce((sum, [, count]) => sum + count, 0)
  const packed = list.reduce((sum, [crop, count]) => sum + Math.min(count, farm.stock[crop]), 0)
  const missing = list
    .filter(([crop, count]) => farm.stock[crop] < count)
    .map(([crop, count]) => count - farm.stock[crop] + ' ' + cropInfo[crop].name.toLowerCase())
  return {
    done: !missing.length,
    progress: `${packed}/${total} crates stored`,
    feedback: missing.length
      ? `Still missing ${missing.join(', ')}. Harvest the crop before your script ends.`
      : `All crates are in storage on day ${farm.day}.`,
  }
}

export const challenges: readonly Challenge[] = [
  {
    id: 'first-furrows',
    title: 'First furrows',
    goal: 'Cultivate all six rows on day 1.',
    tip: 'The tractor has wide implements. One pass can cover two adjacent rows.',
    start: () => farmWith({}, 6),
    starter: {
      python: `tractor.drive_to_field()
tractor.move(field.rows[0])
for direction in tractor.route:
    tractor.move(direction)
    tractor.work()`,
      typescript: `tractor.driveToField();
tractor.move(field.rows[0]);
for (const direction of tractor.route) {
  tractor.move(direction);
  tractor.work();
}`,
    },
    time: { metric: 'minutes', limits: { gold: 120, silver: 160, bronze: 240 } },
    fuel: { gold: 6, silver: 8, bronze: 12 },
    code: {
      python: { gold: 55, silver: 130, bronze: 200 },
      typescript: { gold: 75, silver: 150, bronze: 240 },
    },
    check(farm) {
      const done = farm.fields[0].rows.filter((row) => row.state === 'tilled').length
      return sameDay(farm, {
        done: done === 6,
        progress: `${done}/6 rows cultivated`,
        feedback:
          done === 6
            ? 'Every row is ready for planting.'
            : 'Some rows are still unworked. Repeat the pass for every row.',
      })
    },
  },
  {
    id: 'dry-spell',
    title: 'Dry spell',
    goal: 'Water the corn so that no row is dry tonight.',
    tip: 'Skip rows that are wet enough. Watering a healthy neighbour in the same pass costs nothing extra.',
    start: () =>
      farmWith({ tool: 'sprayer', sensor: true }, 12, (i) => ({
        state: 'growing',
        crop: 'corn',
        readyDay: 3,
        moisture: [0, 1, 4, 5, 8, 10].includes(i) ? 10 : 60,
      })),
    starter: {
      python: `tractor.drive_to_field()
for row in field.rows:
    print(row.index, row.moisture, row.needs_water)`,
      typescript: `tractor.driveToField();
for (const row of field.rows) {
  console.log(row.index, row.moisture, row.needsWater);
}`,
    },
    time: { metric: 'minutes', limits: { gold: 155, silver: 240, bronze: 450 } },
    fuel: { gold: 8, silver: 12, bronze: 24 },
    code: {
      python: { gold: 55, silver: 80, bronze: 130 },
      typescript: { gold: 75, silver: 100, bronze: 160 },
    },
    check(farm) {
      const dry = farm.fields[0].rows.filter(needsWater).length
      return sameDay(farm, {
        done: !dry,
        progress: dry ? `${dry} dry rows left` : 'No dry rows',
        feedback: dry
          ? 'Some corn still needs water. row.needs_water (Python) or row.needsWater (TypeScript) finds it.'
          : 'All the corn will keep growing tonight.',
      })
    },
  },
  {
    id: 'turnaround',
    title: 'Same-day turnaround',
    goal: 'Store the six ripe wheat rows and sow all six rows with wheat again on day 1.',
    tip: 'This seeder has a direct drill. It can sow stubble without the cultivator.',
    start: () =>
      farmWith({ tool: 'harvester', drill: true }, 6, () => ({
        state: 'ripe',
        crop: 'wheat',
        readyDay: 1,
      })),
    starter: {
      python: `tractor.drive_to_field()
for row in field.rows:
    tractor.move(row)
    for direction in tractor.route:
        tractor.move(direction)
        tractor.work()
tractor.park()
tractor.attach(Attachment.Cultivator)`,
      typescript: `tractor.driveToField();
for (const row of field.rows) {
  tractor.move(row);
  for (const direction of tractor.route) {
    tractor.move(direction);
    tractor.work();
  }
}
tractor.park();
tractor.attach(Attachment.Cultivator);`,
    },
    time: { metric: 'minutes', limits: { gold: 250, silver: 480, bronze: 720 } },
    fuel: { gold: 12, silver: 24, bronze: 36 },
    code: {
      python: { gold: 85, silver: 130, bronze: 220 },
      typescript: { gold: 110, silver: 160, bronze: 260 },
    },
    check(farm) {
      const sown = farm.fields[0].rows.filter(
        (row) => row.state === 'growing' && row.crop === 'wheat',
      ).length
      const stored = farm.stock.wheat
      return sameDay(farm, {
        done: sown === 6 && stored === 6,
        progress: `${Math.min(stored, 6)}/6 stored · ${sown}/6 sown`,
        feedback:
          sown === 6 && stored === 6
            ? 'The harvest is in and the next one is already growing.'
            : 'Harvest every row, keep the crates, then return to the garage for the seeder.',
      })
    },
  },
  {
    id: 'corn-clock',
    title: 'Corn against the clock',
    goal: 'Store six crates of corn in as few days as possible.',
    tip: 'Corn needs three nights. A dry night adds another, so check the moisture before the third.',
    start: () => farmWith({ tool: 'seeder', sensor: true }, 6, () => ({ state: 'tilled' })),
    starter: {
      python: `tractor.drive_to_field()
for row in field.rows:
    tractor.move(row)
    for direction in tractor.route:
        tractor.move(direction)
        tractor.work(row, Crop.Corn)
farm.sleep(3)
print(field.rows[0].state)`,
      typescript: `tractor.driveToField();
for (const row of field.rows) {
  tractor.move(row);
  for (const direction of tractor.route) {
    tractor.move(direction);
    tractor.work(row, Crop.Corn);
  }
}
farm.sleep(3);
console.log(field.rows[0].state);`,
    },
    time: { metric: 'days', limits: { gold: 4, silver: 4, bronze: 7 } },
    fuel: { gold: 18, silver: 36, bronze: 48 },
    code: {
      python: { gold: 120, silver: 170, bronze: 220 },
      typescript: { gold: 150, silver: 200, bronze: 260 },
    },
    check: (farm) => storage(farm, { corn: 6 }),
  },
  {
    id: 'read-the-soil',
    title: 'Read the soil',
    goal: 'Store 12 crates of oats. You don’t need every row.',
    tip: 'Oats on loam yield three crates. On other soil weeds leave only one. Print row.soil to plan your passes.',
    start: () => farmWith({ tool: 'seeder', drill: true }, 12),
    starter: {
      python: `for row in field.rows:
    print(row.index, row.soil)
tractor.drive_to_field()
tractor.move(field.rows[0])
for direction in tractor.route:
    tractor.move(direction)
    tractor.work(tractor.row, Crop.Oats)`,
      typescript: `for (const row of field.rows) {
  console.log(row.index, row.soil);
}
tractor.driveToField();
tractor.move(field.rows[0]);
for (const direction of tractor.route) {
  tractor.move(direction);
  tractor.work(tractor.row, Crop.Oats);
}`,
    },
    time: { metric: 'days', limits: { gold: 3, silver: 3, bronze: 5 } },
    fuel: { gold: 12, silver: 24, bronze: 48 },
    code: {
      python: { gold: 95, silver: 130, bronze: 180 },
      typescript: { gold: 120, silver: 160, bronze: 220 },
    },
    check: (farm) => storage(farm, { oats: 12 }),
  },
  {
    id: 'crop-relay',
    title: 'Three-crop relay',
    goal: 'Store six wheat, six carrots and six corn in as few days as possible.',
    tip: 'Wheat takes one night, carrots two and corn three. Reuse a row as soon as it is empty.',
    start: () => farmWith({ tool: 'seeder', drill: true, sensor: true }, 12),
    starter: {
      python: `def sow(crop, first, last):
    for i in range(first, last, 2):
        tractor.move(field.rows[i])
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work_pair(crop=crop)

tractor.drive_to_field()
sow(Crop.Corn, 0, 6)
print(farm.minutes_left)`,
      typescript: `function sow(crop: Crop, first: number, last: number) {
  for (let i = first; i < last; i += 2) {
    tractor.move(field.rows[i]);
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.workPair(tractor.row, crop);
    }
  }
}

tractor.driveToField();
sow(Crop.Corn, 0, 6);
console.log(farm.minutesLeft);`,
    },
    time: { metric: 'days', limits: { gold: 4, silver: 5, bronze: 7 } },
    fuel: { gold: 42, silver: 60, bronze: 84 },
    code: {
      python: { gold: 185, silver: 240, bronze: 300 },
      typescript: { gold: 225, silver: 290, bronze: 360 },
    },
    check: (farm) => storage(farm, { wheat: 6, carrot: 6, corn: 6 }),
  },
]

export const findChallenge = (id: string) => challenges.find((challenge) => challenge.id === id)
