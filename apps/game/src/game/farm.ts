import {
  harvesterBlock,
  harvesterFor,
  machineSpecs,
  machineLog,
  resetFleet,
  bayTravel,
  serviceInterval,
  serviceMinutes,
  serviceCost,
  type Fleet,
  type MachineLog,
  harvesterNames,
  harvesterPrices,
  isHarvester,
  type Harvester,
} from './harvesters.ts'
import { updateMemory, type Memory } from './memory.ts'
import {
  attachTool,
  detachTool,
  enterSpot,
  leaveSpot,
  settleYards,
  spotLabel,
  withParking,
  type Yard,
  type YardChange,
} from './yard.ts'
import {
  asItem,
  asProduct,
  batchSize,
  destination,
  itemInfo,
  items,
  productInfo,
  products,
  processing,
  type Item,
} from './industry.ts'
import {
  collect,
  estates,
  fieldNames,
  haul,
  homeFields,
  newDepot,
  room,
  setRoute,
  shuttle,
  shuttleMinutes,
  siteIndex,
  siteName,
} from './logistics.ts'
export { fieldNames } from './logistics.ts'
import { build, processBatches, ship } from './production.ts'
import type { Seed } from './seeds.ts'
import { eventTonight, FROST_DELAY, GALE_REPAIR, type FarmEvents } from './events.ts'
import { seasonNumber } from './seasons.ts'
import type { Language } from './language.ts'
import { postCash } from './cashFlow.ts'
import {
  affordableRows,
  bareRow,
  careBlock,
  careTools,
  cleared,
  fertilizerCost,
  frostSafe,
  grow,
  pickBy,
  picked,
  plantingBlock,
  rowNeedsWater,
  rowYield,
  upkeep,
  seedReserve,
  sown,
  type Care,
  type Row,
  type Stage,
} from './growing.ts'
export {
  needsWater,
  rainCovers,
  rainMoisture,
  rowNeedsWater,
  stages,
  type Row,
  type Stage,
} from './growing.ts'
import {
  accept,
  activeOffer,
  buyerGoal,
  cancel,
  canDeliver,
  cropInfo,
  crops,
  deliver,
  deliverRush,
  initialMarket,
  inventory,
  nextMarketDay,
  sell,
  storeCrop,
  type Crop,
  type Market,
} from './market.ts'

export const directions = ['right', 'left', 'up', 'down'] as const
export const ROW_LENGTH = 40
export const SECTIONS = 5
export const STEP_LENGTH = ROW_LENGTH / SECTIONS
export const currentRow = (field: Field) =>
  field.last === 'entrance' ? 0 : Math.max(0, field.last)
// Old saves parked at alternating ends of a row after each 40 m pass.
export const position = (field: TractorState) =>
  field.position ?? (passDirection(field) === -1 ? SECTIONS : 0)
export const atRight = (field: Field) => position(field) === SECTIONS
export const tileLabel = (row: number, column: number) => `R${row + 1} C${column + 1}`
export function tractorPosition(field: Field) {
  const row = field.last === -1 ? null : currentRow(field)
  const column = row === null ? null : position(field)
  // The tool stops on a grid line. A left move crosses the tile to its right.
  let tile = null
  if (row !== null && column !== null && field.lastDirection) {
    const crossed = column - (field.lastDirection === 1 ? 1 : 0)
    if (crossed >= 0 && crossed < SECTIONS) tile = tileLabel(row, crossed)
  }
  return {
    row,
    column,
    tile,
    isRowStart: column === 0,
    isRowEnd: column === SECTIONS,
    isFirstRow: row === 0,
    isLastRow: row === field.rows.length - 1,
  }
}
export const facesRight = (field: Field) =>
  field.facesRight ??
  (field.last === 'entrance' || field.last === -1 || atRight(field) !== !!field.aligned)

export const tools = ['cultivator', 'seeder', 'harvester', 'sprayer'] as const
export type Tool = (typeof tools)[number]
// A tractor on a farm with parking yards can stand without a tool.
export type Hitch = Tool | 'none'
export const names = {
  none: 'No tool',
  cultivator: 'Cultivator',
  seeder: 'Seeder',
  harvester: 'Harvester',
  sprayer: 'Sprayer',
}
export const tractorModels = ['a84', 'compact', 'heavy'] as const
export type TractorModel = (typeof tractorModels)[number]
export const tractors = {
  a84: {
    code: 'A84',
    role: 'All-rounder',
    price: 0,
    hp: 84,
    pass: 36,
    travel: 8,
    attach: 4,
    wide: true,
    fuel: 2,
    preview: '/farm/tractor.png',
  },
  compact: {
    code: 'C65',
    role: 'Compact',
    price: 2500,
    hp: 65,
    pass: 30,
    travel: 4,
    attach: 2,
    wide: false,
    fuel: 1,
    preview: '/farm/c65.png',
  },
  heavy: {
    code: 'H180',
    role: 'Heavy',
    price: 12000,
    hp: 180,
    pass: 24,
    travel: 10,
    attach: 5,
    wide: true,
    fuel: 4,
    preview: '/farm/h180.png',
  },
}
// A field's original tractor is still stored inline for older saves. Only this
// part of the field moves with a physical unit when two garages trade tractors.
export type TractorState = {
  tractor: TractorModel
  fuel: number
  tool: Hitch
  last: number | 'entrance' // -1 in the garage, otherwise the last row or the field entrance
  lastDirection?: 1 | -1
  lastPair: boolean
  aligned?: boolean // Earlier saves recorded the heading relative to the field edge.
  position?: number
  facesRight?: boolean
  pendingSection?: number
  distance: number
  minutes: number
}
export type Field = TractorState & {
  tractorNumber?: number // Defaults to id + 1 until the first transfer.
  priority?: number
  activeHarvester?: Harvester
  id: number
  name: string
  rows: Row[]
  stubble: number[]
  turbo: boolean
  sensor: boolean
  wide: boolean
  drill: boolean
  irrigation: boolean
  greenhouse: boolean
}
export type RunLimits = { fuel: boolean; shift: boolean }
export interface Farm extends Market {
  // Applied only to a verified developer's simulation, never read from a saved farm.
  runLimits?: RunLimits
  memory?: Memory
  // The Farm computer. The key predates the rename and stays for older saves.
  workspace?: boolean
  ownedTractors: TractorModel[]
  ownedHarvesters: Harvester[]
  fleet?: Fleet
  machineNames?: Record<string, string>
  extraTractors?: (TractorState & { fieldId: number })[]
  extraHarvesters?: { kind: Harvester; log: MachineLog }[]
  fields: Field[]
  harvests: number
  parking?: Yard[]
  // Practice and challenge farms harvest with the tractor alone.
  tractorHarvest?: boolean
  // Only inside a machine view: the tractor whose place an extra unit took.
  standIn?: { id: string; fieldId: number; unit: TractorState }
}
export type Program = {
  // Machine script references survive renames and are shared by every linked vehicle.
  scriptId?: string
  role?: 'machine' | 'field' | 'farm'
  machines?: string[]
  enabled?: boolean
  // Unfinished edits that cannot be stored as code, such as a syntax error or an
  // empty file. `code` keeps the last valid version. Runs use these edits.
  draft?: string
  helper?: boolean
  language?: Language
  name: string
  code: string
  fields: number[]
}
export type Step = {
  kind:
    | 'work'
    | 'move'
    | 'drive'
    | 'park'
    | 'attach'
    | 'detach'
    | 'wait'
    | 'buy'
    | 'buy_harvester'
    | 'print'
    | 'deliver'
    | 'rush'
    | 'sell'
    | 'memory'
    | 'notice'
    | 'build'
    | 'ship'
    | 'process'
    | 'accept'
    | 'cancel'
    | 'route'
    | 'shuttle'
    | 'haul'
    | 'collect'
  field: number
  value: string
  line: number
  state: Farm
  message: string
  vehicle?: { from: Field; to: Field }
  yard?: YardChange
  worked?: number[]
  section?: number
  crop?: Crop
  care?: Care
  program?: string
  machineId?: string
  machineName?: string
  jobId?: number
  planName?: string
  planLine?: number
  // Earliest start measured from the machine’s own 06:00 shift.
  startAt?: number
  error?: boolean
  // What last night's events did to the farm.
  night?: string[]
}

export const isSectionMove = (step: Step) =>
  step.kind === 'move' && (step.value === 'left' || step.value === 'right')

// Both planning and playback treat work on the section just crossed as part
// of the move. Never join actions from separate machines or routines.
// Automatic harvester trips name the model in `value`, so they stay apart.
export function worksDuringMove(move?: Step, work?: Step) {
  return (
    !!move &&
    isSectionMove(move) &&
    work?.kind === 'work' &&
    (!work.vehicle || !!work.machineId) &&
    (!move.vehicle || !!move.machineId) &&
    work.machineId === move.machineId &&
    work.jobId === move.jobId &&
    work.field === move.field &&
    work.program === move.program
  )
}

