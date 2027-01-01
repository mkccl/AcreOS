import { harvesterFor, harvesterNames } from './harvesters.ts'
import { todayNet } from './cashFlow.ts'
import { asItem, asProduct, itemInfo, processing, space, truckLeft } from './industry.ts'
import { asEvent, eventTonight, sowRushBy, upcomingEvents } from './events.ts'
import { buildBlock, processLimit, shipLimit } from './production.ts'
import { calendar, inSeason } from './crops.ts'
import { haulCapacity, haulLimit, localStore, room, siteIndex, siteName } from './logistics.ts'
import {
  upkeep,
  affordableRows,
  cropPlan,
  frostSafe,
  pickBy,
  plantingBlock,
  rainMoisture,
  rowNeedsWater,
  rowYield,
  waterUse,
  type Care,
} from './growing.ts'
import { activeRules, asRule, codeLimit, hasRule, seasonNumber } from './seasons.ts'
import {
  asCrop,
  dispatchHarvester,
  forecast,
  currentRow,
  tractorPosition,
  rowRoute,
  isSectionMove,
  routeMinutes,
  SECTIONS,
  worksDuringMove,
  changeMinutes,
  IneligibleRow,
  outstanding,
  sowingNeed,
  nextPassMinutes,
  hasWide,
  tractors,
  plan,
  returnHome,
  SHIFT_MINUTES,
  workMinutes,
  workRows,
  type Farm,
  type Program,
  type Step,
} from './farm.ts'
import {
  activeOffer,
  canAccept,
  canDeliver,
  canDeliverRush,
  capacity,
  inventory,
  cropInfo,
  buyer,
  discount,
  demand,
  filled,
  stored,
} from './market.ts'
import { allocation, OUTLOOK_DAYS, outlookPrice } from './storage.ts'
import type { Language } from './language.ts'
import { legacySeed } from './legacyDaily.ts'
import { instrument, type Trace } from './debug.ts'
import { bundle, waitError } from './prepare.ts'

export type RunOptions = {
  language?: Language
  fieldId?: number
  programs?: Program[]
  // Manual farm runs bring the tractor home before the script first uses it and when it ends.
  fromGarage?: boolean
  onBundle?: (script: ReturnType<typeof bundle>) => void
}
// Reads that depend on where the tractor is or how much of its shift is left.
const tractorReads = new Set([
  'position',
  'tractor_row',
  'route',
  'route_minutes',
  'work_minutes',
  'in_garage',
  'change_minutes',
  'minutes_left',
])
const tractorActions = new Set<Step['kind']>(['move', 'drive', 'park', 'attach', 'work', 'shuttle'])

export type Bridge = {
  trace?: (line: number, fn: string, values: string) => boolean
  read: (what: string, key: number | string, daysAhead?: number) => string | number | boolean | null
  canWork: (index: number, crop: string, pair: boolean) => boolean
  emit: (
    kind: Step['kind'] | 'dispatch',
    value: string,
    line: number,
    crop: string,
    pair: boolean,
    care?: Care | '',
  ) => string
}
export type Runner = (code: string, bridge: Bridge) => void
export type Runners = Partial<Record<Language, Runner>>

