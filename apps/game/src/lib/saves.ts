import { harvesterFor, isHarvester, type Harvester } from '../game/harvesters.ts'
import { isScriptId } from '../game/scriptReferences.ts'
import { machines, validMachineLog, validMachines, validTractorState } from '../game/machines.ts'
import { validParking, withParking } from '../game/yard.ts'
import { checkMemory } from '../game/memory.ts'
import { isLanguage } from '../game/language.ts'
import { validCashFlow, cashStatement } from '../game/cashFlow.ts'
import type { Draft, EditorDrafts } from '../game/drafts.ts'
import {
  fieldNames,
  initial,
  MAX_CODE,
  MAX_NAME,
  MAX_PROGRAMS,
  SECTIONS,
  stages,
  TANK_LITRES,
  tractorModels,
  type Farm as FieldFarm,
  type Field,
  type Program,
  type RunLimits,
  type Stage,
} from '../game/farm.ts'
import { dailyLimit, isProduct, productInfo, products, space, truckLeft } from '../game/industry.ts'
import { bareRow, careBlock, careTools, pickBy } from '../game/growing.ts'
import { depotCapacity, estates, haulCapacity, homeFields, type Store } from '../game/logistics.ts'
import { items, type Item } from '../game/industry.ts'
import { cropInfo, emptyStock, soils, yearDays, type Crop } from '../game/crops.ts'
import { DEFAULT_EVENTS, MAX_EVENTS, validEvents, validFrequency } from '../game/events.ts'
import { parseSeed } from '../game/seeds.ts'
import { carryAchievements, validAchievements, type Achievements } from '../game/achievements.ts'
import {
  normalizeRules,
  recordedSeasons,
  seasonNumber,
  validSeasonState,
  type SeasonRule,
} from '../game/seasons.ts'
import { capacity, crops, offers, stored } from '../game/market.ts'

export type Progress = EditorDrafts & {
  farm: FieldFarm
  developerLimits?: RunLimits
  speed: number
  follow: boolean
  fieldId?: number
  programs?: Program[]
  activeFile?: string
  machineId?: string
  achievements?: Achievements
  machineFiles?: Record<string, string>
}

type LegacyFarm = Pick<FieldFarm, 'day' | 'balance' | 'harvests'> &
  Pick<Field, 'last' | 'distance' | 'tool' | 'turbo'> & { rows: Stage[]; stubble?: number[] }

// Keep migration deterministic. Both the menu and the stale-tab check read the
// same snapshot, and the original stays on disk until the next successful save.
function migrate(old: LegacyFarm): FieldFarm {
  const { rows, day, balance, harvests, last, distance, tool, turbo, stubble = [], ...extra } = old
  if (!Array.isArray(rows) || Object.keys(extra).length || tool === 'sprayer') {
    throw new Error('Invalid save')
  }
  const farm = initial()
  const field = farm.fields[0]
  return {
    ...farm,
    day,
    balance,
    harvests,
    contract: { id: 'bakery', due: day + 2 },
    fields: [
      {
        ...field,
        last,
        distance,
        tool,
        turbo,
        stubble,
        rows: rows.map((state, index) => ({
          ...bareRow(0, index),
          state,
          crop: state === 'growing' || state === 'ripe' ? 'wheat' : null,
          readyDay: state === 'growing' ? day + 1 : state === 'ripe' ? day : 0,
          moisture: state === 'growing' ? 60 : 0,
        })),
      },
    ],
  }
}

const validSeed = (seed: unknown) =>
  seed === undefined || (typeof seed === 'string' && !!seed && parseSeed(seed) === seed)

function isCount(n: number) {
  return Number.isSafeInteger(n) && n >= 0
}