export const MAX_PROGRAMS = 80
export const MAX_NAME = 40
export const MAX_CODE = 12000
export const SHIFT_MINUTES = 12 * 60
export const TANK_LITRES = 60
export const REFILL_MINUTES = 12
export function changeMinutes(field: Field) {
  const model = tractors[field.tractor]
  return model.attach + (field.last === -1 ? 0 : model.travel)
}
// Older saves alternated ends continuously, before tractors could park between passes.
export function passDirection(field: TractorState) {
  if (field.last === 'entrance' || field.last === -1) return 1
  const previous = field.lastDirection ?? (Math.floor(field.distance / 40) % 2 ? 1 : -1)
  return previous === 1 ? -1 : 1
}
export const hasWide = (field: Field) => field.wide && tractors[field.tractor].wide
export const needsFuel = (field: Field) => field.fuel < tractors[field.tractor].fuel
export const passMinutes = (field: Field) =>
  tractors[field.tractor].pass * (field.turbo ? 2 / 3 : 1)
export const nextPassMinutes = (field: Field) =>
  passMinutes(field) + (needsFuel(field) ? REFILL_MINUTES : 0)
export function shiftTime(field: Field, step?: Step, progress = 0) {
  if (!step || step.kind === 'wait') return field.minutes
  if (step.vehicle)
    return (
      step.vehicle.from.minutes + (step.vehicle.to.minutes - step.vehicle.from.minutes) * progress
    )
  const end = step.state.fields[field.id].minutes
  return field.minutes + (end - field.minutes) * progress
}
export const clockTime = (minutes: number) =>
  [6 + Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':')
export const money = (dollars: number) => '$' + dollars.toLocaleString('en-US')
export const cashChange = (amount: number) =>
  (amount < 0 ? '−' : amount > 0 ? '+' : '') + money(Math.abs(amount))
export const tractorName = (
  field: Pick<Field, 'id' | 'tractorNumber' | 'tractor' | 'activeHarvester'>,
) =>
  field.activeHarvester
    ? harvesterNames[field.activeHarvester]
    : tractors[field.tractor].code +
      '–' +
      String(field.tractorNumber ?? field.id + 1).padStart(2, '0')

export function newField(id: number, seed: Seed): Field {
  return {
    id,
    name: fieldNames[id],
    tractor: 'a84',
    fuel: TANK_LITRES,
    rows: Array.from({ length: 6 }, (_, index) => bareRow(id, index, seed)),
    stubble: [],
    tool: 'cultivator',
    turbo: false,
    sensor: false,
    wide: false,
    drill: false,
    irrigation: false,
    greenhouse: false,
    last: -1,
    lastPair: false,
    distance: 0,
    minutes: 0,
  }
}
export function initial(seed?: Seed, eventsPerSeason?: FarmEvents['perSeason']): Farm {
  return {
    ...initialMarket(),
    ...(seed && { seed }),
    ...(eventsPerSeason && { events: { perSeason: eventsPerSeason } }),
    ownedTractors: ['a84'],
    ownedHarvesters: ['grain'],
    fields: [newField(0, seed)],
    harvests: 0,
  }
}

// The farm a player starts, with every tool waiting in the parking yard.
export function newGame(seed?: Seed, eventsPerSeason?: FarmEvents['perSeason']): Farm {
  return withParking(initial(seed, eventsPerSeason), true)
}

export function resetFarm(farm: Farm): Farm {
  const current = seasonNumber(farm)
  const prior = farm.seasons?.filter((r) => r.season < current)
  return {
    ...(farm.parking ? newGame : initial)(farm.seed, farm.events?.perSeason),
    ...(farm.season !== undefined && { season: farm.season }),
    ...(farm.rules !== undefined && { rules: farm.rules }),
    ...(prior?.length && { seasons: prior }),
  }
}

// Shown in practice and challenges, whose farms set tractorHarvest.
export const harvestNote =
  'Unlike on your own farm, a tractor with a harvester attachment harvests here.'

export const gear = {
  expand: { name: 'Two more rows', price: 600, detail: 'Add two 40 m rows, up to 12 per field.' },
  turbo: { name: 'Engine upgrade', price: 900, detail: 'Cut pass time by one third on any model.' },
  wide: {
    name: 'Wide implements',
    price: 1100,
    detail: 'Work two adjacent rows in one pass.',
  },
  drill: {
    name: 'Direct drill',
    price: 2100,
    detail: 'Fit disc openers to the seeder. Prepare bare soil and sow it in the same pass.',
  },
  sensor: {
    name: 'Moisture sensor',
    price: 350,
    detail: 'Read row.moisture in scripts and see exact moisture in the field report.',
  },
  irrigation: {
    name: 'Drip irrigation',
    price: 1200,
    detail: 'Keep every growing row watered automatically.',
  },
  greenhouse: {
    name: 'Greenhouse',
    price: 3600,
    detail: 'Double every yield and plant in any season.',
  },
  silo: { name: 'Grain silo', price: 1400, detail: 'Store up to 150 raw crates at home.' },
  workspace: {
    name: 'Farm computer',
    price: 600,
    detail:
      'Give your scripts new commands. Compare orders before accepting one, read the seven-day rain forecast, check each machine’s fuel and shift time, and inspect other fields from a farm plan.',
  },
  warehouse: {
    name: 'Warehouse',
    price: 7200,
    detail: 'Expand the home silo to 320 raw crates for large supply contracts.',
  },
  farm: {
    name: 'Farm & fleet',
    price: estates[0].price,
    detail:
      'Two fields, two independent A84 tractors, a 96-crate depot and a daily 36-crate truck.',
  },
  field: {
    name: 'Field & tractor',
    price: 2400,
    detail: 'Six new rows and a dedicated A84 with its own shift and daily script.',
  },
}
export type Purchase = keyof typeof gear

export const DRILL_BUYERS = 2
export const WORKSPACE_BUYERS = 2
export const WAREHOUSE_BUYERS = 6
// Distinct buyers needed before the next field goes on sale.
export const fieldBuyers = (owned: number) => owned * 2

export { seedReserve } from './growing.ts'

export function budgetWarning(farm: Farm, price: number, added = 0) {
  const reserve = seedReserve(farm, added)
  const short = price + reserve - farm.balance
  return short > 0 ? 'Keep ' + money(reserve) + ' for seed. Need ' + money(short) + ' more.' : ''
}

export function harvesterQuote(farm: Farm, kind: Harvester) {
  if (!isHarvester(kind)) throw Error('Choose a harvester from the shop.')
  const owned = farm.ownedHarvesters.includes(kind)
  const price = harvesterPrices[kind]
  const reason = owned ? 'Already owned' : budgetWarning(farm, price)
  return { name: harvesterNames[kind], price, reason, owned }
}

export function buyHarvester(farm: Farm, kind: Harvester): Farm {
  const { price, reason } = harvesterQuote(farm, kind)
  if (reason) throw Error(reason)
  return settleYards({
    ...postCash(farm, 'purchases', price),
    ownedHarvesters: [...farm.ownedHarvesters, kind],
  })
}

export function tractorQuote(farm: Farm, model: TractorModel) {
  if (!tractorModels.includes(model)) throw Error('Choose a tractor from the shop.')
  const owned = farm.ownedTractors.includes(model)
  const price = owned ? 0 : tractors[model].price
  return { owned, price, reason: owned ? '' : budgetWarning(farm, price) }
}

// A model is unlocked once per farm. The field keeps its shift, tank and installed gear.
export function equipTractor(farm: Farm, fieldId: number, model: TractorModel): Farm {
  const field = farm.fields[fieldId]
  if (!field) throw Error('Choose an owned field.')
  const { owned, price, reason } = tractorQuote(farm, model)
  if (reason) throw Error(reason)
  return updateField(
    {
      ...postCash(farm, 'purchases', price),
      ownedTractors: owned ? farm.ownedTractors : [...farm.ownedTractors, model],
    },
    { ...field, tractor: model },
  )
}

