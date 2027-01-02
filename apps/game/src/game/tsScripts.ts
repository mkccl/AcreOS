import { tendTypeScript, businessRoutine, cropList, productList } from './routines.ts'
import { eventRoutine } from './eventRoutine.ts'
import { computerExample } from './computerExample.ts'
import { productionScript } from './productionScript.ts'
import { member } from './pythonValues.ts'
import { careTools, fertilizerCost, type Care } from './growing.ts'
import type { Stage } from './farm.ts'
import { cropInfo, type Crop } from './crops.ts'

export const drillHeading = (stage: Stage, crop: string) =>
  stage === 'soil'
    ? 'Finish partly cultivated rows before drilling'
    : 'Sow ' + crop + ' in one pass with the Direct drill'

const wait = `// Advance to 06:00 and run the daily scripts
farm.sleep();`

function prepareTool(tool: string) {
  return `if (tractor.tool !== Attachment.${member(tool)}) {
  tractor.park();
  tractor.attach(Attachment.${member(tool)});
}
if (tractor.inGarage) tractor.driveToField();`
}

export function tsScriptFor(
  stage: Stage,
  crop: Crop,
  wide: boolean,
  drill = false,
  paidOnly = false,
) {
  if (stage === 'growing') return wait
  const tool = { soil: 'cultivator', tilled: 'seeder', ripe: 'harvester' }[stage]
  const seed = stage === 'tilled' ? ', seed' : ''
  const pair = wide
    ? `if (tractor.canWork(row, ${seed ? 'seed' : 'Crop.Wheat'}, true)) {
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.workPair(row${seed});
    }
  } else `
    : ''
  const skip = !drill
    ? 'row.state !== RowState.' + member(stage)
    : seed
      ? '!row.isEmpty'
      : 'row.state !== RowState.Soil || !row.completed || row.seed'
  const heading = drill ? '// ' + drillHeading(stage, cropInfo[crop].name.toLowerCase()) + '\n' : ''
  return `${heading}${prepareTool(tool)}

for (const row of field.rows) {
  if (${skip}${paidOnly ? ' || !row.seed' : ''}) continue;${seed ? '\n  const seed = row.seed ?? Crop.' + member(crop) + ';' : ''}
  tractor.move(row);
  ${pair}if (tractor.canWork(row${seed})) {
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.work(row${seed});
    }
  }
}`
}

export function tsPlantScript(seeds: (Crop | null)[], wide: boolean, drill = false) {
  const pair = wide
    ? `if (crops[i + 1] === crop && tractor.canWork(row, crop, true)) {
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.workPair(row, crop);
    }
  } else `
    : ''
  return `// ${drill ? 'Sow bare and cultivated rows in one pass' : 'Split the prepared rows between crops'}
const crops = [${seeds.map((c) => (c ? 'Crop.' + member(c) : 'null')).join(', ')}];
${prepareTool('seeder')}
const rows = field.rows.filter(row => ${drill ? 'row.isEmpty && (row.seed || !row.completed)' : 'row.state === RowState.Tilled && !row.care'});
for (let i = 0; i < crops.length && i < rows.length; i++) {
  const row = rows[i];
  if (${drill ? '!row.isEmpty' : 'row.state !== RowState.Tilled'} || !crops[i]) continue;
  const crop = row.seed ?? crops[i];
  tractor.move(row);
  ${pair}if (tractor.canWork(row, crop)) {
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.work(row, crop);
    }
  }
}`
}

