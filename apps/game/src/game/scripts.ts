import { harvesterFor, harvesterNames, type Harvester } from './harvesters.ts'
import type { Language } from './language.ts'
import type { FleetRole } from './machineExamples.ts'
import { drillHeading, tsCareScript, tsPlantScript, tsSamples, tsScriptFor } from './tsScripts.ts'
import { items, products, productInfo } from './industry.ts'
import { room, siteIndex, stored as localCount, haulCapacity, estates } from './logistics.ts'
import {
  careTools,
  fertilizerCost,
  plantingBlock,
  rainCovers,
  rowNeedsWater,
  rowYield,
  affordableRows,
  sown,
  type Care,
} from './growing.ts'
import {
  canSow,
  canDispatch,
  garaged,
  hasWide,
  forecast,
  nextTool,
  outstanding,
  workMinutes,
  SHIFT_MINUTES,
  type Farm,
  type Field,
  type Row,
  type Stage,
  type Tool,
} from './farm.ts'
import {
  activeOffer,
  canDeliver,
  cropInfo,
  crops,
  inventory,
  offersFor,
  stored,
  unavailable,
  type Crop,
} from './market.ts'
import { tendPython, businessRoutine, cropList, productList } from './routines.ts'
import { eventRoutine } from './eventRoutine.ts'
import { computerExample } from './computerExample.ts'
import { productionScript } from './productionScript.ts'
import { member } from './pythonValues.ts'
import { forFarm, usesYard } from './yardScripts.ts'
import { toolSpots } from './yard.ts'

const jobs = {
  soil: {
    tool: 'cultivator',
    title: 'Cultivate the field',
    description: 'Prepare bare rows for the seeder.',
  },
  tilled: {
    tool: 'seeder',
    title: 'Plant wheat',
    description: 'Sow a crop in each prepared row.',
  },
  growing: {
    tool: 'sprayer',
    title: 'Water the corn',
    description: 'Dry crops pause until the sprayer or irrigation restores moisture.',
  },
  ripe: {
    tool: 'harvester',
    title: 'Harvest the crop',
    description: 'Collect ripe rows into storage, then deliver or sell them.',
  },
} as const

const wait = '# Advance to 06:00 and run the daily scripts\nfarm.sleep()'
function prepareTool(tool: Tool) {
  const attachment = 'Attachment.' + member(tool)
  return [
    'if tractor.tool != ' + attachment + ':',
    '    tractor.park()',
    '    tractor.attach(' + attachment + ')',
    'if tractor.in_garage:',
    '    tractor.drive_to_field()',
  ]
}

export function scriptFor(
  stage: Stage,
  crop: Crop = 'wheat',
  wide = false,
  language: Language = 'python',
  drill = false,
  paidOnly = false,
) {
  if (language === 'typescript') return tsScriptFor(stage, crop, wide, drill, paidOnly)
  if (stage === 'growing') return wait
  const { tool, title } = jobs[stage]
  const seed = stage === 'tilled' ? ', seed' : ''
  const name = cropInfo[crop].name.toLowerCase()
  const heading = drill ? drillHeading(stage, name) : seed ? 'Plant ' + name : title
  const check = !drill
    ? 'row.state == RowState.' + member(stage)
    : seed
      ? 'row.is_empty'
      : 'row.state == RowState.Soil and row.completed and not row.seed'
  return [
    '# ' + (paidOnly ? 'Finish paid rows' : heading),
    ...prepareTool(tool),
    '',
    'for row in field.rows:',
    '    if ' + check + (paidOnly ? ' and row.seed:' : ':'),
    ...(seed ? ['        seed = row.seed or Crop.' + member(crop)] : []),
    '        tractor.move(row)',
    ...(wide
      ? [
          '        if tractor.can_work(row' + seed + ', pair=True):',
          '            for direction in tractor.route:',
          '                tractor.move(direction)',
          '                tractor.work_pair(row' + seed + ')',
          '        elif tractor.can_work(row' + seed + '):',
        ]
      : ['        if tractor.can_work(row' + seed + '):']),
    '            for direction in tractor.route:',
    '                tractor.move(direction)',
    '                tractor.work(row' + seed + ')',
  ].join('\n')
}
export function plantingScript(
  crop: Crop,
  wide: boolean,
  language: Language = 'python',
  field?: Field,
) {
  const drill = field?.drill ?? false
  const stages = ['soil', 'tilled'] as const
  return stages
    .map((stage) => {
      const body = scriptFor(stage, crop, wide, language, drill)
      const state = 'RowState.' + member(stage)
      const ts = language === 'typescript'
      const ready = drill
        ? stage === 'soil'
          ? ts
            ? 'row.state === RowState.Soil && row.completed && !row.seed && !row.care'
            : 'row.state == RowState.Soil and row.completed and not row.seed and not row.care'
          : ts
            ? 'row.isEmpty && !row.care && (!row.completed || row.seed)'
            : 'row.is_empty and not row.care and (not row.completed or row.seed)'
        : ts
          ? 'row.state === ' + state + ' && !row.care'
          : 'row.state == ' + state + ' and not row.care'
      if (ts)
        return `if (field.rows.some(row => ${ready} && row.workMinutes <= farm.minutesLeft)) {
${body.replace(/^(.+)$/gm, '  $1')}
}`
      return `if any(${ready} and row.work_minutes <= farm.minutes_left for row in field.rows):
${body.replace(/^(.+)$/gm, '    $1')}`
    })
    .join('\n\n')
}

