import { initial, orderProgress, outstanding, plan, type Farm, type Step } from '../farm.ts'
import { bareRow, sown } from '../growing.ts'
import { accept } from '../market.ts'

const DUE = 5

function start(): Farm {
  let farm = initial()
  farm.ownedHarvesters.push('carrot')
  farm.balance = 2000
  farm.deliveries = 1
  farm.served = ['bakery']
  farm = accept({ ...farm, contract: null }, 'grocer')
  farm.stock = { ...farm.stock, carrot: 2 }
  const field = farm.fields[0]
  field.tool = 'seeder'
  field.rows = field.rows.map((row, index) =>
    index < 2 ? sown(bareRow(0, index), 'carrot', farm.day, false) : { ...row, state: 'tilled' },
  )
  return plan(farm, 'drive', '', 0).state
}

function check(farm: Farm, steps: readonly Step[] = []) {
  const firstDelivery = steps.find((step) => step.kind === 'deliver')?.state ?? farm
  if (firstDelivery.served.includes('grocer') && firstDelivery.availableFrom.grocer === DUE + 1) {
    return {
      done: true,
      progress: 'Order delivered',
      feedback: 'Delivered all 10 carrots to the Village grocer on time across two waves.',
    }
  }
  if (farm.contract?.id !== 'grocer' || farm.contract.due !== DUE) {
    return {
      done: false,
      progress: 'Order missed',
      feedback: 'The Village grocer order was due on day 5. Replant on day 3 and deliver by day 5.',
    }
  }
  const { count, total, ready } = orderProgress(farm)
  const progress = `${count}/${total} crates packed`
  if (ready) {
    return {
      done: false,
      progress,
      feedback: 'All 10 carrots are packed. Call farm.deliver() before day 5 ends.',
    }
  }
  const missing = outstanding(farm, 'carrot')
  if (farm.day > 3) {
    return {
      done: false,
      progress,
      feedback: `Short ${missing} carrots on day ${farm.day}. Replant the second wave on day 3 so it ripens by day 5.`,
    }
  }
  return {
    done: false,
    progress,
    feedback: `Short ${missing} carrots on day ${farm.day}. Cultivate and plant ${missing} more rows on day 3, then wait 2 days and harvest.`,
  }
}

export const deadline = {
  id: 'deadline' as const,
  title: 'Meet grocer deadline',
  goal: 'Fill and deliver the Village grocer’s 10-carrot order by day 5. Replant the shortage on day 3.',
  start,
  starter: {
    python: `def work_all(state, crop=Crop.Wheat):
    for row in field.rows:
        if row.state == state:
            tractor.move(row)
            for direction in tractor.route:
                tractor.move(direction)
                tractor.work(row, crop)

def switch_tool(tool):
    if tractor.tool != tool:
        tractor.park()
        tractor.attach(tool)
    tractor.drive_to_field()

work_all(RowState.Tilled, Crop.Carrot)
farm.sleep(2)
switch_tool(Attachment.Harvester)
work_all(RowState.Ripe)

if farm.can_deliver:
    farm.deliver()
else:
    print("Short", farm.shortage(Crop.Carrot), "carrots. Sow by day", farm.sow_by(Crop.Carrot))`,
    typescript: `function workAll(state: string, crop = Crop.Wheat) {
  for (const row of field.rows) {
    if (row.state === state) {
      tractor.move(row);
      for (const direction of tractor.route) {
        tractor.move(direction);
        tractor.work(row, crop);
      }
    }
  }
}

function switchTool(tool: Attachment) {
  if (tractor.tool !== tool) {
    tractor.park();
    tractor.attach(tool);
  }
  tractor.driveToField();
}

workAll(RowState.Tilled, Crop.Carrot);
farm.sleep(2);
switchTool(Attachment.Harvester);
workAll(RowState.Ripe);

if (farm.canDeliver) {
  farm.deliver();
} else {
  console.log("Short", farm.shortage(Crop.Carrot), "carrots. Sow by day", farm.sowBy(Crop.Carrot));
}`,
  },
  hints: {
    python: [
      'After the day 3 harvest you have 8 of 10 carrots, and farm.sow_by(Crop.Carrot) is day 3. You need a second wave today.',
      'On day 3, switch to Attachment.Cultivator, cultivate at least 2 rows, switch to Attachment.Seeder, plant carrots, call farm.sleep(2), harvest and deliver.',
    ] as [string, string],
    typescript: [
      'After the day 3 harvest you have 8 of 10 carrots, and farm.sowBy(Crop.Carrot) is day 3. You need a second wave today.',
      'On day 3, switch to Attachment.Cultivator, cultivate at least 2 rows, switch to Attachment.Seeder, plant carrots, call farm.sleep(2), harvest and deliver.',
    ] as [string, string],
  },
  check,
}
