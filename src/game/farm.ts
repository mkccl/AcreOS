import {
  activeOffer,
  buyerGoal,
  canDeliver,
  capacity,
  cropInfo,
  crops,
  deliver,
  initialMarket,
  nextMarketDay,
  sell,
  stored,
  storeCrop,
  type Crop,
  type Market,
} from './market.ts'

export const stages = ['soil', 'tilled', 'growing', 'ripe'] as const
export type Stage = (typeof stages)[number]
export const tools = ['cultivator', 'seeder', 'harvester', 'sprayer'] as const
export type Tool = (typeof tools)[number]
export const names = {
  cultivator: 'Cultivator',
  seeder: 'Seeder',
  harvester: 'Harvester',
  sprayer: 'Sprayer',
}
export type Row = {
  state: Stage
  crop: Crop | null
  readyDay: number
  moisture: number
}
export type Field = {
  id: number
  name: string
  rows: Row[]
  stubble: number[]
  tool: Tool
  turbo: boolean
  sensor: boolean
  wide: boolean
  irrigation: boolean
  greenhouse: boolean
  last: number
  lastPair: boolean
  distance: number
  minutes: number
}
export interface Farm extends Market {
  fields: Field[]
  harvests: number
}
export type Program = { name: string; code: string; fields: number[] }
export type Step = {
  kind: 'work' | 'attach' | 'wait' | 'buy' | 'print' | 'deliver' | 'sell' | 'notice'
  field: number
  value: string
  line: number
  state: Farm
  message: string
  worked?: number[]
  program?: string
  error?: boolean
}

export const MAX_PROGRAMS = 24
export const MAX_NAME = 40
export const MAX_CODE = 12000
export const SHIFT_MINUTES = 12 * 60
export const ATTACH_MINUTES = 12
export const fieldNames = ['North Field', 'East Field', 'South Field']
export const passMinutes = (field: Field) => (field.turbo ? 24 : 36)
export function shiftTime(field: Field, step?: Step, progress = 0) {
  if (!step || step.kind === 'wait') return field.minutes
  const end = step.state.fields[field.id].minutes
  return field.minutes + (end - field.minutes) * progress
}
export const clockTime = (minutes: number) =>
  [6 + Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':')
export const money = (dollars: number) => '$' + dollars.toLocaleString('en-US')
export const tractorName = (field: Field) => 'A84–0' + (field.id + 1)

function bareRow(): Row {
  return { state: 'soil', crop: null, readyDay: 0, moisture: 0 }
}
function newField(id: number): Field {
  return {
    id,
    name: fieldNames[id],
    rows: Array.from({ length: 6 }, bareRow),
    stubble: [],
    tool: 'cultivator',
    turbo: false,
    sensor: false,
    wide: false,
    irrigation: false,
    greenhouse: false,
    last: -1,
    lastPair: false,
    distance: 0,
    minutes: 0,
  }
}
export function initial(): Farm {
  return { ...initialMarket(), fields: [newField(0)], harvests: 0 }
}

export const gear = {
  expand: { name: 'Two more rows', price: 600, detail: 'Add two 40 m rows, up to 12 per field.' },
  turbo: { name: 'Engine upgrade', price: 900, detail: 'Cut each pass from 36 to 24 minutes.' },
  wide: {
    name: 'Wide implements',
    price: 1100,
    detail: 'Work two adjacent rows in one pass with tractor.work_pair(row).',
  },
  sensor: {
    name: 'Moisture sensor',
    price: 350,
    detail: 'Read row.moisture in Python and see exact moisture in the field report.',
  },
  irrigation: {
    name: 'Drip irrigation',
    price: 1200,
    detail: 'Keep every growing row watered automatically.',
  },
  greenhouse: {
    name: 'Greenhouse',
    price: 3600,
    detail: 'Harvest two crates per row instead of one.',
  },
  silo: { name: 'Grain silo', price: 1400, detail: 'Store up to 150 crates across the farm.' },
  field: {
    name: 'Field & tractor',
    price: 2400,
    detail: 'Six new rows and a dedicated A84 with its own shift and daily script.',
  },
}
export type Purchase = keyof typeof gear

export function quote(farm: Farm, field: Field, item: Purchase) {
  const count = farm.fields.length
  const price = item === 'field' && count === 2 ? 4500 : gear[item].price
  const name =
    item === 'field' && count < fieldNames.length ? fieldNames[count] + ' & A84' : gear[item].name
  const added = item === 'field' ? 6 : item === 'expand' ? 2 : 0
  const reserve = farm.fields.reduce((sum, f) => sum + f.rows.length, added) * cropInfo.wheat.seed
  let reason = ''
  if (item === 'field' && count === fieldNames.length) reason = 'All fields owned'
  if (item === 'expand' && field.rows.length >= 12) reason = 'Maximum field size reached'
  if (item !== 'expand' && item !== 'field' && (item === 'silo' ? farm.silo : field[item]))
    reason = 'Already installed'
  const owned = Boolean(reason)
  if (!owned && item === 'field' && farm.served.length < count * 2)
    reason = buyerGoal(count * 2) + ' to unlock'
  if (!reason && farm.balance < price + reserve)
    reason =
      'Keep ' +
      money(reserve) +
      ' for seed. Need ' +
      money(price + reserve - farm.balance) +
      ' more.'
  let detail = gear[item].detail
  if (item === 'expand' && !owned && !field.wide) {
    const cycle = (turbo: boolean) =>
      ((field.rows.length + added) * passMinutes({ ...field, turbo }) + ATTACH_MINUTES) * 3
    if (cycle(field.turbo) > SHIFT_MINUTES)
      detail +=
        ' For a daily wheat harvest, ' +
        (cycle(true) <= SHIFT_MINUTES
          ? 'upgrade the engine or use wide implements.'
          : 'use wide implements.')
  }
  return { name, price, reason, owned, detail }
}