export function careScript(care: Care, language: Language = 'python', resume = false) {
  if (language === 'typescript') return tsCareScript(care, resume)
  const tests = {
    fertilize:
      'row.fertility < 85 and not row.is_ready and farm.balance >= ' +
      (fertilizerCost + cropInfo.wheat.seed),
    weed: 'row.weeds',
    clear: 'row.perennial',
  }
  return [
    resume
      ? '# Finish only interrupted rows'
      : care === 'clear'
        ? '# Removes every fruit planting, including unpicked fruit'
        : '# One pass per eligible row',
    'for row in field.rows:',
    '    if (' +
      (resume ? '' : 'not row.completed or ') +
      'row.care == "' +
      care +
      '") and ' +
      tests[care] +
      ':',
    '        changing = tractor.tool != Attachment.' + member(careTools[care]),
    '        travel = tractor.travel_minutes if changing or tractor.in_garage else 0',
    '        cost = travel + (tractor.change_minutes if changing else 0)',
    '        minutes = row.work_minutes if row.completed else cost + tractor.pass_minutes',
    '        if farm.minutes_left < minutes:',
    '            continue',
    ...prepareTool(careTools[care]).map((line) => '        ' + line),
    '        tractor.move(row)',
    '        if farm.minutes_left < tractor.route_minutes:',
    '            continue',
    '        for direction in tractor.route:',
    '            tractor.move(direction)',
    '            tractor.' + care + '(row)',
  ].join('\n')
}
export const starter = `# Cultivate every row, one 8 m section at a time.
${prepareTool('cultivator').join('\n')}
for row in field.rows:
    tractor.move(row)
    if tractor.can_work():
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work()`
const cultivate = scriptFor('soil')
const plant = scriptFor('tilled')
const harvest = scriptFor('ripe')
const water = [
  '# Corn needs a top-up before its third night',
  ...prepareTool('sprayer'),
  'for row in field.rows:',
  '    if not row.needs_water:',
  '        continue',
  '    tractor.move(row)',
  '    if tractor.can_work(row):',
  '        for direction in tractor.route:',
  '            tractor.move(direction)',
  '            tractor.work(row)',
].join('\n')

export const daily = [
  '# Save and assign this to a tractor',
  'crop = Crop.Wheat',
  '',
  tendPython(),
  '',
  'tend(Attachment.Harvester, RowState.Ripe)',
  'if farm.can_deliver:',
  '    farm.deliver()',
  'tend(Attachment.Sprayer, RowState.Growing)',
  'tend(Attachment.Cultivator, RowState.Soil)',
  'if field.drill:',
  '    tend(Attachment.Seeder, RowState.Soil)',
  'tend(Attachment.Seeder, RowState.Tilled)',
].join('\n')

