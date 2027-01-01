import { cropInfo, type Crop } from '../crops.ts'
import { needsWater } from '../farm.ts'
import { rowYield, sown, waterUse } from '../growing.ts'
import { dice, remember } from '../seeds.ts'
import { farmWith, sameDay, storage } from './registry.ts'
import type { Challenge, Limits } from './score.ts'

// One challenge per UTC day. Everything comes from the date, so every player
// gets the same farm and limits without a server. Changing a job below also
// changes past days, whose personal bests are then judged by the new limits.
type Roll = (sides: number) => number
type Job = Omit<Challenge, 'id'>

const DAY = 86_400_000
const FIRST_DATE = '2027-01-01'
const PREFIX = 'daily-'
export const today = () => new Date().toISOString().slice(0, 10)
export const dailyId = (date: string) => PREFIX + date
/** The date of a daily challenge, or '' when `id` is not one. */
export function dailyDate(id: string) {
  const date = id.startsWith(PREFIX) ? id.slice(PREFIX.length) : ''
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || date < FIRST_DATE) return ''
  const time = Date.parse(date)
  // Some browsers read February 30 as a day in March.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date) ? date : ''
}
export const dateLabel = (date: string) =>
  new Date(date).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

const pick = <T>(list: readonly T[], roll: Roll) => list[roll(list.length)]
const name = (crop: Crop) => cropInfo[crop].name.toLowerCase()
const choice = (crop: Crop) => 'Crop.' + crop[0].toUpperCase() + crop.slice(1)

// A full pass of the A84 takes 36 minutes and 2 L. The drive to the field takes
// 8 minutes and a tool change in the garage 12. Parking at the end is optional
// and takes another 8, so the limits leave room for it.
const shift = (passes: number, trips = 1) => passes * 36 + trips * 8 + (trips - 1) * 12 + 8
const litres = (gold: number, silver: number, bronze: number): Limits => ({
  gold: gold * 2,
  silver: silver * 2,
  bronze: bronze * 2,
})

function watering(roll: Roll, seed: string): Job {
  const crop = pick(['carrot', 'corn', 'soybean', 'sunflower', 'oats'] as const, roll)
  // Dry pairs and single rows, always with a wet row between them. The last
  // row stays wet, so a wide pass can start on every dry row.
  const blocks = [
    ...pick(
      [
        [2, 2, 1],
        [2, 2, 2, 1],
        [2, 2, 1, 1],
        [2, 2, 1, 1, 1],
      ],
      roll,
    ),
  ]
  const layout: boolean[] = []
  let spare = 12 - blocks.reduce((sum, size) => sum + size + 1, 0)
  while (blocks.length) {
    const gap = roll(spare + 1)
    spare -= gap
    const [size] = blocks.splice(roll(blocks.length), 1)
    layout.push(...Array(gap).fill(false), ...Array(size).fill(true), false)
  }
  const moisture = Array.from({ length: 12 }, (_, i) =>
    layout[i] ? roll(4) * 5 : 40 + roll(9) * 5,
  )
  const dry = layout.filter(Boolean).length
  const passes = layout.filter((isDry, i) => isDry && !layout[i - 1]).length
  return {
    title: 'Watering round',
    goal: `Water the ${name(crop)} so that no row is dry tonight.`,
    tip: 'Skip rows that are wet enough. A wide pass waters two adjacent rows in the time of one.',
    start: () =>
      farmWith(
        { tool: 'sprayer', sensor: true },
        12,
        (i) => ({ state: 'growing', crop, readyDay: 3, moisture: moisture[i] }),
        seed,
      ),
    starter: {
      python: `tractor.drive_to_field()
for row in field.rows:
    print(row.index, row.moisture, row.needs_water)`,
      typescript: `tractor.driveToField();
for (const row of field.rows) {
  console.log(row.index, row.moisture, row.needsWater);
}`,
    },
    time: {
      metric: 'minutes',
      limits: { gold: shift(passes), silver: shift(dry), bronze: shift(12) },
    },
    fuel: litres(passes, dry, 12),
    code: {
      python: { gold: 55, silver: 80, bronze: 130 },
      typescript: { gold: 75, silver: 100, bronze: 160 },
    },
    check(farm) {
      const left = farm.fields[0].rows.filter(needsWater).length
      return sameDay(farm, {
        done: !left,
        progress: left ? `${left} dry ${left === 1 ? 'row' : 'rows'} left` : 'No dry rows',
        feedback: left
          ? `Some ${name(crop)} still need water. row.needs_water (Python) or row.needsWater (TypeScript) finds the rows.`
          : 'Every row will keep growing tonight.',
      })
    },
  }
}

