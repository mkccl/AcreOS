import { cashStatement, type CashDay } from './cashFlow.ts'
import { emptyStock, type Crop } from './crops.ts'
import {
  buyHarvester,
  equipTractor,
  newGame,
  purchase,
  type Farm,
  type Field,
  type Program,
  type Purchase,
} from './farm.ts'
import { sown, type Row } from './growing.ts'
import { machineSpecs, type Fleet, type Harvester } from './harvesters.ts'
import type { Language } from './language.ts'
import { buyMachine, harvesterId, machines, renameMachine, tractorId } from './machines.ts'
import { build } from './production.ts'
import { toolSpots } from './yard.ts'
import type { Progress } from '../lib/saves.ts'

const DAY = 39

// Fixed IDs keep every restart identical.
const ids = {
  harvest: '#H4RV7Q',
  pick: '#P8CK3M',
  cultivate: '#T6LL2W',
  sow: '#S9WX5N',
  tend: '#W3TR8D',
}
const python = `# The co-op needs soybeans and sunflowers.
soy, sun = Crop.Soybean, Crop.Sunflower
print("Missing soybeans", farm.need(soy))
print("Missing sunflowers", farm.need(sun))

# At 06:00 the farm plan runs each field.
farm.sleep()
oil = farm.processing(Product.Oil)
print("Oil pressing", oil)
print("Balance", farm.balance)`

const typescript = `// The co-op needs soybeans and sunflowers.
const soy = Crop.Soybean, sun = Crop.Sunflower;
console.log("Missing soybeans", farm.need(soy));
console.log("Missing sunflowers", farm.need(sun));

// At 06:00 the farm plan runs each field.
farm.sleep();
const oil = farm.processing(Product.Oil);
console.log("Oil pressing", oil);
console.log("Balance", farm.balance);`

// These scripts follow the bundled fleet examples. The demo keeps its own
// copies so that editing those examples cannot change this morning.

// Field plans only move machines. Trading waits for the end of the farm
// plan, so every field can work at the same time during playback.
const morningPlan = `# Start with fields that hold crops for the open order.
def urgent(plot):
    if not farm.has_computer:
        return False
    for crop in [Crop.Soybean, Crop.Sunflower, Crop.Rice, Crop.Corn, Crop.Carrot]:
        if farm.need(crop) > 0 and plot.has_ripe(crop):
            return True
    return False

queue = [plot for plot in fields.all if plot.scheduled]
for plot in queue:
    if urgent(plot):
        plot.run_plan()
for plot in queue:
    plot.run_plan()

if farm.can_deliver:
    farm.deliver()

def sell(item, keep=0):
    extra = min(farm.surplus(item) - keep, farm.demand(item))
    if extra > 0:
        farm.sell(item, extra)

# Sell finished goods, start waiting batches and ship more.
def produce(product, crops):
    sell(product)
    ready = farm.process_limit(product)
    if ready:
        farm.process(product, ready)
    for crop in crops:
        send = min(farm.ship_limit(crop), farm.surplus(crop) // 2, 4)
        if send > 0:
            farm.ship(crop, send)

produce(Product.Oil, [Crop.Sunflower, Crop.Canola])
produce(Product.Fabric, [Crop.Cotton])

# Tomatoes spoil, so sell them all. Keep a reserve of the rest.
tomatoes = farm.surplus(Crop.Tomato)
if tomatoes > 0:
    farm.sell(Crop.Tomato, tomatoes)
for crop in [Crop.Soybean, Crop.Rice, Crop.Grape, Crop.Oats, Crop.Barley, Crop.Carrot, Crop.Corn, Crop.Wheat]:
    sell(crop, 8)
for crop in [Crop.Sunflower, Crop.Canola, Crop.Cotton]:
    sell(crop, 12)`

const northPlan = `# Each harvester clears its own crop. The second
# tractor sows behind the one that tills.
if field.has_ripe(Crop.Sunflower):
    machines.harvester("sunflower").run("Harvest")
if field.has_ripe():
    machines.harvester("grain").run("Harvest")

tiller = machines.tractor()
planter = machines.tractor("Planter")
if field.needs_water and not weather.rain_expected:
    tiller.run("Tend crops")
if field.has_soil:
    tiller.run("Cultivate")
if field.has_tilled:
    planter.run("Sow rotation")`