export const samples = {
  'Whole field': starter,
  'Back and forth': `# Cultivate each row and print its last tile.
${prepareTool('cultivator').join('\n')}
tractor.move(field.rows[0])
while True:
    if tractor.can_work():
        for direction in tractor.route:
            tractor.move(direction)
            tractor.work()
        print(tractor.position.tile)
    if tractor.position.isLastRow:
        break
    tractor.move(Direction.Down)`,
  Cultivate: cultivate,
  'Plant wheat': plant,
  Grow: wait,
  Harvest: harvest,
  'Full season': [cultivate, plant, wait, harvest].join('\n\n'),
  'Shuttle wheat': `# Schedule on Marsh or Vale after its neighbour harvests.
if field.remote:
    farm.collect()
    load = min(6, farm.local_stock(Crop.Wheat), farm.storage_left)
    if load and farm.minutes_left >= 120 + (0 if tractor.in_garage else tractor.travel_minutes):
        tractor.park()
        tractor.shuttle(Crop.Wheat, load)`,
  'Check demand': `short = False
for crop in [${cropList}]:
    missing = farm.shortage(crop)
    if missing > 0:
        short = True
        deadline = farm.sow_by(crop)
        if deadline is not None and deadline < farm.day:
            print(crop, missing, "short, too late to plant")
        else:
            print(crop, missing, "short, plant by day", deadline)

for product in [${productList}]:
    if farm.need(product):
        short = True
        print(product, farm.need(product), "short, check Production")

if farm.buyer is None:
    print("No active order. Choose a buyer in Contracts.")
elif not short:
    print("Enough crops are stored or on track. Check water before nightfall.")`,
  'Remember visits': `# Save as Visits and mark Helper in Schedules.
# In another script, write use("Visits") then visit() on the next line.
def visit():
    memory.set("visits", memory.get("visits", 0) + 1)
    print(memory.get("visits"))

# Remove this call before saving as a helper.
visit()`,
  'Daily routine': daily,
  'Sell surplus': `surplus = farm.surplus(Crop.Wheat)
print("Surplus", surplus)
if surplus > 0:
    farm.sell(Crop.Wheat, surplus)`,
  'Rotate wheat buyers': [
    '# Schedule daily. Ship first, then check today’s pickup windows.',
    'if farm.can_deliver:',
    '    farm.deliver()',
    'if farm.buyer is None:',
    '    for buyer in (Buyer.Bakery, Buyer.Stand):',
    '        if farm.can_accept(buyer):',
    '            farm.accept(buyer)',
    '            break',
  ].join('\n'),
  'Farm computer': computerExample('python'),
  'Farm manager': businessRoutine('python'),
  'Prepare for events': eventRoutine('python'),
  'Plant carrots': scriptFor('tilled', 'carrot'),
  'Plant corn': scriptFor('tilled', 'corn'),
  'Mixed planting': [
    '# After one delivery, alternate wheat and carrots',
    ...prepareTool('seeder'),
    'for row in field.rows:',
    '    tractor.move(row)',
    '    crop = row.seed or (Crop.Wheat if row.index % 2 == 0 else Crop.Carrot)',
    '    if tractor.can_work(row, crop):',
    '        for direction in tractor.route:',
    '            tractor.move(direction)',
    '            tractor.work(row, crop)',
  ].join('\n'),
  'Water corn': water,
  'Crop rotation': [
    '# Use rain, soil history and fertility to plan a planting',
    'print(weather.season, "rain tonight", weather.rain_expected)',
    cultivate,
    ...prepareTool('seeder'),
    'for row in field.rows:',
    '    if row.state != RowState.Tilled:',
    '        continue',
    '    crop = Crop.Wheat',
    '    if row.fertility < 40:',
    '        for legume in (Crop.Soybean, Crop.Pea):',
    '            if farm.can_plant(legume):',
    '                crop = legume',
    '                break',
    '    elif weather.rain_expected and farm.can_plant(Crop.Corn):',
    '        crop = Crop.Corn',
    '    crop = row.seed or crop',
    '    tractor.move(row)',
    '    if tractor.can_work(row, crop):',
    '        for direction in tractor.route:',
    '            tractor.move(direction)',
    '            tractor.plant(row, crop)',
  ].join('\n'),
  'Run flour mill': productionScript('flour', 'wheat', 'python'),
  'Remove weeds': careScript('weed'),
  Fertilize: careScript('fertilize'),
  'Sensor check': [
    '# Requires the moisture sensor',
    'for row in field.rows:',
    '    if row.state == RowState.Growing:',
    '        print(row.index + 1, row.moisture)',
    '        if row.moisture < 30:',
    ...prepareTool('sprayer').map((line) => '            ' + line),
    '            tractor.move(row)',
    '            for direction in tractor.route:',
    '                tractor.move(direction)',
    '                tractor.water(row)',
  ].join('\n'),
  'Wide passes': scriptFor('soil', 'wheat', true),
  'Direct drill': scriptFor('tilled', 'wheat', false, 'python', true),
  'Debug skipped rows': cultivate.replace('field.rows:', 'field.rows[::2]:'),
  'Automate three seasons': [
    '# Start with six bare rows and an empty store',
    'def work(tool, state):',
    '    if tractor.tool != tool:',
    '        tractor.park()',
    '        tractor.attach(tool)',
    '    if tractor.in_garage:',
    '        tractor.drive_to_field()',
    '    for row in field.rows:',
    '        if row.state != state:',
    '            continue',
    '        tractor.move(row)',
    '        seed = row.seed or Crop.Wheat',
    '        if tractor.can_work(row, seed):',
    '            for direction in tractor.route:',
    '                tractor.move(direction)',
    '                tractor.work(row, seed)',
    '',
    'for season in range(3):',
    '    work(Attachment.Cultivator, RowState.Soil)',
    '    work(Attachment.Seeder, RowState.Tilled)',
    '    farm.sleep()',
    '    work(Attachment.Harvester, RowState.Ripe)',
    '    if farm.can_deliver:',
    '        farm.deliver()',
    '    print("Stored", farm.stock(Crop.Wheat))',
  ].join('\n'),
  'Expand field': '# Two extra rows for $600\nfarm.expand()',
  'Engine upgrade': '# A faster engine for $900\nfarm.upgrade()',
}
export function samplesFor(language: Language): typeof samples {
  return language === 'typescript' ? tsSamples : samples
}
const yardSamples = new Map<string, typeof samples>()
export function farmSamples(farm: Farm, language: Language, fieldId = 0): typeof samples {
  const base = samplesFor(language)
  if (!usesYard(farm)) return base
  const key = [language, farm.fields[fieldId].tool, ...Object.values(toolSpots(farm, fieldId))].join()
  let list = yardSamples.get(key)
  if (!list) {
    list = Object.fromEntries(
      Object.entries(base).map(([name, code]) => [name, forFarm(farm, code, language, fieldId)]),
    ) as typeof samples
    yardSamples.set(key, list)
  }
  return list
}
// Allocate the longest-growing crops first. Already planted crops on all fields
// count toward the plan, while only harvested crates count toward delivery.
function planting(farm: Farm, field: Field) {
  const prepared = field.rows.filter((row) => canSow(field, row))
  const seeds: Crop[] = []
  const slots = field.rows.filter((r) => !r.crop && !r.progress?.seed && !r.progress?.care)
  const offer = activeOffer(farm)
  const needed = crops.filter((c) => offer?.needs[c])
  let blocked: Crop | undefined
  for (const crop of needed.sort((a, b) => cropInfo[b].days - cropInfo[a].days)) {
    const { shortage, late } = forecast(farm, crop)
    const paid = prepared.reduce(
      (n, row) =>
        row.progress?.seed === crop
          ? n + rowYield(sown(row, crop, farm.day, field.irrigation), field)
          : n,
      0,
    )
    let count = shortage - late - paid
    // Finish the part of a mixed order this field can grow before directing
    // the player to another field for a different season.
    if (count > 0 && plantingBlock(farm, field, crop)) {
      blocked ??= crop
      continue
    }
    while (count > 0 && seeds.length < slots.length) {
      count -= rowYield(sown(slots[seeds.length], crop, farm.day, field.irrigation), field)
      seeds.push(crop)
    }
  }
  // Keep the remaining order in row order, including paid rows beyond the shortage.
  if (!prepared.some((row) => row.progress?.seed))
    return !seeds.length && slots.length && blocked ? [blocked] : seeds
  return prepared.map((row) => row.progress?.seed ?? seeds.shift() ?? null)
}
function plantScript(seeds: (Crop | null)[], wide: boolean, language: Language, drill: boolean) {
  if (seeds[0] && new Set(seeds).size === 1)
    return scriptFor('tilled', seeds[0], wide, language, drill)
  if (language === 'typescript') return tsPlantScript(seeds, wide, drill)
  return [
    drill
      ? '# Sow bare and cultivated rows in one pass'
      : '# Split the prepared rows between crops',
    'crops = [' + seeds.map((c) => (c ? 'Crop.' + member(c) : 'None')).join(', ') + ']',
    ...prepareTool('seeder'),
    drill
      ? 'rows = [r for r in field.rows if r.is_empty and (r.seed or not r.completed)]'
      : 'rows = [r for r in field.rows if r.state == RowState.Tilled and not r.care]',
    ...(wide
      ? [
          'for i, row in enumerate(rows[:len(crops)]):',
          '    if ' +
            (drill ? 'not row.is_empty' : 'row.state != RowState.Tilled') +
            ' or not crops[i]:',
          '        continue',
          '    tractor.move(row)',
          '    crop = row.seed or crops[i]',
          '    same = crops[i:i+2] == [crop, crop]',
          '    if same and tractor.can_work(row, crop, pair=True):',
          '        for direction in tractor.route:',
          '            tractor.move(direction)',
          '            tractor.work_pair(row, crop)',
          '    elif tractor.can_work(row, crop):',
        ]
      : [
          'for row, planned in zip(rows, crops):',
          '    if not planned:',
          '        continue',
          '    crop = row.seed or planned',
          '    tractor.move(row)',
          '    if tractor.can_work(row, crop):',
        ]),
    '        for direction in tractor.route:',
    '            tractor.move(direction)',
    '            tractor.work(row, crop)',
  ].join('\n')
}

