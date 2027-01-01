import type { ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  Sprout,
  Sunrise,
  Truck,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Cargo, CropIcon } from './Business'
import { BuyerWin } from './BuyerPath'
import {
  currentRow,
  SECTIONS,
  position,
  STEP_LENGTH,
  money,
  names,
  needsWater,
  orderProgress,
  tractorName,
  tractors,
  needsFuel,
  REFILL_MINUTES,
} from './farm'
import { siteName } from './logistics'
import { calendar } from './crops'
import { cropInfo } from './market'
import type { useSimulation } from './useSimulation'

type Props = {
  sim: ReturnType<typeof useSimulation>
  wide: boolean
  setWide: (wide: boolean) => void
  action: string
  run: () => void
  next: () => void
  nextLabel: string
  choose: (id: number) => void
  advance?: () => void
  mission?: ReactNode
  open: (tab: 'fields' | 'contracts') => void
}

export function FieldView({
  sim,
  wide,
  setWide,
  action,
  run,
  next,
  nextLabel,
  choose,
  advance,
  mission,
  open,
}: Props) {
  const { field, farm, activities, running, mode, ready, fallback, changeView } = sim
  const model = tractors[field.tractor]
  const working = activities.find((a) => a.step.field === field.id)
  const { offer, count, total, ready: packed } = orderProgress(farm)
  const task = working?.step
  let label = field.last === -1 ? 'Parked' : 'In field'
  let operation = task?.program ?? 'Running…'
  if (mode === 'loading') {
    operation = 'Starting…'
  } else if (mode === 'paused') {
    label = operation = 'Paused'
  } else if (task?.kind === 'move') {
    label = 'Driving'
    operation = task.message
  } else if (task?.kind === 'drive') {
    label = 'Driving'
    operation = 'Driving to ' + field.name
  } else if (task?.kind === 'park') {
    label = 'Returning'
    operation = 'Returning to garage'
  } else if (task?.kind === 'attach' && task.value !== field.tool) {
    label = 'Hitching'
    operation = 'Garage · ' + names[task.state.fields[field.id].tool]
  } else if (task?.kind === 'work') {
    label = 'Working'
    operation = names[field.tool] + ' · Row ' + task.worked?.map((i) => i + 1).join('–')
  } else if (task) {
    label = 'Running'
  }
  return (
    <section
      className={cn('field', fallback && 'simple', sim.overview && 'overview')}
      aria-label="Farm simulation"
    >
      <canvas
        ref={sim.canvas}
        aria-label={field.name + ' and ' + tractorName(field)}
        className={cn(ready && !fallback && 'shown')}
      />
      {fallback && (
        <div className="substitute">
          <div className="soilpic" />
          <img src={field.tractor === 'a84' ? '/farm/rig.png' : model.preview} alt={model.code} />
        </div>
      )}
      <div className="vignette" />
      <div className="mission glass">
        {mission ?? (
          <button className="orderButton" onClick={() => open('contracts')}>
            <span className="eyebrow">
              <Truck size={16} />
              {offer?.name ?? 'Contracts'}
              <ChevronRight size={14} />
            </span>
            {offer ? (
              <>
                <span className="orderSummary">
                  <Cargo offer={offer} />
                  <b>{money(offer.reward)}</b>
                </span>
                <span className="progress">
                  <span className="meter">
                    <span style={{ width: (100 * count) / total + '%' }} />
                  </span>
                  <span>
                    {count}/{total} ·{' '}
                    {farm.contract?.due === farm.day ? 'Due today' : 'Due day ' + farm.contract?.due}
                  </span>
                </span>
              </>
            ) : (
              <b>
                {farm.missed && !farm.deliveries ? 'Find another buyer' : 'Ready for a new order'}
              </b>
            )}
          </button>
        )}
        {running ? (
          <span className="jobLink">
            <Sprout />
            {operation}
          </span>
        ) : (
          <button className="jobLink" onClick={next}>
            {packed ? <Check /> : <Sprout />}
            <span>{nextLabel}</span>
            <ArrowRight />
          </button>
        )}
        {!mission && <BuyerWin farm={farm} demo={sim.demo} open={() => open('contracts')} />}
      </div>
      {fallback && (
        <div className="rows" role="list" aria-label="Field rows">
          {field.rows.map((r, i) => (
            <div
              role="listitem"
              key={i}
              data-stage={r.state}
              className={cn(
                (task?.worked?.includes(i) ||
                  (task?.kind === 'move' && currentRow(task.state.fields[field.id]) === i)) &&
                  'moving',
              )}
            >
              <span>
                {i + 1}{' '}
                {r.crop && (
                  <>
                    <CropIcon crop={r.crop} />
                    {cropInfo[r.crop].name}
                  </>
                )}
              </span>
              <span>
                {r.progress
                  ? r.progress.sections.length + '/' + SECTIONS + ' sections'
                  : needsWater(r)
                    ? calendar(farm.day, farm.seed).rain
                      ? 'Rain tonight'
                      : 'Water now'
                    : r.state}
              </span>
            </div>
          ))}
        </div>
      )}
      {advance && (
        <button
          className="glass tomorrow"
          aria-label="Next day"
          title="Next day"
          disabled={!ready || running}
          onClick={advance}
        >
          <Sunrise size={17} />
          <span>Next day</span>
        </button>
      )}
      <button
        title={wide ? 'Exit full view' : 'Full view'}
        aria-label={wide ? 'Exit full view' : 'Full view'}
        className="glass icon expand"
        onClick={() => setWide(!wide)}
      >
        {wide ? <Minimize2 /> : <Maximize2 />}
      </button>
      {!fallback && (
        <div className="viewbar glass">
          <button aria-label="Zoom in" title="Zoom in" onClick={() => changeView('in')}>
            <Plus />
          </button>
          <button aria-label="Zoom out" title="Zoom out" onClick={() => changeView('out')}>
            <Minus />
          </button>
          <button
            aria-label="Follow tractor"
            title="Follow tractor"
            onClick={() => changeView('follow')}
          >
            <Crosshair />
          </button>
          <button
            aria-label="Field overview"
            title="Field overview"
            aria-pressed={sim.overview}
            onClick={() => changeView('overview')}
          >
            <MapIcon />
          </button>
        </div>
      )}
      <div className="machineControls">
        {farm.fields.length > 1 && (
          <div className="plots glass" role="group" aria-label="Switch fields">
            {farm.fields.length > 3 ? (
              <select
                aria-label="Select field"
                value={field.id}
                onChange={(e) => choose(Number(e.target.value))}
              >
                {farm.fields.map((f) => (
                  <option key={f.id} value={f.id}>
                    {siteName(f.id)} · {f.name}
                  </option>
                ))}
              </select>
            ) : (
              farm.fields.map((f) => (
                <button key={f.id} onClick={() => choose(f.id)} aria-pressed={f.id === field.id}>
                  {activities.some((a) => a.step.field === f.id) && <i />}
                  {f.name.split(' ')[0]}
                </button>
              ))
            )}
          </div>
        )}
        <button className="machine glass" onClick={() => open('fields')}>
          <img alt="" src={model.preview} />
          <span>
            <b>
              {field.name}
              {field.last !== -1 &&
                field.last !== 'entrance' &&
                ' · Row ' + (currentRow(field) + 1) + ' · ' + position(field) * STEP_LENGTH + ' m'}
              {(field.last === -1 || field.last === 'entrance') && (
                <span className="compactLocation">
                  · {field.last === -1 ? 'Garage' : 'Entrance'}
                </span>
              )}
              <ChevronDown size={14} />
            </b>
            <span className="muted">
              {tractorName(field)} · {names[field.tool]}
            </span>
            <span className="muted">
              Fuel {field.fuel} L ·{' '}
              {needsFuel(field) ? 'Refill +' + REFILL_MINUTES + ' min' : model.fuel + ' L/pass'}
            </span>
          </span>
          <span className="divide" />
          <span className="machineState">
            <i className={cn(working && 'live')} />
            {label}
          </span>
        </button>
      </div>
      {wide && (
        <button
          className="wideRun"
          aria-label={action}
          title={action}
          onClick={run}
          disabled={!ready}
          aria-disabled={mode === 'loading'}
        >
          {mode === 'running' ? <Pause /> : <Play />}
          <span>{action}</span>
        </button>
      )}
    </section>
  )
}
