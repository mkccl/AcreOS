import { money } from './farm'
import type { Report } from './runReport'
import './runReport.css'

export function RunReportPanel({ report }: { report: Report }) {
  return (
    <div className="runReport">
      <small>
        {report.stopped ? 'Stopped · ' : ''}Completed actions from the last schedule in this session
      </small>
      {report.omitted > 0 && <p>Showing the latest {report.days.length} mornings.</p>}
      {report.days.map((day) => {
        const rows = day.tractors.flatMap((t) => t.work).reduce((sum, w) => sum + w.rows, 0)
        return (
          <details
            key={day.day}
            open={
              day === report.days.at(-1) ||
              !!day.warning ||
              day.tractors.some((t) => t.errors.length > 0)
            }
          >
            <summary>
              Day {day.day}
              <span>
                {rows} {rows === 1 ? 'row' : 'rows'} finished
              </span>
            </summary>
            {day.warning && <p className="reportError">{day.warning}</p>}
            {!day.tractors.length && <p>No tractor actions finished.</p>}
            {day.tractors.map((t, i) => (
              <div key={i}>
                <h4>
                  {t.field} · {t.model} · {t.program ?? 'Manual script'}
                </h4>
                {t.work.map((w) => (
                  <p key={w.label}>
                    {w.label} · {w.sections} {w.sections === 1 ? 'section' : 'sections'} · {w.rows}{' '}
                    {w.rows === 1 ? 'row' : 'rows'} finished
                    {w.crates > 0 && ' · +' + w.crates + (w.crates === 1 ? ' crate' : ' crates')}
                  </p>
                ))}
                {!t.work.length && <p>No sections worked</p>}
                <p>
                  Earned {money(t.earned)} · Spent {money(t.spent)} · Deliveries {t.deliveries}
                </p>
                {t.events.map((event, j) => (
                  <p key={j}>{event}</p>
                ))}
                {t.errors.map((error, j) => (
                  <p className="reportError" key={j}>
                    Error · {error}
                  </p>
                ))}
              </div>
            ))}
          </details>
        )
      })}
    </div>
  )
}
