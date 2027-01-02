import { tractorName, type Farm, type Step } from './farm.ts'
import { newReport, recordCommit } from './runReport.ts'

// The committed steps of the latest run, kept for the coach.
export type RunHistory = {
  code: string
  file?: string
  machineId?: string
  fieldId: number
  // True when the player advanced the day without running the open script.
  scheduled: boolean
  outcome: 'finished' | 'failed' | 'stopped'
  before: Farm
  after: Farm
  steps: Step[]
}

const clip = (text: string, limit = 160) => text.slice(0, limit)

function rowList(rows: Set<number>) {
  const sorted = [...rows].sort((a, b) => a - b).map((n) => n + 1)
  const parts: string[] = []
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i]
    while (sorted[i + 1] === sorted[i] + 1) i++
    parts.push(start === sorted[i] ? String(start) : start + '-' + sorted[i])
  }
  return parts.join(',')
}

const label = (step: Step) => clip((step.program ? step.program + ': ' : '') + step.message)

// `detail` scales how many entries each list keeps.
export function runSummary(run: RunHistory, code: string, detail = 1) {
  const keep = (n: number) => Math.max(1, Math.round(n * detail))
  const { before, after, steps } = run
  const report = newReport()
  report.days.push({ day: before.day, tractors: [] })
  const actions: Record<string, number> = {}
  const touched = new Map<string, Set<number>>()
  // Group rows the same way recordCommit groups work.
  const key = (
    day: number,
    e: {
      program?: string
      machineId?: string
      model: string
      fieldId: number
      planName?: string
      planLine?: number
    },
  ) => JSON.stringify([day, e.program, e.machineId, e.model, e.fieldId, e.planName, e.planLine])
  let prior = before
  for (const step of steps) {
    recordCommit(report, prior, step)
    const field = step.vehicle?.from ?? prior.fields[step.field]
    prior = step.state
    actions[step.kind] = (actions[step.kind] ?? 0) + 1
    if (step.kind !== 'work') continue
    const id = key(report.days.at(-1)!.day, {
      ...step,
      model: step.machineName ?? tractorName(field),
      fieldId: field.id,
    })
    const rows = touched.get(id) ?? new Set<number>()
    for (const row of step.worked ?? []) rows.add(row)
    touched.set(id, rows)
  }
  const entries = report.days.flatMap((day) => day.tractors)
  const work = report.days
    .flatMap((day) => day.tractors.map((e) => ({ e, rows: touched.get(key(day.day, e)) })))
    .filter(({ e }) => e.work.length || e.machineId)
    .slice(-keep(8))
    .map(({ e, rows }) => {
      return {
        ...(e.program && { script: e.program }),
        machine: e.machineId ?? e.model,
        ...(e.fieldId !== run.fieldId && { field: e.field }),
        ...(e.planLine && e.program !== e.planName && { calledAt: e.planLine }),
        did: e.work
          .slice(0, 4)
          .map(
            (w) =>
              `${w.label}: ${w.rows} rows, ${w.sections} sections` +
              (w.crates ? `, ${w.crates} crates` : ''),
          ),
        ...(rows?.size && { rows: rowList(rows) }),
      }
    })
  const events = [
    ...report.days.flatMap((day) => [...(day.events ?? []), ...(day.warning ? [day.warning] : [])]),
    ...entries.flatMap((e) => e.events.map((text) => (e.program ? e.program + ': ' : '') + text)),
  ]
  const errors = entries.flatMap((e) =>
    e.errors.map((text) => clip((e.program ? e.program + ': ' : '') + text, 240)),
  )
  const prints = steps.filter((s) => s.kind === 'print')
  const days = after.day - before.day
  const deliveries = after.deliveries - before.deliveries
  return {
    outcome: run.outcome,
    ...(run.scheduled && { scheduled: true }),
    ...(!run.scheduled && run.code !== code && { editedSince: true }),
    field: before.fields[run.fieldId]?.name,
    steps: steps.length,
    ...(steps.length > 0 && { actions }),
    cash: after.balance - before.balance,
    ...(days && { days }),
    ...(deliveries && { deliveries }),
    ...(work.length > 0 && { work }),
    ...(events.length > 0 && { events: events.slice(-keep(6)).map((text) => clip(text)) }),
    ...(errors.length > 0 && { errors: errors.slice(-keep(4)) }),
    ...(prints.length > 0 && { prints: prints.slice(-keep(10)).map(label) }),
    ...(prints.length > keep(10) && { printsTotal: prints.length }),
  }
}
