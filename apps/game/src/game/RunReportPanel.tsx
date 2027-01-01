import { money } from './farm'
import { reportTotals, type Report } from './runReport'
import './runReport.css'

function change(net: number) {
  return (net > 0 ? '+' : net < 0 ? '−' : '') + money(Math.abs(net))
}

export function RunReportPanel({ report }: { report: Report }) {
  const total = reportTotals(report.days)
  return (
    <div className="runReport">
      <small>{report.stopped ? 'Stopped early · ' : ''}Last run · Completed actions only</small>
      {report.omitted > 0 && <p>Showing the latest {report.days.length} mornings.</p>}
      <dl>
        <div>
          <dt>Crates harvested</dt>
          <dd>{total.crates}</dd>
        </div>
        <div>
          <dt>Deliveries</dt>
          <dd>{total.deliveries}</dd>
        </div>
        <div>
          <dt>Net cash</dt>
          <dd>{change(total.net)}</dd>
        </div>
      </dl>
      {report.days.map((day) => {
        const { crates, net } = reportTotals([day])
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
                {crates} {crates === 1 ? 'crate' : 'crates'} · {change(net)}
              </span>
            </summary>
            {!!day.overnight && <p>Overnight · {change(day.overnight)}</p>}
            {day.events?.map((event) => (
              <p key={event}>{event}</p>
            ))}
            {day.warning && <p className="reportError">{day.warning}</p>}
            {!day.tractors.length && <p>No machine actions finished.</p>}
            {day.tractors.map((t, i) => (
              <div key={i}>
                <h4>
                  {t.field}
                  {(t.machineId || !t.planName) && ' · ' + t.model}
                  {(t.planName || t.program !== t.model) && ' · ' + (t.program ?? 'Manual script')}
                </h4>
                {t.planName && t.program !== t.planName && (
                  <small>
                    {t.planName}
                    {!!t.planLine && ' · Line ' + t.planLine}
                  </small>
                )}
                {t.work.map((w) => (
                  <p key={w.label}>
                    {w.label} · {w.sections} {w.sections === 1 ? 'section' : 'sections'} · {w.rows}{' '}
                    {w.rows === 1 ? 'row' : 'rows'} finished
                    {w.crates > 0 && ' · +' + w.crates + (w.crates === 1 ? ' crate' : ' crates')}
                  </p>
                ))}
                {!t.work.length && !t.events.length && !t.errors.length && (
                  <p>No sections worked</p>
                )}
                {(t.earned > 0 || t.spent > 0) && (
                  <p>
                    Earned {money(t.earned)} · Spent {money(t.spent)}
                  </p>
                )}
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
