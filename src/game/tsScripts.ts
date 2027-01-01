import { member } from './pythonValues.ts'
import type { Stage } from './farm.ts'
import type { Crop } from './market.ts'

const wait = `// Advance to 06:00 and run the daily scripts
farm.wait(1);`

function prepareTool(tool: string) {
  return `if (tractor.tool !== Attachment.${member(tool)}) {
  tractor.park();
  tractor.attach(Attachment.${member(tool)});
}
if (tractor.inGarage) tractor.driveToField();`
}

export function tsScriptFor(stage: Stage, crop: Crop, wide: boolean) {
  if (stage === 'growing') return wait
  const tool = { soil: 'cultivator', tilled: 'seeder', ripe: 'harvester' }[stage]
  const seed = stage === 'tilled' && crop !== 'wheat' ? ', Crop.' + member(crop) : ''
  const pair = wide
    ? `if (tractor.canWork(row, Crop.${member(crop)}, true)) {
    tractor.workPair(row${seed});
  } else `
    : ''
  return `${prepareTool(tool)}

for (const row of field.rows) {
  if (row.state !== RowState.${member(stage)}) continue;
  ${pair}if (tractor.canWork(row${seed})) {
    tractor.work(row${seed});
  }
}`
}

export function tsPlantScript(seeds: Crop[], wide: boolean) {
  const pair = wide
    ? `if (crops[i + 1] === crop && tractor.canWork(row, crop, true)) {
    tractor.workPair(row, crop);
  } else `
    : ''
  return `// Split the prepared rows between crops
const crops = [${seeds.map((c) => 'Crop.' + member(c)).join(', ')}];
${prepareTool('seeder')}
const rows = field.rows.filter(row => row.state === RowState.Tilled);
for (let i = 0; i < crops.length && i < rows.length; i++) {
  const row = rows[i];
  if (row.state !== RowState.Tilled) continue;
  const crop = crops[i];
  ${pair}if (tractor.canWork(row, crop)) {
    tractor.work(row, crop);
  }
}`
}

const starter = tsScriptFor('soil', 'wheat', false)
const plant = tsScriptFor('tilled', 'wheat', false)
const harvest = tsScriptFor('ripe', 'wheat', false)

export const tsSamples = {
  Cultivate: starter,
  'Plant wheat': plant,
  Grow: wait,
  Harvest: harvest,
  'Full season': [starter, plant, wait, harvest].join('\n\n'),
  'Daily routine': `// Save and assign this to a tractor
const crop: string = Crop.Wheat;

function tend(tool: string, state: string) {
  for (const row of field.rows) {
    if (row.state !== state) continue;
    if (tool === Attachment.Sprayer && !row.needsWater) continue;
    const changing = tractor.tool !== tool;
    const travel = changing || tractor.inGarage ? tractor.travelMinutes : 0;
    const cost = travel + (changing ? tractor.changeMinutes : 0);
    if (farm.minutesLeft < cost + tractor.passMinutes) return;
    if (changing) {
      tractor.park();
      tractor.attach(tool);
    }
    if (tractor.inGarage) tractor.driveToField();
    if (field.wide && tractor.canWork(row, crop, true)) {
      tractor.workPair(row, crop);
    } else if (tractor.canWork(row, crop)) {
      tractor.work(row, crop);
    }
  }
}

tend(Attachment.Harvester, RowState.Ripe);
if (farm.canDeliver) farm.deliver();
tend(Attachment.Sprayer, RowState.Growing);
tend(Attachment.Cultivator, RowState.Soil);
tend(Attachment.Seeder, RowState.Tilled);`,
  'Plant carrots': tsScriptFor('tilled', 'carrot', false),
  'Plant corn': tsScriptFor('tilled', 'corn', false),
  'Mixed planting': `// After one delivery, alternate wheat and carrots
${prepareTool('seeder')}
for (const row of field.rows) {
  const crop = row.index % 2 === 0 ? Crop.Wheat : Crop.Carrot;
  if (tractor.canWork(row, crop)) tractor.work(row, crop);
}`,
  'Water corn': `// Corn needs a top-up before its third night
${prepareTool('sprayer')}
for (const row of field.rows) {
  if (row.needsWater && tractor.canWork(row)) tractor.work(row);
}`,
  'Sensor check': `// Requires the moisture sensor
for (const row of field.rows) {
  if (row.state === RowState.Growing) {
    console.log(row.index + 1, row.moisture);
    if (row.moisture < 30) {
      ${prepareTool('sprayer').replaceAll('\n', '\n      ')}
      tractor.water(row);
    }
  }
}`,
  'Wide passes': `// Requires wide implements
${prepareTool('cultivator')}
for (const row of field.rows) {
  if (row.index % 2 === 0 && tractor.canWork(row, Crop.Wheat, true)) {
    tractor.workPair(row);
  }
}`,
  'Debug skipped rows': starter.replace(
    '  if (row.state',
    '  if (row.index % 2 === 1) continue;\n  if (row.state',
  ),
  'Automate three seasons': `// Start with six bare rows and an empty store
function work(tool: string, state: string) {
  if (tractor.tool !== tool) {
    tractor.park();
    tractor.attach(tool);
  }
  if (tractor.inGarage) tractor.driveToField();
  for (const row of field.rows) {
    if (row.state === state && tractor.canWork(row)) tractor.work(row);
  }
}

for (let season = 0; season < 3; season++) {
  work(Attachment.Cultivator, RowState.Soil);
  work(Attachment.Seeder, RowState.Tilled);
  farm.wait(1);
  work(Attachment.Harvester, RowState.Ripe);
  if (farm.canDeliver) farm.deliver();
  console.log("Stored", farm.stock(Crop.Wheat));
}`,
  'Expand field': '// Two extra rows for $600\nfarm.expand();',
  'Engine upgrade': '// A faster engine for $900\nfarm.upgrade();',
}
