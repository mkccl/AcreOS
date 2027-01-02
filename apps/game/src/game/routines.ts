import { crops } from './crops.ts'
import { products } from './industry.ts'
import type { Language } from './language.ts'
import { member } from './pythonValues.ts'

// The simple routine reports a full store or a seed shortage. The manager
// can wait for a pickup, switch to cheaper seed or skip investing today.
export const tendPython = (managed = false) => `def tend(tool, state):
    for row in field.rows:
        if row.state != state or row.care:
            continue
${managed ? '        if tool == Attachment.Harvester and row.crates > farm.local_left:\n            continue\n' : ''}        if tool == Attachment.Sprayer:
            if not row.needs_water or (weather.rain_expected and not farm.has_rule(Rule.Dry)):
                continue
        if field.drill and state == RowState.Soil:
            # Finish a partial cultivation before drilling.
            started = row.completed and not row.seed
            if bool(started) != (tool == Attachment.Cultivator):
                continue
        seed = row.seed or crop
        if tool == Attachment.Seeder and not row.seed and not farm.can_plant(crop):
            continue
${
  managed
    ? `        if tool == Attachment.Seeder and not row.seed and not farm.affordable_rows(seed):
            if not farm.affordable_rows(Crop.Wheat):
                continue
            seed = Crop.Wheat
`
    : ''
}        if farm.minutes_left < row.work_minutes:
            continue
        changing = tractor.tool != tool
        if changing:
            tractor.park()
            tractor.attach(tool)
        if tractor.in_garage:
            tractor.drive_to_field()
        tractor.move(row)
        if field.wide and tractor.can_work(
            row, seed, pair=True
        ):
            for direction in tractor.route:
                tractor.move(direction)
                tractor.work_pair(row, seed)
        elif tractor.can_work(row, seed):
            for direction in tractor.route:
                tractor.move(direction)
                tractor.work(row, seed)`

export const tendTypeScript = (managed = false) => `function tend(tool: Attachment, state: string) {
  for (const row of field.rows) {
    if (row.state !== state || row.care) continue;
${managed ? '    if (tool === Attachment.Harvester && row.crates > farm.localLeft) continue;\n' : ''}    if (tool === Attachment.Sprayer && (!row.needsWater || (weather.rainExpected && !farm.hasRule(Rule.Dry)))) continue;
    if (field.drill && state === RowState.Soil) {
      // Finish a partial cultivation before drilling.
      const started = row.completed > 0 && !row.seed;
      if (started !== (tool === Attachment.Cultivator)) continue;
    }
    ${managed ? 'let' : 'const'} seed = row.seed ?? crop;
    if (tool === Attachment.Seeder && !row.seed && !farm.canPlant(crop)) continue;
${
  managed
    ? `    if (tool === Attachment.Seeder && !row.seed && !farm.affordableRows(seed)) {
      if (!farm.affordableRows(Crop.Wheat)) continue;
      seed = Crop.Wheat;
    }
`
    : ''
}    if (farm.minutesLeft < row.workMinutes) continue;
    const changing = tractor.tool !== tool;
    if (changing) {
      tractor.park();
      tractor.attach(tool);
    }
    if (tractor.inGarage) tractor.driveToField();
    tractor.move(row);
    if (field.wide && tractor.canWork(row, seed, true)) {
      for (const direction of tractor.route) {
        tractor.move(direction);
        tractor.workPair(row, seed);
      }
    } else if (tractor.canWork(row, seed)) {
      for (const direction of tractor.route) {
        tractor.move(direction);
        tractor.work(row, seed);
      }
    }
  }
}`

// Keep both examples editable in the console. Build the literal lists from the
// catalogue so they teach the same crop, recipe and buyer names as autocomplete.
function list(values: string[], width = 4) {
  return values.map((value, i) => (i % width ? ' ' : '\n    ') + value + ',').join('') + '\n'
}

