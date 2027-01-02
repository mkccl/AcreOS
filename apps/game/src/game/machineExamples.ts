import type { Language } from './language.ts'

export type FleetRole = 'global' | 'tractor' | 'harvester' | 'field' | 'farm'

// Each example must also run by itself. Share the driving loop here, so the player
// can open any tractor job and see the entire trip, including the tool change.
function pass(language: Language, tool: string, select: string, work: string) {
  if (language === 'python')
    return `for row in field.rows:
${select}
    # Leave time to get back to the garage.
    if machine.minutes_left < row.work_minutes + tractor.travel_minutes:
        continue
    if tractor.tool != Attachment.${tool}:
        tractor.park()
        tractor.attach(Attachment.${tool})
    tractor.drive_to_field()
    tractor.move(row)
    for direction in tractor.route:
        tractor.move(direction)
        tractor.${work}
if tractor.in_field and machine.minutes_left >= tractor.travel_minutes:
    tractor.park()`
  return `for (const row of field.rows) {
${select}
  // Leave time to get back to the garage.
  if (machine.minutesLeft < row.workMinutes + tractor.travelMinutes) continue;
  if (tractor.tool !== Attachment.${tool}) {
    tractor.park();
    tractor.attach(Attachment.${tool});
  }
  tractor.driveToField();
  tractor.move(row);
  for (const direction of tractor.route) {
    tractor.move(direction);
    tractor.${work};
  }
}
if (tractor.inField && machine.minutesLeft >= tractor.travelMinutes) tractor.park();`
}

// A new harvester script names its object, so nobody reaches for tractor commands.
export function harvesterStarter(language: Language) {
  return language === 'python'
    ? `# Control this machine with harvester. Open API for every command.
# harvester.drive_to_field()
# harvester.move(field.rows[0])
# harvester.harvest(field.rows[0])
# harvester.park()
`
    : `// Control this machine with harvester. Open API for every command.
// harvester.driveToField();
// harvester.move(field.rows[0]);
// harvester.harvest(field.rows[0]);
// harvester.park();
`
}