export type Mission = {
  title: string
  description: string
  code: string
  stage: Stage
  machine?: Harvester
  action?: 'shop' | 'contracts' | 'stock' | 'deliver' | 'crops' | 'production' | 'farms'
  target?: number
  count: number
  total: number
}

// A direct drill moves bare soil from the cultivating stage to the planting stage.
function atStage(field: Field, row: Row, stage: Stage) {
  if (stage === 'soil' || stage === 'tilled')
    return (canSow(field, row) ? 'tilled' : row.state) === stage
  return row.state === stage
}

function hasTime(field: Field, tool: Tool, paidOnly = false, care?: Care) {
  // The suggested script is a new run, so include the trip from the garage.
  const start = garaged(field)
  return field.rows.some(
    (row, index) =>
      (!paidOnly || row.progress?.seed) &&
      row.progress?.care === care &&
      (care || nextTool(field, row) === tool) &&
      start.minutes + workMinutes(start, index) <= SHIFT_MINUTES,
  )
}

export function mission(farm: Farm, fieldId = 0, language: Language = 'python'): Mission {
  const goal = suggest(farm, fieldId, language)
  return usesYard(farm) ? { ...goal, code: forFarm(farm, goal.code, language, fieldId) } : goal
}

function suggest(farm: Farm, fieldId: number, language: Language): Mission {
  const { Grow: wait, 'Plant wheat': plant, 'Water corn': water } = samplesFor(language)
  const ts = language === 'typescript'
  const log = (property: string) =>
    ts ? 'console.log(farm.' + property + ');' : 'print(farm.' + property + ')'
  const field = farm.fields[fieldId]
  const rows = field.rows
  const offer = activeOffer(farm)
  const seeds = planting(farm, field)
  const has = (stage: Stage) => rows.some((r) => atStage(field, r, stage))
  const dry = rows.some((r) => rowNeedsWater(r, farm) && !rainCovers(r, farm))
  const resuming = rows.some((row) => row.progress?.seed)
  const stage: Stage = has('ripe')
    ? 'ripe'
    : dry || ((has('growing') || offer) && !seeds.length)
      ? 'growing'
      : resuming
        ? 'tilled'
        : has('soil')
          ? 'soil'
          : has('tilled')
            ? 'tilled'
            : 'growing'
  const job = jobs[stage]
  const base = {
    stage,
    count: rows.filter((r) => !atStage(field, r, stage)).length,
    total: rows.length,
  }
  if (canDeliver(farm))
    return {
      ...base,
      title: 'Deliver to ' + offer!.name,
      description: 'The order is packed and ready for delivery.',
      action: 'deliver',
      code: ts ? 'farm.deliver();' : 'farm.deliver()',
    }
  if (
    offer &&
    farm.availableFrom[offer.id] > farm.day &&
    items.every((c) => !outstanding(farm, c))
  ) {
    const opens = farm.availableFrom[offer.id]
    return {
      ...base,
      title: 'Wait for pickup',
      description: 'Your order is in storage. The next pickup opens day ' + opens + '.',
      code: wait,
    }
  }
  // A paused care pass must finish with its own operation, even when the
  // underlying row looks ready to plant or harvest. Leave untouched rows alone.
  const short = fertilizerCost + cropInfo.wheat.seed - farm.balance
  const interrupted = rows.find(
    ({ progress }) => progress?.care && (progress.care !== 'fertilize' || short <= 0),
  )?.progress?.care
  if (interrupted) {
    if (!hasTime(field, careTools[interrupted], false, interrupted))
      return {
        ...base,
        title: 'Start the next shift',
        description: 'Finish row care after the shift resets.',
        code: wait,
      }
    const names = { fertilize: 'fertilizing', weed: 'weeding', clear: 'clearing fruit' }
    return {
      ...base,
      title: 'Finish ' + names[interrupted],
      description: 'Complete only the rows where you started this task.',
      code: careScript(interrupted, language, true),
    }
  }
  if (short > 0 && rows.every((r) => r.progress?.care === 'fertilize')) {
    const stock = items.some((item) => inventory(farm, item))
    const depot = !stock && farm.depots.some((d) => localCount(d))
    const other =
      !stock && !depot
        ? farm.fields.find(
            (f) => f.id !== field.id && f.rows.some((r) => r.progress?.care !== 'fertilize'),
          )
        : undefined
    return {
      ...base,
      title: other
        ? 'Switch to ' + other.name
        : depot
          ? 'Collect crops for sale'
          : 'Fund fertilizer',
      description: 'Earn $' + short + ' more to finish fertilizing and keep $25 for wheat seed.',
      target: other?.id,
      action: other ? undefined : depot ? 'farms' : 'stock',
      code: log('balance'),
    }
  }
  const pickup = farm.depots.findIndex(
    (d) => d.hauled < haulCapacity && crops.some((c) => d.stock[c] && outstanding(farm, c)),
  )
  if (pickup >= 0 && room(farm, 0))
    return {
      ...base,
      title: 'Collect from ' + estates[pickup].name,
      description: 'Move the crates for this order from the depot to home storage.',
      action: 'farms',
      code: log(ts ? 'storageLeft' : 'storage_left'),
    }
  const product = products.find((p) => outstanding(farm, p) > 0)
  if (product && stage !== 'ripe' && !dry && !crops.some((c) => outstanding(farm, c))) {
    const recipe = productInfo[product]
    return {
      ...base,
      title: 'Manage ' + recipe.plant.toLowerCase(),
      description:
        'Supply ' +
        outstanding(farm, product) +
        ' more ' +
        recipe.name.toLowerCase() +
        ' for ' +
        offer!.name +
        '.',
      action: 'production',
      code: productionScript(product, recipe.crops[0], language),
    }
  }
  const readyElsewhere = farm.fields.find(
    (f) =>
      f.id !== fieldId &&
      f.rows.some(
        (r) =>
          canDispatch(farm,r) &&
          r.crop &&
          outstanding(farm, r.crop) > 0 &&
          rowYield(r, f) <= room(farm, f.id),
      ),
  )
  const harvestable = rows.filter(r=>canDispatch(farm,r) && rowYield(r,field)<=room(farm,fieldId))
  if (readyElsewhere && (stage !== 'ripe' || !harvestable.length)) {
    return {
      ...base,
      title: 'Switch to ' + readyElsewhere.name,
      description: readyElsewhere.name + ' has ripe crops for this order.',
      target: readyElsewhere.id,
      code: log('due'),
    }
  }
  if (
    stage === 'ripe' &&
    !rows.some((r) => r.state === 'ripe' && rowYield(r, field) <= room(farm, field.id))
  ) {
    const depot = farm.depots[siteIndex(fieldId)]
    if (depot && localCount(depot) && room(farm, 0))
      return depot.hauled < haulCapacity
        ? {
            ...base,
            title: 'Make room at the depot',
            description: 'Collect crates at home before harvesting more rows.',
            action: 'farms',
            code: ts ? 'farm.collect();' : 'farm.collect()',
          }
        : {
            ...base,
            title: 'Next pickup tomorrow',
            description: 'This depot has reached its daily haul limit.',
            code: wait,
          }
    return {
      ...base,
      title: 'Free up storage',
      description: 'Sell surplus crates or buy a silo before harvesting.',
      action: 'stock',
      code: log(ts ? 'storageLeft' : 'storage_left'),
    }
  }
  if (!offer && stage !== 'ripe' && !dry && !resuming) {
    if (offersFor(farm).every((o) => unavailable(farm, o)))
      return {
        ...base,
        title: 'Wait for buyers',
        description: 'No pickups today. Check again in the morning.',
        code: wait,
      }
    return {
      ...base,
      title: 'Choose a contract',
      description: 'Choose your next delivery or grow crops for the market.',
      action: 'contracts',
      code: log('balance'),
    }
  }
  if (stage === 'ripe' && harvestable.length) {
    const targets = new Set(harvestable.map(row=>row.crop!))
    return {
      ...base,
      title: job.title,
      description: 'Send the matching machines from their bays. The tractor keeps its shift.',
      code: Array.from(targets,crop=>'farm.harvest(Crop.'+member(crop)+')'+(ts?';':'')).join('\n'),
    }
  }
  const shift = stage === 'ripe' || !hasTime(field, job.tool, stage === 'tilled' && resuming)
  if ((stage === 'growing' && !dry) || shift) {
    const thirsty = farm.fields.find(
      (f) =>
        f.id !== field.id &&
        f.rows.some((r) => rowNeedsWater(r, farm) && !rainCovers(r, farm)) &&
        hasTime(f, 'sprayer'),
    )
    if (thirsty)
      return {
        ...base,
        title: 'Switch to ' + thirsty.name,
        target: thirsty.id,
        description: thirsty.name + ' needs water before nightfall.',
        code: log('day'),
      }
    return {
      ...base,
      title: shift ? 'Start the next shift' : 'Grow the crops',
      description: shift
        ? 'The next pass needs a fresh shift.'
        : 'Advance one day to grow the crops.',
      code: wait,
    }
  }
  if (stage === 'tilled') {
    if (!seeds.length) seeds.push('wheat')
    const blocked = !resuming && seeds.find((c) => c && plantingBlock(farm, field, c))
    if (blocked) {
      const machine = harvesterFor[blocked]
      if (farm.served.length >= cropInfo[blocked].unlock && !farm.ownedHarvesters.includes(machine))
        return {
          ...base,
          title: 'Shop · ' + harvesterNames[machine],
          description: plantingBlock(farm, field, blocked),
          action: 'shop',
          machine,
          code: log('balance'),
        }
      const other = farm.fields.find(
        (f) =>
          !plantingBlock(farm, f, blocked) &&
          f.rows.some((r) => !r.crop && !r.progress?.seed && !r.progress?.care),
      )
      return {
        ...base,
        title: other ? 'Switch to ' + other.name : 'Plan ' + cropInfo[blocked].name.toLowerCase(),
        description: plantingBlock(farm, field, blocked),
        target: other?.id,
        action: other ? undefined : 'crops',
        code: ts ? 'console.log(weather.season);' : 'print(weather.season)',
      }
    }
    const first = seeds[0] ?? 'wheat'
    if (!resuming && !affordableRows(farm, first)) {
      if (stored(farm))
        return {
          ...base,
          title: 'Sell crops for seed',
          description: 'Sell a crate to pay for more seed.',
          action: 'stock',
          code: log('balance'),
        }
      if (farm.fields.some((f) => f.rows.some((r) => r.crop)))
        return {
          ...base,
          title: 'Grow the crops',
          description: 'Harvest existing crops to fund more seed.',
          code: wait,
        }
      return {
        ...base,
        title: 'Plant wheat for cash',
        description: 'Sell wheat to fund the remaining seeds.',
        code: field.drill ? scriptFor('tilled', 'wheat', false, language, true) : plant,
      }
    }
    const names = Array.from(new Set(seeds.filter((c) => c !== null)), (c) =>
      cropInfo[c].name.toLowerCase(),
    )
    return {
      ...base,
      title: 'Plant ' + names.join(' & '),
      description:
        field.drill && rows.some((r) => r.state === 'soil' && canSow(field, r))
          ? 'The Direct drill prepares and sows bare rows in one pass.'
          : job.description,
      code: plantScript(seeds, hasWide(field), language, field.drill),
    }
  }
  if (stage === 'soil' && field.drill)
    return {
      ...base,
      title: 'Finish cultivating',
      description: 'Complete the partly cultivated rows before the Direct drill sows them.',
      code: scriptFor('soil', 'wheat', hasWide(field), language, true),
    }
  return {
    ...base,
    title:
      stage === 'growing' && rows.some((r) => rowNeedsWater(r, farm) && r.crop !== 'corn')
        ? 'Water dry crops'
        : job.title,
    description: job.description,
    code: dry && stage === 'growing' ? water : scriptFor(stage, 'wheat', hasWide(field), language),
  }
}