export function quote(farm: Farm, field: Field, item: Purchase) {
  const count = farm.fields.length
  const site = estates[farm.depots.length]
  if (item === 'farm') {
    const price = site?.price ?? 0
    const name = site ? site.name + ' farm' : gear.farm.name
    const reason = !site
      ? 'All farms owned'
      : count < homeFields.length
        ? 'Buy all three home fields first'
        : farm.served.length < site.unlock
          ? buyerGoal(site.unlock) + ' to unlock'
          : budgetWarning(farm, price, 12)
    return { name, price, reason, owned: !site, detail: gear.farm.detail }
  }
  const price = item === 'field' && count === 2 ? 4500 : gear[item].price
  const name =
    item === 'field' && count < homeFields.length ? fieldNames[count] + ' & A84' : gear[item].name
  const added = item === 'field' ? 6 : item === 'expand' ? 2 : 0
  let reason = ''
  if (item === 'field' && count >= homeFields.length) reason = 'All home fields owned'
  if (item === 'expand' && field.rows.length >= 12) reason = 'Maximum field size reached'
  if (
    item !== 'expand' &&
    item !== 'field' &&
    (item === 'silo' || item === 'warehouse' || item === 'workspace' ? farm[item] : field[item])
  )
    reason = 'Already installed'
  const owned = Boolean(reason)
  if (item === 'warehouse' && !owned) {
    if (!farm.silo) reason = 'Build a grain silo first'
    else if (farm.served.length < WAREHOUSE_BUYERS)
      reason = buyerGoal(WAREHOUSE_BUYERS) + ' to unlock'
  }
  if (!owned && item === 'field' && farm.served.length < fieldBuyers(count))
    reason = buyerGoal(fieldBuyers(count)) + ' to unlock'
  if (!owned && item === 'drill' && farm.served.length < DRILL_BUYERS)
    reason = buyerGoal(DRILL_BUYERS) + ' to unlock'
  if (!owned && item === 'workspace' && farm.served.length < WORKSPACE_BUYERS)
    reason = buyerGoal(WORKSPACE_BUYERS) + ' to unlock'
  if (item === 'wide' && !owned && !tractors[field.tractor].wide)
    reason = 'Equip the A84 or H180 to install wide implements.'
  if (!reason) reason = budgetWarning(farm, price, added)
  let detail = gear[item].detail
  if (item === 'wide' && owned && !hasWide(field))
    detail = 'Stored while the C65 is equipped. Switch back to the A84 or H180 to use them.'
  if (item === 'expand' && !owned && !hasWide(field)) {
    const model = tractors[field.tractor]
    // Cultivate and plant. A direct drill saves the first job. Without a
    // parking yard the tractor also harvests.
    const jobs = (field.drill ? 1 : 2) + (farm.parking ? 0 : 1)
    const passes = (field.rows.length + added) * jobs
    const refills = Math.ceil(passes / Math.floor(TANK_LITRES / model.fuel)) - 1
    const cycle = (turbo: boolean) =>
      passes * passMinutes({ ...field, turbo }) +
      jobs * (model.attach + 2 * model.travel) +
      refills * REFILL_MINUTES
    if (cycle(field.turbo) > SHIFT_MINUTES)
      detail +=
        ' For a daily wheat harvest, ' +
        (cycle(true) <= SHIFT_MINUTES
          ? 'upgrade the engine.'
          : 'use a tractor with wide implements.')
  }
  return { name, price, reason, owned, detail }
}

export function withRunLimits(farm: Farm, limits?: RunLimits): Farm {
  if (!limits?.shift && !limits?.fuel) return farm
  const replenish = <T extends { minutes: number; fuel: number }>(unit: T, tank: number) => ({
    ...unit,
    ...(limits.shift && { minutes: 0 }),
    ...(limits.fuel && { fuel: tank }),
  })
  const fleet = { ...farm.fleet }
  for (const kind of farm.ownedHarvesters) {
    const log = fleet[kind]
    if (log) fleet[kind] = replenish(log, machineSpecs[kind].tank)
  }
  return {
    ...farm,
    ...(farm.fleet && { fleet }),
    runLimits: limits,
    fields: farm.fields.map((field) => replenish(field, TANK_LITRES)),
    ...(farm.extraTractors && {
      extraTractors: farm.extraTractors.map((t) => replenish(t, TANK_LITRES)),
    }),
    ...(farm.extraHarvesters && {
      extraHarvesters: farm.extraHarvesters.map(({ kind, log }) => ({
        kind,
        log: replenish(log, machineSpecs[kind].tank),
      })),
    }),
  }
}

function updateField(farm: Farm, field: Field): Farm {
  if (farm.runLimits?.shift) field = { ...field, minutes: 0 }
  if (farm.runLimits?.fuel) field = { ...field, fuel: TANK_LITRES }
  return { ...farm, fields: farm.fields.map((f) => (f.id === field.id ? field : f)) }
}
export function irrigatedRow(row: Row): Row {
  return row.state === 'growing'
    ? { ...row, moisture: 100, progress: row.progress?.care ? row.progress : undefined }
    : row
}

export function purchase(farm: Farm, fieldId: number, item: Purchase): Farm {
  const field = farm.fields[fieldId]
  if (!field || !Object.hasOwn(gear, item))
    throw Error('Choose an item from the shop, such as Gear.Sensor.')
  const { price, reason } = quote(farm, field, item)
  if (reason) throw Error(reason)
  const next = postCash(farm, 'purchases', price)
  const plot = (id: number): Field =>
    farm.parking ? { ...newField(id, farm.seed), tool: 'none' } : newField(id, farm.seed)
  if (item === 'farm') {
    const start = farm.fields.length
    return settleYards({
      ...next,
      fields: [...farm.fields, plot(start), plot(start + 1)],
      depots: [...farm.depots, newDepot()],
    })
  }
  if (item === 'warehouse') return { ...next, warehouse: true }
  if (item === 'workspace') return { ...next, workspace: true }
  if (item === 'silo') return { ...next, silo: true }
  if (item === 'field')
    return settleYards({ ...next, fields: [...farm.fields, plot(farm.fields.length)] })
  const upgraded = { ...field }
  if (item === 'expand')
    upgraded.rows = [
      ...field.rows,
      bareRow(fieldId, field.rows.length, farm.seed),
      bareRow(fieldId, field.rows.length + 1, farm.seed),
    ]
  else upgraded[item] = true
  if (item === 'irrigation') upgraded.rows = field.rows.map(irrigatedRow)
  return updateField(next, upgraded)
}

// A shop order previews field-specific upgrades and commits the whole set together.
export function tractorOrder(
  farm: Farm,
  field: Field,
  model: TractorModel,
  turbo: boolean,
  wide: boolean,
) {
  const base = tractorQuote(farm, model)
  const addEngine = turbo && !field.turbo
  const addWide = wide && !field.wide && tractors[model].wide
  const extras = (addEngine ? gear.turbo.price : 0) + (addWide ? gear.wide.price : 0)
  const total = base.price + extras
  const preview = {
    ...field,
    tractor: model,
    turbo: field.turbo || addEngine,
    wide: field.wide || addWide,
  }
  return {
    preview,
    extras,
    total,
    reason: total ? budgetWarning(farm, total) : '',
    change(current: Farm) {
      let next = equipTractor(current, field.id, model)
      if (addEngine) next = purchase(next, field.id, 'turbo')
      if (addWide) next = purchase(next, field.id, 'wide')
      return next
    },
  }
}

export function asCrop(name: string): Crop {
  const crop = name as Crop
  if (!crops.includes(crop)) throw Error('Choose Crop.Wheat or another crop from the Crops panel.')
  return crop
}

// A day is shared, but every tractor spends its own shift. A dry day delays maturity.
export function tomorrow(farm: Farm, weather?: 'rain' | 'frost' | 'gale'): Farm {
  const aid =
    farm.balance < cropInfo.wheat.seed &&
    !farm.fields.some((f) => f.rows.some((r) => r.crop || r.progress?.seed))
      ? cropInfo.wheat.seed - farm.balance
      : 0
  const next = nextMarketDay(
    aid ? postCash(farm, 'aid', aid) : postCash(farm, 'operations', upkeep(farm)),
  )
  let spoiled = next.spoiled
  const frost = weather ? weather === 'frost' : eventTonight(farm, 'frost')
  const gale = weather ? weather === 'gale' : eventTonight(farm, 'gale')
  const startShift = <T extends TractorState>(tractor: T) => ({
    ...tractor,
    // Repairs after a gale take the first hours of the shift.
    minutes: gale && tractor.last !== -1 && !farm.runLimits?.shift ? GALE_REPAIR : 0,
    fuel: TANK_LITRES,
  })
  const fields = farm.fields.map((f) => ({
    ...startShift(f),
    rows: f.rows.map((r) => {
      if (gale && r.state === 'ripe') return picked(r, next.day, f.irrigation)
      if (r.state === 'ripe' && pickBy(r) === farm.day) {
        spoiled += rowYield(r, f)
        return picked(r, next.day, f.irrigation)
      }
      return grow(r, f, farm.day, farm.seed, frost, farm, weather ? weather === 'rain' : undefined)
    }),
  }))
  return {
    ...next,
    fields,
    spoiled,
    ...(farm.fleet && { fleet: resetFleet(farm.fleet) }),
    ...(farm.extraTractors && { extraTractors: farm.extraTractors.map(startShift) }),
    ...(farm.extraHarvesters && {
      extraHarvesters: farm.extraHarvesters.map(({ kind, log }) => ({
        kind,
        log: { ...log, minutes: 0, cost: 0, fuel: machineSpecs[kind].tank },
      })),
    }),
  }
}

