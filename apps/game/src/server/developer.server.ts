import { postCash } from '../game/cashFlow.ts'
import { crops, seasonDays, seasons, yearDays } from '../game/crops.ts'
import { beginEvents } from '../game/events.ts'
import {
  initial,
  MAX_PROGRAMS,
  newField,
  resetFarm,
  TANK_LITRES,
  tomorrow,
  tractorModels,
  type Farm,
} from '../game/farm.ts'
import { bareRow, sown } from '../game/growing.ts'
import { newPlant, processing, products } from '../game/industry.ts'
import { estates, fieldNames, newDepot, room, storeCrop } from '../game/logistics.ts'
import { offers } from '../game/market.ts'
import {
  developerFunds,
  developerUpgrades,
  maxSaveBytes,
  presets,
  type DeveloperAction,
  type Preset,
} from '../lib/account.ts'
import { parseFarm, type Progress } from '../lib/saves.ts'

// All edits operate on a private copy parsed from the current cloud revision.
function supply(farm: Farm, count: number) {
  for (const offer of offers) {
    if (farm.served.length >= count) break
    if (!farm.served.includes(offer.id)) {
      farm.served.push(offer.id)
      farm.deliveries++
    }
  }
  farm.events = beginEvents(farm).events
}

function addFields(farm: Farm, count: number) {
  while (farm.fields.length < count) farm.fields.push(newField(farm.fields.length, farm.seed))
}

function expand(farm: Farm) {
  for (const field of farm.fields) {
    while (field.rows.length < 12) field.rows.push(bareRow(field.id, field.rows.length, farm.seed))
  }
}

function unlock(farm: Farm, equipment: boolean) {
  // Make every order available without awarding the completion trophy.
  supply(farm, Math.max(...offers.map((offer) => offer.unlock)))
  farm.availableFrom = {}
  farm.silo = farm.warehouse = true
  addFields(farm, fieldNames.length)
  while (farm.depots.length < estates.length) farm.depots.push(newDepot())
  for (const product of products) farm.plants[product] ??= newPlant(product)
  if (!equipment) return
  farm.workspace = true
  farm.ownedTractors = [...tractorModels]
  expand(farm)
  for (const field of farm.fields) {
    Object.assign(field, {
      turbo: true,
      sensor: true,
      wide: true,
      drill: true,
      greenhouse: true,
      irrigation: true,
      lifter: true,
      picker: true,
      cutter: true,
    })
    for (const row of field.rows) if (row.state === 'growing') row.moisture = 100
  }
}

function start(progress: Progress, preset?: Preset) {
  const prior = progress.farm
  const farm = preset ? initial(prior.seed, prior.events?.perSeason) : resetFarm(prior)
  progress.farm = farm
  progress.fieldId = 0
  delete progress.developerLimits
  // Preserve every editor draft and helper. Old assignments might target absent fields.
  for (const program of progress.programs ?? []) program.fields = []
  if (progress.activeFile || progress.programs?.some((p) => p.draft !== undefined))
    farm.workspace = true
  if (!preset || preset === 'fresh') return
  farm.contract = null
  if (preset === 'early' || preset === 'mid') {
    const mid = preset === 'mid'
    farm.balance = mid ? 25_000 : 5_000
    supply(farm, mid ? 5 : 2)
    addFields(farm, mid ? 3 : 2)
    farm.workspace = true
    for (const field of farm.fields) {
      field.turbo = field.sensor = true
      if (mid) field.drill = field.wide = true
    }
    if (mid) {
      farm.silo = true
      for (const product of products) farm.plants[product] = newPlant(product)
      farm.plants.flour!.queue[0] = 4
    }
    return
  }

  farm.balance = 100_000
  unlock(farm, true)
  if (preset !== 'stress') return
  for (const field of farm.fields) {
    field.rows = field.rows.map((row) => sown(row, 'wheat', farm.day, true))
  }
  const programs = (progress.programs ??= [])
  const code = [
    'if not tractor.in_garage:',
    '    tractor.park()',
    'tractor.attach(Attachment.Harvester)',
    'tractor.drive_to_field()',
    'for row in field.rows:',
    '    if row.state == RowState.Ripe and farm.local_left >= row.crates:',
    '        tractor.move(row)',
    '        for direction in tractor.route:',
    '            tractor.move(direction)',
    '            tractor.work(row)',
  ].join('\n')
  const existing = programs.find((p) => p.code === code && p.language === 'python' && !p.helper)
  const fields = farm.fields.map((field) => field.id)
  if (existing) existing.fields = fields
  else {
    if (programs.length >= MAX_PROGRAMS) throw Error('No room for the stress routine')
    let name = 'Fleet stress test'
    for (let i = 2; programs.some((p) => p.name === name); i++) name = 'Fleet stress test ' + i
    programs.push({ name, fields, code, language: 'python' })
  }
}