export function skipsRows(code: string, language: Language) {
  return language === 'typescript'
    ? code.includes('row.index % 2 === 1') && !code.includes('workPair')
    : code.includes('::2') && !code.includes('work_pair')
}

export function advise(
  farm: Farm,
  code: string,
  error: string,
  fieldId = 0,
  language: Language = 'python',
  role?: FleetRole,
  machine?: Harvester,
): { rows: number[]; note: string; code: string; noFix?: true } {
  if (role === 'harvester' || role === 'field' || role === 'farm')
    return { ...roleAdvice(farm, error, fieldId, language, role, machine), code: '', noFix: true }
  const goal = mission(farm, fieldId, language)
  const field = farm.fields[fieldId]
  const missing = field.rows.flatMap((r, i) => (atStage(field, r, goal.stage) ? [i + 1] : []))
  const waiting = field.drill && goal.stage === 'tilled' ? 'unsown' : goal.stage
  const tip = error
    ? error + ' '
    : skipsRows(code, language)
      ? language === 'typescript'
        ? 'The index check skips every other row. Remove that continue statement to cover the full field. '
        : 'The slice [::2] visits every other row. Remove it to cover the full field. '
      : ''
  const partial = !goal.action && missing.length > 0 && missing.length < field.rows.length
  const hint = {
    rows: partial ? missing : [],
    note:
      tip +
      (partial ? 'Rows ' + missing.join(', ') + ' are still ' + waiting + '. ' : '') +
      goal.description,
    code: goal.code,
  }
  // A tractor job can only take over a suggestion that drives the tractor.
  if (
    role === 'tractor' &&
    (!goal.code.includes('tractor.') || /farm\.(sleep|wait|harvest)\(/.test(goal.code))
  )
    return {
      ...hint,
      note: hint.note + ' ' + tractorAdvice(goal),
      code: '',
      noFix: true,
    }
  return hint
}

function tractorAdvice(goal: Mission) {
  if (goal.code.includes('farm.harvest('))
    return 'A tractor cannot harvest. Use a harvester script or a global script.'
  if (goal.code.includes('farm.sleep('))
    return 'A tractor script cannot advance the day. Run farm.sleep() in a global script or choose Next day.'
  return 'There is no tractor work to suggest right now.'
}

function roleAdvice(
  farm: Farm,
  error: string,
  fieldId: number,
  language: Language,
  role: 'harvester' | 'field' | 'farm',
  machine?: Harvester,
) {
  const ts = language === 'typescript'
  const pick = (py: string, js: string) => '`' + (ts ? js : py) + '`'
  const field = farm.fields[fieldId]
  const lead = error ? error + ' ' : ''
  if (role === 'harvester') {
    const ripe = field.rows.flatMap((r, i) =>
      r.state === 'ripe' &&
      r.crop &&
      !r.progress?.care &&
      (!machine || harvesterFor[r.crop] === machine)
        ? [i + 1]
        : [],
    )
    const state = ripe.length
      ? (ripe.length === 1 ? 'Row ' + ripe[0] + ' is' : 'Rows ' + ripe.join(', ') + ' are') +
        ' ripe for ' +
        (machine ? 'the ' + harvesterNames[machine].toLowerCase() : 'harvest') +
        '. '
      : 'No rows on ' + field.name + ' are ripe for this harvester. '
    return {
      rows: ripe,
      note:
        lead +
        state +
        'Test each row with ' +
        pick('harvester.can_harvest(row)', 'harvester.canHarvest(row)') +
        ' and pass the chosen rows to `harvester.harvest(rows)` in one call.',
    }
  }
  if (role === 'field') {
    const needs = [
      field.rows.some((r) => r.state === 'ripe') && 'harvesting',
      field.rows.some((r) => rowNeedsWater(r, farm) && !rainCovers(r, farm)) && 'water',
      field.rows.some((r) => atStage(field, r, 'soil')) && 'cultivating',
      field.rows.some((r) => atStage(field, r, 'tilled')) && 'planting',
    ].filter(Boolean)
    return {
      rows: [],
      note:
        lead +
        field.name +
        (needs.length ? ' needs ' + needs.join(', ') + '. ' : ' has no field work waiting. ') +
        'A field plan calls linked machine scripts, such as `machines.tractor().run("Script name")`. Check ' +
        pick('field.has_ripe()', 'field.hasRipe()') +
        ' or ' +
        pick('field.has_soil', 'field.hasSoil') +
        ' before each call.',
    }
  }
  const busy = farm.fields.filter((f) => f.rows.some((r) => r.state === 'ripe')).map((f) => f.name)
  return {
    rows: [],
    note:
      lead +
      (busy.length ? 'Ripe crops are waiting on ' + busy.join(', ') + '. ' : '') +
      'A farm plan sets `priority` for each field and runs its assigned plan with ' +
      pick('run_plan()', 'runPlan()') +
      '. Check `scheduled` first.',
  }
}
