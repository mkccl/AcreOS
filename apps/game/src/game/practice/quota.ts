import { initial, plan, type Farm, type Row } from '../farm.ts'
import { bareRow, sown } from '../growing.ts'

const TARGET = 3
const WHEAT_ROWS = [0, 3] as const
const TILLED_ROWS = [1, 2, 4, 5] as const

function start(): Farm {
  const farm = initial()
  farm.ownedHarvesters.push('carrot')
  farm.balance = 2000
  farm.contract = null
  farm.deliveries = 1
  farm.served = ['bakery']
  const field = farm.fields[0]
  field.tool = 'seeder'
  field.rows = field.rows.map((row, index) =>
    WHEAT_ROWS.includes(index as (typeof WHEAT_ROWS)[number])
      ? sown(bareRow(0, index), 'wheat', farm.day, false)
      : { ...row, state: 'tilled' },
  )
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
      feedback: 'Keep the 6-row field and plant carrots on exactly 3 tilled rows.',
    }
  }
  if (farm.day !== before.day) {
    return {
      done: false,
      progress: 'Wrong day · stay on day 1',
      feedback: 'Plant the 3 carrot rows today without calling farm.wait().',
    }
  }
  if (WHEAT_ROWS.some((i) => !sameWheat(field.rows[i], before.fields[0].rows[i]))) {
    return {
      done: false,
      progress: 'Wheat row disturbed',
      feedback: 'Leave the growing wheat on rows 1 and 4 untouched.',
    }
  }

  let carrots = 0
  let openTilled = 0
  let wrongCrop = false
  let partial = false
  let otherChange = false

  for (const i of TILLED_ROWS) {
    const row = field.rows[i]
    if (isCleanTilled(row)) {
      openTilled++
    } else if (row.state === 'growing' && row.crop === 'carrot' && !row.progress) {
      carrots++
    } else if (row.progress?.seed && row.progress.seed !== 'carrot') {
      wrongCrop = true
    } else if (row.crop && row.crop !== 'carrot') {
      wrongCrop = true
    } else if (row.progress) {
      partial = true
    } else {
      otherChange = true
    }
  }

  const progress = `${carrots}/${TARGET} carrot rows planted`
  if (wrongCrop) {
    return {
      done: false,
      progress,
      feedback: 'Plant Crop.Carrot on the tilled rows, not another crop.',
    }
  }
  if (partial) {
    return {
      done: false,
      progress,
      feedback: 'Finish all 5 sections of each planted row and leave 1 tilled row untouched.',
    }
  }
  if (otherChange) {
    return {
      done: false,
      progress,
      feedback: 'Leave the extra tilled row untouched instead of changing its ground state.',
    }
  }
  if (carrots > TARGET) {
    return {
      done: false,
      progress,
      feedback:
        'Planted all 4 tilled rows. Update planted after each row so the loop stops at 3.',
    }
  }
  if (carrots === TARGET && openTilled === 1) {
    return {
      done: true,
      progress,
      feedback: 'Exactly 3 carrot rows planted, 1 tilled row left open and the wheat untouched.',
    }
  }
  return {
    done: false,
    progress,
    feedback:
      carrots === 0
        ? 'No carrots planted yet. Plant 3 of the tilled rows and track the count with a variable.'
        : `Only ${carrots} of ${TARGET} carrot rows planted. Keep going until 3 tilled rows are sown.`,
  }
}

export const quota = {
  id: 'quota' as const,
  title: 'Plant exact rows',
  goal: 'Plant carrots on exactly 3 tilled rows today. Leave 1 tilled row open and the wheat untouched.',
  start,
  starter: {
    python: `target = 3
planted = 0

for row in field.rows:
    if row.state == RowState.Tilled and planted < target:
        tractor.move(row)
        for direction in tractor.route:
            tractor.move(direction)
            tractor.plant(row, Crop.Carrot)`,
    typescript: `const target = 3;
let planted = 0;

for (const row of field.rows) {
  if (row.state === RowState.Tilled && planted < target) {
    tractor.move(row);
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.plant(row, Crop.Carrot);
    }
  }
}`,
  },
  hints: {
    python: [
      'Look at planted inside the loop. Does its value ever change after a row is planted?',
      'Add planted += 1 right after the inner loop finishes planting a row so planted < target stops at 3.',
    ] as [string, string],
    typescript: [
      'Look at planted inside the loop. Does its value ever change after a row is planted?',
      'Add planted++ right after the inner loop finishes planting a row so planted < target stops at 3.',
    ] as [string, string],
  },
  check,
}
