# Machine scripts and plans

On a new farm, choose **Schedules → Operations → Set up wheat rotation**. Check **Run every morning at 06:00** and choose **Create wheat rotation**. If a script already has one of the example names, AcreOS picks a new name and updates the calls in the new plan. Check the schedule before replacing an existing assignment.

Choose **Preview → Run all** to plant today. Tomorrow's work is in **Operations → Preview morning**. The combine collects the wheat, the plan delivers the bakery order and the tractor replants. Accept another order or sell surplus before the store fills. The rotation leaves those decisions to you.

## Choose what to run

| Select in the editor | Run | What happens |
| --- | --- | --- |
| A tractor or harvester | **Run job** | Test one job on one machine. Pick a linked file above the code. |
| A field plan | **Run field** | Read the current field, then call jobs on its tractors and shared harvesters. |
| A farm plan | **Run farm** | Change priorities or call assigned field plans across the farm. |
| Global scripts | **Run script** | Call saved jobs by ID or name and use `farm.sleep()` and `farm.harvest(Crop.Wheat)`. |

Edits save automatically. The editor, calls from global scripts and plans, and scheduled mornings all use the latest text of each file. If a called job is empty or has a syntax error, the error names that job and offers to open it. **Preview** shows the result without committing changes. To debug inside a job, set a breakpoint in it. Run the job or its calling plan manually. The debugger shows the file, line and variables, even when the caller uses a different language. Scheduled mornings skip breakpoints.

Click a machine on the map or choose it above the editor. The file picker shows only jobs linked to that unit. Each vehicle reopens its last selected script, even after you reload the farm. Click the machine again, click empty ground, or pan to return to **Global scripts**. During a run, camera movement leaves the running file open.

To add a job, use the new script button beside the picker. If the machine has no jobs, the form opens automatically. Enter a name and choose a language to open a blank script. A new harvester script starts with a few comments that show the `harvester` commands. To begin with working code, pick an example under **Start with**. The list matches what you are creating: **Cultivate**, **Plant** or **Water** for a tractor, **Harvest** or **Drive and harvest** for a harvester, a wheat rotation for a field plan, and **Farm priorities** or **Ripe fields first** for a farm plan. Tractor examples use the parking spots where that field keeps its tools. You can also choose **Link existing script** when a compatible job is available. Linking shares one copy. A change applies to every machine using that file. Unlinking keeps the code.

## See which vehicles you own

The global starter lists the fleet, then calls the **Whole field** job saved on the starting tractor. Click that tractor to edit the driving code. The next run of the global script uses your edits. The examples below use `#K7NP2X` as a sample ID. Copy the ID from your own job.

```python
for unit in machines.all:
    print(unit.name, unit.id, unit.script_ids)

machines.tractor("tractor-1").run("#K7NP2X")
```

```typescript
for (const unit of machines.all) {
  console.log(unit.name, unit.id, unit.scriptIds);
}

machines.tractor("tractor-1").run("#K7NP2X");
```

Use `machines.tractors` or `machines.harvesters` to list one kind of vehicle. Each entry gives you `id`, `name`, `kind`, `model`, `field`, and `scripts`. A tractor’s field is its assigned field name. Shared harvesters have no assigned field (`None` in Python, `null` in TypeScript).

You can call `unit.run("Whole field")` directly on a listed tractor that has that script. Run tractors on their assigned field. The ID stays the same when you rename a machine or move it to another field.

## Call a job from a global script

Click the short ID in a machine script’s toolbar and choose **Copy run call**. Paste it into the global script wherever that job should run. Each call specifies the vehicle and the saved job. To run multiple jobs, paste each call into the loop or condition that controls it.

**Copy script ID** copies only the ID, including the leading `#`. You can also look up IDs by name with `unit.script_ids` in Python or `unit.scriptIds` in TypeScript. Renaming a job keeps its ID, linking the job to another vehicle shares it, and duplicating it creates a new ID.

Hover over a call’s ID to see the job name. Click the underlined ID to open the job in a tab. Click the caller’s tab to go back, or close the job tab to return to the previous script. Closing a tab keeps your edits. **Copy link to script** opens that job on the selected vehicle in the original farm slot. It requires access to the saved farm and never runs code. Use **Copy shareable script link** for a separate copy that keeps the script’s role and includes the jobs it calls.

Choose **Run job** to run the open machine script directly. To control when it runs, switch to **Global scripts**. For a job named Cultivate on the primary tractor, both Python and TypeScript accept `machines.tractor().run("Cultivate")`. A global script can also choose a shared harvester with `machines.harvester("grain").run("Harvest")`. Neither creating nor linking a job schedules it.

## Program the machines

The wheat rotation example uses three tractor jobs. **Cultivate** prepares bare soil. **Plant** uses `job.crop`, which defaults to `Crop.Wheat`. Interrupted rows keep their paid seed. **Water** considers moisture, tonight’s rain and frost. Each job fetches its tool from the parking yard, puts it back afterwards, and leaves time for the return trip. A direct drill lets the seeder work fresh soil in one pass.