function turnaround(roll: Roll, seed: string): Job {
  const ripe = pick(['wheat', 'carrot', 'corn', 'soybean', 'oats', 'barley'] as const, roll)
  const next = pick(
    (['wheat', 'carrot', 'corn', 'soybean', 'oats', 'sunflower'] as const).filter(
      (c) => c !== ripe,
    ),
    roll,
  )
  const count = pick([4, 6, 8], roll)
  const first = roll(13 - count)
  const inside = (i: number) => i >= first && i < first + count
  const start = () =>
    farmWith(
      { tool: 'harvester', drill: true },
      12,
      (i) =>
        inside(i)
          ? { state: 'ripe', crop: ripe, readyDay: 1 }
          : { state: 'growing', crop: 'corn', readyDay: 4, moisture: 60 },
      seed,
    )
  const [field] = start().fields
  const crates = field.rows
    .filter((_, i) => inside(i))
    .reduce((n, row) => n + rowYield(row, field), 0)
  const rows = `rows ${first + 1}–${first + count}`
  return {
    title: 'Quick turnaround',
    goal: `Store the ripe ${name(ripe)} from ${rows} and sow ${name(next)} there on day 1.`,
    tip: `Row ${first + 1} is field.rows[${first}]. The seeder has a direct drill, so it can sow stubble without the cultivator.`,
    start,
    starter: {
      python: `tractor.drive_to_field()
tractor.move(field.rows[${first}])
for direction in tractor.route:
    tractor.move(direction)
    tractor.work()
tractor.park()
tractor.attach(Attachment.Seeder)
print(${choice(next)}, farm.minutes_left)`,
      typescript: `tractor.driveToField();
tractor.move(field.rows[${first}]);
for (const direction of tractor.route) {
  tractor.move(direction);
  tractor.work();
}
tractor.park();
tractor.attach(Attachment.Seeder);
console.log(${choice(next)}, farm.minutesLeft);`,
    },
    time: {
      metric: 'minutes',
      limits: { gold: shift(count, 2), silver: shift(count * 2, 2), bronze: 720 },
    },
    fuel: litres(count, count * 2, count * 3),
    code: {
      python: { gold: 110, silver: 130, bronze: 220 },
      typescript: { gold: 140, silver: 160, bronze: 260 },
    },
    check(farm) {
      const planted = farm.fields[0].rows.filter(
        (row, i) => inside(i) && row.state === 'growing' && row.crop === next,
      ).length
      const stored = Math.min(crates, farm.stock[ripe])
      const done = planted === count && stored === crates
      return sameDay(farm, {
        done,
        progress: `${stored}/${crates} stored · ${planted}/${count} sown`,
        feedback: done
          ? 'The harvest is in and the next one is already growing.'
          : `Harvest ${rows}, keep the crates, then return to the garage for the seeder.`,
      })
    },
  }
}

// The most crates that `passes` wide passes over separate pairs can bring in.
function bestPairs(yields: readonly number[], passes: number, from = 0): number {
  if (!passes) return 0
  if (from + 1 >= yields.length) return -Infinity
  return Math.max(
    yields[from] + yields[from + 1] + bestPairs(yields, passes - 1, from + 2),
    bestPairs(yields, passes, from + 1),
  )
}

