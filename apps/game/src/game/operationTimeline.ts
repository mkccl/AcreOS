import { tractorName } from './farm.ts'
import { harvesterId, tractorId } from './machines.ts'
import type { Clip } from './playback.ts'

type Span = { start: number; end: number }
export type OperationJob = Span & {
  first: number
  jobId?: number
  fieldId: number
  field: string
  machineId: string
  machine: string
  harvester: boolean
  program?: string
  planName?: string
  planLine?: number
  queuedFrom: number
  minutes?: number
  work: Span[]
  waits: { end: number; ms: number; reason: string }[]
  error?: string
}
type Day = Span & { day: number; lanes: Map<string, OperationJob[]> }

const physical = new Set(['move', 'drive', 'park', 'work', 'attach', 'detach', 'shuttle'])

// The horizontal axis follows actual playback. Shift minutes come from the
// machine poses, so queuing and watching at a different speed cost no fuel or time.
export function operationTimeline(clips: Clip[]) {
  const days = new Map<number, Day>()
  let dawn = 0
  clips.forEach((clip, index) => {
    const { step, start, end, waitMs, waitReason } = clip
    if (step.kind === 'wait') {
      dawn = end
      return
    }
    if (!step.machineId && !physical.has(step.kind)) return

    const { day } = step.state
    const field = step.vehicle?.to ?? step.state.fields[step.field]
    const kind = field.activeHarvester
    const machineId = step.machineId ?? (kind ? harvesterId(kind) : tractorId(field))
    const entry = days.get(day) ?? {
      day,
      start: dawn,
      end,
      lanes: new Map<string, OperationJob[]>(),
    }
    entry.end = Math.max(entry.end, end)
    days.set(day, entry)
    const lane = entry.lanes.get(machineId) ?? []
    let job = lane.at(-1)
    // Legacy dispatches have no job ID. A later departure can follow a
    // different field's visit, even with the same machine and script.
    if (
      !job ||
      job.jobId !== step.jobId ||
      job.fieldId !== step.field ||
      job.program !== step.program
    ) {
      job = {
        first: index,
        jobId: step.jobId,
        fieldId: step.field,
        field: field.name,
        machineId,
        machine: step.machineName ?? step.state.machineNames?.[machineId] ?? tractorName(field),
        harvester: !!kind,
        program: step.program,
        planName: step.planName,
        planLine: step.planLine,
        // The next field can be waiting while this machine finishes its last
        // visit. Show that queue in the details without covering the visit.
        queuedFrom: Math.max(lane.at(-1)?.end ?? dawn, start - (waitMs ?? 0)),
        start,
        end,
        // A manual tractor run may have no preceding snapshot. Its initial
        // shift balance is unknown, so don't quote an incomplete trip cost.
        minutes: step.vehicle || index ? 0 : undefined,
        work: [],
        waits: [],
      }
      lane.push(job)
      entry.lanes.set(machineId, lane)
    }
    const last = job.work.at(-1)
    if (last && last.end === start) last.end = end
    else job.work.push({ start, end })
    job.end = end
    if (job.minutes !== undefined) {
      const prior = step.vehicle?.from ?? clips[index - 1]?.step.state.fields[step.field]
      if (prior) job.minutes += Math.max(0, field.minutes - prior.minutes)
    }
    if (waitMs && waitReason) job.waits.push({ end: start, ms: waitMs, reason: waitReason })
    if (step.error) job.error ??= step.message
  })
  return [...days.values()]
}

// The timeline is planned, so only an active clip can tell us where playback
// has reached. Intervals end just before the next job on that machine starts.
export function machineQueue(lane: OperationJob[], time: number) {
  const index = lane.findIndex((job) => job.end > time)
  const job = lane[index]
  if (!job) return {}
  const wait = job.waits.find((w) => w.end - w.ms <= time && time < w.end)
  if (wait || job.start > time) return { waiting: wait?.reason, next: job }
  return { current: job, next: lane[index + 1] }
}