// Describe what tonight's events will do. Uses the same rules as tomorrow().
function nightNews(farm: Farm) {
  const news: string[] = []
  const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's')
  if (eventTonight(farm, 'frost')) {
    const hit = farm.fields.flatMap((f) => f.rows.filter((r) => !frostSafe(r, f))).length
    news.push(
      hit ? `Frost set ${plural(hit, 'row')} back ${FROST_DELAY} days` : 'Frost did no damage',
    )
  }
  if (eventTonight(farm, 'gale')) {
    const lost = farm.fields
      .flatMap((f) => f.rows.map((r) => (r.state === 'ripe' ? rowYield(r, f) : 0)))
      .reduce((a, b) => a + b, 0)
    const out = [...farm.fields, ...(farm.extraTractors ?? [])].filter((f) => f.last !== -1).length
    const damage = [
      lost && plural(lost, 'ripe crate') + ' lost',
      out && plural(out, 'tractor') + ' under repair until 09:00',
    ].filter(Boolean)
    news.push(damage.length ? 'Gale · ' + damage.join(' · ') : 'Gale did no damage')
  }
  if (eventTonight(farm, 'rush')) news.push('Rush order expired')
  return news
}
const required: Record<Tool, Stage> = {
  cultivator: 'soil',
  seeder: 'tilled',
  harvester: 'ripe',
  sprayer: 'growing',
}
// A direct drill sows untouched soil. Partly cultivated rows still need the
// cultivator, and rows with paid seed can only be finished with the seeder.
export const canSow = (field: Field, row: Row) =>
  (row.state === 'tilled' && !row.progress?.care) ||
  (row.state === 'soil' && field.drill && (!row.progress || !!row.progress.seed))
export const nextTool = (field: Field, row: Row): Tool =>
  canSow(field, row) ? 'seeder' : tools.find((tool) => required[tool] === row.state)!
// Cultivating a finished row again costs the pass but leaves the row as it was.
export const recultivates = (field: Field, row: Row) =>
  field.tool === 'cultivator' && row.state === 'tilled' && !row.progress
function fits(field: Field, row: Row) {
  if (field.tool === 'seeder') return canSow(field, row)
  if (field.tool === 'none') return false
  return row.state === required[field.tool] && !(row.state === 'soil' && row.progress?.seed)
}
function rowHint(field: Field, row: Row) {
  if (row.state === 'soil' && row.progress?.seed) return 'partly sown. Finish it with the seeder.'
  if (row.state === 'soil' && row.progress && field.drill)
    return 'partly cultivated. Finish it with the cultivator before sowing.'
  return row.state + '. ' + hints[row.state]
}
const hints: Record<Stage, string> = {
  soil: 'Cultivate it before planting.',
  tilled: 'Use the seeder to plant it.',
  growing: 'Check the water and advance a day.',
  ripe: 'Use the harvester to store the crop.',
}
function checkTime(field: Field, minutes: number) {
  if (field.minutes + minutes > SHIFT_MINUTES)
    throw Error('Shift ends at 18:00. Run a shorter route or wait for the next shift.')
}

function requireField(field: Field) {
  const driver = field.activeHarvester ? 'harvester' : 'tractor'
  if (field.last === -1)
    throw Error(
      `Drive to the field first with ${driver}.drive_to_field() in Python or ${driver}.driveToField() in TypeScript.`,
    )
}

// A row can be ineligible during a normal scan. A direct pass still raises the full hint.
export class IneligibleRow extends Error {}

// A seed conflict can prevent widening, but a scan should still report it to the player.
class SeedConflict extends Error {}

// Each successful section consumes machine time exactly once. Old scripts
// can still accompany a harvester with a tractor. Both paths use this meter.
function meter(farm: Farm, kind: Harvester, sections: number, preview = false) {
  const spec = machineSpecs[kind]
  const log = { ...machineLog(farm.fleet, kind) }
  for (let i = 0; i < sections; i++) {
    if (log.metres && log.metres % serviceInterval === 0) {
      log.minutes += serviceMinutes
      log.cost += serviceCost
    }
    const litres = spec.fuel / SECTIONS
    if (log.fuel < litres) {
      log.minutes += REFILL_MINUTES
      log.fuel = spec.tank
    }
    log.fuel = farm.runLimits?.fuel ? spec.tank : Math.round((log.fuel - litres) * 10) / 10
    log.metres += STEP_LENGTH
    log.minutes += spec.pass / SECTIONS
    if (log.metres % ROW_LENGTH === 0 && farm.served.length >= 3) log.cost += spec.fuel
  }
  if (farm.runLimits?.shift) log.minutes = 0
  if (!preview && log.minutes > SHIFT_MINUTES)
    throw new IneligibleRow(harvesterNames[kind] + ' is out of shift time. Try again tomorrow.')
  return { ...farm, fleet: { ...farm.fleet, [kind]: log } }
}

export function assignHarvester(farm: Farm, kind: Harvester, morning?: number): Farm {
  if (!farm.ownedHarvesters.includes(kind)) throw Error('Buy this harvester first.')
  if (morning !== undefined && (!Number.isInteger(morning) || !farm.fields[morning]))
    throw Error('Choose an owned field.')
  const log = { ...machineLog(farm.fleet, kind) }
  if (morning === undefined) delete log.morning
  else log.morning = morning
  return { ...farm, fleet: { ...farm.fleet, [kind]: log } }
}

export function workRows(
  farm: Farm,
  field: Field,
  index: number,
  crop: Crop,
  pair: boolean,
  care?: Care,
  // Scans skip cultivated rows. A direct pass may repeat them.
  repeat = true,
) {
  if (!Number.isInteger(index) || !field.rows[index]) throw Error('Choose a row in field.rows.')
  requireField(field)
  if (field.tool === 'none') {
    const wanted = care ? careTools[care] : nextTool(field, field.rows[index])
    if (wanted === 'harvester')
      throw Error('No tool attached. Send a harvester to collect ripe crops.')
    throw Error(
      'No tool attached. Drive to the parking spot with the ' +
        wanted +
        ' and call tractor.attach().',
    )
  }
  if (pair && !tractors[field.tractor].wide)
    throw Error('The C65 cannot use wide implements. Use tractor.work(row) or switch models.')
  if (pair && !field.wide) throw Error('Buy wide implements to work two rows at once.')
  if (pair && !field.rows[index + 1])
    throw new IneligibleRow('Choose two adjacent rows for a wide pass.')
  if (care && (!Object.hasOwn(careTools, care) || field.tool !== careTools[care] || pair))
    throw Error('Use the correct implement for one care pass.')
  const worked = pair ? [index, index + 1] : [index]
  if (pair && !worked.some((i) => recultivates(field, field.rows[i]))) {
    const first = field.rows[index].progress?.sections ?? []
    const second = field.rows[index + 1].progress?.sections ?? []
    if (first.length !== second.length || first.some((n) => !second.includes(n)))
      throw new IneligibleRow('Finish uneven rows separately before pairing them.')
  }
  for (const i of worked) {
    const row = field.rows[i]
    if (row.progress && row.progress.care !== care)
      throw new IneligibleRow(
        'Finish the current task on row ' + (i + 1) + ' before starting another.',
      )
    if (field.tool === 'harvester' && row.state === 'ripe' && row.crop) {
      const reason = harvesterBlock(farm.ownedHarvesters, row.crop)
      if (reason) throw Error(reason)
    }
    if (care) {
      const reason = careBlock(row, care)
      if (reason) throw new IneligibleRow(reason)
    } else if (!fits(field, row) && !(repeat && recultivates(field, row)))
      throw new IneligibleRow('Row ' + (i + 1) + ' is ' + rowHint(field, row))
  }
  if (field.tool === 'harvester') {
    let checked = farm
    for (const i of worked) {
      const row = field.rows[i]
      const count =
        field.pendingSection === undefined
          ? SECTIONS - (row.progress?.sections.length ?? 0)
          : row.progress?.sections.includes(field.pendingSection)
            ? 0
            : 1
      checked = meter(checked, harvesterFor[row.crop!], count)
    }
  }
  if (index !== currentRow(field))
    throw new IneligibleRow(
      'Tractor is on row ' +
        (currentRow(field) + 1) +
        '. Call tractor.move(row) before working another row.',
    )
  if (field.pendingSection === undefined) checkTime(field, routeMinutes(field))
  if (field.tool === 'seeder') {
    const starting = worked.filter((i) => !field.rows[i].progress).length
    const reason = plantingBlock(farm, field, crop)
    if (starting && reason) throw Error(reason)
    for (const i of worked) {
      const seed = field.rows[i].progress?.seed
      if (seed && seed !== crop)
        throw new SeedConflict('Finish this row with ' + cropInfo[seed].name + '.')
    }
    if (starting > affordableRows(farm, crop))
      throw new SeedConflict('Not enough cash for seed. Deliver an order or sell stored crops.')
  }
  if (care === 'fertilize' && farm.balance < fertilizerCost + cropInfo.wheat.seed)
    throw Error('Keep enough for wheat seed after fertilizer.')
  if (
    field.tool === 'harvester' &&
    worked.reduce((sum, i) => sum + rowYield(field.rows[i], field), 0) > room(farm, field.id)
  )
    throw Error(
      siteIndex(field.id) >= 0
        ? 'Depot full. Haul crates to home storage.'
        : 'Storage full. Deliver an order, sell crates or buy a silo.',
    )
  return worked
}

