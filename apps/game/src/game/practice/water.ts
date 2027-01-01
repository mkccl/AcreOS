import { initial, needsWater, sectionResult, tomorrow, type Farm } from '../farm.ts'

function start(): Farm {
  const farm = initial()
  farm.ownedHarvesters.push('corn')
  farm.contract = null
  farm.deliveries = 2
  farm.served = ['bakery', 'grocer']
  const field = farm.fields[0]
  field.sensor = true
  field.tool = 'sprayer'
  field.rows = field.rows.map((row) => sectionResult(row, 'corn', farm.day, false, 'seeder'))

  // Yesterday's sprayer only covered alternate rows.
  const yesterday = tomorrow(farm)
  yesterday.fields[0].rows = yesterday.fields[0].rows.map((row, i) =>
    i % 2 ? sectionResult(row, 'corn', yesterday.day, false) : row,
  )
  return tomorrow(yesterday)
}

export const water = {
  id: 'water' as const,
  title: 'Water dry corn',
  goal: 'Water every dry corn row before nightfall. Leave the healthy rows unchanged.',
  start,
  starter: {
    python: `tractor.drive_to_field()
for row in field.rows:
    if row.needs_water and row.index == 0:
        tractor.move(row)
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work(row)`,
    typescript: `tractor.driveToField();
for (const row of field.rows) {
  if (row.needsWater && row.index === 0) {
    tractor.move(row);
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.work(row);
    }
  }
}`,
  },
  hints: {
    python: [
      'With and, both tests must pass. What happens when the loop reaches the next dry row?',
      'Use if row.needs_water: to let the sensor pick every dry row.',
    ] as [string, string],
    typescript: [
      'With &&, both tests must pass. What happens when the loop reaches the next dry row?',
      'Use if (row.needsWater) to let the sensor pick every dry row.',
    ] as [string, string],
  },
  check(farm: Farm) {
    const before = start()
    const rows = farm.fields[0].rows
    let restored = 0
    let dry = 0
    let changed = false
    before.fields[0].rows.forEach((original, i) => {
      const row = rows[i]
      const growing = row?.state === 'growing' && row.crop === 'corn'
      if (needsWater(original)) {
        dry++
        if (growing && !needsWater(row)) restored++
      } else if (
        !growing ||
        row.moisture !== original.moisture ||
        row.progress ||
        row.readyDay !== original.readyDay
      ) {
        changed = true
      }
    })
    const progress = `${restored}/${dry} dry rows watered`
    if (farm.day !== before.day)
      return {
        done: false,
        progress,
        feedback: 'Night fell. Finish watering without calling farm.wait.',
      }
    if (changed)
      return {
        done: false,
        progress,
        feedback: 'A healthy row changed. Check the sensor before spraying.',
      }
    const done = restored === dry
    return {
      done,
      progress,
      feedback: done
        ? 'All dry corn watered. The healthy rows are untouched!'
        : 'Some corn is still dry. Check whether your condition lets every dry row through.',
    }
  },
}
