import { initial, type Farm } from '../farm.ts'

const TOTAL_ROWS = 6

function start(): Farm {
  const farm = initial()
  farm.ownedHarvesters.push('carrot')
  farm.balance = 2000
  farm.contract = null
  farm.deliveries = 1
  farm.served = ['bakery']
  const field = farm.fields[0]
  field.tool = 'cultivator'
  field.last = -1
  field.rows = field.rows.map((row, index) => ({
    ...row,
    state: index % 2 === 0 ? 'soil' : 'tilled',
  }))
  return farm
}

function check(farm: Farm) {
  const before = start()
  const field = farm.fields[0]
  if (!field || farm.fields.length !== 1 || field.rows.length !== TOTAL_ROWS) {
    return {
      done: false,
      progress: 'Field layout changed',
      feedback: 'Keep the 6-row field, cultivate bare rows and plant carrots on all 6 rows.',
    }
  }
  if (farm.day !== before.day) {
    return {
      done: false,
      progress: 'Wrong day · stay on day 1',
      feedback: 'Finish cultivating and planting all 6 rows on day 1 without advancing the day.',
    }
  }

  let carrots = 0
  let wrongCrop = 0
  let bare = 0
  let tilled = 0
  let partial = 0

  for (const row of field.rows) {
    if (row.state === 'growing' && row.crop === 'carrot' && !row.progress) {
      carrots++
    } else if (
      (row.crop && row.crop !== 'carrot') ||
      (row.progress?.seed && row.progress.seed !== 'carrot')
    ) {
      wrongCrop++
    } else if (row.progress) {
      partial++
    } else if (row.state === 'soil') {
      bare++
    } else if (row.state === 'tilled') {
      tilled++
    }
  }

  const progress = `${carrots}/${TOTAL_ROWS} carrot rows planted`
  if (wrongCrop > 0) {
    return {
      done: false,
      progress,
      feedback:
        'A row was planted with the wrong crop. Pass Crop.Carrot into tractor.work(row, crop).',
    }
  }
  if (carrots === TOTAL_ROWS) {
    return {
      done: true,
      progress,
      feedback: 'All 6 rows cultivated and planted with carrots using your row helper.',
    }
  }
  if (partial > 0) {
    return {
      done: false,
      progress,
      feedback: 'A row is only partly worked. Finish all 5 sections of every row.',
    }
  }
  if (bare === 0 && tilled === TOTAL_ROWS) {
    return {
      done: false,
      progress,
      feedback: 'All 6 rows are tilled. Add a crop parameter to your helper and plant carrots.',
    }
  }
  if (bare > 0) {
    return {
      done: false,
      progress,
      feedback: `${bare} bare soil ${bare === 1 ? 'row remains' : 'rows remain'}. Cultivate bare rows before switching to the seeder.`,
    }
  }
  return {
    done: false,
    progress,
    feedback: `${carrots} of ${TOTAL_ROWS} rows planted with carrots. Loop over every tilled row to finish.`,
  }
}

export const helper = {
  id: 'helper' as const,
  title: 'Reusable row helper',
  goal: 'Cultivate the bare rows, switch to the seeder and plant carrots on all 6 rows today.',
  start,
  starter: {
    python: `def work_row(row):
    tractor.move(row)
    for direction in tractor.route:
        tractor.move(direction)
        tractor.work(row)

tractor.drive_to_field()
for row in field.rows:
    if row.state == RowState.Soil:
        work_row(row)

tractor.park()
tractor.attach(Attachment.Seeder)
tractor.drive_to_field()
# Add a crop parameter to work_row, then plant carrots on every tilled row.`,
    typescript: `function workRow(row) {
  tractor.move(row);
  for (const direction of tractor.route) {
    tractor.move(direction);
    tractor.work(row);
  }
}

tractor.driveToField();
for (const row of field.rows) {
  if (row.state === RowState.Soil) {
    workRow(row);
  }
}

tractor.park();
tractor.attach(Attachment.Seeder);
tractor.driveToField();
// Add a crop parameter to workRow, then plant carrots on every tilled row.`,
  },
  hints: {
    python: [
      'Give work_row a second parameter with a default, such as def work_row(row, crop=Crop.Wheat):, and pass crop to tractor.work(row, crop).',
      'After driving back with the seeder, loop over field.rows and call work_row(row, Crop.Carrot) when row.state == RowState.Tilled.',
    ] as [string, string],
    typescript: [
      'Give workRow a second parameter with a default, such as function workRow(row, crop = Crop.Wheat), and pass crop to tractor.work(row, crop).',
      'After driving back with the seeder, loop over field.rows and call workRow(row, Crop.Carrot) when row.state === RowState.Tilled.',
    ] as [string, string],
  },
  check,
}