// Directions only. The script must issue each move and decide whether to work it.
export function rowRoute(field: Field) {
  const done = field.rows[currentRow(field)].progress?.sections ?? []
  let left = 0,
    right = SECTIONS
  while (done.includes(left)) left++
  while (done.includes(right - 1)) right--
  const start = position(field)
  const route: ('left' | 'right')[] = []
  let cursor = start
  function go(end: number) {
    while (cursor !== end) {
      route.push(cursor < end ? 'right' : 'left')
      cursor += cursor < end ? 1 : -1
    }
  }
  if (Math.abs(start - left) <= Math.abs(start - right)) {
    go(left)
    go(right)
  } else {
    go(right)
    go(left)
  }
  return route
}

function advance(field: Field, direction: 'left' | 'right'): Field {
  const from = position(field)
  const to = from + (direction === 'right' ? 1 : -1)
  if (to < 0 || to > SECTIONS) throw Error('Already at the ' + direction + ' end of the row.')
  const fuel = tractors[field.tractor].fuel / SECTIONS
  const refill = field.fuel < fuel || (field.distance % ROW_LENGTH === 0 && needsFuel(field))
  // Distribute whole game minutes across a pass without losing time to rounding.
  const part = (field.distance % ROW_LENGTH) / STEP_LENGTH
  const cost = (n: number) => Math.round((n * passMinutes(field)) / SECTIONS)
  const minutes = cost(part + 1) - cost(part) + (refill ? REFILL_MINUTES : 0)
  return {
    ...field,
    last: currentRow(field),
    position: to,
    lastDirection: direction === 'right' ? 1 : -1,
    pendingSection: Math.min(from, to),
    facesRight: facesRight(field),
    distance: field.distance + STEP_LENGTH,
    minutes: field.minutes + minutes,
    fuel: Math.round(((refill ? TANK_LITRES : field.fuel) - fuel) * 10) / 10,
  }
}

export function routeMinutes(field: Field) {
  let preview = field
  for (const direction of rowRoute(field)) preview = advance(preview, direction)
  return preview.minutes - field.minutes
}

// A tool change returns to the garage and puts the tractor back at the
// entrance. Staying in the field preserves its position across row changes.
export function workMinutes(field: Field, index: number) {
  const row = field.rows[index]
  const tool = row.progress?.care ? careTools[row.progress.care] : nextTool(field, row)
  const changing = field.tool !== tool
  const leaving = changing || field.last === -1
  const setup =
    (changing ? changeMinutes(field) : 0) + (leaving ? tractors[field.tractor].travel : 0)
  return setup + routeMinutes({ ...field, last: index, position: leaving ? 0 : position(field) })
}

// Every manual run starts its tractor in the garage. The trip home costs the usual
// travel time, or whatever is left of the shift, so it can never block a run.
// A finished run sends the tractor back on the same terms.
export function garaged(field: Field): Field {
  if (field.last === -1) return field
  return {
    ...field,
    last: -1,
    lastPair: false,
    lastDirection: undefined,
    position: 0,
    pendingSection: undefined,
    facesRight: false,
    minutes: Math.min(SHIFT_MINUTES, field.minutes + tractors[field.tractor].travel),
  }
}

export function returnHome(
  farm: Farm,
  fieldId: number,
  message = 'Returned to the garage for a new run',
): Step {
  const home = garaged(farm.fields[fieldId])
  if (farm.parking) {
    const { farm: next, change } = enterSpot(farm, fieldId)
    return {
      kind: 'park',
      field: fieldId,
      value: '',
      line: 0,
      message: message.replace('the garage', spotLabel(change.spot)),
      yard: change,
      state: updateField(next, home),
    }
  }
  return {
    kind: 'park',
    field: fieldId,
    value: '',
    line: 0,
    message,
    state: updateField(farm, home),
  }
}

function move(farm: Farm, field: Field, value: string) {
  requireField(field)
  const row = currentRow(field)
  if (value === 'right' || value === 'left') {
    const after = advance(field, value)
    checkTime(field, after.minutes - field.minutes)
    return {
      state: updateField(farm, after),
      message:
        'Moved ' +
        value +
        ' · ' +
        position(after) * STEP_LENGTH +
        ' m' +
        (after.fuel > field.fuel ? ' · Refueled +' + REFILL_MINUTES + ' min' : ''),
    }
  }
  const target = value === 'up' ? row - 1 : value === 'down' ? row + 1 : Number(value)
  if (!Number.isInteger(target) || !value.trim())
    throw Error('Choose Direction.Right, Direction.Left, Direction.Up, Direction.Down or a row.')
  if (!field.rows[target]) throw Error('Cannot move outside the field.')
  return {
    state: updateField(farm, {
      ...field,
      last: target,
      position: position(field),
      lastDirection: undefined,
      lastPair: false,
      pendingSection: undefined,
      facesRight: position(field) === 0 || (!atRight(field) && facesRight(field)),
    }),
    message: 'Moved to row ' + (target + 1),
  }
}

// While a row is incomplete its stage describes the untouched sections.
// Use the same result for drawing a worked section and committing the final one.
// Once a soil row has progress, its paid seed tells a direct drill from a cultivator.
export function sectionResult(
  row: Row,
  seed: Crop,
  day: number,
  irrigation: boolean,
  tool?: Hitch,
  care?: Care,
): Row {
  const { progress, ...base } = row
  if (care === 'fertilize') return { ...base, fertility: Math.min(100, row.fertility + 40) }
  if (care === 'weed') return { ...base, weeds: false }
  if (care === 'clear') return cleared(base)
  if (row.state === 'tilled' && !progress && tool === 'cultivator') return base
  const sowing = progress ? !!progress.seed : tool === 'seeder'
  switch (row.state) {
    case 'soil':
    case 'tilled':
      if (row.state === 'soil' && !sowing) return { ...base, state: 'tilled' }
      return sown(base, seed, day, irrigation)
    case 'growing':
      return { ...base, moisture: 100 }
    case 'ripe':
      return picked(base, day, irrigation)
  }
}

function work(farm: Farm, field: Field, worked: number[], crop: Crop, care?: Care) {
  const section = field.pendingSection
  if (section === undefined) throw Error('Move left or right before calling tractor.work().')
  const rows = [...field.rows]
  let stubble = field.stubble
  let result = farm
  const label = (worked.length === 2 ? 'Rows ' : 'Row ') + worked.map((i) => i + 1).join('–')
  const again = worked.every((i) => recultivates(field, rows[i]))
  let message =
    label + ' · Section ' + (section + 1) + (again ? ' cultivated again' : ' already worked')
  const harvested = new Map<Crop, number>()
  for (const index of worked) {
    const row = rows[index]
    if (recultivates(field, row)) continue
    const done = row.progress?.sections ?? []
    if (done.includes(section)) continue
    if (field.tool === 'harvester') result = meter(result, harvesterFor[row.crop!], 1)
    const sections = [...done, section]
    message = label + ' · ' + sections.length + '/' + SECTIONS + ' sections'
    if (field.tool === 'seeder' && !done.length)
      result = postCash(result, 'seed', cropInfo[crop].seed)
    if (sections.length < SECTIONS) {
      rows[index] = {
        ...row,
        progress: care
          ? { sections, care }
          : field.tool === 'seeder'
            ? { sections, seed: crop }
            : { sections },
      }
      continue
    }
    rows[index] = sectionResult(row, crop, farm.day, field.irrigation, field.tool, care)
    if (care) {
      if (care === 'fertilize') {
        result = postCash(result, 'operations', fertilizerCost)
        message = label + ' fertilized −' + money(fertilizerCost)
      } else message = label + (care === 'weed' ? ' weeded' : ' cleared')
      continue
    }
    switch (field.tool) {
      case 'cultivator':
        stubble = stubble.filter((i) => i !== index)
        message = label + ' cultivated'
        break
      case 'seeder':
        stubble = stubble.filter((i) => i !== index)
        message = label + ' planted · ' + cropInfo[crop].name
        break
      case 'harvester': {
        const count = rowYield(row, field)
        result = storeCrop(result, row.crop!, count, field.id)
        result.harvests++
        if (row.crop === 'corn' || cropInfo[row.crop!].group === 'Grains')
          stubble = [...stubble, index]
        harvested.set(row.crop!, (harvested.get(row.crop!) ?? 0) + count)
        break
      }
      case 'sprayer':
        message = label + ' watered'
        break
    }
  }
  if (harvested.size)
    message =
      label +
      ' · ' +
      Array.from(harvested, ([item, count]) => '+' + count + ' ' + cropInfo[item].name).join(', ')
  const state = updateField(result, {
    ...field,
    pendingSection: undefined,
    lastPair: worked.length === 2,
    rows,
    stubble,
  })
  return { state, message, section, crop }
}
// A trip must be able to finish the row and return, including service
// stops. The command planner and the field guide use the same estimate.
export function canDispatch(farm: Farm, row: Row, travelling = true) {
  if (!row.crop || row.state !== 'ripe' || row.progress?.care) return false
  const kind = harvesterFor[row.crop]
  if (!farm.ownedHarvesters.includes(kind)) return false
  const next = meter(farm, kind, SECTIONS - (row.progress?.sections.length ?? 0), true)
  const travel = travelling && !farm.runLimits?.shift ? 2 * bayTravel : 0
  return machineLog(next.fleet, kind).minutes + travel <= SHIFT_MINUTES
}