function validField(f: Field, id: number, day: number, buyers: number, machines: Harvester[]) {
  return (
    f?.id === id &&
    f.activeHarvester === undefined &&
    typeof f.name === 'string' &&
    !!f.name.trim() &&
    Array.isArray(f.rows) &&
    [6, 8, 10, 12].includes(f.rows.length) &&
    Array.isArray(f.stubble) &&
    f.stubble.every((i) => Number.isInteger(i) && f.rows[i]?.state === 'soil') &&
    f.rows.every((row) => {
      if (
        !stages.includes(row?.state) ||
        !soils.includes(row.soil) ||
        !isCount(row.fertility) ||
        row.fertility > 100 ||
        !(row.previous === null || crops.includes(row.previous)) ||
        typeof row.weeds !== 'boolean' ||
        !isCount(row.readyDay) ||
        !isCount(row.moisture) ||
        row.moisture > 100
      )
        return false
      if (row.progress !== undefined) {
        const { sections, seed, care } = row.progress ?? {}
        if (
          !Array.isArray(sections) ||
          !sections.length ||
          sections.length >= SECTIONS ||
          new Set(sections).size !== sections.length ||
          !sections.every((n) => isCount(n) && n < SECTIONS) ||
          (care !== undefined && (!Object.hasOwn(careTools, care) || !!careBlock(row, care))) ||
          (!care &&
          (row.state === 'tilled' || (row.state === 'soil' && f.drill && seed !== undefined))
            ? !seed ||
              !crops.includes(seed) ||
              !machines.includes(harvesterFor[seed]) ||
              cropInfo[seed].unlock > buyers
            : seed !== undefined)
        )
          return false
      }
      if (row.state === 'soil' || row.state === 'tilled')
        return row.crop === null && row.readyDay === 0 && !row.weeds
      return (
        row.crop !== null &&
        crops.includes(row.crop) &&
        machines.includes(harvesterFor[row.crop]) &&
        row.readyDay > 0 &&
        (row.state === 'ripe'
          ? row.readyDay <= day && (!pickBy(row) || pickBy(row) >= day)
          : row.readyDay > day)
      )
    }) &&
    [f.turbo, f.wide, f.drill, f.sensor, f.irrigation, f.greenhouse].every(
      (v) => typeof v === 'boolean',
    ) &&
    validTractorState(f, f)
  )
}

function validPrograms(programs: Program[], farm: FieldFarm) {
  if (!Array.isArray(programs) || programs.length > MAX_PROGRAMS) return false
  const names = new Set<string>()
  const ids = new Set<string>()
  const assigned = new Set<number>()
  const kinds = new Map(machines(farm).map((m) => [m.id, m.kind]))
  let farmPlan = false
  for (const p of programs) {
    if (
      typeof p?.name !== 'string' ||
      (p.role !== undefined && !['field', 'farm', 'machine'].includes(p.role)) ||
      (p.draft !== undefined && typeof p.draft !== 'string') ||
      (p.helper !== undefined && typeof p.helper !== 'boolean') ||
      (p.helper && p.role) ||
      (p.enabled !== undefined && (p.role !== 'farm' || typeof p.enabled !== 'boolean')) ||
      !p.name ||
      p.name !== p.name.trim() ||
      p.name.length > MAX_NAME ||
      names.has(p.name) ||
      (p.language !== undefined && !isLanguage(p.language)) ||
      typeof p.code !== 'string' ||
      !Array.isArray(p.fields) ||
      // Newly named files may be empty until their first save. They cannot run at dawn.
      (!p.code.trim() && (p.code !== '' || p.fields.length > 0 || p.enabled || p.helper)) ||
      p.code.length > MAX_CODE ||
      (p.fields.length && (p.role === 'machine' || p.role === 'farm'))
    )
      return false
    if (p.scriptId !== undefined) {
      if (p.role !== 'machine' || !isScriptId(p.scriptId) || ids.has(p.scriptId)) return false
      ids.add(p.scriptId)
    }
    if (p.enabled) {
      if (farmPlan) return false
      farmPlan = true
    }
    // Machine scripts may be unlinked after a season reset. Every live link
    // points to a distinct physical unit with the same set of commands.
    if (p.role === 'machine' || p.machines !== undefined) {
      const links = p.machines
      if (
        p.role !== 'machine' ||
        !Array.isArray(links) ||
        links.length > kinds.size ||
        new Set(links).size !== links.length ||
        links.some((id) => !kinds.has(id) || kinds.get(id) !== kinds.get(links[0]))
      )
        return false
    }
    if (ids.has(p.name) || (p.scriptId && names.has(p.scriptId))) return false
    names.add(p.name)
    for (const id of p.fields) {
      if (!isCount(id) || id >= farm.fields.length || assigned.has(id)) return false
      assigned.add(id)
    }
  }
  return true
}