const eastPlan = `// Pick tomatoes first, then tend the rice and resow.
const driver = machines.tractor();
if (field.hasRipe(Crop.Tomato)) {
  machines.harvester("tomato").run("Pick fresh");
}
if (field.hasRipe(Crop.Carrot)) {
  machines.harvester("carrot").run("Harvest");
}
if (field.hasRipe()) {
  machines.harvester("grain").run("Harvest");
}
if (field.needsWater && !weather.rainExpected) {
  driver.run("Tend crops");
}
if (field.hasSoil || field.hasTilled) {
  driver.run("Sow rotation");
}`

const southPlan = `# Grapes grow back by themselves. Resow the other rows.
if field.has_ripe(Crop.Grape):
    machines.harvester("grape").run("Harvest")
if field.has_ripe(Crop.Cotton):
    machines.harvester("cotton").run("Harvest")
if field.has_ripe(Crop.Corn):
    machines.harvester("corn").run("Harvest")
if field.has_ripe():
    machines.harvester("grain").run("Harvest")

driver = machines.tractor()
if any(row.needs_water or row.weeds for row in field.rows if row.state == RowState.Growing):
    driver.run("Tend crops")
if field.has_soil or field.has_tilled:
    driver.run("Sow rotation")`

const harvest = `# Select the rows first so the machine makes one trip.
rows = []
space = farm.local_left
for row in field.rows:
    if harvester.can_harvest(row) and row.crates <= space:
        rows.append(row)
        space -= row.crates
if rows:
    harvester.harvest(rows)`

const pickFresh = `// Pick the rows that spoil soonest first.
const rows = field.rows
  .filter((row) => harvester.canHarvest(row))
  .sort((a, b) => (a.pickBy ?? Infinity) - (b.pickBy ?? Infinity));

let space = farm.localLeft;
const load: Row[] = [];
for (const row of rows) {
  if (row.crates <= space) {
    load.push(row);
    space -= row.crates;
  }
}
if (load.length) harvester.harvest(load);`

const cultivate = (spot: number, home: number) => `# The cultivator is kept in spot ${spot}.
for row in field.rows:
    if row.state != RowState.Soil or row.care or row.seed:
        continue
    # Leave time to get back to the parking yard.
    if machine.minutes_left < row.work_minutes + tractor.travel_minutes:
        continue
    if tractor.tool != Attachment.Cultivator:
        tractor.move(parking.get(${spot}))
        tractor.attach()
    tractor.drive_to_field()
    tractor.move(row)
    for direction in tractor.route:
        tractor.move(direction)
        tractor.work()

if tractor.tool == Attachment.Cultivator:
    tractor.park(${spot})
    tractor.detach()
    tractor.park(${home})`

const tend = (spot: number, home: number) => `# Water dry rows, then weed up to two others.
# The sprayer is kept in spot ${spot}.
def visit(row):
    cost = tractor.change_minutes + 2 * tractor.travel_minutes + tractor.pass_minutes
    if machine.minutes_left < cost:
        return False
    if tractor.tool != Attachment.Sprayer:
        tractor.move(parking.get(${spot}))
        tractor.attach()
    tractor.drive_to_field()
    tractor.move(row)
    return True

rows = [row for row in field.rows if row.state == RowState.Growing and not row.completed]
if not weather.rain_expected:
    for row in rows:
        if row.needs_water and visit(row):
            for direction in tractor.route:
                tractor.move(direction)
                tractor.water(row)

for row in [row for row in rows if row.weeds][:2]:
    if visit(row):
        for direction in tractor.route:
            tractor.move(direction)
            tractor.weed(row)

if tractor.tool == Attachment.Sprayer:
    tractor.park(${spot})
    tractor.detach()
    tractor.park(${home})`

