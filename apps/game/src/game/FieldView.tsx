import type { ReactNode } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Scan,
  Link2,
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
  Volume2,
  VolumeX,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Cargo } from './Business'
import { BuyerWin } from './BuyerPath'
import {
  currentRow,
  position,
  STEP_LENGTH,
  money,
  names,
  orderProgress,
  tractors,
  needsFuel,
  REFILL_MINUTES,
} from './farm'
import { machineSpecs, harvesterNames } from './harvesters'
import { machineView, machines, primaryName, visibleMachine } from './machines'
import { harvestMachine } from './fieldWorld'
import { siteName } from './logistics'
import { FieldTable } from './FieldMap'
import { IncomeStallNotice } from './IncomeStall.tsx'
import { EventNotices } from './Events.tsx'
import { useTileGrid } from './TileGrid'
import type { useSimulation } from './useSimulation'

type Props = {
  sim: ReturnType<typeof useSimulation>
  wide: boolean
  setWide: (wide: boolean) => void
  playback?: { openField: boolean; toggle: () => void }
  action: string
  run: () => void
  next: () => void
  nextLabel: string
  /** Replaces the next-step button while the farm is idle. */
  objective?: ReactNode
  highlightAdvance?: boolean
  choose: (id: number) => void
  advance?: () => void
  status?: ReactNode
  navigation?: ReactNode
  manageMachines?: () => void
  mission?: ReactNode
  inspector?: ReactNode
  unlock?: ReactNode
  open: (tab: 'fields' | 'contracts' | 'programs') => void
  /** One-based rows of the current field to point out. */
  coachRows?: readonly number[]
}