export const cropList = list(crops.map((c) => 'Crop.' + member(c)))
export const productList = list(products.map((p) => 'Product.' + member(p)))

export function businessRoutine(language: Language) {
  if (language === 'typescript')
    return `// Start on the home field. Supplies three buyers, then rotates crops.
let crop: Crop = Crop.Wheat;
${tendTypeScript(true)}

tend(Attachment.Harvester, RowState.Ripe);
if (farm.canDeliver) farm.deliver();
for (const buyer of [Buyer.Bakery, Buyer.Stand, Buyer.Grocer]) {
  if (!farm.supplied(buyer) && farm.canAccept(buyer) && farm.readyFor(buyer)) {
    farm.accept(buyer);
    farm.deliver();
    break;
  }
}

// Grow for orders first. After buyer three, plant what earns most per night.
// Every sale lowers tomorrow's price, so the best crop keeps changing.
const rotation = [Crop.Corn, Crop.Carrot, Crop.Wheat];
const grocer = farm.canPlant(Crop.Carrot) && farm.unlocked(Crop.Corn) && !farm.supplied(Buyer.Grocer);
const needed = rotation.find(item => farm.canPlant(item) && farm.sowingNeed(item) > 0);
if (needed) crop = needed;
else if (grocer) crop = Crop.Carrot;
else if (farm.unlocked(Crop.Soybean)) {
  for (const item of rotation) {
    if (farm.canPlant(item) && farm.margin(item) > farm.margin(crop)) crop = item;
  }
}

// Save ten carrots for the grocer. Sell the rest immediately.
for (const item of rotation) {
  let spare = farm.surplus(item);
  if (grocer && item === Crop.Carrot) spare = Math.min(spare, farm.stock(item) - 10);
  if (spare > 0) farm.sell(item, spare);
}

tend(Attachment.Harvester, RowState.Ripe);
tend(Attachment.Sprayer, RowState.Growing);
tend(Attachment.Cultivator, RowState.Soil);
if (field.drill) tend(Attachment.Seeder, RowState.Soil);
tend(Attachment.Seeder, RowState.Tilled);`
  return `# Start on the home field. Supplies three buyers, then rotates crops.
crop = Crop.Wheat
${tendPython(true)}

tend(Attachment.Harvester, RowState.Ripe)
if farm.can_deliver:
    farm.deliver()
for buyer in [Buyer.Bakery, Buyer.Stand, Buyer.Grocer]:
    if not farm.supplied(buyer) and farm.can_accept(buyer) and farm.ready_for(buyer):
        farm.accept(buyer)
        farm.deliver()
        break

# Grow for orders first. After buyer three, plant what earns most per night.
# Every sale lowers tomorrow's price, so the best crop keeps changing.
rotation = [Crop.Corn, Crop.Carrot, Crop.Wheat]
grocer = farm.can_plant(Crop.Carrot) and farm.unlocked(Crop.Corn) and not farm.supplied(Buyer.Grocer)
needed = [item for item in rotation if farm.can_plant(item) and farm.sowing_need(item)]
if needed:
    crop = needed[0]
elif grocer:
    crop = Crop.Carrot
elif farm.unlocked(Crop.Soybean):
    for item in rotation:
        if farm.can_plant(item) and farm.margin(item) > farm.margin(crop):
            crop = item

# Save ten carrots for the grocer. Sell the rest immediately.
for item in rotation:
    spare = farm.surplus(item)
    if grocer and item == Crop.Carrot:
        spare = min(spare, farm.stock(item) - 10)
    if spare > 0:
        farm.sell(item, spare)

tend(Attachment.Harvester, RowState.Ripe)
tend(Attachment.Sprayer, RowState.Growing)
tend(Attachment.Cultivator, RowState.Soil)
if field.drill:
    tend(Attachment.Seeder, RowState.Soil)
tend(Attachment.Seeder, RowState.Tilled)`
}
