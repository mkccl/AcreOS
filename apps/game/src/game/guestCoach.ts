import { coachDemoProgress } from './coachDemo.ts'
import { coachReport } from './coachReport.ts'
import { isRetryToken, retryFailureLimit, type RetryRequest } from './coachRetry.ts'
import { crops, emptyStock, type Crop } from './crops.ts'
import {
  rowNeedsWater,
  SECTIONS,
  SHIFT_MINUTES,
  TANK_LITRES,
  tools,
  type Farm,
  type Tool,
} from './farm.ts'
import type { Context } from './gemini.server.ts'
import { careTools, stages, type Care, type Row, type Stage } from './growing.ts'
import { isLanguage, type Language } from './language.ts'
import { offers } from './market.ts'
import type { RunHistory } from './runHistory.ts'

// Both guest scenarios share one confirmation and daily allowance.
export const guestScenario = 'debug'
export const guestPracticeScenario = 'practice'
export type GuestScenario = typeof guestScenario | typeof guestPracticeScenario
export const guestDailyLimit = 6
export const guestCodeLimit = 2000
// Room for the longest script even when every character is JSON-escaped.
export const guestBodyLimit = 32_000

const rows = 6
const firstDay = 2
const lastDay = 1000
const maxBalance = 1_000_000
const maxCrates = 24
const maxDistance = 1_000_000
const errorLimit = 300
const logCount = 8
const maxSteps = 100_000
const outcomes = ['finished', 'failed', 'stopped'] as const
const logLimit = 160
const cares = Object.keys(careTools) as Care[]
const buyers = offers.map((offer) => offer.id)

type GuestHistory = {
  outcome: RunHistory['outcome']
  edited: boolean
  steps: number
  worked: number[]
}

type GuestRow = {
  state: Stage
  crop: Crop | null
  readyDay: number
  dry: boolean
  fertility: number
  previous: Crop | null
  weeds: boolean
  sections: number[]
  seed: Crop | null
  care: Care | null
}

export type GuestRun = {
  day: number
  balance: number
  wheat: number
  order: { id: string; due: number } | null
  tool: Tool
  fuel: number
  minutes: number
  distance: number
  last: number | 'entrance'
  rows: GuestRow[]
  history: GuestHistory | null
  error: string
  logs: string[]
}

export type GuestRequest = {
  scenario: typeof guestScenario
  language: Language
  code: string
  run: GuestRun
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(value) || 0))

// Anything a script does beyond the six rows of North Field stays out of a guest request.
export function guestRequest(
  farm: Farm,
  language: Language,
  code: string,
  error: string,
  logs: { text: string }[],
  history?: RunHistory,
): GuestRequest {
  const field = farm.fields[0]
  const day = clamp(farm.day, firstDay, lastDay)
  const order = farm.contract
  return {
    scenario: guestScenario,
    language,
    code,
    run: {
      day,
      balance: clamp(farm.balance, 0, maxBalance),
      wheat: clamp(farm.stock.wheat, 0, maxCrates),
      order:
        order && buyers.includes(order.id)
          ? { id: order.id, due: clamp(order.due, 0, lastDay + 100) }
          : null,
      tool: field.tool === 'none' ? 'harvester' : field.tool,
      fuel: clamp(field.fuel, 0, TANK_LITRES),
      minutes: clamp(field.minutes, 0, SHIFT_MINUTES),
      distance: clamp(field.distance, 0, maxDistance),
      last: field.last === 'entrance' || field.last < rows ? field.last : -1,
      rows: field.rows.slice(0, rows).map((row) => ({
        state: row.state,
        crop: row.crop,
        readyDay: clamp(row.readyDay, 0, lastDay + 100),
        dry: rowNeedsWater(row, farm),
        fertility: clamp(row.fertility, 0, 100),
        previous: row.previous,
        weeds: row.weeds,
        sections: row.progress?.sections ?? [],
        seed: row.progress?.seed ?? null,
        care: row.progress?.care ?? null,
      })),
      history: history
        ? {
            outcome: history.outcome,
            edited: history.code !== code,
            steps: Math.min(history.steps.length, maxSteps),
            worked: [
              ...new Set(
                history.steps.flatMap((step) =>
                  step.kind === 'work' && step.field === 0 ? (step.worked ?? []) : [],
                ),
              ),
            ]
              .filter((row) => row >= 0 && row < rows)
              .sort((a, b) => a - b),
          }
        : null,
      error: error.slice(0, errorLimit),
      logs: logs.slice(-logCount).map((log) => log.text.slice(0, logLimit)),
    },
  }
}

type Check = (value: unknown) => boolean
const int =
  (min: number, max: number): Check =>
  (value) =>
    Number.isInteger(value) && (value as number) >= min && (value as number) <= max
const oneOf =
  (options: readonly unknown[]): Check =>
  (value) =>
    options.includes(value)
const orNull =
  (check: Check): Check =>
  (value) =>
    value === null || check(value)
const text =
  (limit: number): Check =>
  (value) =>
    typeof value === 'string' && value.length <= limit
