import {
  calendar,
  cropInfo,
  inSeason,
  nextSeasonDay,
  soils,
  type Crop,
  type Soil,
} from './crops.ts'
import { FROST_DELAY, FROST_MOISTURE } from './events.ts'
import { harvesterBlock } from './harvesters.ts'
import type { Farm, Field } from './farm.ts'
import { buyerGoal, saleValue } from './market.ts'
import { hasRule, type SeasonState } from './seasons.ts'
import { seededSoil, type Seed } from './seeds.ts'

export const stages = ['soil', 'tilled', 'growing', 'ripe'] as const
export type Stage = (typeof stages)[number]
export type Row = {
  state: Stage
  crop: Crop | null
  readyDay: number
  moisture: number
  soil: Soil
  fertility: number
  previous: Crop | null
  weeds: boolean
  progress?: { sections: number[]; seed?: Crop; care?: Care }
}
export const headerNames = { lifter: 'Root lifter', picker: 'Cotton picker', cutter: 'Cane cutter' }
export const fertilizerCost = 20
export const careTools = { fertilize: 'sprayer', weed: 'sprayer', clear: 'cultivator' } as const
export type Care = keyof typeof careTools

export function bareRow(field: number, index: number, seed?: Seed): Row {
  return {
    state: 'soil',
    crop: null,
    readyDay: 0,
    moisture: 0,
    soil: seed ? seededSoil(seed, field, index) : soils[(field + index) % soils.length],
    fertility: 60,
    previous: null,
    weeds: false,
  }
}

// Spoilage or clearing a perennial can leave nothing to sell.
export const seedFloor = (crop: Crop) =>
  cropInfo[crop].shelfLife || cropInfo[crop].regrow ? cropInfo.wheat.seed : 0

export function affordableRows(farm: Farm, crop: Crop) {
  return Math.max(0, Math.floor((farm.balance - seedFloor(crop)) / cropInfo[crop].seed))
}

export const seedReserve = (farm: Farm, added = 0) =>
  farm.fields.reduce((sum, f) => sum + f.rows.length, added) * cropInfo.wheat.seed

export function plantingBlock(farm: Farm, field: Field, crop: Crop) {
  const { name, unlock, header } = cropInfo[crop]
  if (farm.served.length < unlock)
    return buyerGoal(unlock) + ' to unlock ' + name.toLowerCase() + '.'
  const machine = harvesterBlock(farm.ownedHarvesters, crop)
  if (machine) return machine
  if (header && !field[header])
    return (
      'Buy the ' + headerNames[header].toLowerCase() + ' for ' + field.name + ' before planting.'
    )
  if (!field.greenhouse && !inSeason(crop, farm.day))
    return 'Plant on day ' + nextSeasonDay(crop, farm.day) + ' or use a greenhouse.'
  return ''
}

export function sown(row: Row, crop: Crop, day: number, irrigation: boolean): Row {
  const info = cropInfo[crop]
  return {
    ...row,
    state: 'growing',
    crop,
    readyDay: day + info.days,
    moisture: irrigation ? 100 : 60,
    weeds: !!info.soil && (row.previous === crop || row.soil !== info.soil),
  }
}

export function waterUse(crop: Crop, farm?: SeasonState) {
  const base = cropInfo[crop].water ?? 25
  return hasRule(farm, 'dry') ? Math.ceil(base * 1.5) : base
}

export function rainMoisture(farm?: SeasonState) {
  return hasRule(farm, 'dry') ? 25 : 50
}

export const rowNeedsWater = (row: Row, farm?: SeasonState) =>
  row.state === 'growing' && row.crop !== null && row.moisture < waterUse(row.crop, farm)

export const needsWater = (row: Row) => rowNeedsWater(row)

export function rainCovers(row: Row, farm: SeasonState & { day: number; seed?: Seed }) {
  if (!calendar(farm.day, farm.seed).rain || !row.crop) return false
  return Math.min(100, row.moisture + rainMoisture(farm)) >= waterUse(row.crop, farm)
}

// Wet soil holds the day's warmth. Only growing rows can freeze.
export const frostSafe = (row: Row, field: Field) =>
  row.state !== 'growing' || field.greenhouse || field.irrigation || row.moisture >= FROST_MOISTURE