function updateField(farm: Farm, field: Field): Farm {
  return { ...farm, fields: farm.fields.map((f) => (f.id === field.id ? field : f)) }
}
export function purchase(farm: Farm, fieldId: number, item: Purchase): Farm {
  const field = farm.fields[fieldId]
  if (!field || !Object.hasOwn(gear, item)) throw Error('Choose an item from the shop.')
  const { price, reason } = quote(farm, field, item)
  if (reason) throw Error(reason)
  const next = { ...farm, balance: farm.balance - price }
  if (item === 'silo') return { ...next, silo: true }
  if (item === 'field') return { ...next, fields: [...farm.fields, newField(farm.fields.length)] }
  const upgraded = { ...field }
  if (item === 'expand') upgraded.rows = [...field.rows, bareRow(), bareRow()]
  else upgraded[item] = true
  if (item === 'irrigation')
    upgraded.rows = field.rows.map((r) => (r.state === 'growing' ? { ...r, moisture: 100 } : r))
  return updateField(next, upgraded)
}

export function asCrop(name: string): Crop {
  const crop = name as Crop
  if (!crops.includes(crop)) throw Error('Choose "wheat", "carrot" or "corn".')
  return crop
}
export const needsWater = (r: Row) => r.state === 'growing' && r.moisture < 25

// A day is shared, but every tractor spends its own shift. A dry day delays maturity.
export function tomorrow(farm: Farm): Farm {
  const next = nextMarketDay(farm)
  return {
    ...next,
    fields: farm.fields.map((f) => ({
      ...f,
      minutes: 0,
      rows: f.rows.map((r): Row => {
        if (r.state !== 'growing') return r
        if (!f.irrigation && needsWater(r)) return { ...r, readyDay: r.readyDay + 1 }
        return {
          ...r,
          moisture: f.irrigation ? 100 : r.moisture - 25,
          state: next.day >= r.readyDay ? 'ripe' : 'growing',
        }
      }),
    })),
  }
}
const required: Record<Tool, Stage> = {
  cultivator: 'soil',
  seeder: 'tilled',
  harvester: 'ripe',
  sprayer: 'growing',
}
const hints: Record<Stage, string> = {
  soil: 'Cultivate it before planting.',
  tilled: 'Use the seeder to plant it.',
  growing: 'Check the water and advance a day.',
  ripe: 'Use the harvester to store the crop.',
}
function checkTime(field: Field, minutes: number) {
  if (field.minutes + minutes > SHIFT_MINUTES)
    throw Error('Shift ends at 18:00. Use farm.wait(1) or run a shorter route.')
}

// A row can be ineligible during a normal scan. A direct pass still raises the full hint.
export class IneligibleRow extends Error {}

