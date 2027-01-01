import { useMemo, useState } from 'react'
import { ClipboardList, Clock3, FileCode2 } from 'lucide-react'
import { machineQueue, operationTimeline, type OperationJob } from './operationTimeline'
import { SHIFT_MINUTES } from './farm'
import type { Machine } from './machines'
import type { Activity, Clip } from './playback'
import './fleetOperations.css'

function seconds(ms: number) {
  return ms > 0 && ms < 100 ? '<0.1 s' : Number((ms / 1000).toFixed(1)) + ' s'
}

function task(job: OperationJob) {
  return [job.field, job.program].filter(Boolean).join(' · ')
}

function jobLabel(job: OperationJob) {
  return job.machine + ' · ' + task(job)
}

type Props = {
  clips: Clip[]
  fleet?: Machine[]
  activities?: Activity[]
  inspect?: (index: number) => void
  edit?: (job: OperationJob) => (() => void) | undefined
}

export function MachineTimeline({ clips, fleet, activities = [], inspect, edit }: Props) {
  const days = useMemo(() => operationTimeline(clips), [clips])
  const [picked, pick] = useState<OperationJob>()
  const [day, choose] = useState<number>()
  const liveDay = activities[0]?.step.state.day
  const current = days.find((d) => d.day === (day ?? liveDay)) ?? days[0]
  if (!current) return null
  const lanes = [...current.lanes.values()].sort(
    ([a], [b]) => a.start - b.start || (a.jobId ?? 0) - (b.jobId ?? 0),
  )
  const jobs = lanes.flat().sort((a, b) => a.start - b.start)
  const playing = current.day === liveDay && activities.find((a) => a.step.kind !== 'notice')
  const clip = playing && clips.find((c) => c.step === playing.step)
  const time = clip ? clip.start + (clip.end - clip.start) * playing.progress : undefined
  const active = (job: OperationJob) =>
    time !== undefined && job.work.some((s) => s.start <= time && time < s.end)
  const selected =
    (picked && jobs.includes(picked) && picked) ||
    jobs.find(active) ||
    jobs.find((job) => job.error) ||
    jobs.find((job) => job.waits.length) ||
    jobs[0]
  const open = edit?.(selected)
  const duration = current.end - current.start
  const percent = (ms: number) => (100 * ms) / (duration || 1) + '%'
  const queue = selected.waits.reduce((sum, w) => sum + w.ms, 0)
  return (
    <section className="machineTimeline" aria-label="Machine timeline">
      <div className="timelineTitle">
        <h3>
          {inspect ? 'Machine timeline' : time !== undefined ? 'In progress' : 'Last planned work'}
        </h3>
        {days.length > 1 ? (
          <select
            value={current.day}
            onChange={(e) => choose(Number(e.target.value))}
            aria-label="Timeline day"
          >
            {days.map((d) => (
              <option key={d.day} value={d.day}>
                Day {d.day}
              </option>
            ))}
          </select>
        ) : (
          <small>Day {current.day}</small>
        )}
      </div>
      {time !== undefined && fleet && (
        <table className="liveQueue">
          <thead>
            <tr>
              <th>Machine</th>
              <th>Current job</th>
              <th>Next job</th>
            </tr>
          </thead>
          <tbody>
            {fleet.map((unit) => {
              const {
                current: now,
                next,
                waiting,
              } = machineQueue(current.lanes.get(unit.id) ?? [], time)
              return (
                <tr key={unit.id}>
                  <th scope="row">{unit.name}</th>
                  <td>
                    {now
                      ? task(now)
                      : waiting
                        ? 'Waiting · ' + waiting
                        : unit.minutes >= SHIFT_MINUTES
                          ? 'Shift full'
                          : 'Available'}
                  </td>
                  <td>{next ? task(next) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <div className="timelineKey">
        <span>Tractor</span>
        <span>Harvester</span>
        <span>Waiting</span>
      </div>
      <div className="timelineAxis">
        <small>Playback at 1×</small>
        <span>
          <span>0 s</span>
          <span>{seconds(duration / 2)}</span>
          <span>{seconds(duration)}</span>
        </span>
      </div>
      {lanes.map((lane) => (
        <div className="timelineLane" key={lane[0].machineId}>
          <b title={lane[0].machine}>{lane[0].machine}</b>
          <div className="laneTrack">
            {lane.map((job) => {
              const width = job.end - job.queuedFrom
              // Keep labels on the longest working stretch, clear of the
              // striped waits between passes.
              const label = job.work.reduce((a, b) => (a.end - a.start >= b.end - b.start ? a : b))
              return (
                <button
                  key={job.first}
                  type="button"
                  aria-pressed={job === selected}
                  aria-label={jobLabel(job)}
                  title={jobLabel(job)}
                  data-active={active(job)}
                  data-harvester={job.harvester}
                  data-error={!!job.error}
                  style={{ left: percent(job.queuedFrom - current.start), width: percent(width) }}
                  onClick={() => pick(job)}
                >
                  {job.work.map(({ start, end }) => (
                    <i
                      key={start}
                      style={{
                        left: (100 * (start - job.queuedFrom)) / width + '%',
                        width: (100 * (end - start)) / width + '%',
                      }}
                    >
                      {start === label.start && (
                        <span>
                          {job.program &&
                            lane.length > 1 &&
                            job.field.replace(/ Field$/, '') + ' · '}
                          {job.program ?? job.field}
                        </span>
                      )}
                    </i>
                  ))}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <div className="timelineInfo">
        <div>
          <select
            value={selected.first}
            aria-label="Inspect machine job"
            onChange={(e) => pick(jobs.find((j) => j.first === Number(e.target.value)))}
          >
            {jobs.map((j) => (
              <option key={j.first} value={j.first}>
                {jobLabel(j)} · {seconds(j.start - current.start)}
              </option>
            ))}
          </select>
          {inspect && (
            <button type="button" className="smallButton" onClick={() => inspect(selected.first)}>
              <ClipboardList size={15} /> Inspect
            </button>
          )}
          {open && (
            <button type="button" className="smallButton" onClick={open}>
              <FileCode2 size={15} /> Open script
            </button>
          )}
        </div>
        <div role="status">
          <small>
            {seconds(selected.start - current.start)} – {seconds(selected.end - current.start)}
            {!!selected.minutes && ' · ' + selected.minutes + ' shift min'}
            {selected.planName && ' · ' + selected.planName}
            {!!selected.planLine && ' · Line ' + selected.planLine}
          </small>
          {queue > 0 && (
            <small className="timelineQueue">
              <Clock3 size={13} /> Queued {seconds(queue)} ·{' '}
              {[...new Set(selected.waits.map((w) => w.reason))].join(', ')}
            </small>
          )}
          {selected.error && <small className="warning">{selected.error}</small>}
        </div>
      </div>
    </section>
  )
}
