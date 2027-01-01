import { cropInfo, crops } from './crops.ts'
import { batchSize, products, productInfo } from './industry.ts'
import type { Language } from './language.ts'
import { offers } from './market.ts'
import { member } from './pythonValues.ts'

// The simple routine reports a full store. The manager can sell and retry,
// or leave the crop in the field until tomorrow's pickup.
export const tendPython = (skipFull = false) => `def tend(tool, state):
    for row in field.rows:
        if row.state != state or row.care:
            continue
${skipFull ? '        if tool == Attachment.Harvester and row.crates > farm.local_left:\n            continue\n' : ''}        if tool == Attachment.Sprayer:
            if not row.needs_water or weather.rain_expected:
                continue
        if field.drill and state == RowState.Soil:
            # Finish a partial cultivation before drilling.
            started = row.completed and not row.seed
            if bool(started) != (tool == Attachment.Cultivator):
                continue
        seed = row.seed or crop
        if tool == Attachment.Seeder and not row.seed and not farm.can_plant(crop):
            continue
        changing = tractor.tool != tool
        travel = tractor.travel_minutes if changing or tractor.in_garage else 0
        cost = travel + (tractor.change_minutes if changing else 0)
        if not row.completed:
            cost += tractor.pass_minutes
        if farm.minutes_left < cost:
            continue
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

export const tendTypeScript = (skipFull = false) => `function tend(tool: string, state: string) {
  for (const row of field.rows) {
    if (row.state !== state || row.care) continue;
${skipFull ? '    if (tool === Attachment.Harvester && row.crates > farm.localLeft) continue;\n' : ''}    if (tool === Attachment.Sprayer && (!row.needsWater || weather.rainExpected)) continue;
    if (field.drill && state === RowState.Soil) {
      // Finish a partial cultivation before drilling.
      const started = row.completed > 0 && !row.seed;
      if (started !== (tool === Attachment.Cultivator)) continue;
    }
    const seed = row.seed ?? crop;
    if (tool === Attachment.Seeder && !row.seed && !farm.canPlant(crop)) continue;
    const changing = tractor.tool !== tool;
    const travel = changing || tractor.inGarage ? tractor.travelMinutes : 0;
    let cost = travel + (changing ? tractor.changeMinutes : 0);
    if (!row.completed) cost += tractor.passMinutes;
    if (farm.minutesLeft < cost) continue;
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
  const annuals = [...crops]
    .filter((c) => !cropInfo[c].regrow)
    .sort((a, b) => cropInfo[b].days - cropInfo[a].days)
  const seeds = list(annuals.map((c) => 'Crop.' + member(c)))
  const buyers = list(
    offers
      .filter((o) => !o.recurring)
      .sort((a, b) => b.reward - a.reward)
      .map((o) => 'Buyer.' + member(o.id)),
  )
  const routes = list(
    products.flatMap((p) =>
      productInfo[p].crops.map((c) => '[Crop.' + member(c) + ', Product.' + member(p) + ']'),
    ),
    2,
  )
  const goods = list([
    ...crops.map((c) => 'Crop.' + member(c)),
    ...products.map((p) => 'Product.' + member(p)),
  ])
  if (language === 'typescript')
    return `// Assign to each field. Plant fruit yourself to keep control of permanent rows.
let crop: string = Crop.Wheat;
${tendTypeScript(true)}

tend(Attachment.Harvester, RowState.Ripe);
if (field.remote) {
  if (!farm.autoHaul) farm.setRoute(true);
  if (farm.haulLeft && farm.storageLeft) farm.collect();
}

// Accept only orders we can deliver in full right now.
if (farm.canDeliver) farm.deliver();
const buyers = [${buyers}];
for (const buyer of buyers) {
  if (farm.due) break;
  if (farm.canAccept(buyer) && farm.readyFor(buyer)) {
    farm.accept(buyer);
    farm.deliver();
    break;
  }
}

// Process stock and keep the raw ingredients for outstanding orders.
const lines = [${routes}];
const keep = new Map<string, number>();
for (const [raw, product] of lines) {
  if (!farm.hasPlant(product)) continue;
  const ready = farm.processLimit(product);
  if (ready) farm.process(product, ready);
  const extra = farm.stock(raw) - farm.target(raw);
  const batches = Math.min(farm.shipLimit(raw), Math.floor(extra / ${batchSize}));
  if (batches > 0) farm.ship(raw, batches);
  const pending = farm.inTransit(product) + farm.inputs(product) + farm.processing(product);
  const missing = Math.max(0, farm.need(product) - pending);
  keep.set(raw, missing * ${batchSize});
}

// Save ten carrots for the third buyer. Hold surplus for tomorrow's demand.
const grocer = !farm.due && farm.unlocked(Crop.Corn) && !farm.unlocked(Crop.Soybean);
const goods = [${goods}];
for (const item of goods) {
  const reserve = grocer && item === Crop.Carrot ? 10 : farm.target(item);
  const spare = farm.stock(item) - reserve - (keep.get(item) ?? 0);
  if (spare <= 0) continue;
  const urgent = farm.storageLeft < 24 || farm.balance < 500;
  const sell = urgent ? spare : Math.min(spare, farm.demand(item));
  if (sell > 0) farm.sell(item, sell);
}

// Selling and hauling may have made room for a blocked harvest.
tend(Attachment.Harvester, RowState.Ripe);
tend(Attachment.Sprayer, RowState.Growing);
tend(Attachment.Cultivator, RowState.Soil);

// Fill the longest lead times first, then rotate or follow market margins.
const annuals = [${seeds}];
const available = annuals.filter(seed => farm.canPlant(seed));
const required = available.find(seed => farm.sowingNeed(seed) > 0);
const depleted = field.rows.some(row => row.isEmpty && row.fertility < 40);
const legume = [Crop.Soybean, Crop.Pea].find(seed => farm.canPlant(seed));
if (required) crop = required;
else if (grocer) crop = Crop.Carrot;
else if (depleted && legume) crop = legume;
else {
  for (const seed of available) {
    if (farm.margin(seed) > farm.margin(crop)) crop = seed;
  }
}
if (field.drill) tend(Attachment.Seeder, RowState.Soil);
tend(Attachment.Seeder, RowState.Tilled);`
  return `# Assign to each field. Plant fruit yourself to keep control of permanent rows.
crop = Crop.Wheat
${tendPython(true)}

tend(Attachment.Harvester, RowState.Ripe)
if field.remote:
    if not farm.auto_haul:
        farm.set_route(True)
    if farm.haul_left and farm.storage_left:
        farm.collect()

# Accept only orders we can deliver in full right now.
if farm.can_deliver:
    farm.deliver()
buyers = [${buyers}]
for buyer in buyers:
    if farm.due:
        break
    if farm.can_accept(buyer) and farm.ready_for(buyer):
        farm.accept(buyer)
        farm.deliver()
        break

# Process stock and keep the raw ingredients for outstanding orders.
lines = [${routes}]
keep = {}
for raw, product in lines:
    if not farm.has_plant(product):
        continue
    ready = farm.process_limit(product)
    if ready:
        farm.process(product, ready)
    extra = farm.stock(raw) - farm.target(raw)
    batches = min(farm.ship_limit(raw), extra // ${batchSize})
    if batches > 0:
        farm.ship(raw, batches)
    pending = farm.in_transit(product) + farm.inputs(product) + farm.processing(product)
    missing = max(0, farm.need(product) - pending)
    keep[raw] = missing * ${batchSize}

# Save ten carrots for the third buyer. Hold surplus for tomorrow's demand.
grocer = not farm.due and farm.unlocked(Crop.Corn) and not farm.unlocked(Crop.Soybean)
goods = [${goods}]
for item in goods:
    reserve = 10 if grocer and item == Crop.Carrot else farm.target(item)
    spare = farm.stock(item) - reserve - keep.get(item, 0)
    if spare <= 0:
        continue
    urgent = farm.storage_left < 24 or farm.balance < 500
    sell = spare if urgent else min(spare, farm.demand(item))
    if sell > 0:
        farm.sell(item, sell)

# Selling and hauling may have made room for a blocked harvest.
tend(Attachment.Harvester, RowState.Ripe)
tend(Attachment.Sprayer, RowState.Growing)
tend(Attachment.Cultivator, RowState.Soil)

# Fill the longest lead times first, then rotate or follow market margins.
annuals = [${seeds}]
available = [seed for seed in annuals if farm.can_plant(seed)]
required = [seed for seed in available if farm.sowing_need(seed) > 0]
depleted = any(row.is_empty and row.fertility < 40 for row in field.rows)
legumes = [seed for seed in (Crop.Soybean, Crop.Pea) if farm.can_plant(seed)]
if required:
    crop = required[0]
elif grocer:
    crop = Crop.Carrot
elif depleted and legumes:
    crop = legumes[0]
else:
    for seed in available:
        if farm.margin(seed) > farm.margin(crop):
            crop = seed
if field.drill:
    tend(Attachment.Seeder, RowState.Soil)
tend(Attachment.Seeder, RowState.Tilled)`
}