export function fleetExamples(role: Exclude<FleetRole, 'global'>, language: Language) {
  const python = language === 'python'
  switch (role) {
    case 'tractor':
      return [
        {
          name: 'Cultivate',
          code: pass(
            language,
            'Cultivator',
            python
              ? `    if row.state != RowState.Soil or row.care or row.seed:
        continue
    # A direct drill can sow fresh soil. Finish any partial pass first.
    if field.drill and not row.completed:
        continue`
              : `  if (row.state !== RowState.Soil || row.care || row.seed) continue;
  // A direct drill can sow fresh soil. Finish any partial pass first.
  if (field.drill && !row.completed) continue;`,
            'cultivate(row)',
          ),
        },
        {
          name: 'Plant',
          code: pass(
            language,
            'Seeder',
            python
              ? `    drill = field.drill and row.state == RowState.Soil and not row.completed
    if row.care or not (row.state == RowState.Tilled or drill or row.seed):
        continue
    # Finish paid rows with their original seed.
    crop = row.seed or job.crop
    if not row.seed and (not farm.can_plant(crop) or not farm.affordable_rows(crop)):
        continue`
              : `  const drill = field.drill && row.state === RowState.Soil && !row.completed;
  if (row.care || !(row.state === RowState.Tilled || drill || row.seed)) continue;
  // Finish paid rows with their original seed.
  const crop = row.seed ?? job.crop;
  if (!row.seed && (!farm.canPlant(crop) || !farm.affordableRows(crop))) continue;`,
            'plant(row, crop)',
          ),
        },
        {
          name: 'Water',
          code: pass(
            language,
            'Sprayer',
            python
              ? `    if row.state != RowState.Growing or row.care:
        continue
    frost = farm.event_tonight(FarmEvent.Frost) and not row.frost_safe
    rain = weather.rain_expected and weather.rain_moisture >= farm.water_use(row.crop)
    if not frost and (not row.needs_water or rain):
        continue`
              : `  if (row.state !== RowState.Growing || row.care) continue;
  const frost = farm.eventTonight(FarmEvent.Frost) && !row.frostSafe;
  const rain = weather.rainExpected && weather.rainMoisture >= farm.waterUse(row.crop);
  if (!frost && (!row.needsWater || rain)) continue;`,
            'water(row)',
          ),
        },
      ]
    case 'harvester':
      return [
        {
          name: 'Harvest',
          code: python
            ? `# Select the rows first so the machine makes one trip.
rows = []
space = farm.local_left
for row in field.rows:
    if harvester.can_harvest(row) and row.crates <= space:
        rows.append(row)
        space -= row.crates
if rows:
    harvester.harvest(rows)`
            : `// Select the rows first so the machine makes one trip.
const rows = [];
let space = farm.localLeft;
for (const row of field.rows) {
  if (harvester.canHarvest(row) && row.crates <= space) {
    rows.push(row);
    space -= row.crates;
  }
}
if (rows.length) harvester.harvest(rows);`,
        },
        {
          name: 'Drive and harvest',
          code: python
            ? `# Drive the harvester one section at a time, like a tractor.
for row in field.rows:
    if not harvester.can_harvest(row):
        continue
    harvester.drive_to_field()
    harvester.move(row)
    for direction in harvester.route:
        harvester.move(direction)
        harvester.work()
harvester.park()`
            : `// Drive the harvester one section at a time, like a tractor.
for (const row of field.rows) {
  if (!harvester.canHarvest(row)) continue;
  harvester.driveToField();
  harvester.move(row);
  for (const direction of harvester.route) {
    harvester.move(direction);
    harvester.work();
  }
}
harvester.park();`,
        },
      ]
    case 'field':
      return [
        {
          name: 'North rotation',
          code: python
            ? `# Run this plan on North Field, then schedule it each morning.
driver = machines.tractor()
if field.has_ripe(Crop.Wheat):
    machines.harvester("grain").run("Harvest")
if farm.can_deliver:
    farm.deliver()
if field.needs_water or farm.event_tonight(FarmEvent.Frost):
    driver.run("Water")
if field.has_soil:
    driver.run("Cultivate")
if field.has_tilled or (field.drill and field.has_soil):
    driver.run("Plant", Crop.Wheat)`
            : `// Run this plan on North Field, then schedule it each morning.
const driver = machines.tractor();
if (field.hasRipe(Crop.Wheat)) {
  machines.harvester("grain").run("Harvest");
}
if (farm.canDeliver) farm.deliver();
if (field.needsWater || farm.eventTonight(FarmEvent.Frost)) driver.run("Water");
if (field.hasSoil) driver.run("Cultivate");
if (field.hasTilled || (field.drill && field.hasSoil)) driver.run("Plant", Crop.Wheat);`,
        },
      ]
    case 'farm':
      return [
        {
          name: 'Farm priorities',
          code: python
            ? `# Let North use the shared combine first.
fields.north.priority = 1
for plot in sorted(fields.all, key=lambda item: item.priority):
    if plot.scheduled:
        plot.run_plan()`
            : `// Let North use the shared combine first.
fields.north.priority = 1;
const queue = [...fields.all].sort((a, b) => a.priority - b.priority);
for (const plot of queue) {
  if (plot.scheduled) plot.runPlan();
}`,
        },
        {
          name: 'Ripe fields first',
          code: python
            ? `# Ripe fields get shared harvesters and storage first.
if farm.has_computer:
    for plot in fields.all:
        if plot.has_ripe():
            plot.priority = 1
        elif plot.needs_water:
            plot.priority = 2
        else:
            plot.priority = 3
else:
    print("Keeping your priorities. Buy the Farm computer in Shop > Farm to rank fields.")

queue = [plot for plot in fields.all if plot.scheduled]
if not queue:
    print("Assign a morning plan to a field in Operations first.")
for plot in sorted(queue, key=lambda item: item.priority):
    plot.run_plan()`
            : `// Ripe fields get shared harvesters and storage first.
if (farm.hasComputer) {
  for (const plot of fields.all) {
    if (plot.hasRipe()) plot.priority = 1;
    else if (plot.needsWater) plot.priority = 2;
    else plot.priority = 3;
  }
} else {
  console.log("Keeping your priorities. Buy the Farm computer in Shop > Farm to rank fields.");
}

const queue = fields.all.filter(plot => plot.scheduled).sort((a, b) => a.priority - b.priority);
if (!queue.length) console.log("Assign a morning plan to a field in Operations first.");
for (const plot of queue) plot.runPlan();`,
        },
      ]
  }
}
