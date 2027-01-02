import {
  initial,
  orderProgress,
  outstanding,
  plan,
  purchase,
  type Farm,
  type Program,
  type Step,
} from '../farm.ts'
import { bareRow, sown } from '../growing.ts'
import type { Language } from '../language.ts'

const START_DAY = 3
const DUE = 5

const eastPrograms: Record<Language, Program[]> = {
  python: [
    {
      name: 'East harvester',
      language: 'python',
      fields: [1],
      code: `if any(row.is_ready for row in field.rows):
    tractor.drive_to_field()
    for row in field.rows:
        if row.is_ready:
            tractor.move(row)
            if tractor.can_work(row):
                for direction in tractor.route:
                    tractor.move(direction)
                    tractor.harvest(row)`,
    },
  ],
  typescript: [
    {
      name: 'East harvester',
      language: 'typescript',
      fields: [1],
      code: `if (field.rows.some((row) => row.isReady)) {
  tractor.driveToField();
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
}`,
    },
  ],
}

function start(): Farm {
  let farm = initial()
  farm.ownedHarvesters.push('carrot')
  farm.day = START_DAY
  farm.balance = 5000
  farm.deliveries = 2
  farm.served = ['bakery', 'grocer']
  farm = purchase(farm, 0, 'field')
  farm.balance = 2000
  farm.contract = { id: 'bistro', due: DUE }

  // North Field (field 0): player's tractor, 6 tilled rows with seeder ready in the field.
  const north = farm.fields[0]
  north.tool = 'seeder'
  north.rows = north.rows.map((row) => ({ ...row, state: 'tilled' }))

  // East Field (field 1): partner tractor with a scheduled morning harvester and 6 wheat rows ripening tomorrow.
  const east = farm.fields[1]
  east.tool = 'harvester'
  east.last = -1
  east.rows = east.rows.map((_, index) => sown(bareRow(1, index), 'wheat', START_DAY, false))

  return plan(farm, 'drive', '', 0).state
}

function check(farm: Farm, steps: readonly Step[] = []) {
  if (farm.fields.length !== 2 || farm.fields[0].rows.length !== 6) {
    return {
      done: false,
      progress: 'Field layout changed',
      feedback: 'Keep North and East Fields as given and share the bistro order between them.',
    }
  }
  const firstDelivery = steps.find((step) => step.kind === 'deliver')?.state ?? farm
  if (firstDelivery.served.includes('bistro') && firstDelivery.availableFrom.bistro === DUE + 1) {
    return {
      done: true,
      progress: 'Order delivered',
      feedback: 'North and East Fields split the bistro order and delivered on time.',
    }
  }
  if (farm.contract?.id !== 'bistro' || farm.contract.due !== DUE) {
    return {
      done: false,
      progress: 'Order missed',
      feedback: 'The bistro order was due on day 5. Plant carrots on North Field and deliver by day 5.',
    }
  }
  const { count, total, ready } = orderProgress(farm)
  const progress = `${count}/${total} crates packed`
  if (ready) {
    return {
      done: false,
      progress,
      feedback: 'Both fields packed the order. Call farm.deliver() before day 5 ends.',
    }
  }
  const needWheat = outstanding(farm, 'wheat')
  const needCarrot = outstanding(farm, 'carrot')
  if (needWheat === 0 && needCarrot > 0) {
    return {
      done: false,
      progress,
      feedback: `East Field already covered the wheat, leaving you short ${needCarrot} carrots. Use farm.shortage() before planting.`,
    }
  }
  return {
    done: false,
    progress,
    feedback: `Short ${needWheat} wheat and ${needCarrot} carrots. Let East Field handle the wheat while North Field grows carrots.`,
  }
}

export const fleet = {
  id: 'fleet' as const,
  title: 'Share the order',
  goal: 'Coordinate with East Field’s scheduled harvester to deliver the bistro order by day 5.',
  start,
  programs: eastPrograms,
  note: 'East Field runs a scheduled harvester each morning when you call farm.sleep().',
  starter: {
    python: `# East Field is already growing 6 wheat for the bistro order.
# Check what still needs to be planted on North Field.
crops_to_plant = [Crop.Wheat, Crop.Carrot]
row_index = 0

for crop in crops_to_plant:
    needed = farm.need(crop)
    while needed > 0 and row_index < len(field.rows):
        row = field.rows[row_index]
        tractor.move(row)
        for direction in tractor.route:
            tractor.move(direction)
            tractor.plant(row, crop)
        needed -= 1
        row_index += 1

farm.sleep(2)
tractor.park()
tractor.attach(Attachment.Harvester)
tractor.drive_to_field()
for row in field.rows:
    if row.is_ready:
        tractor.move(row)
        for direction in tractor.route:
            tractor.move(direction)
            tractor.harvest(row)

if farm.can_deliver:
    farm.deliver()
else:
    print("Short", farm.need(Crop.Wheat), "wheat and", farm.need(Crop.Carrot), "carrots.")`,
    typescript: `// East Field is already growing 6 wheat for the bistro order.
// Check what still needs to be planted on North Field.
const cropsToPlant = [Crop.Wheat, Crop.Carrot];
let rowIndex = 0;

for (const crop of cropsToPlant) {
  let needed = farm.need(crop);
  while (needed > 0 && rowIndex < field.rows.length) {
    const row = field.rows[rowIndex];
    tractor.move(row);
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.plant(row, crop);
    }
    needed--;
    rowIndex++;
  }
}

farm.sleep(2);
tractor.park();
tractor.attach(Attachment.Harvester);
tractor.driveToField();
for (const row of field.rows) {
  if (row.isReady) {
    tractor.move(row);
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.harvest(row);
    }
  }
}

if (farm.canDeliver) {
  farm.deliver();
} else {
  console.log("Short", farm.need(Crop.Wheat), "wheat and", farm.need(Crop.Carrot), "carrots.");
}`,
  },
  hints: {
    python: [
      'farm.need(crop) only checks storage, so North Field duplicates East Field’s wheat. Which farm helper counts crops growing across every field?',
      'Replace farm.need(crop) in the planting loop with farm.shortage(crop) so North Field plants the 4 missing carrots.',
    ] as [string, string],
    typescript: [
      'farm.need(crop) only checks storage, so North Field duplicates East Field’s wheat. Which farm helper counts crops growing across every field?',
      'Replace farm.need(crop) in the planting loop with farm.shortage(crop) so North Field plants the 4 missing carrots.',
    ] as [string, string],
  },
  check,
}