function advance(progress: Progress, days: number, weather?: 'rain' | 'frost' | 'gale') {
  for (let i = 0; i < days; i++) progress.farm = tomorrow(progress.farm, weather)
  if (progress.developerLimits?.shift) for (const field of progress.farm.fields) field.minutes = 0
}

function edit(progress: Progress, action: DeveloperAction) {
  const { farm, fieldId = 0 } = progress
  const field = farm.fields[fieldId]
  if (typeof action === 'object' && action && Object.keys(action).length === 1) {
    if ('preset' in action && presets.includes(action.preset)) return start(progress, action.preset)
    if (
      'balance' in action &&
      Number.isSafeInteger(action.balance) &&
      action.balance >= 0 &&
      action.balance <= 999_999_999
    ) {
      progress.farm = postCash(farm, 'devFunds', action.balance - farm.balance)
      return
    }
    if ('crop' in action && crops.includes(action.crop)) {
      const free = room(farm, 0)
      if (free) progress.farm = storeCrop(farm, action.crop, free)
      return
    }
    if ('days' in action && [1, 7, 30].includes(action.days)) return advance(progress, action.days)
    if ('season' in action && seasons.includes(action.season)) {
      const offset = seasons.indexOf(action.season) * seasonDays
      return advance(
        progress,
        (offset + yearDays - ((farm.day - 1) % yearDays)) % yearDays || yearDays,
      )
    }
    if ('weather' in action && ['rain', 'frost', 'gale'].includes(action.weather))
      return advance(progress, 1, action.weather)
    throw Error('Invalid developer action')
  }
  switch (action) {
    case 'funds':
      progress.farm = postCash(farm, 'devFunds', developerFunds)
      return
    case 'refresh':
      field.minutes = 0
      field.fuel = TANK_LITRES
      return
    case 'fuel':
    case 'shift': {
      const limits = (progress.developerLimits ??= { fuel: false, shift: false })
      limits[action] = !limits[action]
      for (const tractor of farm.fields) {
        if (limits.fuel) tractor.fuel = TANK_LITRES
        if (limits.shift) tractor.minutes = 0
      }
      return
    }
    case 'reset':
      return start(progress)
    case 'buyers':
      return unlock(farm, false)
    case 'unlock':
      return unlock(farm, true)
    case 'expand':
      return expand(farm)
    case 'finish':
      for (const plant of Object.values(farm.plants)) {
        plant.stock += processing(plant)
        plant.queue.fill(0)
      }
      return
    case 'grow':
      for (const plot of farm.fields)
        for (const row of plot.rows)
          if (row.state === 'growing') {
            row.state = 'ripe'
            row.readyDay = farm.day
            delete row.progress
          }
      return
    case 'clear':
      for (const plot of farm.fields) {
        plot.stubble = []
        plot.rows = plot.rows.map((_, index) => bareRow(plot.id, index, farm.seed))
        delete plot.pendingSection
      }
      return
    default: {
      const upgrade = developerUpgrades.find((key) => key === action)
      if (!upgrade) throw Error('Unknown developer action')
      field[upgrade] = !field[upgrade]
    }
  }
}

export function developerEdit(raw: string, action: DeveloperAction) {
  const save = parseFarm(raw)
  if (!save.progress) throw Error('Open the farm first')
  edit(save.progress, action)
  const data = JSON.stringify(save)
  if (Buffer.byteLength(data) > maxSaveBytes) throw Error('Save too large')
  parseFarm(data)
  return data
}
