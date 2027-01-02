import { cropInfo } from '../../src/game/crops.ts'
import { needsWater } from '../../src/game/farm.ts'
import { rowYield, sown } from '../../src/game/growing.ts'

// Writes a gold, silver and bronze script for any daily challenge. It plans
// from the goal text and the starting farm, as a player would, and never reads
// the limits.
const cap = (word) => word[0].toUpperCase() + word.slice(1)
const cropNamed = (name) =>
  Object.keys(cropInfo).find((crop) => cropInfo[crop].name.toLowerCase() === name)
const names = Object.values(cropInfo)
  .map((crop) => crop.name.toLowerCase())
  .join('|')

// Visit these rows with one tool, one or two rows per pass.
const job = {
  python: (pair) => `def job(tool, rows, crop=Crop.Wheat):
    tractor.park()
    tractor.attach(tool)
    tractor.drive_to_field()
    for i in rows:
        tractor.move(field.rows[i])
        for way in tractor.route:
            tractor.move(way)
            tractor.${pair ? 'work_pair(crop=crop)' : 'work(tractor.row, crop)'}
`,
  typescript: (pair) => `function job(tool: Attachment, rows: number[], crop: Crop = Crop.Wheat) {
  tractor.park();
  tractor.attach(tool);
  tractor.driveToField();
  for (const i of rows) {
    tractor.move(field.rows[i]);
    for (const way of tractor.route) {
      tractor.move(way);
      tractor.${pair ? 'workPair' : 'work'}(tractor.row, crop);
    }
  }
}
`,
}
const wait = (n) => ({ wait: n })
const use = (tool, rows, crop) => ({ tool, rows, crop })

function write(language, pair, steps) {
  const end = language === 'python' ? '\n' : ';\n'
  const lines = steps.map((step) => {
    if (step.wait) return `farm.wait(${step.wait})` + end
    const crop = step.crop ? ', Crop.' + cap(step.crop) : ''
    return `job(Attachment.${step.tool}, [${step.rows}]${crop})` + end
  })
  return job[language](pair) + lines.join('')
}

// Every way to choose `count` separate pairs.
function* pairs(rows, count, from = 0) {
  if (!count) return yield []
  for (let i = from; i + 1 < rows; i++)
    for (const rest of pairs(rows, count - 1, i + 2)) yield [i, ...rest]
}

const scan = {
  python: (pair, all) => `tractor.drive_to_field()
for row in field.rows:
    if ${all ? 'row' : 'row.needs_water'}:
        tractor.move(row)
        for direction in tractor.route:
            tractor.move(direction)
            tractor.${pair ? 'work_pair()' : 'work(row)'}`,
  typescript: (pair, all) => `tractor.driveToField();
for (const row of field.rows) {
  if (${all ? 'row' : 'row.needsWater'}) {
    tractor.move(row);
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.${pair ? 'workPair()' : 'work(row)'};
    }
  }
}`,
}

const every = (rows, step) => rows.filter((_, i) => i % step === 0)
const range = (start, count) => Array.from({ length: count }, (_, i) => start + i)

export function dailySolutions(challenge, language) {
  const field = challenge.start().fields[0]
  const { goal } = challenge
  if (challenge.title === 'Watering round') {
    assertDry(field)
    return {
      gold: scan[language](true),
      silver: scan[language](false),
      bronze: scan[language](false, true),
    }
  }
  if (challenge.title === 'Quick turnaround') {
    const [, first, last] = goal.match(/rows (\d+)–(\d+)/).map(Number)
    const next = cropNamed(goal.match(new RegExp(`sow (${names})`))[1])
    const rows = range(first - 1, last - first + 1)
    const plan = (rows) => [use('Harvester', rows), use('Seeder', rows, next)]
    return {
      gold: write(language, true, plan(every(rows, 2))),
      silver: write(language, false, plan(rows)),
      // Two rows too many, where nothing is ripe or free.
      bronze: write(language, false, [...plan(rows), use('Sprayer', rows.slice(0, 2))]),
    }
  }
  const orders = [...goal.matchAll(new RegExp(`(\\d+) (?:crates of )?(${names})`, 'g'))].map(
    ([, count, name]) => ({ count: Number(count), crop: cropNamed(name) }),
  )
  if (challenge.title === 'Soil survey') {
    const [{ count, crop }] = orders
    const { days, water = 25 } = cropInfo[crop]
    const yields = field.rows.map((row) => rowYield(sown(row, crop, 1, false), field))
    const sum = (rows) => rows.reduce((total, i) => total + yields[i], 0)
    let gold
    for (let n = 1; !gold; n++)
      gold = [...pairs(12, n)].find((starts) => sum(starts.flatMap((i) => [i, i + 1])) >= count)
    const best = range(0, 12).sort((a, b) => yields[b] - yields[a])
    const silver = best.slice(
      0,
      range(1, 12).find((n) => sum(best.slice(0, n)) >= count),
    )
    const plan = (rows, late = 0) => [
      use('Seeder', rows, crop),
      ...(days * water > 60
        ? [wait(days - 1), use('Sprayer', rows), wait(1 + late)]
        : [wait(days + late)]),
      use('Harvester', rows),
    ]
    return {
      gold: write(language, true, plan(gold)),
      silver: write(language, false, plan(silver)),
      bronze: write(language, false, plan(silver, 1)),
    }
  }
  // Mixed order: side by side for gold and silver, one crop after another for bronze.
  const beds = orders.map(({ crop, count }, i) => ({
    crop,
    rows: range(
      orders.slice(0, i).reduce((sum, o) => sum + o.count, 0),
      count,
    ),
  }))
  const plan = (beds, step) => {
    const longest = Math.max(...beds.map(({ crop }) => cropInfo[crop].days))
    const corn = beds.find(({ crop }) => crop === 'corn')
    return [
      ...beds.map(({ crop, rows }) => use('Seeder', every(rows, step), crop)),
      ...(corn ? [wait(2), use('Sprayer', every(corn.rows, step)), wait(1)] : [wait(longest)]),
      use(
        'Harvester',
        every(
          beds.flatMap(({ rows }) => rows),
          step,
        ),
      ),
    ]
  }
  return {
    gold: write(language, true, plan(beds, 2)),
    silver: write(language, false, plan(beds, 1)),
    bronze: write(
      language,
      true,
      beds.flatMap((bed) => plan([bed], 2)),
    ),
  }
}

function assertDry(field) {
  if (!field.rows.some(needsWater)) throw Error('Nothing to water.')
}
