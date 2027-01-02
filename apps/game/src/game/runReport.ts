import { recultivates, tractorName, type Farm, type Step } from './farm.ts'
import { rowYield } from './growing.ts'
import { cropInfo } from './market.ts'

type Work = { label: string; sections: number; rows: number; crates: number }
type MachineReport = {
  fieldId: number
  field: string
  model: string
  machineId?: string
  planName?: string
  planLine?: number
  program?: string
  earned: number
  spent: number
  deliveries: number
  work: Work[]
  events: string[]
  errors: string[]
}
type Morning = {
  day: number
  overnight?: number
  tractors: MachineReport[]
  warning?: string
  events?: string[]
}
export type Report = { days: Morning[]; omitted: number; stopped: boolean }

export function newReport(): Report {
  return { days: [], omitted: 0, stopped: false }
}

// A row can be harvested, cultivated and planted again in the same shift.
// Only completed harvests contribute to the farm's output.
export function reportTotals(days: Morning[]) {
  let crates = 0,
    deliveries = 0,
    net = 0
  for (const day of days) {
    net += day.overnight ?? 0
    for (const tractor of day.tractors) {
      for (const work of tractor.work) crates += work.crates
      deliveries += tractor.deliveries
      net += tractor.earned - tractor.spent
    }
  }
  return { crates, deliveries, net }
}

// Consume only playback commits. A merged move/work clip can finish ahead of
// another field's earlier planned commands, so compare adjacent live states.
export function recordCommit(report: Report, before: Farm, step: Step) {
  const after = step.state
  // A direct machine or field run starts today, without a dawn step. Old
  // manual scripts can still run commands before the first scheduled morning.
  if (!report.days.length && step.kind !== 'wait' && (step.machineId || step.planName))
    report.days.push({ day: after.day, tractors: [] })
  if (step.kind === 'wait') {
    if (report.days.length === 30) {
      report.days.shift()
      report.omitted++
    }
    report.days.push({
      day: after.day,
      overnight: after.balance - before.balance,
      tractors: [],
      warning: step.error ? step.message : undefined,
      events: step.night,
    })
    return
  }
  const day = report.days.at(-1)
  if (!day) return
  const field = step.vehicle?.from ?? before.fields[step.field]
  const { machineId, planName, planLine, program } = step
  const model = step.machineName ?? tractorName(field)
  let entry = day.tractors.find(
    (t) =>
      t.fieldId === field.id &&
      t.machineId === machineId &&
      t.model === model &&
      t.program === program &&
      t.planName === planName &&
      t.planLine === planLine,
  )
  if (!entry) {
    entry = {
      fieldId: field.id,
      field: field.name,
      model,
      machineId,
      planName,
      planLine,
      program,
      earned: 0,
      spent: 0,
      deliveries: 0,
      work: [],
      events: [],
      errors: [],
    }
    day.tractors.push(entry)
  }
  if (step.error) {
    const line = step.line && !/^Line \d+/.test(step.message) ? 'Line ' + step.line + ' · ' : ''
    if (entry.errors.length < 5) entry.errors.push(line + step.message.slice(0, 300))
    return
  }
  const delta = after.balance - before.balance
  entry.earned += Math.max(0, delta)
  entry.spent += Math.max(0, -delta)
  entry.deliveries += after.deliveries - before.deliveries
  if (
    [
      'accept',
      'cancel',
      'buy',
      'buy_harvester',
      'deliver',
      'rush',
      'sell',
      'notice',
      'build',
      'ship',
      'process',
      'haul',
      'shuttle',
      'collect',
      'route',
    ].includes(step.kind) ||
    (step.kind === 'memory' && step.planName && !step.value)
  ) {
    if (entry.events.length < 6) entry.events.push(step.message.slice(0, 300))
  }
  if (step.kind !== 'work' || step.section === undefined) return
  for (const index of step.worked ?? []) {
    const row = field.rows[index]
    if (row.progress?.sections.includes(step.section)) continue
    const crop = field.tool === 'seeder' ? step.crop : row.crop
    const action = {
      none: 'Work',
      cultivator: 'Cultivate',
      seeder: 'Plant',
      harvester: 'Harvest',
      sprayer: 'Water',
    }
    const care = { fertilize: 'Fertilize', weed: 'Weed', clear: 'Clear' }
    const label =
      (step.care ? care[step.care] : action[field.tool]) + (crop ? ' · ' + cropInfo[crop].name : '')
    let work = entry.work.find((w) => w.label === label)
    if (!work) {
      work = { label, sections: 0, rows: 0, crates: 0 }
      entry.work.push(work)
    }
    work.sections++
    // A repeated pass finishes no row.
    if (!recultivates(field, row) && !after.fields[step.field].rows[index].progress) {
      work.rows++
      if (field.tool === 'harvester') work.crates += rowYield(row, field)
    }
  }
}