function validDraft(data: Draft) {
  return (
    typeof data?.code === 'string' &&
    (data.backup === undefined || typeof data.backup === 'string') &&
    (data.loadedScript === undefined || typeof data.loadedScript === 'boolean')
  )
}

function validStore(f: Store, day: number, limit: number) {
  if (
    !crops.every((c) => isCount(f.stock?.[c])) ||
    Object.keys(f.stock).length !== crops.length ||
    stored(f) > limit ||
    !Array.isArray(f.lots) ||
    f.lots.length > limit
  )
    return false
  const total = emptyStock()
  const last = emptyStock()
  for (const lot of f.lots) {
    if (!crops.includes(lot?.crop) || !isCount(lot.count) || !lot.count || !isCount(lot.expires))
      return false
    const life = cropInfo[lot.crop].shelfLife
    if (!life || lot.expires <= Math.max(day, last[lot.crop]) || lot.expires > day + life)
      return false
    last[lot.crop] = lot.expires
    total[lot.crop] += lot.count
  }
  return crops.every((c) => !cropInfo[c].shelfLife || f.stock[c] === total[c])
}

function validPlants(f: FieldFarm) {
  const plants = f.plants
  if (!plants || typeof plants !== 'object' || Array.isArray(plants)) return false
  for (const [id, plant] of Object.entries(plants)) {
    if (
      !isProduct(id) ||
      productInfo[id].unlock > f.served.length ||
      !plant ||
      ![plant.inputs, plant.incoming, plant.stock].every(isCount) ||
      !Array.isArray(plant.queue) ||
      plant.queue.length !== productInfo[id].days ||
      !plant.queue.every((n) => isCount(n) && n <= dailyLimit) ||
      space(plant) < 0
    )
      return false
  }
  return truckLeft(plants) >= 0
}

