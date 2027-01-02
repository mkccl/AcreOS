import { machineSpecs } from '../harvesters.ts'
import { SECTIONS, STEP_LENGTH, tractors, type Farm, type Step } from '../farm.ts'
import type { Language } from '../language.ts'
import { codeSize } from './codeSize.ts'

export const medals = ['gold', 'silver', 'bronze'] as const
export type Medal = (typeof medals)[number]

export const metrics = {
  days: { label: 'Game time', unit: 'days' },
  minutes: { label: 'Shift time', unit: 'min' },
  fuel: { label: 'Fuel', unit: 'L' },
  code: { label: 'Code size', unit: 'tokens' },
} as const
export type Metric = keyof typeof metrics
export type Score = Record<Metric, number>

// The most a run may use for each medal. Lower is always better.
export type Limits = Record<Medal, number>
export type Result = { done: boolean; progress: string; feedback: string }
export type Challenge = {
  id: string
  title: string
  goal: string
  tip: string
  start: () => Farm
  starter: Record<Language, string>
  // The first measure also breaks ties between runs with the same medal.
  time: { metric: 'days' | 'minutes'; limits: Limits }
  fuel: Limits
  code: Record<Language, Limits>
  check: (farm: Farm) => Result
}
export type Outcome = Result & { score?: Score; medal?: Medal }

// What counts in this challenge, most important first.
export function measures(challenge: Challenge, language: Language) {
  const { time, fuel, code } = challenge
  const list: { metric: Metric; limits: Limits }[] = [
    time,
    { metric: 'fuel', limits: fuel },
    { metric: 'code', limits: code[language] },
  ]
  return list
}

// Read everything from the planned steps, never from playback, so the same
// script always gets the same score at any speed and outside the browser.
export function measure(start: Farm, steps: readonly Step[], code: string, language: Language) {
  let before = start
  let minutes = 0
  let fuel = 0
  for (const { kind, field: id, state, vehicle } of steps) {
    // Waiting resets the shift clock and fills the tank for the next morning.
    if (vehicle) {
      minutes += vehicle.to.minutes - vehicle.from.minutes
      if (kind === 'work') fuel += machineSpecs[vehicle.from.activeHarvester!].fuel / SECTIONS
    } else if (kind !== 'wait') {
      const from = before.fields[id]
      const to = state.fields[id]
      minutes += to.minutes - from.minutes
      const sections = (to.distance - from.distance) / STEP_LENGTH
      fuel += (sections * tractors[from.tractor].fuel) / SECTIONS
    }
    before = state
  }
  return {
    days: before.day - start.day + 1,
    minutes,
    fuel: Math.round(fuel * 10) / 10,
    code: codeSize(code, language),
  }
}

// A medal needs every measure within its limit.
export function medalFor(challenge: Challenge, language: Language, score: Score) {
  return medals.find((medal) =>
    measures(challenge, language).every(({ metric, limits }) => score[metric] <= limits[medal]),
  )
}

// Negative when `a` beats `b`: a better medal first, then each measure in order.
export function compareScores(challenge: Challenge, language: Language, a: Score, b: Score) {
  const rank = (score: Score) => {
    const medal = medalFor(challenge, language, score)
    return medal ? medals.indexOf(medal) : medals.length
  }
  const byMedal = rank(a) - rank(b)
  if (byMedal) return byMedal
  for (const { metric } of measures(challenge, language)) {
    if (a[metric] !== b[metric]) return a[metric] - b[metric]
  }
  return 0
}

export const medalName = (medal?: Medal) =>
  medal ? medal[0].toUpperCase() + medal.slice(1) + ' medal' : 'No medal yet'

// What a run changed against an earlier one. Equal measures are left out.
export function scoreChanges(
  challenge: Challenge,
  language: Language,
  score: Score,
  previous: Score,
) {
  return measures(challenge, language).flatMap(({ metric }) => {
    const change = Math.round((score[metric] - previous[metric]) * 10) / 10
    if (!change) return []
    const size = Math.abs(change)
    const { unit } = metrics[metric]
    const name = size === 1 ? unit.replace(/s$/, '') : unit
    return [{ better: change < 0, text: `${change < 0 ? '−' : '+'}${size} ${name}` }]
  })
}

export function scoreRun(
  challenge: Challenge,
  steps: readonly Step[],
  code: string,
  language: Language,
): Outcome {
  const start = challenge.start()
  // Equipment would make the fixed farm, and so the limits, depend on shop prices.
  if (steps.some((step) => ['buy', 'buy_harvester', 'build'].includes(step.kind)))
    return {
      done: false,
      progress: 'Equipment bought',
      feedback: 'Use the equipment already on the farm. Purchases don’t count in challenges.',
    }
  const result = challenge.check(steps.at(-1)?.state ?? start)
  if (!result.done) return result
  const score = measure(start, steps, code, language)
  return { ...result, score, medal: medalFor(challenge, language, score) }
}
