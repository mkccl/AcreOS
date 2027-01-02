import { memo, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Play,
  StepForward,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { clockTime, money, position, STEP_LENGTH, tractorName, type Farm } from './farm'
import { describe, factLabels, inspectPlan, jump } from './inspectPlan'
import { capacity, stored } from './market'
import { depotCapacity, estates } from './logistics'
import { products, productInfo } from './industry'
import { scheduleStop, type Clip } from './playback'
import { MachineTimeline } from './MachineTimeline'
import './runPreview.css'

type Props = {
  farm: Farm
  fieldId: number
  clips: Clip[] | null
  error: string
  mornings?: number
  play: (single: boolean) => void
  close: () => void
  backLabel?: string
}

export function RunPreview({
  farm,
  fieldId,
  clips,
  error,
  mornings = 0,
  play,
  close,
  backLabel,
}: Props) {
  const end = clips?.at(-1)?.step.state
  if (!clips && !error)
    return (
      <p role="status" className="previewStatus">
        <LoaderCircle className="spin" size={16} />{' '}
        {mornings ? 'Checking the schedule…' : 'Checking the script…'}
      </p>
    )
  if (!clips || !end)
    return (
      <>
        <p role={error ? 'alert' : 'status'} className="previewStatus">
          {error || 'No actions planned. Check the row conditions in your script.'}
        </p>
        <Button className="primary" onClick={close}>
          {backLabel ?? (mornings ? 'Back to schedules' : 'Back to editor')}
        </Button>
      </>
    )
  // The field's tractor can be idle throughout a harvester-only plan.
  let selected = end.fields[fieldId]
  let machineName: string | undefined
  for (let i = clips.length - 1; i >= 0; i--) {
    const { step } = clips[i]
    if (step.kind === 'wait') break
    if (step.field !== fieldId) continue
    if (step.vehicle) {
      selected = step.vehicle.to
      machineName = step.machineName
      break
    }
    if (['work', 'move', 'drive', 'park', 'attach', 'detach', 'shuttle'].includes(step.kind)) break
  }
  const difference = end.balance - farm.balance
  const warnings = clips.filter(({ step }) => step.error)
  const warning = warnings[0]?.step
  const reason = mornings ? scheduleStop(farm, end, Boolean(warning)) : ''
  return (
    <>
      {mornings > 0 && (
        <small>
          {end.day - farm.day < mornings && end.day - farm.day + ' of '}
          {mornings} {mornings === 1 ? 'morning' : 'mornings'}
          {reason && ' · ' + reason}
        </small>
      )}
      <small role="status">
        {clips.length} {clips.length === 1 ? 'action' : 'actions'} planned · Your farm hasn’t
        changed.
      </small>
      <dl className="forecastStats" aria-label="Forecast after all actions">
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
          <dt>{end.depots.length ? 'Home crates' : 'Crates'}</dt>
          <dd>
            {stored(end)} / {capacity(end)}
          </dd>
        </div>
      </dl>
      <small>
        {selected.name} ·{' '}
        {machineName
          ? machineName + ' · '
          : selected.activeHarvester && tractorName(selected) + ' · '}
        {selected.fuel} L remaining
        {end.deliveries > farm.deliveries &&
          ' · Orders delivered ' + (end.deliveries - farm.deliveries)}
      </small>
      {end.depots.map((depot, site) => (
        <small key={site}>
          {estates[site].name} depot · {stored(depot)} / {depotCapacity} crates
        </small>
      ))}
      {products.some((id) => end.plants[id]) && (
        <small>
          Finished goods ·{' '}
          {products
            .filter((id) => end.plants[id])
            .map((id) => end.plants[id]!.stock + ' ' + productInfo[id].name.toLowerCase())
            .join(', ')}
        </small>
      )}
      {warning && (
        <div className="previewWarning" role="alert">
          <AlertTriangle size={16} />
          <span>
            {warning.program &&
              [warning.state.fields[warning.field].name, warning.machineName, warning.program]
                .filter(Boolean)
                .join(' · ') + ' · '}
            {warning.message}
            {warnings.length > 1 && ' · ' + (warnings.length - 1) + ' more warnings'}
          </span>
        </div>
      )}
      <PlannedActions farm={farm} clips={clips} />
      <div className="previewActions">
        <button onClick={close}>{mornings ? 'Back' : 'Edit'}</button>
        <button className="smallButton inspectScript" onClick={() => play(true)}>
          <StepForward /> Run one step
        </button>
        <Button className="primary" onClick={() => play(false)}>
          <Play fill="currentColor" /> Run all
        </Button>
      </div>
    </>
  )
}

// Choosing an action only reads its snapshot. The plan and the farm stay as they are.
function PlannedActions({ farm, clips }: { farm: Farm; clips: Clip[] }) {
  const name = useId()
  const [picked, setPicked] = useState<Clip>()
  const list = useRef<HTMLOListElement>(null)
  const panel = useRef<HTMLElement>(null)
  // A new plan starts without a selection.
  const index = picked ? clips.indexOf(picked) : -1
  const result = index < 0 ? undefined : inspectPlan(farm, clips, index)

  useEffect(() => {
    if (index < 0 || !list.current || !panel.current) return
    const row = list.current.children[index]
    row.scrollIntoView({ block: 'nearest' })
    // Bring the details above the sticky buttons, but never push the chosen row out of view.
    const content = panel.current.closest('.menuContent')
    const actions = content?.querySelector('.previewActions')
    if (!content || !actions) return
    const hidden =
      panel.current.getBoundingClientRect().bottom - actions.getBoundingClientRect().top
    const room = () => row.getBoundingClientRect().top - content.getBoundingClientRect().top
    // Scroll the list first when the row is above the viewport, so the details stay put.
    list.current.scrollTop += Math.min(0, room())
    content.scrollTop += Math.min(Math.max(0, hidden), room())
  }, [index])

  function focus(i: number) {
    list.current?.querySelectorAll('input')[i]?.focus({ preventScroll: true })
  }
  function onKeyDown(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const next = jump(e.key, index, clips.length)
    if (next === undefined) return
    e.preventDefault()
    setPicked(clips[next])
    focus(next)
  }
  return (
    <>
      {clips.some((c) => c.step.machineId) && (
        <MachineTimeline
          clips={clips}
          inspect={(i) => {
            setPicked(clips[i])
            focus(i)
          }}
        />
      )}
      <fieldset onKeyDown={onKeyDown}>
        <legend>Choose an action to inspect the farm at that point.</legend>
        <ol className="previewSteps" ref={list}>
          {clips.map((clip, i) => (
            <PlannedAction
              key={i}
              name={name}
              clip={clip}
              balance={clips[i - 1]?.step.state.balance ?? farm.balance}
              checked={i === index}
              together={!!result && i !== index && i >= result.first && i <= result.last}
              pick={setPicked}
            />
          ))}
        </ol>
      </fieldset>
      {result && (
        <section className="previewInspect" ref={panel} aria-labelledby={name + 'title'}>
          <header>
            <div role="status">
              <h3 id={name + 'title'}>
                After{' '}
                <span className="previewWord">
                  {result.first === result.last ? 'action ' : 'actions '}
                </span>
                {result.first + 1}
                {result.first !== result.last && '–' + (result.last + 1)} of {clips.length}
              </h3>
              <small>
                Day {result.previousDay !== result.day && result.previousDay + ' → '}
                {result.day}
                {result.first !== result.last && ' · Finish together'}
              </small>
              <span className="sr-only">{describe(result)}</span>
            </div>
            <button
              className="icon"
              aria-label="Previous action"
              // Stay focusable at either end, so keyboard focus is never lost.
              aria-disabled={index === 0}
              onClick={() => index > 0 && setPicked(clips[index - 1])}
            >
              <ChevronLeft />
            </button>
            <button
              className="icon"
              aria-label="Next action"
              aria-disabled={index === clips.length - 1}
              onClick={() => index < clips.length - 1 && setPicked(clips[index + 1])}
            >
              <ChevronRight />
            </button>
            <button
              className="icon"
              aria-label="Close action details"
              onClick={() => {
                focus(index)
                setPicked(undefined)
              }}
            >
              <X />
            </button>
          </header>
          <dl>
            {result.totals.map(({ label, now, change, difference }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {now}
                  {difference && (
                    <span className={change < 0 ? 'cost' : 'gain'}>{' ' + difference}</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <table>
            <thead>
              <tr>
                <th scope="col">Field</th>
                {factLabels.map((label) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.fields.map(({ name, active, added, values }, i) => (
                <tr key={i} data-active={active}>
                  <th scope="row">
                    {name}
                    {added && <small>New</small>}
                  </th>
                  {values.map(({ label, now, was }) => (
                    <td key={label}>
                      {now}
                      {was !== undefined && (
                        <small>
                          <span className="sr-only"> was </span>
                          <s>{was}</s>
                        </small>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  )
}

type ActionProps = {
  name: string
  clip: Clip
  balance: number
  checked: boolean
  together: boolean
  pick: (clip: Clip) => void
}
// Plans can hold hundreds of actions. Only repaint the rows whose selection changed.
const PlannedAction = memo(function PlannedAction({
  name,
  clip,
  balance,
  checked,
  together,
  pick,
}: ActionProps) {
  const { step, move } = clip
  const field = step.vehicle?.to ?? step.state.fields[step.field]
  const spent = balance - step.state.balance
  return (
    <li className={step.error ? 'problem' : undefined} data-together={together}>
      <label>
        <input type="radio" name={name} checked={checked} onChange={() => pick(clip)} />
        <span className="previewLine">
          {move && move.line !== step.line && (
            <>
              L{move.line}
              <br />
            </>
          )}
          {step.line > 0 ? 'L' + step.line : '—'}
        </span>
        <span>
          {step.program && (
            <small>
              {[field.name, step.machineName, step.program].filter(Boolean).join(' · ')}
              {step.planName && step.planName !== step.program && ' ← ' + step.planName}
              {!!step.planLine && ' L' + step.planLine}
            </small>
          )}
          {clip.waitReason && <small className="warning">Queued · {clip.waitReason}</small>}
          {move && (
            <small>
              Move {move.value} to {position(field) * STEP_LENGTH} m
              {spent > 0 && !step.care && ' · Seed −' + money(spent)}
            </small>
          )}
          {step.message}
        </span>
        <time>{clockTime(field.minutes)}</time>
      </label>
    </li>
  )
})
