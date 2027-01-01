import { AlertTriangle, LoaderCircle, Play, StepForward } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { clockTime, money, type Farm } from './farm'
import { capacity, stored } from './market'
import type { Clip } from './playback'
import './runPreview.css'

type Props = {
  farm: Farm
  fieldId: number
  clips: Clip[] | null
  error: string
  play: (single: boolean) => void
  close: () => void
}

export function RunPreview({ farm, fieldId, clips, error, play, close }: Props) {
  const end = clips?.at(-1)?.step.state
  if (!clips && !error)
    return (
      <p role="status" className="previewStatus">
        <LoaderCircle className="spin" size={16} /> Checking the script…
      </p>
    )
  if (!clips || !end)
    return (
      <>
        <p role={error ? 'alert' : 'status'} className="previewStatus">
          {error || 'No actions planned. Check the row conditions in your script.'}
        </p>
        <Button className="primary" onClick={close}>
          Back to editor
        </Button>
      </>
    )
  const selected = end.fields[fieldId]
  const difference = end.balance - farm.balance
  const warnings = clips.filter(({ step }) => step.error)
  return (
    <>
      <small role="status">
        {clips.length} {clips.length === 1 ? 'action' : 'actions'} planned · Your farm hasn’t
        changed.
      </small>
      <dl className="forecastStats">
        <div>
          <dt>Day {end.day}</dt>
          <dd>{clockTime(selected.minutes)}</dd>
        </div>
        <div>
          <dt>Balance</dt>
          <dd>
            {money(end.balance)}
            {difference !== 0 && (
              <span className={difference < 0 ? 'cost' : 'gain'}>
                {difference < 0 ? '−' : '+'}
                {money(Math.abs(difference))}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Crates</dt>
          <dd>
            {stored(end)} / {capacity(end)}
          </dd>
        </div>
      </dl>
      <small>
        {selected.name} · {selected.fuel} L remaining
        {end.deliveries > farm.deliveries &&
          ' · Orders delivered ' + (end.deliveries - farm.deliveries)}
      </small>
      {warnings.length > 0 && (
        <div className="previewWarning" role="alert">
          <AlertTriangle size={16} />
          <span>
            {warnings[0].step.message}
            {warnings.length > 1 && ' · ' + (warnings.length - 1) + ' more warnings'}
          </span>
        </div>
      )}
      <ol className="previewSteps" aria-label="Planned actions in playback order" tabIndex={0}>
        {clips.map(({ step }, i) => (
          <li key={i} className={step.error ? 'problem' : undefined}>
            <span>{step.line > 0 ? 'L' + step.line : '—'}</span>
            <div>
              {step.program && (
                <small>
                  {step.state.fields[step.field].name} · {step.program}
                </small>
              )}
              {step.message}
            </div>
            <time>{clockTime(step.state.fields[step.field].minutes)}</time>
          </li>
        ))}
      </ol>
      <div className="previewActions">
        <button onClick={close}>Edit</button>
        <button className="square inspectScript" onClick={() => play(true)}>
          <StepForward /> Run one step
        </button>
        <Button className="primary" onClick={() => play(false)}>
          <Play fill="currentColor" /> Run all
        </Button>
      </div>
    </>
  )
}