// Both languages plan against the same snapshot. A failed morning routine rolls
// back only its own commands, leaving other tractors and the day change intact.
export function compilePlan(
  runners: Runners,
  source: string,
  state: Farm,
  options: RunOptions = {},
  trace?: Trace,
) {
  const steps: Step[] = []
  const primary = options.fieldId ?? 0
  if (!state.fields[primary]) throw Error('Choose an owned field.')
  let fieldId = primary
  let readError = ''
  const commandLimit = 'Script exceeds 300 commands. Shorten the script or its scheduled routines.'
  let exceeded = false
  // One budget per tractor for the entire plan, including all scheduled mornings.
  const limit = 300 * SECTIONS
  const remaining = new Map<number, number>()
  const manual = { refusal: '' }
  let morning: { program: Program; refusal: string } | undefined
  const prepared = new Map<Program, ReturnType<typeof bundle>>()
  let active: ReturnType<typeof bundle>
  let activeLanguage: Language = options.language ?? 'python'
  function add(step: Step) {
    if (morning) step.program = morning.program.name
    // Five sections cost one command whether driving alone or working as we go.
    let budget = remaining.get(fieldId) ?? limit
    if (!worksDuringMove(steps.at(-1), step))
      budget -= step.kind === 'work' || isSectionMove(step) ? 1 : SECTIONS
    remaining.set(fieldId, budget)
    if (budget < 0) {
      exceeded = true
      return
    }
    steps.push(step)
    state = step.state
  }
  // Wait for the first use. A script that only sells or advances the day must not
  // spend shift time or bring a tractor in from a gale.
  let returning = !!options.fromGarage
  function bringHome() {
    if (!returning || morning) return
    returning = false
    if (state.fields[primary].last === -1) return
    const step = returnHome(state, primary)
    steps.push(step)
    state = step.state
  }
  function execute(script: ReturnType<typeof bundle>, language: Language = 'python') {
    const run = runners[language]
    if (!run) throw Error('Script runtime unavailable.')
    const maxTokens = codeLimit(state, language)
    if (maxTokens !== null && script.tokens > maxTokens) {
      throw Error(
        `Compact code limit: ${script.tokens}/${maxTokens} tokens (including helpers). Comments and spacing are free.`,
      )
    }
    const previous = active
    const previousLanguage = activeLanguage
    active = script
    activeLanguage = language
    try {
      run(
        trace && !morning
          ? instrument(
              script.code,
              language,
              (n) => !trace.failure || trace.failure.startsWith(script.location(n).label + ' · '),
            )
          : script.code,
        bridge,
      )
    } catch (error) {
      throw Error(
        (error as Error).message.replace(/^Line (\d+)/, (_, n) => script.location(Number(n)).label),
      )
    } finally {
      active = previous
      activeLanguage = previousLanguage
    }
  }

  function runMorning() {
    // Book machine time first. Empty routes cost nothing and don't keep
    // unrelated tractor programs from starting.
    for (const kind of state.ownedHarvesters) {
      const id = state.fleet?.[kind]?.morning
      if (id === undefined) continue
      const route = dispatchHarvester(state, id, kind)
      if (!route.some((s) => s.vehicle || s.error)) continue
      for (const step of route) {
        step.program = harvesterNames[kind]
        steps.push(step)
        state = step.state
      }
    }
    const count = state.fields.length
    for (let id = 0; id < count && !exceeded; id++) {
      const program = options.programs?.find((p) => p.fields.includes(id))
      if (!program) continue
      const before = state
      const start = steps.length
      const available = remaining.get(id) ?? limit
      morning = { program, refusal: '' }
      fieldId = id
      let issue = ''
      try {
        if (!prepared.has(program))
          prepared.set(program, bundle(program.code, true, program.language, options.programs))
        execute(prepared.get(program)!, program.language)
      } catch (error) {
        issue = (error as Error).message
        steps.length = start
        remaining.set(id, available)
        state = before
      }
      const { refusal } = morning
      const blocked = refusal && !steps.slice(start).some((s) => s.kind === 'work')
      if (steps.length === start || blocked) {
        const text = issue || (blocked ? 'No passes · ' + refusal : 'No work this morning')
        add({ ...plan(state, 'notice', text, 0, fieldId), error: Boolean(issue || blocked) })
      }
      morning = undefined
      fieldId = primary
    }
  }
  const bridge: Bridge = {
    read(what, key, daysAhead = 0) {
      if (tractorReads.has(what)) bringHome()
      const field = state.fields[fieldId]
      const row = field.rows[Number(key)]
      const site = siteIndex(fieldId)
      const depot = state.depots[site]
      try {
        switch (what) {
          case 'memory':
            return state.memory && Object.hasOwn(state.memory, key)
              ? JSON.stringify(state.memory[key])
              : ''
          case 'error':
            return readError
          case 'position':
            return JSON.stringify(tractorPosition(field))
          case 'field_size':
            return JSON.stringify({
              rows: field.rows.length,
              columns: SECTIONS,
              tiles: field.rows.length * SECTIONS,
            })
          case 'sections':
            return SECTIONS
          case 'work_minutes':
            return workMinutes(field, Number(key))
          case 'route_minutes':
            return routeMinutes(field)
          case 'route':
            return rowRoute(field).join(',')
          case 'care':
            return row.progress?.care ?? ''
          case 'completed':
            return row.progress?.sections.length ?? 0
          case 'tractor_row':
            return currentRow(field)
          case 'index':
            return field.id
          case 'crates_per_row':
            return field.greenhouse ? 2 : 1
          case 'site':
            return siteName(fieldId)
          case 'remote':
            return !!depot
          case 'count':
            return field.rows.length
          case 'name':
          case 'tool':
          case 'fuel':
          case 'sensor':
          case 'drill':
          case 'irrigation':
          case 'greenhouse':
            return field[what]
          case 'season':
          case 'rain':
          case 'year':
            return calendar(state.day, state.seed)[what]
          case 'events':
            // The bridge only carries primitives. Keep this order in both languages.
            return JSON.stringify(
              upcomingEvents(state).map((event) => [
                event.kind,
                event.day,
                event.day - state.day,
                event.rush?.crop ?? null,
                event.rush?.crates ?? null,
                event.rush?.reward ?? null,
                event.rush ? sowRushBy(event) : null,
              ]),
            )
          case 'event_tonight':
            return eventTonight(state, asEvent(String(key)))
          case 'can_deliver_rush':
            return canDeliverRush(state)
          case 'frost_safe':
            return frostSafe(row, field)
          case 'season_day':
            return calendar(state.day, state.seed).seasonDay
          case 'rain_moisture':
            return rainMoisture(state)
          case 'water_use':
            return waterUse(asCrop(String(key)), state)
          case 'season_number':
            return seasonNumber(state)
          case 'rules':
            return activeRules(state).join(',')
          case 'has_rule':
            return hasRule(state, asRule(String(key)))
          case 'code_limit':
            return codeLimit(state, activeLanguage) ?? 0
          case 'in_season':
            return inSeason(asCrop(String(key)), state.day)
          case 'affordable_rows':
            return affordableRows(state, asCrop(String(key)))
          case 'can_plant':
            return !plantingBlock(state, field, asCrop(String(key)))
          case 'expiring_tonight': {
            const item = asItem(String(key))
            return state.lots.reduce(
              (sum, lot) =>
                sum + (lot.crop === item && lot.expires === state.day + 1 ? lot.count : 0),
              0,
            )
          }
          case 'expires': {
            const crop = asCrop(String(key))
            return state.lots.find((l) => l.crop === crop)?.expires ?? 0
          }
          case 'previous':
            return row.previous ?? ''
          case 'crates':
            return rowYield(row, field)
          case 'perennial':
            return !!row.crop && !!cropInfo[row.crop].regrow
          case 'state':
          case 'soil':
          case 'weeds':
          case 'fertility':
          case 'moisture':
            return row[what]
          case 'seed':
            return row.progress?.seed ?? ''
          case 'crop':
            return row.crop ?? ''
          case 'pick_by':
            return pickBy(row)
          case 'ready_day':
            return row.readyDay
          case 'dry':
            return rowNeedsWater(row, state)
          case 'minutes_left':
            return SHIFT_MINUTES - field.minutes
          case 'in_garage':
            return field.last === -1
          case 'travel_minutes':
            return tractors[field.tractor].travel
          case 'change_minutes':
            return changeMinutes(field)
          case 'pass_minutes':
            return nextPassMinutes(field)
          case 'model':
            return tractors[field.tractor].code
          case 'wide':
            return hasWide(field)
          case 'fuel_per_pass':
            return tractors[field.tractor].fuel
          case 'attach_minutes':
            return tractors[field.tractor].attach
          case 'day':
          case 'balance':
            return state[what]
          case 'upkeep':
            return upkeep(state)
          case 'discount':
            return discount(state, asItem(String(key)))
          case 'net_today':
            return todayNet(state)
          case 'farm_count':
            return 1 + state.depots.length
          case 'local_stock':
            return localStore(state, fieldId).stock[asCrop(String(key))]
          case 'local_left':
            return room(state, fieldId)
          case 'haul_left':
            return depot ? haulCapacity - depot.hauled : 0
          case 'haul_limit':
            return haulLimit(state, site, asCrop(String(key)))
          case 'auto_haul':
            return !!depot?.auto
          case 'margin':
            return cropPlan(state, field, asCrop(String(key))).margin
          case 'demand':
            return demand(state, asItem(String(key)))
          case 'sowing_need':
            return sowingNeed(state, asCrop(String(key)))
          case 'ready_for':
            return filled(state, buyer(String(key), state))
          case 'storage_left':
            return capacity(state) - stored(state)
          case 'buyer':
            return state.contract?.id ?? ''
          case 'supplied':
            return state.served.includes(buyer(String(key), state).id)
          case 'can_accept':
            return canAccept(state, String(key))
          case 'can_deliver':
            return canDeliver(state)
          case 'due':
            return state.contract?.due ?? 0
          case 'stock':
            return inventory(state, asItem(String(key)))
          case 'surplus':
            return allocation(state, asItem(String(key))).surplus
          case 'price':
            if (!Number.isInteger(daysAhead) || daysAhead < 0 || daysAhead >= OUTLOOK_DAYS) {
              throw Error(`Days ahead must be a whole number from 0 to ${OUTLOOK_DAYS - 1}.`)
            }
            return outlookPrice(asItem(String(key)), state.day + daysAhead, state)
          case 'need':
            return outstanding(state, asItem(String(key)))
          case 'shortage':
          case 'sow_by': {
            const projection = forecast(state, asCrop(String(key)))
            if (what === 'shortage') return projection.shortage
            // null signals a bridge error. Keep day zero distinct from no order.
            return projection.needed ? projection.sowBy : ''
          }
          case 'unlocked':
            return state.served.length >= itemInfo[asItem(String(key))].unlock
          case 'target':
            return activeOffer(state)?.needs[asItem(String(key))] ?? 0
          case 'can_build':
            return !buildBlock(state, asProduct(String(key)))
          case 'truck_left':
            return truckLeft(state.plants)
          case 'ship_limit':
            return shipLimit(state, asCrop(String(key)))
          case 'process_limit':
            return processLimit(state, asProduct(String(key)))
          case 'has_plant':
          case 'in_transit':
          case 'inputs':
          case 'processing':
          case 'space': {
            const plant = state.plants[asProduct(String(key))]
            if (what === 'has_plant') return !!plant
            if (!plant) return 0
            if (what === 'space') return space(plant)
            if (what === 'processing') return processing(plant)
            return what === 'in_transit' ? plant.incoming : plant.inputs
          }
          default:
            throw Error('Unknown farm property.')
        }
      } catch (e) {
        // Interpreters turn this into a catchable script error.
        readError = (e as Error).message
        return null
      }
    },
    canWork(i, crop, pair) {
      bringHome()
      try {
        // can_work checks the route ahead. An already crossed section can
        // still be worked immediately without spending another shift minute.
        const field = state.fields[fieldId]
        const start =
          field.pendingSection === undefined ? field : { ...field, pendingSection: undefined }
        workRows(state, start, i, asCrop(crop), pair, undefined, false)
        return true
      } catch (e) {
        if (e instanceof IneligibleRow) return false
        const run = morning ?? manual
        run.refusal ||= (e as Error).message
        return false
      }
    },
    emit(kind, value, line, crop, pair, care) {
      if (exceeded) return commandLimit
      try {
        if (kind === 'dispatch') {
          const selected = asCrop(value)
          const route = dispatchHarvester(
            state,
            fieldId,
            harvesterFor[selected],
            active.location(line).editorLine,
            selected,
          )
          for (const step of route) add(step)
          if (!route.length)
            add(
              plan(
                state,
                'notice',
                'No ripe ' + cropInfo[selected].name.toLowerCase(),
                active.location(line).editorLine,
                fieldId,
              ),
            )
          return exceeded ? commandLimit : ''
        }
        if (tractorActions.has(kind)) bringHome()
        if (kind === 'wait') {
          if (morning) throw Error(waitError)
          const outdated = options.programs?.find((p) => p.fields.length && legacySeed(p))
          if (outdated)
            throw Error(`Open Schedules to update “${outdated.name}” or switch to Manual.`)
        }
        add(
          plan(
            state,
            kind,
            value,
            active.location(line).editorLine,
            fieldId,
            crop,
            pair,
            care || undefined,
          ),
        )
        if (kind === 'wait' && !exceeded) runMorning()
      } catch (e) {
        return (e as Error).message
      }
      return exceeded ? commandLimit : ''
    },
  }
  if (trace) {
    let bytes = 0
    bridge.trace = (n, fn, values) => {
      if (morning || trace.truncated) return false
      if (trace.failure) trace.frames.length = 0
      bytes = (trace.failure ? 0 : bytes) + values.length + fn.length + 64
      if (trace.frames.length >= 2000 || bytes > 1000000) {
        trace.truncated = true
        return false
      }
      const { script, line } = active.location(n)
      const variables: unknown = JSON.parse(values)
      if (
        !Array.isArray(variables) ||
        variables.length > 20 ||
        !variables.every(
          (pair) =>
            Array.isArray(pair) && pair.length === 2 && pair.every((v) => typeof v === 'string'),
        )
      )
        return false
      trace.frames.push({ script, line, fn, actions: steps.length, variables })
      return true
    }
  }
  try {
    const script = bundle(source, false, options.language, options.programs)
    options.onBundle?.(script)
    execute(script, options.language)
  } catch (error) {
    if (exceeded) throw Error(commandLimit)
    throw error
  }
  if (manual.refusal && !steps.some((s) => s.kind === 'work' && !s.program)) {
    add({ ...plan(state, 'notice', 'No passes · ' + manual.refusal, 0, primary), error: true })
  }
  if (exceeded) throw Error(commandLimit)
  // Park a tractor this script drove. One last used by a morning routine stays put.
  const used = steps
    .filter((s) => s.field === primary && !s.vehicle && tractorActions.has(s.kind))
    .at(-1)
  if (options.fromGarage && used && !used.program && state.fields[primary].last !== -1)
    steps.push(returnHome(state, primary, 'Returned to the garage'))
  return steps
}
