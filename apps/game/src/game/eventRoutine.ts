import { cropList } from './routines.ts'
import type { Language } from './language.ts'

// Starts from the Daily routine. Everything that mentions an event is new.
export function eventRoutine(language: Language) {
  if (language === 'typescript')
    return `// Save and assign this to a tractor. Without events it runs like a normal day.
let crop: Crop = Crop.Wheat;
const frost = farm.eventTonight(FarmEvent.Frost);
const gale = farm.eventTonight(FarmEvent.Gale);
let rush = farm.events.find(event => event.kind === FarmEvent.Rush);
// Leave time to park before a gale.
const reserve = gale ? tractor.travelMinutes : 0;

function tend(tool: Attachment, state: string) {
  for (const row of field.rows) {
    if (row.state !== state || row.care) continue;
    if (tool === Attachment.Harvester && row.crates > farm.localLeft) continue;
    if (tool === Attachment.Sprayer) {
      // Wet rows survive a frost. Otherwise only water dry ones.
      if (frost ? row.frostSafe : !row.needsWater || (weather.rainExpected && !farm.hasRule(Rule.Dry))) continue;
    }
    if (field.drill && state === RowState.Soil) {
      const started = row.completed > 0 && !row.seed;
      if (started !== (tool === Attachment.Cultivator)) continue;
    }
    const seed = row.seed ?? crop;
    if (tool === Attachment.Seeder && !row.seed) {
      if (!farm.canPlant(seed) || !farm.affordableRows(seed)) continue;
    }
    if (farm.minutesLeft - reserve < row.workMinutes) continue;
    if (tractor.tool !== tool) {
      tractor.park();
      tractor.attach(tool);
    }
    if (tractor.inGarage) tractor.driveToField();
    tractor.move(row);
    const pair = field.wide && tractor.canWork(row, seed, true);
    if (!pair && !tractor.canWork(row, seed)) continue;
    for (const direction of tractor.route) {
      tractor.move(direction);
      if (pair) tractor.workPair(row, seed);
      else tractor.work(row, seed);
    }
  }
}

// A gale destroys ripe rows, so the harvest always comes first.
tend(Attachment.Harvester, RowState.Ripe);
if (farm.canDeliver) farm.deliver();
if (farm.canDeliverRush) {
  farm.deliverRush();
  rush = undefined;
}

// Keep crates for an open rush order and sell the rest.
for (const item of [${cropList}]) {
  let spare = farm.surplus(item);
  if (rush && item === rush.crop) spare -= rush.crates;
  if (spare > 0) farm.sell(item, spare);
}

// Plant for the rush order while the crop can still ripen in time.
if (rush && farm.day <= rush.sowBy) {
  let crates = farm.stock(rush.crop);
  for (const row of field.rows) {
    if (row.crop === rush.crop) crates += row.crates;
  }
  if (crates < rush.crates && farm.canPlant(rush.crop)) crop = rush.crop;
}

tend(Attachment.Sprayer, RowState.Growing);
tend(Attachment.Cultivator, RowState.Soil);
// Fresh rows are too dry for a frost. Sow them tomorrow instead.
if (!frost || field.irrigation || field.greenhouse) {
  if (field.drill) tend(Attachment.Seeder, RowState.Soil);
  tend(Attachment.Seeder, RowState.Tilled);
}
if (gale && farm.minutesLeft >= tractor.travelMinutes) tractor.park();`
  return `# Save and assign this to a tractor. Without events it runs like a normal day.
crop = Crop.Wheat
frost = farm.event_tonight(FarmEvent.Frost)
gale = farm.event_tonight(FarmEvent.Gale)
orders = [event for event in farm.events if event.kind == FarmEvent.Rush]
rush = orders[0] if orders else None
# Leave time to park before a gale.
reserve = tractor.travel_minutes if gale else 0

def tend(tool, state):
    for row in field.rows:
        if row.state != state or row.care:
            continue
        if tool == Attachment.Harvester and row.crates > farm.local_left:
            continue
        if tool == Attachment.Sprayer:
            # Wet rows survive a frost. Otherwise only water dry ones.
            if row.frost_safe if frost else not row.needs_water or (weather.rain_expected and not farm.has_rule(Rule.Dry)):
                continue
        if field.drill and state == RowState.Soil:
            started = row.completed > 0 and not row.seed
            if started != (tool == Attachment.Cultivator):
                continue
        seed = row.seed or crop
        if tool == Attachment.Seeder and not row.seed:
            if not farm.can_plant(seed) or not farm.affordable_rows(seed):
                continue
        if farm.minutes_left - reserve < row.work_minutes:
            continue
        if tractor.tool != tool:
            tractor.park()
            tractor.attach(tool)
        if tractor.in_garage:
            tractor.drive_to_field()
        tractor.move(row)
        pair = field.wide and tractor.can_work(row, seed, pair=True)
        if not pair and not tractor.can_work(row, seed):
            continue
        for direction in tractor.route:
            tractor.move(direction)
            if pair:
                tractor.work_pair(row, seed)
            else:
                tractor.work(row, seed)

# A gale destroys ripe rows, so the harvest always comes first.
tend(Attachment.Harvester, RowState.Ripe)
if farm.can_deliver:
    farm.deliver()
if farm.can_deliver_rush:
    farm.deliver_rush()
    rush = None

# Keep crates for an open rush order and sell the rest.
for item in [${cropList}]:
    spare = farm.surplus(item)
    if rush and item == rush.crop:
        spare -= rush.crates
    if spare > 0:
        farm.sell(item, spare)

# Plant for the rush order while the crop can still ripen in time.
if rush and farm.day <= rush.sow_by:
    crates = farm.stock(rush.crop)
    for row in field.rows:
        if row.crop == rush.crop:
            crates += row.crates
    if crates < rush.crates and farm.can_plant(rush.crop):
        crop = rush.crop

tend(Attachment.Sprayer, RowState.Growing)
tend(Attachment.Cultivator, RowState.Soil)
# Fresh rows are too dry for a frost. Sow them tomorrow instead.
if not frost or field.irrigation or field.greenhouse:
    if field.drill:
        tend(Attachment.Seeder, RowState.Soil)
    tend(Attachment.Seeder, RowState.Tilled)
if gale and farm.minutes_left >= tractor.travel_minutes:
    tractor.park()`
}