// The same yield is used by reports, capacity checks, wide passes and the actual harvest.
export function rowYield(row: Row, field: Field) {
  if (!row.crop) return 0
  const info = cropInfo[row.crop]
  const soilBonus = Number(info.soil === row.soil)
  const fertilityBonus = row.fertility >= 85 ? 1 : row.fertility < 35 ? -1 : 0
  return (
    Math.max(1, info.crates + soilBonus + fertilityBonus - Number(row.weeds)) *
    (field.greenhouse ? 2 : 1)
  )
}

export function cleared(row: Row): Row {
  const { progress, ...base } = row
  return { ...base, state: 'soil', crop: null, readyDay: 0, moisture: 0, weeds: false }
}

export function picked(row: Row, day: number, irrigation: boolean): Row {
  const crop = row.crop!
  const info = cropInfo[crop]
  const change = info.group === 'Legumes' ? 30 : row.previous === crop ? -20 : -10
  const soil = {
    ...cleared(row),
    previous: crop,
    fertility: Math.min(100, Math.max(0, row.fertility + change)),
  }
  if (!info.regrow) return soil
  return { ...sown(soil, crop, day, irrigation), readyDay: day + info.regrow }
}

export function pickBy(row: Row) {
  const life = row.crop && cropInfo[row.crop].shelfLife
  return life ? row.readyDay + life - 1 : 0
}

export function grow(
  row: Row,
  field: Field,
  day: number,
  seed: Seed,
  frost = false,
  farm?: SeasonState,
  rain?: boolean,
): Row {
  if (row.state !== 'growing' || !row.crop) return row
  if (frost && !frostSafe(row, field)) return { ...row, readyDay: row.readyDay + FROST_DELAY }
  const moisture = field.irrigation
    ? 100
    : Math.min(100, row.moisture + ((rain ?? calendar(day, seed).rain) ? rainMoisture(farm) : 0))
  const cost = waterUse(row.crop, farm)
  if (moisture < cost) return { ...row, moisture, readyDay: row.readyDay + 1 }
  // Partial watering or care belongs to the old growth stage only.
  const base = row.progress && day + 1 >= row.readyDay ? { ...row, progress: undefined } : row
  return {
    ...base,
    moisture: field.irrigation ? 100 : moisture - cost,
    state: day + 1 >= row.readyDay ? 'ripe' : 'growing',
  }
}

export function careBlock(row: Row, care: Care) {
  if (care === 'clear')
    return row.crop && cropInfo[row.crop]?.regrow ? '' : 'Only perennial fruit can be cleared.'
  if (care === 'weed') return row.weeds ? '' : 'This row has no weeds.'
  if (row.fertility >= 85) return 'This row is already fertile.'
  return row.state === 'ripe' ? 'Fertilize before the crop ripens.' : ''
}

// The first three buyers are the tutorial unless high upkeep is active. Protect a full
// wheat planting thereafter, waiving any unpaid maintenance instead of accruing debt.
export function rowUpkeep(farm: Farm, field: Field) {
  const high = hasRule(farm, 'upkeep')
  if (!high && farm.served.length < 3) return 0
  const base = 16 + (field.greenhouse ? 35 : 0) + (field.irrigation ? 8 : 0)
  return high ? base * 2 : base
}

export function upkeep(farm: Farm) {
  const due = farm.fields.reduce((sum, f) => sum + f.rows.length * rowUpkeep(farm, f), 0)
  return Math.min(due, Math.max(0, farm.balance - seedReserve(farm)))
}

// Compare open rows on the same basis as the crop planner. Prices, rain and
// later care can change before harvest, so the estimate uses today's market.
export function cropPlan(farm: Farm, field: Field, crop: Crop) {
  const free = field.rows.filter((row) => !row.crop && !row.progress?.seed && !row.progress?.care)
  const output = free.reduce(
    (n, row) => n + rowYield(sown(row, crop, farm.day, field.irrigation), field),
    0,
  )
  const info = cropInfo[crop]
  const cost = free.length * info.seed
  const maintenance = rowUpkeep(farm, field) * free.length * info.days
  const net = saleValue(farm, crop, output) - cost - maintenance
  return { free, output, cost, maintenance, net, margin: Math.floor(net / info.days) }
}