// Preview and execution use the same checks, including both rows of a wide pass.
export function workRows(farm: Farm, field: Field, index: number, crop: Crop, pair: boolean) {
  if (!Number.isInteger(index) || !field.rows[index]) throw Error('Choose a row in field.rows.')
  if (pair && !field.wide) throw Error('Buy wide implements to use tractor.work_pair(row).')
  if (pair && !field.rows[index + 1])
    throw new IneligibleRow('Choose two adjacent rows for a wide pass.')
  const worked = pair ? [index, index + 1] : [index]
  for (const i of worked) {
    const row = field.rows[i]
    if (row.state !== required[field.tool])
      throw new IneligibleRow('Row ' + (i + 1) + ' is ' + row.state + '. ' + hints[row.state])
  }
  checkTime(field, passMinutes(field))
  if (field.tool === 'seeder') {
    const info = cropInfo[crop]
    if (farm.served.length < info.unlock)
      throw Error(buyerGoal(info.unlock) + ' to unlock ' + info.name.toLowerCase() + '.')
    if (farm.balance < worked.length * info.seed)
      throw Error('Not enough cash for seed. Deliver an order or sell stored crops.')
  }
  if (
    field.tool === 'harvester' &&
    stored(farm) + worked.length * (field.greenhouse ? 2 : 1) > capacity(farm)
  )
    throw Error('Storage full. Deliver an order, sell crates or buy a silo.')
  return worked
}
function work(farm: Farm, field: Field, worked: number[], crop: Crop) {
  const rows = [...field.rows]
  // Harvested grain still reports soil to Python until the next cultivation.
  const stubble = field.stubble.filter((i) => !worked.includes(i))
  const label =
    worked.length === 2
      ? 'Rows ' + (worked[0] + 1) + '–' + (worked[1] + 1)
      : 'Row ' + (worked[0] + 1)
  let message = label
  let result = farm
  for (const index of worked) {
    const r = rows[index]
    switch (field.tool) {
      case 'cultivator':
        rows[index] = { ...r, state: 'tilled' }
        message = label + ' cultivated'
        break
      case 'seeder': {
        const info = cropInfo[crop]
        result = { ...result, balance: result.balance - info.seed }
        rows[index] = {
          state: 'growing',
          crop,
          readyDay: farm.day + info.days,
          moisture: field.irrigation ? 100 : 60,
        }
        message = label + ' planted · ' + info.name + ' −' + money(info.seed * worked.length)
        break
      }
      case 'harvester': {
        const count = field.greenhouse ? 2 : 1
        result = storeCrop(result, r.crop!, count)
        result.harvests++
        if (r.crop !== 'carrot') stubble.push(index)
        rows[index] = bareRow()
        message += ' · +' + count + ' ' + cropInfo[r.crop!].name
        break
      }
      case 'sprayer':
        rows[index] = { ...r, moisture: 100 }
        message = label + ' watered'
        break
    }
  }
  const state = updateField(result, {
    ...field,
    rows,
    stubble,
    last: worked[0],
    lastPair: worked.length === 2,
    distance: field.distance + 40,
    minutes: field.minutes + passMinutes(field),
  })
  return { state, message }
}
export function plan(
  farm: Farm,
  kind: Step['kind'],
  value: string,
  line: number,
  fieldId = 0,
  crop = 'wheat',
  pair = false,
): Step {
  const field = farm.fields[fieldId]
  if (!field) throw Error('Choose an owned field.')
  const step = { kind, field: fieldId, value, line }
  switch (kind) {
    case 'attach': {
      const tool = value as Tool
      if (!tools.includes(tool)) throw Error('Choose cultivator, seeder, harvester or sprayer.')
      const cost = tool === field.tool ? 0 : ATTACH_MINUTES
      checkTime(field, cost)
      return {
        ...step,
        message: names[tool] + ' attached',
        state: updateField(farm, { ...field, tool, minutes: field.minutes + cost }),
      }
    }
    case 'work': {
      const seed = asCrop(crop)
      const worked = workRows(farm, field, Number(value), seed, pair)
      return { ...step, worked, ...work(farm, field, worked, seed) }
    }
    case 'wait': {
      const days = Number(value)
      if (!Number.isInteger(days) || days < 1 || days > 30)
        throw Error('Wait between 1 and 30 days.')
      let state = farm
      for (let d = 0; d < days; d++) state = tomorrow(state)
      let message = 'Day ' + state.day + ' · 06:00'
      const error = state.missed > farm.missed
      if (error) message += ' · Missed ' + activeOffer(farm)?.name + '. Stock kept.'
      return { ...step, state, message, error }
    }
    case 'buy': {
      const item = value as Purchase
      const state = purchase(farm, fieldId, item)
      const { name, price } = quote(farm, field, item)
      return { ...step, state, message: name + ' −' + money(price) }
    }
    case 'deliver': {
      const state = deliver(farm)
      return {
        ...step,
        state,
        message: activeOffer(farm)!.name + ' delivered · +' + money(state.balance - farm.balance),
      }
    }
    case 'sell': {
      const name = asCrop(crop)
      const state = sell(farm, name, Number(value))
      return {
        ...step,
        state,
        message:
          'Sold ' +
          value +
          ' ' +
          cropInfo[name].name +
          ' · +' +
          money(state.balance - farm.balance),
      }
    }
    case 'print':
    case 'notice':
      return { ...step, state: farm, message: value.slice(0, 300) }
    default:
      throw Error('Unknown command.')
  }
}

export function outstanding(farm: Farm, crop: Crop) {
  return Math.max(0, (activeOffer(farm)?.needs[crop] ?? 0) - farm.stock[crop])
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
    const yieldPerRow = field.greenhouse ? 2 : 1
    for (const row of field.rows) {
      if (row.crop !== crop) continue
      if (row.state === 'ripe') ripe += yieldPerRow
      else if (row.readyDay > due) late += yieldPerRow
      else {
        growing += yieldPerRow
        if (needsWater(row)) dry++
      }
    }
  }
  const shortage = Math.max(0, needed - packed - ripe - growing)
  return { needed, packed, ripe, growing, dry, late, shortage, sowBy: due - cropInfo[crop].days }
}
export function orderProgress(farm: Farm) {
  const offer = activeOffer(farm)
  const total = crops.reduce((n, c) => n + (offer?.needs[c] ?? 0), 0)
  const count = total - crops.reduce((n, c) => n + outstanding(farm, c), 0)
  return { offer, total, count, ready: canDeliver(farm) }
}