const homeMessage = (farm: Farm) =>
  farm.parking ? 'Returned to its parking spot' : 'Returned to bay'
const meterNote = (before: MachineLog, after: MachineLog) =>
  (after.fuel > before.fuel ? ' · Refueled' : '') +
  (after.cost - before.cost >= serviceCost ? ' · Serviced' : '')

// Where a harvester stands, with the field's current rows. Parked by default.
export function harvesterPose(farm: Farm, id: number, kind: Harvester, at?: Field): Field {
  const { metres, fuel, minutes } = machineLog(farm.fleet, kind)
  return {
    ...farm.fields[id],
    tool: 'harvester',
    activeHarvester: kind,
    last: at?.last ?? -1,
    lastPair: false,
    facesRight: at?.facesRight ?? false,
    position: at?.position ?? 0,
    pendingSection: at?.pendingSection,
    lastDirection: at?.lastDirection,
    distance: at?.distance ?? metres,
    fuel,
    minutes: at?.minutes ?? minutes,
  }
}

function harvesterStep(
  state: Farm,
  from: Field,
  to: Field,
  action: Pick<Step, 'kind' | 'message' | 'line'> & Partial<Step>,
): Step {
  const kind = from.activeHarvester!
  return {
    value: kind,
    ...action,
    field: from.id,
    state,
    message: harvesterNames[kind] + ' · ' + action.message,
    vehicle: { from, to },
  }
}

// Minutes this machine needs to harvest what is left of a row.
export function harvesterMinutes(farm: Farm, kind: Harvester, row: Row) {
  const left = SECTIONS - (row.progress?.sections.length ?? 0)
  const next = meter({ ...farm, runLimits: undefined }, kind, left, true)
  return machineLog(next.fleet, kind).minutes - machineLog(farm.fleet, kind).minutes
}

// Like an automatic trip, a scripted one reserves its way home when leaving.
export function driveHarvester(farm: Farm, pose: Field, line: number): Step {
  const kind = pose.activeHarvester!
  const log = machineLog(farm.fleet, kind)
  const travel = farm.runLimits?.shift ? 0 : bayTravel * 2
  if (log.minutes + travel > SHIFT_MINUTES)
    throw Error(harvesterNames[kind] + ' is out of shift time. Try again tomorrow.')
  const state = {
    ...farm,
    fleet: { ...farm.fleet, [kind]: { ...log, minutes: log.minutes + travel } },
  }
  return harvesterStep(
    state,
    pose,
    { ...pose, last: 'entrance', facesRight: true, minutes: pose.minutes + travel / 2 },
    { kind: 'drive', message: 'Departed for ' + pose.name, line },
  )
}

export function returnHarvester(farm: Farm, pose: Field, line: number): Step {
  const { minutes } = machineLog(farm.fleet, pose.activeHarvester!)
  return harvesterStep(
    farm,
    pose,
    {
      ...pose,
      last: -1,
      position: 0,
      pendingSection: undefined,
      lastDirection: undefined,
      minutes,
    },
    { kind: 'park', message: homeMessage(farm), line },
  )
}

// Harvesters spend fuel and time on the sections they cut, so crossing is free.
export function moveHarvester(farm: Farm, pose: Field, value: string, line: number): Step {
  requireField(pose)
  const row = currentRow(pose)
  const from = position(pose)
  if (value === 'right' || value === 'left') {
    const to = from + (value === 'right' ? 1 : -1)
    if (to < 0 || to > SECTIONS) throw Error('Already at the ' + value + ' end of the row.')
    return harvesterStep(
      farm,
      pose,
      {
        ...pose,
        last: row,
        position: to,
        lastDirection: value === 'right' ? 1 : -1,
        pendingSection: Math.min(from, to),
        // The header is in front, so the machine turns at either end of a row.
        facesRight: from === 0 || (from !== SECTIONS && facesRight(pose)),
        distance: pose.distance + STEP_LENGTH,
      },
      { kind: 'move', value, message: 'Moved ' + value + ' · ' + to * STEP_LENGTH + ' m', line },
    )
  }
  const target = value === 'up' ? row - 1 : value === 'down' ? row + 1 : Number(value)
  if (!Number.isInteger(target) || !value.trim())
    throw Error('Choose Direction.Right, Direction.Left, Direction.Up, Direction.Down or a row.')
  if (!pose.rows[target]) throw Error('Cannot move outside the field.')
  return harvesterStep(
    farm,
    pose,
    {
      ...pose,
      last: target,
      position: from,
      lastDirection: undefined,
      pendingSection: undefined,
      facesRight: from === 0 || (!atRight(pose) && facesRight(pose)),
    },
    { kind: 'move', message: 'Moved to row ' + (target + 1), line },
  )
}

// The harvester's counterpart of workRows, with the same checks in the same order.
export function checkHarvester(farm: Farm, pose: Field, index: number) {
  const kind = pose.activeHarvester!
  const row = pose.rows[index]
  if (!Number.isInteger(index) || !row) throw Error('Choose a row in field.rows.')
  requireField(pose)
  if (row.progress?.care)
    throw new IneligibleRow(
      'Finish the current task on row ' + (index + 1) + ' before starting another.',
    )
  if (row.state !== 'ripe' || !row.crop)
    throw new IneligibleRow('Row ' + (index + 1) + ' is ' + rowHint(pose, row))
  if (harvesterFor[row.crop] !== kind)
    throw new IneligibleRow(
      'Row ' + (index + 1) + ' needs the ' + harvesterNames[harvesterFor[row.crop]] + '.',
    )
  if (index !== currentRow(pose))
    throw new IneligibleRow(
      'Harvester is on row ' +
        (currentRow(pose) + 1) +
        '. Call harvester.move(row) before working another row.',
    )
  const done = row.progress?.sections ?? []
  const section = pose.pendingSection
  const count = section === undefined ? SECTIONS - done.length : done.includes(section) ? 0 : 1
  // A plain error, so an idle scan can explain that the shift ran out.
  if (machineLog(meter(farm, kind, count, true).fleet, kind).minutes > SHIFT_MINUTES)
    throw Error(harvesterNames[kind] + ' is out of shift time. Try again tomorrow.')
  if (rowYield(row, pose) > room(farm, pose.id))
    throw Error('Not enough storage on ' + pose.name + '. Sell or haul crates.')
  return row.crop
}

export function workHarvester(farm: Farm, pose: Field, index: number, line: number): Step {
  const kind = pose.activeHarvester!
  const crop = checkHarvester(farm, pose, index)
  const section = pose.pendingSection
  if (section === undefined) throw Error('Move left or right before calling harvester.work().')
  const done = work(farm, { ...pose, pendingSection: section }, [index], crop)
  const { rows, stubble } = done.state.fields[pose.id]
  const state = updateField(done.state, { ...farm.fields[pose.id], rows, stubble })
  const before = machineLog(farm.fleet, kind)
  const after = machineLog(state.fleet, kind)
  return harvesterStep(
    state,
    pose,
    {
      ...pose,
      rows,
      stubble,
      pendingSection: undefined,
      minutes: pose.minutes + after.minutes - before.minutes,
      fuel: after.fuel,
    },
    {
      kind: 'work',
      message: done.message + meterNote(before, after),
      line,
      worked: [index],
      section,
      crop,
    },
  )
}