The grain combine has a **Harvest** job. In a harvester script, collect rows in the order you want. Passing the list makes one round trip. Calling once for each row spends travel time on every call. Here is a wheat-only version.

```python
rows = []
for row in field.rows:
    if row.crop == Crop.Wheat and harvester.can_harvest(row):
        rows.append(row)
if rows:
    harvester.harvest(rows)
```

```typescript
const rows = field.rows.filter(row =>
  row.crop === Crop.Wheat && harvester.canHarvest(row)
);
if (rows.length) harvester.harvest(rows);
```

A check tests one row against current space and shift time. The machine checks again as it works and leaves blocked rows standing. The bundled **Harvest** example also tracks remaining space as it builds the list and can handle any compatible crop. Check `harvester.crops` for the machine’s crop list. See the [harvester guide](harvesters.md) for fuel, service and travel rules.

### Drive a harvester

A harvester takes the same driving commands as a tractor. The **Drive and harvest** example uses them to collect each row one section at a time.

```python
for row in field.rows:
    if harvester.can_harvest(row):
        harvester.drive_to_field()
        harvester.move(row)
        for direction in harvester.route:
            harvester.move(direction)
            harvester.work()
harvester.park()
```

```typescript
for (const row of field.rows) {
  if (!harvester.canHarvest(row)) continue;
  harvester.driveToField();
  harvester.move(row);
  for (const direction of harvester.route) {
    harvester.move(direction);
    harvester.work();
  }
}
harvester.park();
```

| Python | TypeScript | What it does |
| --- | --- | --- |
| `drive_to_field()`, `park()`, `park(spot)` | `driveToField()`, `park()`, `park(spot)` | Drive to the field entrance and back. |
| `move(Direction.Right)`, `move(row)`, `move(spot)` | `move(Direction.Right)`, `move(row)`, `move(spot)` | Cross one section, change rows or go to a parking spot. |
| `work()`, `work(row)` | `work()`, `work(row)` | Harvest the section just crossed. |
| `can_work(row)` | `canWork(row)` | Check the current row before a pass. False while parked. |
| `row`, `position`, `route`, `route_minutes` | `row`, `position`, `route`, `routeMinutes` | Where the machine is and how to cover the row. |
| `in_field`, `in_garage`, `is_parked`, `spot` | `inField`, `inGarage`, `isParked`, `spot` | Whether the machine is out. `spot` is empty in the field. |
| `model`, `travel_minutes`, `pass_minutes`, `fuel_per_pass` | `model`, `travelMinutes`, `passMinutes`, `fuelPerPass` | The machine type and its costs. |

`row.work_minutes` and `farm.minutes_left` (`workMinutes` and `minutesLeft` in TypeScript) use the harvester’s own shift in its scripts. Commands for tools, such as `attach` and `plant`, stay with the tractor.

A few rules differ from the tractor:

- Driving out reserves the time for both trips. `harvester.work()` charges fuel and time for each section it cuts, and crossing ground without cutting is free.
- `harvester.harvest(row)` still collects the whole row. From the field it starts where the machine stands and leaves it there. `harvester.can_harvest(row)` also works while parked.
- Every job starts in the parking yard. A harvester left in the field returns when its job ends, because harvesters serve every field.

Open **API** with a job selected to see its commands. Other scripts on your farm list the `harvester` object there too and point you to a harvester script. Both kinds of machine expose `machine.id`, `machine.name`, `machine.kind`, `machine.fuel`, `machine.tank`, `machine.metres` and `machine.minutes_left` (`machine.minutesLeft` in TypeScript). You can write top-level commands or define `def run(crop):` or `function run(crop) { ... }` to receive the requested crop automatically.

## Write a field plan

To start a field plan from the wheat rotation example, choose **New plan** in **Operations** and pick the rotation under **Start with**. The plan calls four jobs. AcreOS reuses an unchanged example job already linked to the same machine, adds any that are missing and calls each one by its ID. The form lists those jobs before you create the plan. Your own jobs stay untouched, even when they share a name with an example.

Here is a short version of **North rotation**. Each call sees the changes made by the previous job. The combine can clear soil for the tractor to cultivate and plant the same day.

```python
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
    driver.run("Plant", Crop.Wheat)
```

```typescript
const driver = machines.tractor();
if (field.hasRipe(Crop.Wheat)) {
  machines.harvester("grain").run("Harvest");
}
if (farm.canDeliver) farm.deliver();
if (field.needsWater || farm.eventTonight(FarmEvent.Frost)) driver.run("Water");
if (field.hasSoil) driver.run("Cultivate");
if (field.hasTilled || (field.drill && field.hasSoil)) driver.run("Plant", Crop.Wheat);
```