export function tsCareScript(care: Care, resume = false) {
  const tests = {
    fertilize:
      'row.fertility < 85 && !row.isReady && farm.balance >= ' +
      (fertilizerCost + cropInfo.wheat.seed),
    weed: 'row.weeds',
    clear: 'row.perennial',
  }
  return `// ${resume ? 'Finish only interrupted rows' : care === 'clear' ? 'Remove every fruit planting, including unpicked fruit' : 'One pass per eligible row'}
for (const row of field.rows) {
  if ((${resume ? '' : '!row.completed || '}row.care === "${care}") && ${tests[care]}) {
    const changing = tractor.tool !== Attachment.${member(careTools[care])};
    const travel = changing || tractor.inGarage ? tractor.travelMinutes : 0;
    const cost = travel + (changing ? tractor.changeMinutes : 0);
    const minutes = row.completed ? row.workMinutes : cost + tractor.passMinutes;
    if (farm.minutesLeft < minutes) continue;
${prepareTool(careTools[care]).replace(/^/gm, '    ')}
    tractor.move(row);
    if (farm.minutesLeft < tractor.routeMinutes) continue;
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.${care}(row);
    }
  }
}`
}

const cultivate = tsScriptFor('soil', 'wheat', false)
const plant = tsScriptFor('tilled', 'wheat', false)
const harvest = tsScriptFor('ripe', 'wheat', false)

