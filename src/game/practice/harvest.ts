import {
  initial,
  orderProgress,
  outstanding,
  passMinutes,
  plan,
  purchase,
  sectionResult,
  SHIFT_MINUTES,
  tomorrow,
  type Farm,
  type Step,
} from '../farm.ts'
import { postCash } from '../cashFlow.ts'
import { accept, cropInfo, deliver } from '../market.ts'

const DUE = 5

// A bakery delivery unlocked the bistro. Three wheat and three carrot rows ripen
// on its deadline, and with the four stored crates they fill the order exactly.
function start(): Farm {
  let farm = purchase(initial(), 0, 'wide')
  farm = accept(deliver({ ...farm, stock: { ...farm.stock, wheat: 6 } }), 'bistro')
  farm = tomorrow(tomorrow(farm))
  const rows = farm.fields[0].rows.map((row, i) =>
    sectionResult({ ...row, state: 'tilled' }, i % 2 ? 'carrot' : 'wheat', farm.day, false),
  )
  farm = postCash(farm, 'seed', 3 * (cropInfo.wheat.seed + cropInfo.carrot.seed))
  farm = { ...farm, harvests: 10, stock: { wheat: 3, carrot: 1, corn: 0 } }
  farm = tomorrow(tomorrow({ ...farm, fields: [{ ...farm.fields[0], rows }] }))
  // Hitching and driving out bring the clock to 16:00. Three 36-minute passes fit before 18:00.
  const field = { ...farm.fields[0], minutes: 588, fuel: 28, distance: 1920 }
  farm = plan({ ...farm, fields: [field] }, 'attach', 'harvester', 0).state
  return plan(farm, 'drive', '', 0).state
}

function check(farm: Farm, steps: readonly Step[] = []) {
  // Delivery closes the pickup window the day after the deadline. A missed order
  // reopens later, so neither a late bistro order nor another buyer can match.
  // Later orders can overwrite the pickup date. In that case the first
  // shipment still records whether this particular order made the deadline.
  const firstDelivery = steps.find((step) => step.kind === 'deliver')?.state ?? farm
  if (firstDelivery.served.includes('bistro') && firstDelivery.availableFrom.bistro === DUE + 1)
    return {
      done: true,
      progress: 'Order delivered',
      feedback: 'The bistro got its order on time. Covering two rows per pass beat the clock.',
    }
  if (farm.contract?.id !== 'bistro' || farm.contract.due !== DUE)
    return {
      done: false,
      progress: 'Order missed',
      feedback: 'The bistro order was due today. Deliver it before the day ends, without waiting.',
    }
  const { count, total, ready } = orderProgress(farm)
  const field = farm.fields[0]
  let feedback = `Short ${outstanding(farm, 'wheat')} wheat and ${outstanding(farm, 'carrot')} carrots with ${SHIFT_MINUTES - field.minutes} min left. A pass takes ${passMinutes(field)} min, so make each one count.`
  if (ready) feedback = 'Every crate is packed. Deliver the order before the day ends.'
  else if (!field.rows.some((row) => row.state === 'ripe'))
    feedback = 'The field is empty but the order is short. Keep every stored crate for the bistro.'
  return { done: false, progress: `${count}/${total} crates packed`, feedback }
}

export const harvest = {
  id: 'harvest',
  title: 'Beat the clock',
  goal: 'It’s 16:00. Harvest all six ripe rows and deliver the Harvest bistro order before 18:00.',
  start,
  starter: {
    python: `# Harvest one row at a time while the shift lasts.
for row in field.rows:
    tractor.move(row)
    if tractor.can_work(row):
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work(row)

if farm.can_deliver:
    farm.deliver()
else:
    print("The order is still short.")`,
    typescript: `// Harvest one row at a time while the shift lasts.
for (const row of field.rows) {
  tractor.move(row);
  if (tractor.canWork(row)) {
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.work(row);
    }
  }
}

if (farm.canDeliver) {
  farm.deliver();
} else {
  console.log("The order is still short.");
}`,
  },
  hints: {
    python: [
      'Print farm.minutes_left and tractor.pass_minutes before the loop. How many passes fit?',
      'Your harvester is wide. Check tractor.can_work(row, pair=True), then call tractor.work_pair(row) in the inner loop.',
    ] as [string, string],
    typescript: [
      'Log farm.minutesLeft and tractor.passMinutes before the loop. How many passes fit?',
      'Your harvester is wide. Check tractor.canWork(row, Crop.Wheat, true), then call tractor.workPair(row) in the inner loop. The crop only matters when planting.',
    ] as [string, string],
  },
  check,
}