const list =
  (check: Check, max: number, min = 0): Check =>
  (value) =>
    Array.isArray(value) && value.length >= min && value.length <= max && value.every(check)
const bool: Check = (value) => typeof value === 'boolean'
const crop = orNull(oneOf(crops))

// Every field is required and no other field is allowed.
function shape<T>(fields: Record<keyof T, Check>) {
  const keys = Object.keys(fields) as (keyof T & string)[]
  return (value: unknown): value is T =>
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key) && fields[key]((value as any)[key]))
}

const validRow = shape<GuestRow>({
  state: oneOf(stages),
  crop,
  readyDay: int(0, lastDay + 100),
  dry: bool,
  fertility: int(0, 100),
  previous: crop,
  weeds: bool,
  sections: (value) =>
    list(int(0, SECTIONS - 1), SECTIONS)(value) &&
    new Set(value as number[]).size === (value as number[]).length,
  seed: crop,
  care: orNull(oneOf(cares)),
})

const validRequest = shape<GuestRequest>({
  scenario: oneOf([guestScenario]),
  language: isLanguage,
  code: text(guestCodeLimit),
  run: shape<GuestRun>({
    day: int(firstDay, lastDay),
    balance: int(0, maxBalance),
    wheat: int(0, maxCrates),
    order: orNull(shape({ id: oneOf(buyers), due: int(0, lastDay + 100) })),
    tool: oneOf(tools),
    fuel: int(0, TANK_LITRES),
    minutes: int(0, SHIFT_MINUTES),
    distance: int(0, maxDistance),
    last: (value) => value === 'entrance' || int(-1, rows - 1)(value),
    rows: list(validRow, rows, rows),
    history: orNull(
      shape<GuestHistory>({
        outcome: oneOf(outcomes),
        edited: bool,
        steps: int(0, maxSteps),
        worked: (value) =>
          list(int(0, rows - 1), rows)(value) &&
          new Set(value as number[]).size === (value as number[]).length,
      }),
    ),
    error: text(errorLimit),
    logs: list(text(logLimit), logCount),
  }),
})

// Builds the Gemini input on the server. Guests send no image.
export function guestContext(data: unknown): Context | undefined {
  if (!validRequest(data)) return
  const { language, code, run } = data
  const start = coachDemoProgress().farm
  const north = start.fields[0]
  const field = {
    ...north,
    tool: run.tool,
    fuel: run.fuel,
    minutes: run.minutes,
    distance: run.distance,
    last: run.last,
    rows: run.rows.map(({ dry, sections, seed, care, ...row }, i): Row => {
      const worked = sections.length > 0 || seed || care
      return {
        ...row,
        soil: north.rows[i].soil,
        moisture: dry ? 0 : 100,
        ...(worked && {
          progress: { sections, ...(seed && { seed }), ...(care && { care }) },
        }),
      }
    }),
  }
  const farm: Farm = {
    ...start,
    day: run.day,
    balance: run.balance,
    stock: { ...emptyStock(), wheat: run.wheat },
    contract: run.order && { id: run.order.id, due: run.order.due },
    fields: [field],
  }
  const logs = run.logs.map((text) => ({ text }))
  const report = JSON.parse(coachReport(farm, field, run.error, logs))
  const { history } = run
  if (history)
    report.run = {
      outcome: history.outcome,
      ...(history.edited && { editedSince: true }),
      field: north.name,
      steps: history.steps,
      rowsWorked: history.worked.map((row) => row + 1),
    }
  return { language, code, image: '', report: JSON.stringify(report) }
}

// A guest's report on a fix that failed. The server keeps the fix itself.
export type GuestPracticeRetry = RetryRequest & { scenario: typeof guestPracticeScenario }

export function guestPracticeRetry(retry: string, failure: string): GuestPracticeRetry {
  return { scenario: guestPracticeScenario, retry, failure: failure.slice(0, retryFailureLimit) }
}

export type GuestRetry = {
  scenario: typeof guestScenario
  retry: string
  failure: { outcome: 'error' | 'unfinished'; error: string; crates: number }
}

export function guestRetry(retry: string, error: string, crates: number): GuestRetry {
  const text = error.trim().slice(0, errorLimit)
  return {
    scenario: guestScenario,
    retry,
    failure: {
      outcome: text ? 'error' : 'unfinished',
      error: text,
      crates: clamp(crates, 0, maxCrates),
    },
  }
}

const validRetry = shape<GuestRetry>({
  scenario: oneOf([guestScenario]),
  retry: isRetryToken,
  failure: shape<GuestRetry['failure']>({
    outcome: oneOf(['error', 'unfinished']),
    error: text(errorLimit),
    crates: int(0, maxCrates),
  }),
})

// Builds the failure text for Gemini on the server.
export function guestFailure(data: unknown) {
  if (!validRetry(data)) return
  const { outcome, error, crates } = data.failure
  if ((outcome === 'error') !== !!error.trim()) return
  return {
    retry: data.retry,
    failure:
      outcome === 'error'
        ? error
        : `The fix ran but left ${crates} of ${rows} wheat crates in storage. The goal is ${rows} crates.`,
  }
}