function validProgress(data: Progress) {
  const f = data?.farm
  const machineId = data?.machineId
  if (f?.memory !== undefined) checkMemory(f.memory)
  return (
    Array.isArray(f?.fields) &&
    f.runLimits === undefined &&
    (data.developerLimits === undefined ||
      (typeof data.developerLimits?.fuel === 'boolean' &&
        typeof data.developerLimits?.shift === 'boolean')) &&
    !Object.hasOwn(f, 'rows') &&
    !Object.hasOwn(f, 'stubble') &&
    f.fields.length >= 1 &&
    f.fields.length <= fieldNames.length &&
    Array.isArray(f.ownedHarvesters) &&
    f.ownedHarvesters.includes('grain') &&
    new Set(f.ownedHarvesters).size === f.ownedHarvesters.length &&
    f.ownedHarvesters.every((id) => typeof id === 'string' && isHarvester(id)) &&
    (f.fleet === undefined ||
      (f.fleet !== null &&
        typeof f.fleet === 'object' &&
        !Array.isArray(f.fleet) &&
        Object.entries(f.fleet).every(
          ([kind, log]) =>
            isHarvester(kind) &&
            f.ownedHarvesters.includes(kind) &&
            validMachineLog(log, kind) &&
            (log.morning === undefined || (isCount(log.morning) && log.morning < f.fields.length)),
        ))) &&
    Array.isArray(f.ownedTractors) &&
    f.ownedTractors.includes('a84') &&
    new Set(f.ownedTractors).size === f.ownedTractors.length &&
    f.ownedTractors.every((model) => tractorModels.includes(model)) &&
    f.fields.every(
      (field, id) =>
        validField(field, id, f.day, f.served?.length, f.ownedHarvesters) &&
        f.ownedTractors.includes(field.tractor),
    ) &&
    validMachines(f) &&
    validParking(f) &&
    [f.day, f.balance, f.harvests, f.deliveries, f.missed].every(isCount) &&
    validCashFlow(f) &&
    f.day > 0 &&
    validSeed(f.seed) &&
    validSeasonState(f, offers.length) &&
    typeof f.silo === 'boolean' &&
    Array.isArray(f.served) &&
    f.served.length <= f.deliveries &&
    new Set(f.served).size === f.served.length &&
    f.served.every((id) => offers.some((o) => o.id === id)) &&
    validEvents(f) &&
    f.availableFrom !== null &&
    typeof f.availableFrom === 'object' &&
    !Array.isArray(f.availableFrom) &&
    Object.entries(f.availableFrom).every(
      ([id, day]) => offers.some((o) => o.id === id) && isCount(day),
    ) &&
    isCount(f.spoiled) &&
    validStore(f, f.day, capacity(f)) &&
    typeof f.warehouse === 'boolean' &&
    (!f.warehouse || (f.silo && f.served.length >= 6)) &&
    Array.isArray(f.depots) &&
    f.depots.length <= estates.length &&
    f.fields.length === Math.min(f.fields.length, homeFields.length) + 2 * f.depots.length &&
    f.depots.every(
      (depot, i) =>
        f.served.length >= estates[i].unlock &&
        typeof depot?.auto === 'boolean' &&
        isCount(depot.hauled) &&
        depot.hauled <= haulCapacity &&
        validStore(depot, f.day, depotCapacity),
    ) &&
    Array.isArray(f.net) &&
    f.net.length <= Math.min(yearDays, f.day - 1) &&
    f.net.every(Number.isSafeInteger) &&
    (f.pressure === undefined ||
      (!!f.pressure &&
        typeof f.pressure === 'object' &&
        !Array.isArray(f.pressure) &&
        Object.entries(f.pressure).every(
          ([id, n]) => items.includes(id as Item) && isCount(n) && n <= 60,
        ))) &&
    !!f.sold &&
    typeof f.sold === 'object' &&
    !Array.isArray(f.sold) &&
    Object.entries(f.sold).every(([id, n]) => items.includes(id as Item) && isCount(n)) &&
    validPlants(f) &&
    (f.contract === null ||
      (isCount(f.contract?.due) &&
        f.contract.due >= f.day &&
        offers.some(
          (offer) =>
            offer.id === f.contract?.id &&
            offer.unlock <= f.served.length &&
            (!offer.farms || (f.warehouse && f.depots.length + 1 >= offer.farms)) &&
            products.every((p) => !offer.needs[p] || f.plants[p]),
        ))) &&
    (data.fieldId === undefined || (isCount(data.fieldId) && data.fieldId < f.fields.length)) &&
    (f.workspace === undefined || typeof f.workspace === 'boolean') &&
    (data.programs === undefined || validPrograms(data.programs, f)) &&
    (data.achievements === undefined || validAchievements(data.achievements)) &&
    (data.activeFile === undefined || data.programs?.some((p) => p.name === data.activeFile)) &&
    (machineId === undefined ||
      data.programs?.some((p) => p.name === data.activeFile && p.machines?.includes(machineId))) &&
    (data.machineFiles === undefined ||
      (data.machineFiles !== null &&
        typeof data.machineFiles === 'object' &&
        !Array.isArray(data.machineFiles) &&
        Object.entries(data.machineFiles).every(([id, name]) =>
          data.programs?.some((p) => p.name === name && p.machines?.includes(id)),
        ))) &&
    validDraft(data) &&
    (data.language === undefined || isLanguage(data.language)) &&
    (data.otherDrafts === undefined ||
      (data.otherDrafts !== null &&
        typeof data.otherDrafts === 'object' &&
        !Array.isArray(data.otherDrafts) &&
        Object.entries(data.otherDrafts).every(
          ([language, draft]) =>
            isLanguage(language) && language !== (data.language ?? 'python') && validDraft(draft),
        ))) &&
    [1, 2, 5, 10].includes(data.speed) &&
    typeof data.follow === 'boolean'
  )
}