// Only the renderer sees the vehicle pose. The tractor keeps its actual
// tool, shift, tank and location even if playback stops mid-row.
export function dispatchHarvester(
  start: Farm,
  id: number,
  kind: Harvester,
  line = 0,
  crop?: Crop,
  rows?: number[],
  // A harvester its script drove out collects from here and stays in the field.
  from?: Field,
) {
  if (!start.fields[id]) throw Error('Choose an owned field.')
  if (!start.ownedHarvesters.includes(kind))
    throw Error('Buy the ' + harvesterNames[kind] + ' first.')
  let state = start
  const steps: Step[] = []
  const name = harvesterNames[kind]
  const log = () => machineLog(state.fleet, kind)
  const field = start.fields[id]
  if (rows !== undefined) {
    if (!Array.isArray(rows) || !rows.length) throw Error('Choose at least one row to harvest.')
    if (new Set(rows).size !== rows.length) throw Error('Choose each row only once per trip.')
    for (const index of rows) {
      const row = field.rows[index]
      if (!Number.isInteger(index) || !row) throw Error('Choose rows on ' + field.name + '.')
      if (row.state !== 'ripe' || !row.crop || row.progress?.care)
        throw Error('Row ' + (index + 1) + ' is not ready to harvest.')
      if (harvesterFor[row.crop] !== kind)
        throw Error(
          'Row ' + (index + 1) + ' needs the ' + harvesterNames[harvesterFor[row.crop]] + '.',
        )
      if (crop && row.crop !== crop)
        throw Error('Row ' + (index + 1) + ' is not ' + cropInfo[crop].name.toLowerCase() + '.')
    }
  }
  let pose: Field = harvesterPose(start, id, kind, from)
  function push(
    action: Pick<Step, 'kind' | 'message' | 'section' | 'worked' | 'crop'>,
    next: Field,
  ) {
    steps.push({
      ...action,
      field: id,
      line,
      state,
      value: kind,
      message: name + ' · ' + action.message,
      vehicle: { from: pose, to: next },
    })
    pose = next
  }
  let blocked = ''
  for (const index of rows ?? field.rows.keys()) {
    const row = field.rows[index]
    if (
      row.state !== 'ripe' ||
      !row.crop ||
      row.progress?.care ||
      harvesterFor[row.crop] !== kind ||
      (crop && row.crop !== crop)
    )
      continue
    if (rowYield(row, field) > room(state, id)) {
      blocked = 'Not enough storage on ' + field.name + '. Sell or haul crates.'
      continue
    }
    // Reserve the entire return trip up front. Stop never leaves a vehicle
    // stranded or refunds minutes for sections already committed.
    const leaving = !from && !steps.length
    const travel = leaving && !start.runLimits?.shift ? bayTravel * 2 : 0
    if (!canDispatch(state, row, leaving)) {
      blocked = 'Shift full. Try again tomorrow.'
      continue
    }
    if (leaving) {
      state = {
        ...state,
        fleet: { ...state.fleet, [kind]: { ...log(), minutes: log().minutes + travel } },
      }
      push(
        { kind: 'drive', message: 'Departed for ' + field.name },
        { ...pose, last: 'entrance', facesRight: true, minutes: pose.minutes + travel / 2 },
      )
    }
    const right = position(pose) <= SECTIONS / 2
    push(
      { kind: 'move', message: 'Row ' + (index + 1) },
      {
        ...pose,
        last: index,
        facesRight: right,
        // Only a scripted drive can leave the machine mid-row.
        position: right ? 0 : SECTIONS,
        pendingSection: undefined,
        lastDirection: undefined,
      },
    )
    for (let n = 0; n < SECTIONS; n++) {
      const section = right ? n : SECTIONS - 1 - n
      const skip = row.progress?.sections.includes(section)
      const tractor = state.fields[id]
      const before = log()
      let message = 'Crossed finished section'
      if (!skip) {
        const done = work(state, { ...pose, pendingSection: section }, [index], row.crop)
        const { rows, stubble } = done.state.fields[id]
        state = updateField(done.state, { ...tractor, rows, stubble })
        message = done.message
      }
      const after = log()
      message += meterNote(before, after)
      push(
        skip
          ? { kind: 'move', message }
          : { kind: 'work', message, worked: [index], section, crop: row.crop },
        {
          ...pose,
          rows: state.fields[id].rows,
          stubble: state.fields[id].stubble,
          position: right ? section + 1 : section,
          distance: pose.distance + STEP_LENGTH,
          minutes: pose.minutes + after.minutes - before.minutes,
          fuel: after.fuel,
        },
      )
    }
  }
  if (steps.length && !from)
    push(
      { kind: 'park', message: homeMessage(start) },
      { ...pose, last: -1, position: 0, minutes: log().minutes },
    )
  if (blocked || (!steps.length && !crop))
    steps.push({
      ...plan(state, 'notice', name + ' · ' + (blocked || 'No matching ripe rows'), line, id),
      error: !!blocked,
      ...(blocked && { vehicle: { from: pose, to: pose } }),
    })
  return steps
}

// A scheduled crew can finish sections in a different order than they were
// planned. Apply the validated rows directly. Rechecking an unfinished pass
// against a later tractor's debit or deposit can spuriously reject it.
export function replayWork(farm: Farm, step: Step): Farm {
  if (step.kind !== 'work' || !step.worked || !step.crop) throw Error('Expected planned work.')
  return work(farm, farm.fields[step.field], step.worked, step.crop, step.care).state
}

