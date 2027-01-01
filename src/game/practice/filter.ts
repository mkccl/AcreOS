import { initial, plan, purchase, type Farm, type Row } from '../farm.ts'
import { bareRow, sown } from '../growing.ts'

const WHEAT_ROW = 3
const LOAM_TARGETS = [0, 6, 7] as const
const OTHER_TILLED = [1, 2, 4, 5] as const

function start(): Farm {
  let farm = initial()
  farm.balance = 2600
  farm.contract = null
  farm.deliveries = 3
  farm.served = ['bakery', 'grocer', 'bistro']
  farm = purchase(farm, 0, 'expand')
  farm.balance = 2000
  const field = farm.fields[0]
  field.tool = 'seeder'
  field.rows = field.rows.map((row, index) => {
    const soil = index === 7 ? 'loam' : row.soil
    if (index === WHEAT_ROW) return sown({ ...bareRow(0, index), soil }, 'wheat', farm.day, false)
    return { ...row, soil, state: 'tilled' }
  })
  return plan(farm, 'drive', '', 0).state
}

function sameWheat(row: Row | undefined, original: Row) {
  return (
    !!row &&
    row.state === original.state &&
    row.crop === original.crop &&
    row.readyDay === original.readyDay &&
    row.moisture === original.moisture &&
    !row.progress
  )
}

function isCleanTilled(row: Row | undefined) {
  return (
    !!row &&
    row.state === 'tilled' &&
    row.crop === null &&
    row.readyDay === 0 &&
    row.moisture === 0 &&
    !row.progress
  )
}

function check(farm: Farm) {
  const before = start()
  const field = farm.fields[0]
  if (!field || farm.fields.length !== 1 || field.rows.length !== before.fields[0].rows.length) {
    return {
      done: false,
      progress: 'Field layout changed',
      feedback: 'Keep the 8-row field and plant soybeans only on the tilled loam rows.',
    }
  }
  if (farm.day !== before.day) {
    return {
      done: false,
      progress: 'Wrong day · stay on day 1',
      feedback: 'Finish planting the loam rows on day 1 without calling farm.wait().',
    }
  }
  if (!sameWheat(field.rows[WHEAT_ROW], before.fields[0].rows[WHEAT_ROW])) {
    return {
      done: false,
      progress: 'Wheat row disturbed',
      feedback: 'Leave the growing wheat on row 4 untouched.',
    }
  }

  let planted = 0
  let wrongCrop = false
  let partial = false
  for (const i of LOAM_TARGETS) {
    const row = field.rows[i]
    if (row.state === 'growing' && row.crop === 'soybean' && !row.progress) {
      planted++
    } else if (
      (row.crop && row.crop !== 'soybean') ||
      (row.progress?.seed && row.progress.seed !== 'soybean')
    ) {
      wrongCrop = true
    } else if (row.progress) {
      partial = true
    }
  }

  const touchedOther = OTHER_TILLED.filter((i) => !isCleanTilled(field.rows[i]))
  const progress = `${planted}/${LOAM_TARGETS.length} loam rows sown`

  if (touchedOther.length > 0) {
    return {
      done: false,
      progress: 'Non-loam rows planted',
      feedback:
        'Sand and clay rows were changed too. Filter for loam soil (row.soil) before planting.',
    }
  }
  if (wrongCrop) {
    return {
      done: false,
      progress,
      feedback: 'Plant Crop.Soybean on the tilled loam rows, not another crop.',
    }
  }
  if (partial) {
    return {
      done: false,
      progress,
      feedback: 'Finish all 5 sections of each tilled loam row.',
    }
  }
  if (planted === LOAM_TARGETS.length) {
    return {
      done: true,
      progress,
      feedback: 'All 3 tilled loam rows planted with soybeans and every other row untouched.',
    }
  }
  return {
    done: false,
    progress,
    feedback:
      planted === 0
        ? 'No loam rows planted yet. Filter field.rows for tilled rows with loam soil.'
        : `${planted} of ${LOAM_TARGETS.length} tilled loam rows planted. Check your list filter.`,
  }
}

export const filter = {
  id: 'filter' as const,
  title: 'Match loam soil',
  goal: 'Filter the tilled loam rows and plant soybeans on them today. Leave other rows untouched.',
  start,
  starter: {
    python: `loam_rows = [row for row in field.rows if row.state == RowState.Tilled]

for row in loam_rows:
    tractor.move(row)
    for direction in tractor.route:
        tractor.move(direction)
        tractor.plant(row, Crop.Soybean)`,
    typescript: `const loamRows = field.rows.filter((row) => row.state === RowState.Tilled);

for (const row of loamRows) {
  tractor.move(row);
  for (const direction of tractor.route) {
    tractor.move(direction);
    tractor.plant(row, Crop.Soybean);
  }
}`,
  },
  hints: {
    python: [
      'The list includes every tilled row regardless of soil. Check row.soil inside the list comprehension.',
      'Use [row for row in field.rows if row.state == RowState.Tilled and row.soil == "loam"].',
    ] as [string, string],
    typescript: [
      'The list includes every tilled row regardless of soil. Check row.soil inside the filter callback.',
      'Use field.rows.filter((row) => row.state === RowState.Tilled && row.soil === "loam").',
    ] as [string, string],
  },
  check,
}