export const MAX_FARM_NAME = 24
// The first three slots keep their original IDs, so older saves and links still open.
const legacySlots = ['sprout', 'carrot', 'wheat']
export type Slot = string

export type Farm = {
  name: string
  createdAt: number
  lastPlayedAt: number
  // The seed picked in New Game. Once played, `progress.farm` carries it too.
  seed?: string
  // Events per season chosen in New Game. Absent when the farm plays without them.
  events?: number
  progress?: Progress
}

function slotNumber(slot: unknown) {
  if (typeof slot !== 'string') return 0
  const legacy = legacySlots.indexOf(slot)
  if (legacy >= 0) return legacy + 1
  const match = /^slot-([1-9]\d{0,8})$/.exec(slot)
  const number = match ? Number(match[1]) : 0
  return number > legacySlots.length ? number : 0
}

export function isSlot(slot: unknown): slot is Slot {
  return slotNumber(slot) > 0
}

export function slotId(number: number): Slot {
  return legacySlots[number - 1] ?? `slot-${number}`
}

/** The slot after the highest one in use, so new farms never take a place between older ones. */
export function nextSlot(taken: Iterable<Slot>): Slot {
  let highest = 0
  for (const slot of taken) highest = Math.max(highest, slotNumber(slot))
  return slotId(highest + 1)
}

export function slotLabel(slot: Slot) {
  return `Slot ${String(slotNumber(slot)).padStart(2, '0')}`
}

const slotIcons = [...legacySlots, 'corn', 'tomato', 'sunflower', 'strawberry', 'lettuce', 'grape']

export function slotArt(slot: Slot) {
  return `/menu/${slotIcons[(Math.max(1, slotNumber(slot)) - 1) % slotIcons.length]}.svg`
}

const keyPrefix = 'acreos:save:v1:'

function key(slot: Slot) {
  return keyPrefix + slot
}

function isTimestamp(value: unknown) {
  return typeof value === 'number' && Number.isFinite(new Date(value).getTime())
}

function validate(farm: Farm) {
  if (
    typeof farm?.name !== 'string' ||
    !farm.name.trim() ||
    !isTimestamp(farm.createdAt) ||
    !isTimestamp(farm.lastPlayedAt) ||
    !validSeed(farm.seed) ||
    !validFrequency(farm.events) ||
    (farm.progress !== undefined && !validProgress(farm.progress))
  ) {
    throw new Error('Invalid save')
  }
}

export function readFarm(slot: Slot): Farm | null {
  const raw = localStorage.getItem(key(slot))
  return raw === null ? null : parseFarm(raw)
}