export function plan(
  farm: Farm,
  kind: Step['kind'],
  value: string,
  line: number,
  fieldId = 0,
  crop = 'wheat',
  pair = false,
  care?: Care,
): Step {
  const field = farm.fields[fieldId]
  if (!field) throw Error('Choose an owned field.')
  const step = { kind, field: fieldId, value, line }
  switch (kind) {
    case 'move':
      return { ...step, ...move(farm, field, value) }
    case 'drive':
    case 'park': {
      const leaving = kind === 'drive'
      if (farm.parking && (leaving ? field.last === -1 : field.last !== -1 || value !== '')) {
        const inYard = !leaving && field.last === -1
        const cost = inYard ? 0 : tractors[field.tractor].travel
        checkTime(field, cost)
        const moved = leaving ? leaveSpot(farm, fieldId) : enterSpot(farm, fieldId, value)
        return {
          ...step,
          message: leaving ? 'Arrived at ' + field.name : moved.message,
          yard: moved.change,
          state: updateField(moved.farm, {
            ...field,
            last: leaving ? 'entrance' : -1,
            lastPair: false,
            lastDirection: undefined,
            position: 0,
            pendingSection: undefined,
            facesRight: leaving,
            minutes: field.minutes + cost,
          }),
        }
      }
      if (leaving !== (field.last === -1))
        throw Error(leaving ? 'Already in the field.' : 'Already in the garage.')
      const cost = tractors[field.tractor].travel
      checkTime(field, cost)
      return {
        ...step,
        message: leaving ? 'Arrived at ' + field.name : 'Parked in the garage',
        state: updateField(farm, {
          ...field,
          last: leaving ? 'entrance' : -1,
          lastPair: false,
          lastDirection: undefined,
          position: 0,
          pendingSection: undefined,
          facesRight: leaving,
          minutes: field.minutes + cost,
        }),
      }
    }
    case 'detach': {
      if (!farm.parking) throw Error('Tools stay attached in practice and challenges.')
      const left = detachTool(farm, fieldId, value)
      return {
        ...step,
        message: left.message,
        yard: left.change,
        state: updateField(left.farm, { ...field, tool: left.tool }),
      }
    }
    case 'attach': {
      const tool = value as Tool
      if (farm.parking) {
        const taken = attachTool(farm, fieldId, value)
        const cost = tractors[field.tractor].attach
        checkTime(field, cost)
        return {
          ...step,
          message: taken.message,
          yard: taken.change,
          state: updateField(taken.farm, {
            ...field,
            tool: taken.tool,
            minutes: field.minutes + cost,
          }),
        }
      }
      if (!tools.includes(tool))
        throw Error(
          'Choose Attachment.Cultivator, Attachment.Seeder, Attachment.Harvester or Attachment.Sprayer.',
        )
      if (tool === field.tool)
        return { ...step, state: farm, message: names[tool] + ' already attached' }
      if (field.last !== -1)
        throw Error('Call tractor.park() to return to the garage before changing tools.')
      const cost = tractors[field.tractor].attach
      checkTime(field, cost)
      return {
        ...step,
        message: names[tool] + ' attached in the garage',
        state: updateField(farm, { ...field, tool, minutes: field.minutes + cost }),
      }
    }
    case 'work': {
      const seed = asCrop(crop)
      const index = value === 'current' ? currentRow(field) : Number(value)
      // Only folding implements widen automatically. A paired harvest would
      // dispatch a second machine, and care actions always target one row.
      const auto =
        value === 'current' && !pair && !care && field.tool !== 'harvester' && hasWide(field)
      let worked: number[]
      try {
        worked = workRows(farm, field, index, seed, pair || auto, care)
      } catch (error) {
        if (!auto || !(error instanceof IneligibleRow || error instanceof SeedConflict)) throw error
        worked = workRows(farm, field, index, seed, false)
      }
      return {
        ...step,
        value: String(index),
        worked,
        care,
        ...work(farm, field, worked, seed, care),
      }
    }
    case 'wait': {
      const days = Number(value)
      if (!Number.isInteger(days) || days < 1 || days > 30)
        throw Error('Wait between 1 and 30 days.')
      let state = farm
      const night: string[] = []
      for (let d = 0; d < days; d++) {
        night.push(...nightNews(state))
        state = tomorrow(state)
      }
      let message = 'Day ' + state.day + ' · 06:00'
      const moved = state.depots.reduce((n, d) => n + d.hauled, 0)
      if (moved) message += ' · ' + moved + ' hauled home'
      if (state.spoiled > farm.spoiled)
        message += ' · ' + (state.spoiled - farm.spoiled) + ' crates spoiled'
      for (const news of night) message += ' · ' + news
      const error = state.missed > farm.missed
      if (error) message += ' · Missed ' + activeOffer(farm)?.name + '. Stock kept.'
      return { ...step, state, message, error, ...(night.length && { night }) }
    }
    case 'buy': {
      const item = value as Purchase
      const state = purchase(farm, fieldId, item)
      const { name, price } = quote(farm, field, item)
      return { ...step, state, message: name + ' −' + money(price) }
    }
    case 'buy_harvester': {
      const machine = harvesterFor[asCrop(value)]
      const { name, price, owned } = harvesterQuote(farm, machine)
      if (owned) throw Error('You already own the ' + name.toLowerCase() + '.')
      return {
        ...step,
        state: buyHarvester(farm, machine),
        message: name + ' purchased · −' + money(price),
      }
    }
    case 'cancel': {
      const state = cancel(farm)
      return {
        ...step,
        state,
        message: activeOffer(farm)!.name + ' cancelled · Stock kept',
      }
    }
    case 'accept': {
      const state = accept(farm, value)
      return {
        ...step,
        state,
        message: activeOffer(state)!.name + ' accepted · Due day ' + state.contract!.due,
      }
    }
    case 'route': {
      if (value !== '1' && value !== '0') throw Error('Use a boolean to change a route.')
      const auto = value === '1'
      return {
        ...step,
        state: setRoute(farm, siteIndex(fieldId), auto),
        message: siteName(fieldId) + (auto ? ' · automatic pickup on' : ' · manual pickup'),
      }
    }
    case 'shuttle': {
      if (siteIndex(fieldId) < 0)
        throw Error('Choose a tractor on an outlying farm to shuttle crops.')
      if (field.last !== -1) throw Error('Call tractor.park() before a shuttle trip.')
      checkTime(field, shuttleMinutes)
      const cargo = asCrop(crop)
      const count = Number(value)
      const next = shuttle(farm, siteIndex(fieldId), cargo, count)
      return {
        ...step,
        crop: cargo,
        message: `${siteName(fieldId)} → Home → garage · ${count} ${cropInfo[cargo].name.toLowerCase()} · ${shuttleMinutes} min`,
        state: updateField(next, { ...field, minutes: field.minutes + shuttleMinutes }),
      }
    }
    case 'collect':
    case 'haul': {
      const site = siteIndex(fieldId)
      const state =
        kind === 'collect' ? collect(farm, site) : haul(farm, site, asCrop(crop), Number(value))
      const moved = state.depots[site].hauled - farm.depots[site].hauled
      return { ...step, state, message: siteName(fieldId) + ' → Home · ' + moved + ' crates' }
    }
    case 'deliver': {
      const state = deliver(farm)
      return {
        ...step,
        state,
        message: activeOffer(farm)!.name + ' delivered · +' + money(state.balance - farm.balance),
      }
    }
    case 'rush': {
      const state = deliverRush(farm)
      return {
        ...step,
        state,
        message: 'Rush order delivered · +' + money(state.balance - farm.balance),
      }
    }
    case 'build': {
      const product = asProduct(value)
      const recipe = productInfo[product]
      return {
        ...step,
        state: build(farm, product),
        message: recipe.plant + ' built · −' + money(recipe.build),
      }
    }
    case 'ship': {
      const raw = asCrop(crop)
      const state = ship(farm, raw, Number(value))
      const name = productInfo[destination(raw)].plant
      return {
        ...step,
        state,
        message:
          name +
          ' · ' +
          Number(value) * batchSize +
          ' ' +
          cropInfo[raw].name.toLowerCase() +
          ' arriving tomorrow · −' +
          money(farm.balance - state.balance),
      }
    }
    case 'process': {
      const product = asProduct(crop)
      const recipe = productInfo[product]
      const state = processBatches(farm, product, Number(value))
      return {
        ...step,
        state,
        message:
          value +
          ' ' +
          recipe.name.toLowerCase() +
          ' ready day ' +
          (farm.day + recipe.days) +
          ' · −' +
          money(farm.balance - state.balance),
      }
    }
    case 'sell': {
      const name = asItem(crop)
      const state = sell(farm, name, Number(value))
      return {
        ...step,
        state,
        message:
          'Sold ' +
          value +
          ' ' +
          itemInfo[name].name +
          ' · +' +
          money(state.balance - farm.balance),
      }
    }
    case 'memory':
      return {
        ...step,
        value: '',
        state: { ...farm, memory: updateMemory(farm.memory, value) },
        message: 'Farm memory updated',
      }
    case 'print':
    case 'notice':
      return { ...step, state: farm, message: value.slice(0, 300) }
    default:
      throw Error('Unknown command.')
  }
}

export function outstanding(farm: Farm, item: Item) {
  return Math.max(0, (activeOffer(farm)?.needs[item] ?? 0) - inventory(farm, item))
}
// A forecast is for planning only. Payment always requires harvested stock.
export function forecast(farm: Farm, crop: Crop) {
  const due = farm.contract?.due ?? farm.day
  const needed = activeOffer(farm)?.needs[crop] ?? 0
  const packed = Math.min(needed, farm.stock[crop])
  let ripe = 0,
    growing = 0,
    dry = 0,
    late = 0
  for (const field of farm.fields) {
    for (const row of field.rows) {
      if (row.crop !== crop) continue
      const yieldPerRow = rowYield(row, field)
      if (row.state === 'ripe') ripe += yieldPerRow
      else if (row.readyDay > due) late += yieldPerRow
      else {
        growing += yieldPerRow
        if (rowNeedsWater(row, farm)) dry++
      }
    }
  }
  const atDepots = farm.depots.reduce((n, d) => n + d.stock[crop], 0)
  const shortage = Math.max(0, needed - packed - ripe - growing - atDepots)
  return { needed, packed, ripe, growing, dry, late, shortage, sowBy: due - cropInfo[crop].days }
}
// A contract can require both a raw crop and a product made from it. Count
// each available input only once, including alternatives such as canola.
export function sowingNeed(farm: Farm, crop: Crop) {
  const offer = activeOffer(farm)
  if (!offer) return 0
  const raw = forecast(farm, crop).shortage
  const product = products.find((p) => offer.needs[p] && productInfo[p].crops.includes(crop))
  const plant = product && farm.plants[product]
  if (!plant || !product) return raw
  const batches = outstanding(farm, product) - plant.incoming - plant.inputs - processing(plant)
  if (batches <= 0) return raw
  // Each shipment uses crates of a single crop. Odd lots of canola and
  // sunflower cannot be combined, but either may need only one more crate.
  let remaining = batches
  let partial = 0
  for (const c of productInfo[product].crops) {
    const { needed, ripe, growing } = forecast(farm, c)
    const stock = farm.stock[c] + farm.depots.reduce((n, d) => n + d.stock[c], 0)
    const spare = Math.max(0, stock + ripe + growing - needed)
    remaining -= Math.floor(spare / batchSize)
    if (crop === c) partial = spare % batchSize
  }
  return raw + Math.max(0, remaining * batchSize - partial)
}
export function orderProgress(farm: Farm) {
  const offer = activeOffer(farm)
  const total = items.reduce((n, c) => n + (offer?.needs[c] ?? 0), 0)
  const count = total - items.reduce((n, c) => n + outstanding(farm, c), 0)
  return { offer, total, count, ready: canDeliver(farm) }
}