const sow = (
  spot: number,
  home: number,
  planter: { id: string; home: number },
) => `// Each field has its own rotation. Sow the first crop
// that is in season and did not just grow on this row.
const rotations: Crop[][] = [
  [Crop.Sunflower, Crop.Soybean, Crop.Canola, Crop.Oats],
  [Crop.Tomato, Crop.Rice, Crop.Carrot, Crop.Barley],
  [Crop.Cotton, Crop.Corn, Crop.Barley],
];
const choices = [...(rotations[field.index] ?? []), Crop.Wheat];

function choose(row: Row): Crop | null {
  if (row.seed) return row.seed;
  const open = choices.filter((crop) => farm.canPlant(crop) && farm.affordableRows(crop) > 0);
  return open.find((crop) => crop !== row.previous) ?? open[0] ?? null;
}

function ready(row: Row) {
  if (row.care) return false;
  if (row.state === RowState.Tilled) return true;
  return field.drill && row.state === RowState.Soil && (!row.completed || !!row.seed);
}

// The seeder is kept in spot ${spot}.
for (const row of field.rows) {
  if (!ready(row)) continue;
  const crop = choose(row);
  if (!crop || machine.minutesLeft < row.workMinutes + tractor.travelMinutes) continue;
  if (tractor.tool !== Attachment.Seeder) {
    tractor.move(parking.get(${spot}));
    tractor.attach();
  }
  tractor.driveToField();
  tractor.move(row);
  const below = field.rows[row.index + 1];
  const pair =
    field.wide && below && ready(below) && choose(below) === crop && tractor.canWork(row, crop, true);
  for (const direction of tractor.route) {
    tractor.move(direction);
    if (pair) tractor.workPair(row, crop);
    else tractor.plant(row, crop);
  }
}

if (tractor.tool === Attachment.Seeder) {
  tractor.park(${spot});
  tractor.detach();
  // Leave the spot clear for the other tractor.
  tractor.park(machine.id === "${planter.id}" ? ${planter.home} : ${home});
}`

type Block = {
  crop: Crop
  rows: number
  ready: number
  // The crop harvested here before. The same crop marks regrown fruit.
  after: Crop
  moisture: number
  weedy?: boolean
}

function plant(field: Field, blocks: Block[]): Row[] {
  const rows: Row[] = []
  for (const { crop, rows: count, ready, after, moisture, weedy } of blocks)
    for (let i = 0; i < count; i++) {
      const row = sown({ ...field.rows[rows.length], previous: after }, crop, DAY, false)
      rows.push({
        ...row,
        readyDay: ready,
        moisture,
        // The crew has already weeded most rows.
        weeds: !!weedy && row.weeds,
      })
    }
  return rows
}

type Layout = { blocks: Block[]; shift: Pick<Field, 'minutes' | 'distance' | 'fuel'> }

const layouts: Layout[] = [
  {
    shift: { minutes: 96, distance: 18400, fuel: 54 },
    blocks: [
      { crop: 'sunflower', rows: 4, ready: 40, after: 'soybean', moisture: 20 },
      { crop: 'soybean', rows: 2, ready: 40, after: 'sunflower', moisture: 35 },
      { crop: 'soybean', rows: 2, ready: 41, after: 'sunflower', moisture: 60 },
    ],
  },
  {
    shift: { minutes: 124, distance: 9600, fuel: 56 },
    blocks: [
      { crop: 'tomato', rows: 3, ready: 40, after: 'rice', moisture: 70 },
      // Tonight's rain covers one night. Tomorrow these rows need water.
      { crop: 'rice', rows: 3, ready: 41, after: 'tomato', moisture: 10 },
    ],
  },
  {
    shift: { minutes: 80, distance: 7200, fuel: 56 },
    blocks: [
      { crop: 'grape', rows: 2, ready: 40, after: 'grape', moisture: 50 },
      { crop: 'grape', rows: 2, ready: 41, after: 'grape', moisture: 75, weedy: true },
      { crop: 'cotton', rows: 2, ready: 40, after: 'corn', moisture: 50 },
    ],
  },
]

// Metres each harvester has worked so far.
const odometer: [Harvester, number][] = [
  ['grain', 6400],
  ['carrot', 2400],
  ['corn', 1600],
  ['sunflower', 1280],
  ['tomato', 720],
  ['cotton', 480],
  ['grape', 240],
]