export const tsSamples = {
  'Whole field': `// Cultivate every row, one 8 m section at a time.
${prepareTool('cultivator')}
for (const row of field.rows) {
  tractor.move(row);
  if (tractor.canWork()) {
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.work();
    }
  }
}`,
  'Back and forth': `// Cultivate each row and print its last tile.
${prepareTool('cultivator')}
tractor.move(field.rows[0]);
while (true) {
  if (tractor.canWork()) {
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.work();
    }
    console.log(tractor.position.tile);
  }
  if (tractor.position.isLastRow) break;
  tractor.move(Direction.Down);
}`,
  Cultivate: cultivate,
  'Plant wheat': plant,
  Grow: wait,
  Harvest: harvest,
  'Full season': [cultivate, plant, wait, harvest].join('\n\n'),
  'Shuttle wheat': `// Schedule on Marsh or Vale after its neighbour harvests.
if (field.remote) {
  farm.collect();
  const load = Math.min(6, farm.localStock(Crop.Wheat), farm.storageLeft);
  if (load && farm.minutesLeft >= 120 + (tractor.inGarage ? 0 : tractor.travelMinutes)) {
    tractor.park();
    tractor.shuttle(Crop.Wheat, load);
  }
}`,
  'Check demand': `let short = false;
for (const crop of [${cropList}]) {
  const missing = farm.shortage(crop);
  if (missing > 0) {
    short = true;
    const deadline = farm.sowBy(crop);
    if (deadline < farm.day) {
      console.log(crop, missing, "short, too late to plant");
    } else {
      console.log(crop, missing, "short, plant by day", deadline);
    }
  }
}

for (const product of [${productList}]) {
  if (farm.need(product)) {
    short = true;
    console.log(product, farm.need(product), "short, check Production");
  }
}

if (farm.buyer === null) {
  console.log("No active order. Choose a buyer in Contracts.");
} else if (!short) {
  console.log("Enough crops are stored or on track. Check water before nightfall.");
}`,
  'Remember visits': `// Save as Visits and mark Helper in Schedules.
// In another script, write use("Visits") then visit() on the next line.
function visit() {
  memory.set("visits", memory.get("visits", 0) + 1)
  print(memory.get("visits"))
}

// Remove this call before saving as a helper.
visit()`,
  'Daily routine': `// Save and assign this to a tractor
const crop: Crop = Crop.Wheat;

${tendTypeScript()}

tend(Attachment.Harvester, RowState.Ripe);
if (farm.canDeliver) farm.deliver();
tend(Attachment.Sprayer, RowState.Growing);
tend(Attachment.Cultivator, RowState.Soil);
if (field.drill) tend(Attachment.Seeder, RowState.Soil);
tend(Attachment.Seeder, RowState.Tilled);`,
  'Sell surplus': `const surplus = farm.surplus(Crop.Wheat);
console.log("Surplus", surplus);
if (surplus > 0) {
  farm.sell(Crop.Wheat, surplus);
}`,
  'Rotate wheat buyers': `// Schedule daily. Ship first, then check today’s pickup windows.
if (farm.canDeliver) farm.deliver();
if (farm.buyer === null) {
  for (const buyer of [Buyer.Bakery, Buyer.Stand]) {
    if (farm.canAccept(buyer)) {
      farm.accept(buyer);
      break;
    }
  }
}`,
  'Farm computer': computerExample('typescript'),
  'Farm manager': businessRoutine('typescript'),
  'Prepare for events': eventRoutine('typescript'),
  'Plant carrots': tsScriptFor('tilled', 'carrot', false),
  'Plant corn': tsScriptFor('tilled', 'corn', false),
  'Mixed planting': `// After one delivery, alternate wheat and carrots
${prepareTool('seeder')}
for (const row of field.rows) {
  tractor.move(row);
  const crop = row.seed ?? (row.index % 2 === 0 ? Crop.Wheat : Crop.Carrot);
  if (tractor.canWork(row, crop)) {
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.work(row, crop);
    }
  }
}`,
  'Water corn': `// Corn needs a top-up before its third night
${prepareTool('sprayer')}
for (const row of field.rows) {
  if (!row.needsWater) continue;
  tractor.move(row);
  if (tractor.canWork(row)) {
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.work(row);
    }
  }
}`,
  'Crop rotation': `// Use rain, soil history and fertility to plan a planting
console.log(weather.season, "rain tonight", weather.rainExpected ? "True" : "False");
${cultivate}
${prepareTool('seeder')}
for (const row of field.rows) {
  if (row.state !== RowState.Tilled) continue;
  let crop = Crop.Wheat;
  if (row.fertility < 40) {
    for (const legume of [Crop.Soybean, Crop.Pea]) {
      if (farm.canPlant(legume)) {
        crop = legume;
        break;
      }
    }
  } else if (weather.rainExpected && farm.canPlant(Crop.Corn)) {
    crop = Crop.Corn;
  }
  crop = row.seed ?? crop;
  tractor.move(row);
  if (tractor.canWork(row, crop)) {
    for (const direction of tractor.route) {
      tractor.move(direction);
      tractor.plant(row, crop);
    }
  }
}`,
  'Run flour mill': productionScript('flour', 'wheat', 'typescript'),
  'Remove weeds': tsCareScript('weed'),
  Fertilize: tsCareScript('fertilize'),
  'Sensor check': `// Requires the moisture sensor
for (const row of field.rows) {
  if (row.state === RowState.Growing) {
    console.log(row.index + 1, row.moisture);
    if (row.moisture < 30) {
      ${prepareTool('sprayer').replaceAll('\n', '\n      ')}
      tractor.move(row);
      for (const direction of tractor.route) {
        tractor.move(direction);
        tractor.water(row);
      }
    }
  }
}`,
  'Wide passes': tsScriptFor('soil', 'wheat', true),
  'Direct drill': tsScriptFor('tilled', 'wheat', false, true),
  'Debug skipped rows': cultivate.replace(
    '  if (row.state',
    '  if (row.index % 2 === 1) continue;\n  if (row.state',
  ),
  'Automate three seasons': `// Start with six bare rows and an empty store
function work(tool: Attachment, state: string) {
  if (tractor.tool !== tool) {
    tractor.park();
    tractor.attach(tool);
  }
  if (tractor.inGarage) tractor.driveToField();
  for (const row of field.rows) {
    if (row.state !== state) continue;
    tractor.move(row);
    const seed = row.seed ?? Crop.Wheat;
    if (tractor.canWork(row, seed)) {
      for (const direction of tractor.route) {
        tractor.move(direction);
        tractor.work(row, seed);
      }
    }
  }
}

for (let season = 0; season < 3; season++) {
  work(Attachment.Cultivator, RowState.Soil);
  work(Attachment.Seeder, RowState.Tilled);
  farm.sleep();
  work(Attachment.Harvester, RowState.Ripe);
  if (farm.canDeliver) farm.deliver();
  console.log("Stored", farm.stock(Crop.Wheat));
}`,
  'Expand field': '// Two extra rows for $600\nfarm.expand();',
  'Engine upgrade': '// A faster engine for $900\nfarm.upgrade();',
}