export function FieldView({
  sim,
  wide,
  setWide,
  playback,
  action,
  run,
  next,
  nextLabel,
  objective,
  highlightAdvance,
  choose,
  advance,
  status,
  navigation,
  manageMachines,
  mission,
  inspector,
  unlock,
  open,
  coachRows,
}: Props) {
  const {
    field: tractorField,
    farm,
    activities,
    running,
    mode,
    ready,
    fallback,
    changeView,
    sound,
  } = sim
  const expanded = playback?.openField ?? wide
  const viewLabel = playback
    ? expanded
      ? 'Show workspace'
      : 'Open field'
    : wide
      ? 'Exit full view'
      : 'Full view'
  const muted = ready && sound.muted
  const soundLabel = muted ? 'Unmute game' : 'Mute game'
  const tiles = useTileGrid(sim, coachRows)
  const working =
    (sim.focusedId &&
      activities.find(
        (a) => a.step.field === tractorField.id && a.step.machineId === sim.focusedId,
      )) ||
    activities.find((a) => a.step.field === tractorField.id)
  const focus = working ? working.step.machineId : sim.focusedId
  const unit = focus ? visibleMachine(machines(farm), focus, tractorField.id) : undefined
  const field =
    working?.step.vehicle?.from ??
    (unit?.kind === 'tractor'
      ? machineView(farm, unit.id, tractorField.id).fields[tractorField.id]
      : unit
        ? {
            ...tractorField,
            last: -1,
            activeHarvester: unit.model,
            tool: 'harvester' as const,
            fuel: unit.fuel,
            minutes: unit.minutes,
          }
        : tractorField)
  const model = field.activeHarvester
    ? { ...tractors[field.tractor], ...machineSpecs[field.activeHarvester] }
    : tractors[field.tractor]
  const { offer, count, total, ready: packed } = orderProgress(farm)
  const task = working?.step
  const harvester =
    field.activeHarvester ??
    (field.tool === 'harvester' && task?.kind !== 'shuttle'
      ? harvestMachine(field, task?.worked?.[0], farm.ownedHarvesters)
      : undefined)
  const machine = harvester && (unit?.name ?? harvesterNames[harvester])
  const followLabel = sim.following
    ? 'Release camera'
    : machine
      ? 'Follow harvester'
      : 'Follow tractor'
  const preview = harvester ? '/farm/harvesters/' + harvester + '.webp' : model.preview
  let label = field.last === -1 ? 'Parked' : 'In field'
  let operation = task?.program ?? 'Running…'
  if (mode === 'loading') {
    operation = 'Starting…'
  } else if (mode === 'paused') {
    label = operation = 'Paused'
  } else if (task?.kind === 'move') {
    label = 'Driving'
    operation = task.message
  } else if (task?.kind === 'shuttle') {
    label = 'Hauling'
    operation = task.message
  } else if (task?.kind === 'drive') {
    label = 'Driving'
    operation = 'Driving to ' + field.name
  } else if (task?.kind === 'park') {
    label = field.last === -1 && task.yard ? 'Driving' : 'Returning'
    operation = task.yard ? 'Driving to spot ' + (task.yard.spot + 1) : 'Returning to parking'
  } else if (task?.kind === 'detach') {
    label = 'Unhitching'
    operation = 'Leaving the ' + names[field.tool].toLowerCase()
  } else if (task?.kind === 'attach' && task.value !== field.tool) {
    label = 'Hitching'
    operation =
      (task.yard ? 'Spot ' + (task.yard.spot + 1) : 'Parking') +
      ' · ' +
      names[task.vehicle?.to.tool ?? task.state.fields[field.id].tool]
  } else if (task?.kind === 'work') {
    label = 'Working'
    operation =
      (machine ?? names[field.tool]) + ' · Row ' + task.worked?.map((i) => i + 1).join('–')
  } else if (task) {
    label = 'Running'
  }
  return (
    <section
      className={cn(
        'field',
        fallback && 'simple',
        sim.overview && 'overview',
        tiles.enabled && 'withTiles',
      )}
      aria-label="Farm simulation"
    >
      <canvas
        ref={sim.canvas}
        aria-label={field.name + ' and ' + (unit?.name ?? machine ?? primaryName(farm, field))}
        className={cn(ready && !fallback && 'shown')}
        {...tiles.controls}
      />
      {fallback && (
        <div className="substitute">
          <div className="soilpic" />
          <img
            src={!harvester && field.tractor === 'a84' ? '/farm/rig.png' : preview}
            alt={machine ?? model.code}
          />
        </div>
      )}
      <div className="vignette" />
      {tiles.highlights}
      {tiles.overlay}
      {status}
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
                    {farm.contract?.due === farm.day
                      ? 'Due today'
                      : 'Due day ' + farm.contract?.due}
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
        ) : objective ? (
          objective
        ) : (
          <button className="jobLink" onClick={next}>
            {packed ? <Check /> : highlightAdvance ? <Sunrise /> : <Sprout />}
            <span>{nextLabel}</span>
            <ArrowRight />
          </button>
        )}
        {!mission && <EventNotices farm={farm} open={open} />}
        {!mission && <IncomeStallNotice farm={farm} open={open} />}
        {!mission && <BuyerWin farm={farm} demo={sim.demo} open={() => open('contracts')} />}
      </div>
      {fallback && (
        <FieldTable
          field={{ ...field, rows: tractorField.rows, stubble: tractorField.stubble }}
          farm={farm}
          task={task}
          coachRows={coachRows}
        />
      )}
      <div className="fieldActions">
        {advance && (
          <>
            <button
              className="glass icon"
              aria-label={soundLabel}
              title={soundLabel}
              onClick={() => sound.toggle('muted')}
            >
              {muted ? <VolumeX /> : <Volume2 />}
            </button>
            <button
              className="glass tomorrow"
              data-suggested={highlightAdvance || undefined}
              aria-label="Next day"
              title="Next day"
              disabled={!ready || running}
              onClick={advance}
            >
              <Sunrise size={17} />
              <span>Next day</span>
            </button>
          </>
        )}
        <button
          title={viewLabel}
          aria-label={viewLabel}
          className="glass icon"
          onClick={playback?.toggle ?? (() => setWide(!wide))}
        >
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      {!fallback && (
        <div className="viewbar glass">
          <button aria-label="Zoom in" title="Zoom in" onClick={() => changeView('in')}>
            <Plus />
          </button>
          <button aria-label="Zoom out" title="Zoom out" onClick={() => changeView('out')}>
            <Minus />
          </button>
          <button
            aria-label={followLabel}
            title={followLabel}
            aria-pressed={sim.following}
            onClick={sim.toggleFollow}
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
          {!mission && (
            <button
              aria-label="Overhead camera"
              title="Overhead camera"
              onClick={() => changeView('overhead')}
            >
              <Scan />
            </button>
          )}
          {tiles.button}
        </div>
      )}
      <div className="machineControls">
        {inspector}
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
        <div className={navigation ? 'farmDock glass' : 'contents'}>
          <button
            className={cn('machine', !navigation && 'glass')}
            onClick={manageMachines ?? (() => open('fields'))}
          >
            <img alt="" src={preview} />
            <span className="machineInfo">
              <b>
                {field.name}
                {field.last !== -1 &&
                  field.last !== 'entrance' &&
                  ' · Row ' +
                    (currentRow(field) + 1) +
                    ' · ' +
                    position(field) * STEP_LENGTH +
                    ' m'}
                {(field.last === -1 || field.last === 'entrance') && (
                  <span className="compactLocation">
                    ·{' '}
                    {task?.kind === 'shuttle'
                      ? 'Shuttle route'
                      : field.last === -1
                        ? 'Parked'
                        : 'Entrance'}
                  </span>
                )}
                <ChevronDown size={14} />
              </b>
              <span className="attachedTool" aria-live="polite" aria-atomic="true">
                <Link2 size={15} aria-hidden="true" />
                {machine ? 'Machine' : 'Attached'} <strong>{machine ?? names[field.tool]}</strong>
              </span>
              <span className="muted">
                {!field.activeHarvester && (unit?.name ?? primaryName(farm, field)) + ' · '}Fuel{' '}
                {field.fuel} L ·{' '}
                {(field.activeHarvester ? field.fuel < model.fuel : needsFuel(field))
                  ? 'Refill +' + REFILL_MINUTES + ' min'
                  : model.fuel + ' L/pass'}
              </span>
            </span>
            <span className="divide" />
            <span className="machineState">
              <i className={cn(working && 'live')} />
              {label}
            </span>
          </button>
          {navigation}
        </div>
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
      {unlock}
      <div className="fieldResize" role="status">
        <div className="game-panel">
          <img src="/menu/acreos.svg" width="180" height="56" alt="AcreOS" />
          <span className="pixel-label">Resizing field…</span>
          <div className="loading-track" aria-hidden="true" />
        </div>
      </div>
    </section>
  )
}
