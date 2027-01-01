import { initial, plan, purchase, SHIFT_MINUTES, type Farm } from '../farm.ts'

const MAX_ROWS = 3

function start(): Farm {
  let farm = initial()
  farm.balance = 2600
  farm.contract = null
  farm = purchase(farm, 0, 'expand')
  farm.balance = 2000
  const field = farm.fields[0]
  field.tool = 'cultivator'
  // Driving out takes 8 minutes -> clock lands at 15:32 (148 minutes left).
  // 3 passes (108 min) + parking (8 min) fit with 32 min left; a 4th pass leaves only 4 min.
  field.minutes = 564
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
    field.tractor !== 'a84'
  ) {
    return {
      done: false,
      progress: 'Equipment changed',
      feedback: 'Keep the starting A84 and 8-row field without buying upgrades.',
    }
  }
  if (farm.day !== before.day) {
    return {
      done: false,
      progress: 'Wrong day · stay on day 1',
      feedback: 'Cultivate what fits today and park before 18:00 without calling farm.wait().',
    }
  }
  if (field.rows.some((row) => row.crop !== null || Boolean(row.progress?.seed))) {
    return {
      done: false,
      progress: 'Unexpected planting',
      feedback: 'Only cultivate rows today, then park in the garage.',
    }
  }

  const tilled = field.rows.filter((row) => row.state === 'tilled' && !row.progress).length
  const partial = field.rows.some((row) => Boolean(row.progress))
  const parked = field.last === -1
  const minutesLeft = SHIFT_MINUTES - field.minutes
  const progress = `${tilled}/${MAX_ROWS} rows · ${parked ? 'parked' : 'in field'}`

  if (!parked) {
    return {
      done: false,
      progress,
      feedback:
        tilled >= MAX_ROWS
          ? `${tilled} rows tilled, but the tractor is still in the field. Keep travel minutes to park.`
          : 'Park in the garage before 18:00 after cultivating.',
    }
  }
  if (partial) {
    return {
      done: false,
      progress,
      feedback: 'A row was left partly cultivated. Check shift time before starting a new pass.',
    }
  }
  if (tilled >= MAX_ROWS) {
    return {
      done: true,
      progress,
      feedback: 'Cultivated all 3 rows that fit in the shift and parked cleanly before 18:00.',
    }
  }
  return {
    done: false,
    progress,
    feedback:
      tilled === 0
        ? 'No rows cultivated yet. Loop while enough shift time remains for a pass and parking.'
        : `Only ${tilled} of ${MAX_ROWS} rows cultivated with ${minutesLeft} min left. Reserve pass time plus parking.`,
  }
}

export const limits = {
  id: 'limits' as const,
  title: 'Park before 18:00',
  goal: 'Cultivate as many rows as fit in a while loop and still park in the garage by 18:00.',
  start,
  starter: {
    python: `index = 0
while index < len(field.rows) and farm.minutes_left >= 120:
    row = field.rows[index]
    tractor.move(row)
    for direction in tractor.route:
        tractor.move(direction)
        tractor.work(row)
    index += 1

tractor.park()`,
    typescript: `let index = 0;
while (index < field.rows.length && farm.minutesLeft >= 120) {
  const row = field.rows[index];
  tractor.move(row);
  for (const direction of tractor.route) {
    tractor.move(direction);
    tractor.work(row);
  }
  index++;
}

tractor.park();`,
  },
  hints: {
    python: [
      'Reserving 120 minutes stops after one row. How long do one pass and the trip back to the garage actually take?',
      'Replace 120 with tractor.pass_minutes + tractor.travel_minutes so the while loop stops with time to park.',
    ] as [string, string],
    typescript: [
      'Reserving 120 minutes stops after one row. How long do one pass and the trip back to the garage actually take?',
      'Replace 120 with tractor.passMinutes + tractor.travelMinutes so the while loop stops with time to park.',
    ] as [string, string],
  },
  check,
}