function campaign(): Farm {
  // Buy everything through the shop rules, then set the real balance below.
  let farm: Farm = {
    ...newGame(),
    day: DAY,
    balance: 200_000,
    contract: null,
    served: ['bakery', 'grocer', 'bistro', 'stand', 'grain', 'maltster', 'distributor', 'paddy'],
    availableFrom: {
      bakery: 4,
      grocer: 8,
      bistro: 11,
      stand: 12,
      grain: 17,
      maltster: 24,
      distributor: 34,
      paddy: 39,
    },
  }
  const buy = (id: number, ...items: Purchase[]) => {
    for (const item of items) farm = purchase(farm, id, item)
  }
  buy(0, 'field', 'field', 'silo', 'workspace', 'expand', 'wide', 'turbo')
  buy(1, 'drill', 'sensor')
  buy(2, 'drill', 'turbo')
  farm = equipTractor(farm, 1, 'compact')
  const fleet: Fleet = {}
  for (const [kind, metres] of odometer) {
    if (kind !== 'grain') farm = buyHarvester(farm, kind)
    fleet[kind] = { fuel: machineSpecs[kind].tank, minutes: 0, metres, cost: 0 }
  }
  farm = build(build(farm, 'oil'), 'fabric')
  farm = buyMachine(farm, 'a84', 0)
  farm = renameMachine(farm, machines(farm).at(-1)!.id, 'Planter')

  // The distributor's payment bought the textile mill and the cotton and grape harvesters.
  const cashFlow: CashDay[] = [
    { day: 33, orders: 19500, sales: 960, seed: 620, purchases: 8100, operations: 512 },
    { day: 34, orders: 0, sales: 2210, seed: 480, purchases: 4800, operations: 640 },
    { day: 35, orders: 0, sales: 1840, seed: 700, purchases: 1200, operations: 575 },
    { day: 36, orders: 0, sales: 2460, seed: 540, purchases: 0, operations: 498 },
    { day: 37, orders: 0, sales: 1720, seed: 780, purchases: 0, operations: 690 },
    { day: 38, orders: 5100, sales: 2050, seed: 450, purchases: 0, operations: 720 },
    // Five batches started and five shipped. Tonight adds the upkeep for 20 rows.
    { day: 39, orders: 0, sales: 0, seed: 130, purchases: 0, operations: 325 },
  ]
  return {
    ...farm,
    balance: 18460,
    harvests: 512,
    deliveries: 11,
    // BuyerWin in BuyerPath.tsx completes the demo when this buyer is supplied.
    contract: { id: 'cooperative', due: 40 },
    stock: { ...emptyStock(), soybean: 3, sunflower: 2, carrot: 6, corn: 6, oats: 6 },
    plants: {
      oil: { incoming: 3, inputs: 0, queue: [3], stock: 0 },
      fabric: { incoming: 2, inputs: 0, queue: [2, 2], stock: 0 },
    },
    fleet,
    cashFlow,
    net: cashStatement({ ...farm, cashFlow })
      .days.slice(0, -1)
      .map((d) => d.net),
    fields: farm.fields.map((field, id) => ({
      ...field,
      ...layouts[id].shift,
      rows: plant(field, layouts[id].blocks),
    })),
    extraTractors: farm.extraTractors!.map((unit) => ({
      ...unit,
      minutes: 72,
      distance: 5200,
      fuel: 56,
    })),
  }
}

function library(farm: Farm): Program[] {
  // Every yard keeps its tractor and first set of tools in the same spots.
  const spots = toolSpots(farm, 0)
  const [north, east, south] = farm.fields.map(tractorId)
  const planter = machines(farm).at(-1)!.id
  const parked = farm.parking![0].spots
  const home = parked[north] + 1
  const job = (
    name: string,
    scriptId: string,
    language: Language,
    linked: string[],
    code: string,
  ): Program => ({ name, role: 'machine', scriptId, language, machines: linked, fields: [], code })
  const plan = (name: string, id: number, language: Language, code: string): Program => ({
    name,
    role: 'field',
    language,
    fields: [id],
    code,
  })
  return [
    {
      name: 'Morning plan',
      role: 'farm',
      enabled: true,
      language: 'python',
      fields: [],
      code: morningPlan,
    },
    plan('North rotation', 0, 'python', northPlan),
    plan('East garden', 1, 'typescript', eastPlan),
    plan('South vines and cotton', 2, 'python', southPlan),
    job(
      'Harvest',
      ids.harvest,
      'python',
      farm.ownedHarvesters.filter((kind) => kind !== 'tomato').map(harvesterId),
      harvest,
    ),
    job('Pick fresh', ids.pick, 'typescript', [harvesterId('tomato')], pickFresh),
    job('Cultivate', ids.cultivate, 'python', [north], cultivate(spots.cultivator, home)),
    job(
      'Sow rotation',
      ids.sow,
      'typescript',
      [planter, east, south],
      sow(spots.seeder, home, { id: planter, home: parked[planter] + 1 }),
    ),
    job('Tend crops', ids.tend, 'python', [north, east, south], tend(spots.sprayer, home)),
  ]
}

// A summer day in the middle of a campaign. The co-op order is due tomorrow.
export function demoProgress(): Progress {
  const farm = campaign()
  return {
    farm,
    fieldId: 0,
    speed: 2,
    follow: true,
    language: 'python',
    code: python,
    otherDrafts: { typescript: { code: typescript } },
    programs: library(farm),
  }
}
