import { parser as javascript } from '@lezer/javascript'
import { parser as python } from '@lezer/python'
import { faultChain } from './coachFiles.ts'
import type { Farm, Program, RunLimits, Step } from './farm.ts'
import type { Language } from './language.ts'
import { planRequest, withEdits, type PlanRequest } from './planRequest.ts'
import { timeline, type Planned } from './playback.ts'
import { helperSources } from './prepare.ts'
import { newReport, recordCommit, reportTotals } from './runReport.ts'
import type { RunHistory } from './runHistory.ts'

const typescript = javascript.configure({ dialect: 'ts' })

export type Planner = (request: PlanRequest) => Promise<Planned>

// The run the player would start from the editor.
export type FixSetup = {
  farm: Farm
  fieldId: number
  code: string
  language: Language
  programs?: Program[]
  file?: string
  machineId?: string
  limits?: RunLimits
  lastRun?: RunHistory
}

// `file` names the called script the fix replaces.
export type Fix = { code: string; file?: string }

// A pass/fail goal. `check` has the shape of a practice exercise's check.
export type FixGoal = {
  check: (
    farm: Farm,
    steps?: readonly Step[],
  ) => { done: boolean; progress: string; feedback: string }
  // Set for an exercise. Every run then starts from this field under practice
  // rules, and the exercise's check alone decides whether a finished run passes.
  start?: () => Farm
  programs?: Program[]
  // Commands the exercise needs, so adding them raises no warning.
  needs?: readonly Step['kind'][]
}

export type RunTotals = {
  rows: number
  crates: number
  cash: number
  days: number
  errors: string[]
}

export type FixCheck =
  | {
      passed: true
      // Goal progress before and after, such as "3 of 6 crates → 6 of 6".
      progress?: string
      totals: RunTotals
      // The player's own script on the same farm, when that comparison means something.
      own?: RunTotals | { error: string }
      // Why there is no comparison.
      note?: string
      added: string[]
    }
  | {
      passed: false
      // The error that stopped the run. Absent when the run missed the goal.
      error?: string
      failure: string
      // Shown to the player when the run missed the goal.
      detail?: string
      after: Farm
    }

// Commands that spend, sell, change orders or advance time.
const commands: Record<string, [kind: Step['kind'], label: string]> = {
  buy: ['buy', 'purchases'],
  expand: ['buy', 'purchases'],
  upgrade: ['buy', 'purchases'],
  buy_harvester: ['buy_harvester', 'purchases'],
  buyHarvester: ['buy_harvester', 'purchases'],
  build: ['build', 'purchases'],
  sell: ['sell', 'sales'],
  accept: ['accept', 'contract changes'],
  cancel: ['cancel', 'contract changes'],
  deliver: ['deliver', 'deliveries'],
  deliver_rush: ['rush', 'deliveries'],
  deliverRush: ['rush', 'deliveries'],
  sleep: ['wait', 'time advances'],
  wait: ['wait', 'time advances'],
}
const labels = new Map(Object.values(commands))

// Read from the source, so a command in a branch this run skipped still counts.
function written(code: string, language: Language, programs: Program[]) {
  const found = new Set<Step['kind']>()
  const parser = language === 'typescript' ? typescript : python
  for (const text of [code, ...helperSources(code, language, programs)])
    parser.parse(text).iterate({
      enter({ name, from, to }) {
        if (name !== 'PropertyName') return
        const word = text.slice(from, to)
        if (Object.hasOwn(commands, word)) found.add(commands[word][0])
      },
    })
  return found
}

function measure(before: Farm, steps: Step[]) {
  const report = newReport()
  report.days.push({ day: before.day, tractors: [] })
  const rows = new Set<string>()
  let prior = before
  for (const { step } of timeline(before, steps)) {
    recordCommit(report, prior, step)
    prior = step.state
    if (step.kind === 'work' && !step.error)
      for (const row of step.worked ?? []) rows.add(`${prior.day}:${step.field}:${row}`)
  }
  const errors = steps
    .filter((s) => s.error)
    .map((s) => (s.program ? s.program + ' · ' : '') + s.message)
  const totals: RunTotals = {
    rows: rows.size,
    crates: reportTotals(report.days).crates,
    cash: prior.balance - before.balance,
    days: prior.day - before.day,
    errors: [...new Set(errors)],
  }
  return { totals, after: prior }
}

// "3 of 6 crates" and "6 of 6 crates" read as "3 of 6 crates → 6 of 6".
export function progressChange(before: string, after: string) {
  const unit = /\d( [a-z]+(?: [a-z]+)*)$/i.exec(before)?.[1]
  const short =
    unit && after.endsWith(unit) && /\d$/.test(after.slice(0, -unit.length))
      ? after.slice(0, -unit.length)
      : after
  return `${before} → ${short}`
}