Type `.run("` on a machine handle to see its linked scripts. Select a name to insert its ID. Existing calls by name still work. A job can be Python even when its plan is TypeScript. The call returns true if the machine did work. Machine scripts operate their own vehicle. Return to the field plan to start another job.

### Time a job or respond to a change

The plan runs when you press **Run field** or when the next scheduled morning starts. Check conditions again after a job. For example, after harvesting, sell surplus wheat when home storage reaches 80%. Reserve the tractor for planting at 09:30 if the bakery has an active order.

```python
if farm.storage_percent >= 80 and farm.surplus(Crop.Wheat) > 0:
    farm.sell(Crop.Wheat, farm.surplus(Crop.Wheat))
if farm.buyer == Buyer.Bakery and field.has_tilled:
    machines.tractor().run("Plant", Crop.Wheat, at="09:30")
```

```typescript
if (farm.storagePercent >= 80 && farm.surplus(Crop.Wheat) > 0) {
  farm.sell(Crop.Wheat, farm.surplus(Crop.Wheat));
}
if (farm.buyer === Buyer.Bakery && field.hasTilled) {
  machines.tractor().run("Plant", Crop.Wheat, "09:30");
}
```

The optional third argument sets the earliest start on that machine’s shift. Use 24-hour times from 06:00 through 17:59. An early machine waits without spending fuel. A machine already past that time starts as soon as it is available. Waiting uses shift minutes even when the job finds no matching rows, so check the field first. Other machines can keep working. Playback skips empty gaps.

### Give planting to a second tractor

Open **Machines → Buy extra unit**. Choose an unlocked model and its field. An extra A84 costs $1,200 and an extra grain combine costs $1,500. The yard has room for 11 extra machines across all models. Each gets its own shift and fuel. An extra tractor also brings a cultivator, seeder and sprayer.

1. Choose the second tractor and name it **Planter**. Link the existing **Plant** script.
2. In the field plan, change the last call to `machines.tractor("Planter").run("Plant", Crop.Wheat)`.
3. Preview again. The second tractor can follow the cultivator as rows become available. **Operations** shows each job and what it waited for. The timeline measures playback at 1×. Check the machine’s shift separately.

`machines.tractor()` selects the field’s primary tractor. A name or stable ID selects a specific unit. Copy its ID from **Machines** if you plan to rename it. `machines.harvester("grain")` selects the original grain combine. Choose a second combine by name or ID.

To change fields, park the tractors first. **Swap fields** exchanges two primary tractors. **Transfer tractor** moves an extra tractor. Its name, scripts, fuel and shift follow it. Tools, field upgrades and morning assignments stay with the land. Recheck the plan’s machine links after a swap. Harvesters can serve any field from their parking spots.

## Decide which field goes first

In **Operations**, choose a morning assignment for each field. Lower priority numbers go first, from 1 to 99. A tie uses field order. The same combine can visit several fields, drawing on a single shift. If East needs it first, open **New farm plan** and try the following after purchasing East Field.

```python
fields.east.priority = 1
fields.north.priority = 2
if fields.east.scheduled:
    fields.east.run_plan()
```

```typescript
fields.east.priority = 1;
fields.north.priority = 2;
if (fields.east.scheduled) fields.east.runPlan();
```

The **Farm priorities** example does the same for North Field and then runs every scheduled field plan. Use `fields.all` to loop over owned fields or `fields.get(0)` to select the first. **Run farm** executes only the plans you explicitly call. At 06:00, after overnight growth and any eligible automatic harvester routes, the enabled farm plan runs. Each remaining assignment then runs once in priority order. A scheduled field plan pauses separate automatic harvester routes on its field so it controls the order of work.

**Run morning** advances the day. Jobs and plans cannot call `farm.sleep()`. A failed morning routine leaves its own planned work uncommitted. Other fields can still run. During playback, **Stop** keeps completed steps. Preview the field plan again to finish the remaining sections.

A new season keeps your files, clears the links to the old fleet and turns off schedules. Link the jobs to your new machines and reassign plans in **Operations**.

## Read more with the Farm computer

Buy the Farm computer in **Shop → Farm** after supplying two buyers. Plans can then read `unit.fuel` and `unit.minutes_left` (`minutesLeft` in TypeScript) for any machine, and farm plans can check `fields.east.has_ripe(Crop.Wheat)`, `has_soil`, `has_tilled` and `needs_water`. Check `farm.has_computer` first if you carry the plan into a new season. The **Ripe fields first** farm plan example works this way. It runs fields with ripe crops first and thirsty fields next, and keeps your priorities when the farm has no computer. For a global script that compares orders, open **Example scripts → Farm computer**.

```python
if farm.has_computer:
    for unit in machines.tractors:
        if unit.field == field.name and unit.minutes_left >= 120 and "Plant" in unit.scripts:
            unit.run("Plant", Crop.Wheat)
            break
```

```python
if farm.has_computer and fields.east.has_ripe():
    fields.east.priority = 1
    fields.north.priority = 2
```