// Shared by browser saves and imported backups, so both migrate and validate alike.
export function parseFarm(raw: string): Farm {
  const farm = JSON.parse(raw)
  const field = farm?.progress?.farm
  if (field && Object.hasOwn(field, 'rows')) farm.progress.farm = migrate(field)
  // Only supply absent properties on earlier multi-field saves.
  else if (Array.isArray(field?.fields)) {
    // Only migrate the complete old three-crop shape, never patch partial new saves.
    const classic =
      !Object.hasOwn(field, 'lots') &&
      !Object.hasOwn(field, 'spoiled') &&
      field.stock &&
      Object.keys(field.stock).length === 3 &&
      ['wheat', 'carrot', 'corn'].every((key) => Object.hasOwn(field.stock, key))
    if (classic) {
      if (Array.isArray(field.cashFlow)) {
        for (const entry of field.cashFlow)
          if (entry && typeof entry === 'object' && !Object.hasOwn(entry, 'operations'))
            entry.operations = 0
      }
      field.stock = { ...emptyStock(), ...field.stock }
      field.lots = []
      field.spoiled = 0
    }
    if (!Object.hasOwn(field, 'plants')) field.plants = {}
    if (['warehouse', 'sold', 'depots', 'net'].every((k) => !Object.hasOwn(field, k))) {
      field.warehouse = false
      field.sold = {}
      field.depots = []
      field.net =
        validCashFlow(field) && field.cashFlow?.length && isCount(field.day)
          ? cashStatement(field)
              .days.slice(0, -1)
              .map((d) => d.net)
          : []
    }
    // Keep crops already growing and partly paid seed usable after an upgrade.
    if (!Object.hasOwn(field, 'ownedHarvesters')) {
      const owned = new Set<Harvester>(['grain'])
      for (const plot of field.fields) {
        if (!Array.isArray(plot?.rows)) continue
        for (const row of plot.rows) {
          const crop = row?.crop ?? row?.progress?.seed
          if (crops.includes(crop)) owned.add(harvesterFor[crop as Crop])
        }
      }
      field.ownedHarvesters = [...owned]
    }
    if (!Object.hasOwn(field, 'ownedTractors')) field.ownedTractors = ['a84']
    for (const plot of field.fields) {
      if (!plot || typeof plot !== 'object') continue
      // A paid field upgrade becomes farm-wide ownership, including on
      // saves that predate the shop. Never charge for the same machine twice.
      for (const [legacy, kinds] of [
        ['lifter', ['sieve', 'beet']],
        ['picker', ['cotton']],
        ['cutter', ['cane']],
      ] as const) {
        if (plot[legacy] === true && Array.isArray(field.ownedHarvesters)) {
          for (const kind of kinds)
            if (!field.ownedHarvesters.includes(kind)) field.ownedHarvesters.push(kind)
        }
        delete plot[legacy]
      }
      if (classic && Array.isArray(plot.rows)) {
        plot.rows = plot.rows.map((row: object, index: number) => {
          const { soil, fertility, previous, weeds } = bareRow(plot.id, index)
          return { soil, fertility, previous, weeds, ...row }
        })
      }
      if (!Object.hasOwn(plot, 'stubble')) plot.stubble = []
      if (!Object.hasOwn(plot, 'tractor')) plot.tractor = 'a84'
      if (!Object.hasOwn(plot, 'fuel')) plot.fuel = TANK_LITRES
      if (!Object.hasOwn(plot, 'drill')) plot.drill = false
    }
  }
  validate(farm)
  return farm
}

export function isCurrent(slot: Slot, farm: Farm | null, read = readFarm) {
  return JSON.stringify(read(slot)) === JSON.stringify(farm)
}

// A stale tab must not overwrite a newly created farm or delete its replacement.
export function writeFarm(slot: Slot, previous: Farm | null, next: Farm | null) {
  if (!isCurrent(slot, previous)) throw new Error('Save changed')

  if (next) {
    validate(next)
    localStorage.setItem(key(slot), JSON.stringify(next))
  } else localStorage.removeItem(key(slot))
}

// Backups can keep the same physical fleet. A new farm must never inherit
// links just because its starter tractor happens to have the same ID.
export function disableSchedules(programs: Program[], fleet: 'same' | 'new'): Program[] {
  return programs.map((p) => ({
    ...p,
    fields: [],
    ...(p.enabled && { enabled: false }),
    ...(fleet === 'new' && p.machines && { machines: [] }),
  }))
}