function survey(roll: Roll, seed: string): Job {
  const crop = pick(['oats', 'soybean', 'sunflower', 'potato'] as const, roll)
  const { days, soil } = cropInfo[crop]
  const start = () =>
    farmWith({ tool: 'seeder', drill: true, sensor: true, lifter: true }, 12, undefined, seed)
  const [field] = start().fields
  const yields = field.rows.map((row) => rowYield(sown(row, crop, 1, false), field))
  const passes = 3 + roll(2)
  const target = bestPairs(yields, passes)
  let singles = 0
  let crates = 0
  for (const count of [...yields].sort((a, b) => b - a)) {
    if (crates >= target) break
    crates += count
    singles++
  }
  // Rows start at 60% moisture and the first five nights are always dry.
  const thirsty = days * waterUse(crop) > 60
  const trips = thirsty ? 3 : 2
  return {
    title: 'Soil survey',
    goal: `Store ${target} crates of ${name(crop)}. You don’t need every row.`,
    tip: `A row on ${soil} yields ${Math.max(...yields)} crates of ${name(crop)}. Other soil has weeds and yields ${Math.min(...yields)}. Ready after ${days} nights${thirsty ? ', if you water before the last one' : ''}.`,
    start,
    starter: {
      python: `for row in field.rows:
    print(row.index, row.soil)
tractor.drive_to_field()
tractor.move(field.rows[0])
for direction in tractor.route:
    tractor.move(direction)
    tractor.work(crop=${choice(crop)})`,
      typescript: `for (const row of field.rows) {
  console.log(row.index, row.soil);
}
tractor.driveToField();
tractor.move(field.rows[0]);
for (const direction of tractor.route) {
  tractor.move(direction);
  tractor.work(tractor.row, ${choice(crop)});
}`,
    },
    time: { metric: 'days', limits: { gold: days + 1, silver: days + 1, bronze: days + 3 } },
    fuel: litres(passes * trips, singles * trips, 12 * trips),
    code: thirsty
      ? {
          python: { gold: 140, silver: 170, bronze: 230 },
          typescript: { gold: 170, silver: 200, bronze: 270 },
        }
      : {
          python: { gold: 115, silver: 135, bronze: 190 },
          typescript: { gold: 145, silver: 165, bronze: 230 },
        },
    check: (farm) => storage(farm, { [crop]: target }),
  }
}

function mixed(roll: Roll, seed: string): Job {
  const list = pick<Crop[]>(
    [
      ['wheat', 'carrot'],
      ['wheat', 'corn'],
      ['carrot', 'corn'],
      ['wheat', 'carrot', 'corn'],
    ],
    roll,
  )
  // At most 12 crates, so every order fits the field at once.
  const orders = list.map((crop) => ({ crop, count: (list.length > 2 ? 2 : 4) + 2 * roll(2) }))
  const needs = Object.fromEntries(orders.map(({ crop, count }) => [crop, count]))
  const total = orders.reduce((sum, { count }) => sum + count, 0)
  const nights = orders.map(({ crop }) => cropInfo[crop].days)
  const corn = needs.corn ?? 0
  // Sow and harvest everything once. Only corn has to be watered.
  const passes = total + corn / 2
  const last = Math.max(...nights)
  const words = orders.map(({ crop, count }) => count + ' ' + name(crop))
  return {
    title: 'Mixed order',
    goal: `Store ${words.slice(0, -1).join(', ')} and ${words.at(-1)} in as few days as possible.`,
    tip:
      'Wheat takes one night, carrots two and corn three. Crops can grow side by side.' +
      (corn ? ' Water the corn before its third night.' : ''),
    start: () => farmWith({ tool: 'seeder', drill: true, sensor: true }, 12, undefined, seed),
    starter: {
      python: `def sow(crop, first, last):
    for i in range(first, last, 2):
        tractor.move(field.rows[i])
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work_pair(crop=crop)

tractor.drive_to_field()
sow(${choice(orders[0].crop)}, 0, ${orders[0].count})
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
sow(${choice(orders[0].crop)}, 0, ${orders[0].count});
console.log(farm.minutesLeft);`,
    },
    time: {
      metric: 'days',
      limits: { gold: last + 1, silver: last + 1, bronze: nights.reduce((a, b) => a + b) + 1 },
    },
    fuel: litres(passes, passes * 2, passes * 3),
    code: {
      python: { gold: 165, silver: 210, bronze: 280 },
      typescript: { gold: 200, silver: 260, bronze: 340 },
    },
    check: (farm) => storage(farm, needs),
  }
}

const jobs = [watering, turnaround, survey, mixed]

/** The challenge of a UTC date such as 2027-01-01, for `?id=daily-2027-01-01`. */
const build = remember((date): Challenge => {
  // Taking turns keeps two days in a row from sharing a job.
  const job = jobs[(Date.parse(date) / DAY) % jobs.length]
  return { id: dailyId(date), ...job(dice(date, 'daily'), date) }
})
export function findDaily(id: string) {
  const date = dailyDate(id)
  return date ? build(date) : undefined
}