// A failed morning routine reports its crash as a step and lets the caller go on.
function crashIn(file: string, steps: Step[], programs: Program[]) {
  const step = steps.find(
    (s) =>
      s.error &&
      s.kind === 'notice' &&
      !s.message.startsWith('No passes') &&
      (s.program === file || faultChain(s.message, programs).chain.some((p) => p.name === file)),
  )
  return step && (step.program ? step.program + ' · ' : '') + step.message
}

type Run =
  | { error: string; steps?: undefined; totals?: undefined; after?: undefined }
  | { error?: undefined; steps: Step[]; totals: RunTotals; after: Farm }

export function createFixCheck(setup: FixSetup, plan: Planner, goal?: FixGoal) {
  const { code, language, file, machineId, limits, lastRun } = setup
  const practice = !!goal?.start
  const farm = goal?.start?.() ?? setup.farm
  const programs = (goal?.programs ?? setup.programs ?? []).map(withEdits)
  const root = programs.find((p) => p.name === file)

  async function run(source: string, library: Program[]): Promise<Run> {
    // Each run gets its own copy. Nothing here reaches the player's farm.
    const before = structuredClone(farm)
    const planned = await plan(
      planRequest({
        code: source,
        language,
        farm: before,
        fieldId: setup.fieldId,
        programs: library,
        file,
        machineId,
        limits,
        practice,
      }),
    )
    if (planned.error !== undefined) return { error: planned.error }
    try {
      return { steps: planned.steps, ...measure(before, planned.steps) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }

  let baseline: Promise<Run> | undefined
  const own = () => (baseline ??= run(code, programs))

  // The player's script already changed this farm, so running it again would mislead.
  const applied =
    !goal &&
    !!lastRun &&
    !lastRun.scheduled &&
    lastRun.outcome !== 'failed' &&
    lastRun.code === code &&
    lastRun.fieldId === setup.fieldId &&
    lastRun.steps.some((s) => s.kind !== 'print')

  return async function check(fix: Fix): Promise<FixCheck> {
    const target = fix.file === undefined ? undefined : programs.find((p) => p.name === fix.file)
    const library = target
      ? programs.map((p) => (p === target ? { ...p, code: fix.code } : p))
      : programs
    const result = await run(target ? code : fix.code, library)
    const notice = goal
      ? result.steps?.find((s) => s.error && s.kind === 'notice')?.message
      : undefined
    const error =
      result.error ??
      (target && result.steps ? crashIn(target.name, result.steps, library) : undefined) ??
      // A missed deadline is left to the goal's own check.
      (practice ? undefined : notice)
    if (error !== undefined || result.error !== undefined) {
      const failure = error || 'The script failed.'
      return { passed: false, error: failure, failure, after: farm }
    }
    const { steps, totals, after } = result

    let progress: string | undefined
    let mine: Run | undefined
    if (goal) {
      const verdict = goal.check(after, steps)
      if (!verdict.done) {
        const why = [verdict.feedback, notice].filter(Boolean).join(' ')
        return {
          passed: false,
          failure: `The fix ran but missed the goal (${verdict.progress}). ${why}`.trim(),
          detail: `Result: ${verdict.progress}. ${why}`.trim(),
          after,
        }
      }
      // An exercise compares with the player's attempt. Elsewhere the fix continues from here.
      if (practice) mine = await own()
      const earlier =
        mine && mine.error === undefined ? goal.check(mine.after, mine.steps) : goal.check(farm)
      progress = progressChange(earlier.progress, verdict.progress)
    }
    const lang = target ? (target.language ?? 'python') : language
    const had = written(target?.code ?? code, lang, programs)
    const has = written(fix.code, lang, library)
    // Steps of this file also reveal commands reached through an alias.
    const owner = target ? target.name : root?.role ? root.name : undefined
    const done = (list: Step[] = []) =>
      list.filter((s) => labels.has(s.kind) && s.program === owner).map((s) => s.kind)
    const executed = target?.helper ? [] : done(steps)
    if (!goal && !applied) mine = await own()
    if (executed.some((kind) => !had.has(kind))) {
      mine = await own()
      for (const kind of done(mine.steps)) had.add(kind)
      for (const kind of executed) has.add(kind)
    }
    const added = [
      ...new Set(
        [...has].filter((k) => !had.has(k) && !goal?.needs?.includes(k)).map((k) => labels.get(k)!),
      ),
    ]

    if (goal) return { passed: true, progress, totals, added }
    if (applied)
      return {
        passed: true,
        totals,
        added,
        note: 'Your script already ran on this farm, so there is no side-by-side comparison.',
      }
    return {
      passed: true,
      totals,
      added,
      own: mine!.error === undefined ? mine!.totals : { error: mine!.error },
    }
  }
}