export function createNewSeasonSave(
  current: Farm,
  progress: Progress,
  options: { name: string; rules: SeasonRule[]; seed?: string; preserveCreatedAt: boolean },
): Farm {
  if (progress.farm.served.length < offers.length) {
    throw new Error('Supply all ' + offers.length + ' buyers before starting a new season.')
  }
  const rules = normalizeRules(options.rules)
  if (!rules.length) throw new Error('Choose at least one rule change for the new season.')
  const name = options.name.trim()
  if (!name || name.length > MAX_FARM_NAME) throw new Error('Enter a farm name.')
  if (!validSeed(options.seed)) throw new Error('Invalid farm seed.')
  const now = Date.now()
  const history = recordedSeasons(progress.farm, offers.length)
  const nextEvents = rules.includes('events')
    ? MAX_EVENTS
    : progress.farm.events || current.events
      ? DEFAULT_EVENTS
      : undefined
  const nextFarm: FieldFarm = {
    ...(progress.farm.parking
      ? withParking(initial(options.seed, nextEvents), true)
      : initial(options.seed, nextEvents)),
    season: seasonNumber(progress.farm) + 1,
    rules,
    seasons: history,
  }
  const nextProgress: Progress = {
    farm: nextFarm,
    fieldId: 0,
    language: progress.language,
    ...(progress.activeFile && { activeFile: progress.activeFile }),
    code: progress.code,
    ...(progress.backup !== undefined && { backup: progress.backup }),
    ...(progress.loadedScript !== undefined && { loadedScript: progress.loadedScript }),
    ...(progress.otherDrafts !== undefined && { otherDrafts: progress.otherDrafts }),
    ...(progress.programs !== undefined && {
      programs: disableSchedules(progress.programs, 'new'),
    }),
    ...(progress.achievements && { achievements: carryAchievements(progress.achievements) }),
    speed: progress.speed,
    follow: progress.follow,
  }
  const next: Farm = {
    name,
    createdAt: options.preserveCreatedAt ? current.createdAt : now,
    lastPlayedAt: now,
    ...(options.seed && { seed: options.seed }),
    ...(nextEvents && { events: nextEvents }),
    progress: nextProgress,
  }
  validate(next)
  return next
}

export type SavedFarm = { slot: Slot; farm: Farm }
type MenuEntry = { slot: Slot; farm: Farm | 'unavailable' }

export type SaveSource = { slots: () => Slot[]; read: (slot: Slot) => Farm | null }

function browserSlots() {
  const found: Slot[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i)
    if (!name?.startsWith(keyPrefix)) continue
    const slot = name.slice(keyPrefix.length)
    if (isSlot(slot)) found.push(slot)
  }
  return found
}

export const browserSaves: SaveSource = { slots: browserSlots, read: readFarm }

const lastPlayed = ({ farm }: MenuEntry) => (farm === 'unavailable' ? -Infinity : farm.lastPlayedAt)

/** Every saved farm, most recently played first. `blocked` means storage can't be listed. */
export function readMenuSaves({ slots, read }: SaveSource = browserSaves) {
  let taken: Slot[] = []
  let blocked = false
  try {
    taken = slots()
  } catch {
    blocked = true
  }
  const entries: MenuEntry[] = []
  for (const slot of taken.sort((a, b) => slotNumber(a) - slotNumber(b))) {
    try {
      const farm = read(slot)
      if (farm) entries.push({ slot, farm })
    } catch {
      entries.push({ slot, farm: 'unavailable' })
    }
  }
  entries.sort((a, b) => lastPlayed(b) - lastPlayed(a) || 0)
  const [first] = entries
  const latest: SavedFarm | undefined =
    first && first.farm !== 'unavailable' ? { slot: first.slot, farm: first.farm } : undefined
  return { entries, latest, blocked }
}
