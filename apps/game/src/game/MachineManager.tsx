import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Clock3,
  Coins,
  FileCode2,
  Fuel,
  Gauge,
  Link2,
  LockKeyhole,
  MapPin,
  MoveHorizontal,
  Pencil,
  Play,
  Plus,
  Route,
  ShoppingCart,
  Sprout,
  Tractor,
  Unlink,
  Wheat,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react'
import { cropInfo } from './crops'
import {
  hasWide,
  MAX_NAME,
  money,
  names,
  passMinutes,
  REFILL_MINUTES,
  seedReserve,
  SHIFT_MINUTES,
  TANK_LITRES,
  tractorModels,
  tractors,
  type Farm,
  type Field,
  type Program,
  type TractorModel,
} from './farm'
import {
  bayTravel,
  harvesterCrops,
  harvesterIds,
  harvesterNames,
  isHarvester,
  machineSpecs,
  serviceCost,
  serviceInterval,
  serviceMinutes,
  type Harvester,
} from './harvesters'
import { languages } from './language'
import {
  buyMachine,
  machinePrice,
  machines,
  MAX_EXTRA_MACHINES,
  renameMachine,
  tractorId,
  transferTractor,
  type Machine,
} from './machines'
import { countLines, programLanguage } from './programLibrary'
import { ScriptIcon } from './ScriptIcon'
import './machineManager.css'

export type MachineManagerProps = {
  farm: Farm
  field: Field
  programs: Program[]
  busy: boolean
  trade: (change: (farm: Farm) => Farm, message: string) => void
  select: (machineId: string) => void
  create: (machineId: string) => void
  openFile: (name: string, machineId: string) => void
  assign: (name: string, machineId: string, enabled: boolean) => void
  selectedId?: string
}

type MachineModel = TractorModel | Harvester
type RosterFilter = 'all' | 'tractor' | 'harvester'

function isTractorModel(model: MachineModel): model is TractorModel {
  return Object.hasOwn(tractors, model)
}

function modelImage(model: MachineModel): string {
  return isTractorModel(model) ? tractors[model].preview : '/farm/harvesters/' + model + '.webp'
}

function modelTitle(model: MachineModel): string {
  return isTractorModel(model) ? tractors[model].code : harvesterNames[model]
}

function modelSubtitle(model: MachineModel): string {
  return isTractorModel(model) ? tractors[model].role + ' tractor' : 'Self-propelled harvester'
}

function scriptKind(program: Program, byId: Map<string, Machine>): 'tractor' | 'harvester' | 'any' {
  if (program.machines?.length) return byId.get(program.machines[0])?.kind ?? 'any'
  const source = program.draft ?? program.code
  const usesHarvester = /\bharvester\./.test(source)
  const usesTractor = /\btractor\./.test(source)
  if (usesHarvester && !usesTractor) return 'harvester'
  if (usesTractor && !usesHarvester) return 'tractor'
  return 'any'
}

function defaultMachineId(roster: Machine[], field: Field, selectedId?: string): string {
  if (selectedId && roster.some((m) => m.id === selectedId)) return selectedId
  const currentPrimary = tractorId(field)
  if (roster.some((m) => m.id === currentPrimary)) return currentPrimary
  return roster[0]?.id ?? ''
}

function plural(count: number, singular: string, pluralWord = singular + 's') {
  return count + ' ' + (count === 1 ? singular : pluralWord)
}

function SpecRow({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon
  label: string
  children: ReactNode
}) {
  return (
    <div className="mmSpecRow">
      <dt>
        <Icon aria-hidden="true" />
        {label}
      </dt>
      <dd>{children}</dd>
    </div>
  )
}

export function MachineManager({
  farm,
  field,
  programs,
  busy,
  trade,
  select,
  create,
  openFile,
  assign,
  selectedId,
}: MachineManagerProps) {
  const idPrefix = useId()
  const roster = useMemo(() => machines(farm), [farm])
  const byId = useMemo(() => new Map(roster.map((m) => [m.id, m])), [roster])
  const fieldsById = useMemo(() => new Map(farm.fields.map((f) => [f.id, f])), [farm.fields])

  const [selected, setSelected] = useState(() => defaultMachineId(roster, field, selectedId))
  const [filter, setFilter] = useState<RosterFilter>('all')
  const [buying, setBuying] = useState(false)

  const [renaming, setRenaming] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [renameError, setRenameError] = useState('')
  const renameInputRef = useRef<HTMLInputElement>(null)
  const renameTriggerRef = useRef<HTMLButtonElement>(null)

  // Transfer target field
  const [transferTarget, setTransferTarget] = useState<number>()

  // Keep refs for keyboard navigation and post-buy focus
  const rosterRefs = useRef(new Map<string, HTMLButtonElement | null>())
  const pendingScrollId = useRef<string | null>(null)
  const lastPropSelectedId = useRef(selectedId)

  // Sync only when parent passes a different selectedId prop (never clobber user clicks or post-buy selection)
  useEffect(() => {
    if (selectedId === lastPropSelectedId.current) return
    lastPropSelectedId.current = selectedId
    if (selectedId && byId.has(selectedId)) {
      setSelected(selectedId)
      setBuying(false)
    }
  }, [selectedId, byId])

  const active = byId.get(selected) ?? byId.get(tractorId(field)) ?? roster[0]

  // Scroll newly purchased unit into view once rendered in the roster
  useEffect(() => {
    if (!pendingScrollId.current) return
    const btn = rosterRefs.current.get(pendingScrollId.current)
    if (btn) {
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      btn.focus({ preventScroll: true })
      pendingScrollId.current = null
    }
  }, [roster, active?.id])

  // Focus rename input when opened
  useEffect(() => {
    if (!renaming) return
    const input = renameInputRef.current
    if (!input) return
    input.focus()
    input.select()
  }, [renaming])

  // Reset transient inline forms when switching active machine
  useEffect(() => {
    setRenaming(false)
    setRenameError('')

    if (active?.kind === 'tractor') {
      const other = farm.fields.find((f) => f.id !== active.fieldId)
      setTransferTarget(other?.id)
    } else {
      setTransferTarget(undefined)
    }
  }, [active?.id, active?.fieldId, active?.kind, farm.fields])

  const tractorUnits = useMemo(() => roster.filter((m) => m.kind === 'tractor'), [roster])
  const harvesterUnits = useMemo(() => roster.filter((m) => m.kind === 'harvester'), [roster])
  const visibleRoster = useMemo(
    () => (filter === 'all' ? roster : roster.filter((m) => m.kind === filter)),
    [filter, roster],
  )

  const machinePrograms = useMemo(() => programs.filter((p) => p.role === 'machine'), [programs])

  const linkedCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const p of machinePrograms) {
      for (const id of p.machines ?? []) {
        counts.set(id, (counts.get(id) ?? 0) + 1)
      }
    }
    return counts
  }, [machinePrograms])

  const hasCustomName = Boolean(active && farm.machineNames?.[active.id])
  const defaultActiveName = useMemo(() => {
    if (!active) return ''
    if (!hasCustomName) return active.name
    return (
      machines({ ...farm, machineNames: undefined }).find((m) => m.id === active.id)?.name ??
      active.name
    )
  }, [active, farm, hasCustomName])

  if (!active) {
    return (
      <div className="machineManager">
        <p className="mmMuted">No machines available on this farm.</p>
      </div>
    )
  }

  const activeField = active.kind === 'tractor' ? fieldsById.get(active.fieldId) : undefined
  const shiftLeft = Math.max(0, SHIFT_MINUTES - active.minutes)
  const serviceLeft =
    active.metres && !(active.metres % serviceInterval)
      ? 0
      : serviceInterval - (active.metres % serviceInterval)
  // Transfer calculations for active tractor
  const otherFields =
    active.kind === 'tractor' ? farm.fields.filter((f) => f.id !== active.fieldId) : []
  const resolvedTransferField = otherFields.find((f) => f.id === transferTarget) ?? otherFields[0]
  const targetPrimary = resolvedTransferField
    ? roster.find(
        (m) => m.kind === 'tractor' && m.primary && m.fieldId === resolvedTransferField.id,
      )
    : undefined

  let transferReason = ''
  if (active.kind === 'tractor') {
    if (busy) {
      transferReason = 'Finish or stop the current run before transferring.'
    } else if (!resolvedTransferField) {
      transferReason = 'Buy another field in the Shop to transfer tractors between garages.'
    } else if (!active.parked) {
      transferReason =
        'Run tractor.park() to return this tractor to its garage before transferring.'
    } else if (active.primary && targetPrimary && !targetPrimary.parked) {
      transferReason =
        'Park ' +
        targetPrimary.name +
        ' on ' +
        resolvedTransferField.name +
        ' before swapping garages.'
    } else {
      try {
        transferTractor(farm, active.id, resolvedTransferField.id)
      } catch (e) {
        transferReason = (e as Error).message
      }
    }
  }

  function chooseMachine(id: string) {
    setSelected(id)
    setBuying(false)
  }

  function chooseFilter(next: RosterFilter) {
    setFilter(next)
    if (next !== 'all' && !buying && active.kind !== next) {
      const first = roster.find((m) => m.kind === next)
      if (first) setSelected(first.id)
    }
  }

  function handleRosterKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (!visibleRoster.length) return
    const key = e.key
    if (
      key !== 'ArrowDown' &&
      key !== 'ArrowUp' &&
      key !== 'ArrowRight' &&
      key !== 'ArrowLeft' &&
      key !== 'Home' &&
      key !== 'End'
    ) {
      return
    }
    const focused = document.activeElement
    const index = visibleRoster.findIndex((m) => rosterRefs.current.get(m.id) === focused)
    if (index === -1) return
    e.preventDefault()
    let nextIndex = index
    if (key === 'Home') nextIndex = 0
    else if (key === 'End') nextIndex = visibleRoster.length - 1
    else if (key === 'ArrowDown' || key === 'ArrowRight') {
      nextIndex = (index + 1) % visibleRoster.length
    } else {
      nextIndex = (index - 1 + visibleRoster.length) % visibleRoster.length
    }
    const nextMachine = visibleRoster[nextIndex]
    chooseMachine(nextMachine.id)
    rosterRefs.current.get(nextMachine.id)?.focus()
  }

  function startRename() {
    if (busy) return
    setDraftName(active.name)
    setRenameError('')
    setRenaming(true)
  }

  function cancelRename() {
    setRenaming(false)
    setRenameError('')
    renameTriggerRef.current?.focus()
  }

  function submitRename(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const trimmed = draftName.trim()
    if (!trimmed) {
      setRenameError('Enter a name for this machine.')
      return
    }
    if (trimmed.length > MAX_NAME) {
      setRenameError('Keep names to ' + MAX_NAME + ' characters or fewer.')
      return
    }
    if (trimmed === active.name) {
      cancelRename()
      return
    }
    try {
      renameMachine(farm, active.id, trimmed)
    } catch (err) {
      setRenameError((err as Error).message)
      return
    }
    const oldName = active.name
    const machineId = active.id
    setRenaming(false)
    setRenameError('')
    trade((f) => renameMachine(f, machineId, trimmed), oldName + ' renamed to ' + trimmed)
    renameTriggerRef.current?.focus()
  }

  function handleTransfer() {
    if (busy || !resolvedTransferField || transferReason) return
    const machineId = active.id
    const targetId = resolvedTransferField.id
    const message =
      active.primary && targetPrimary
        ? active.name +
          ' swapped to ' +
          resolvedTransferField.name +
          ' (' +
          targetPrimary.name +
          ' moved to ' +
          (activeField?.name ?? field.name) +
          ')'
        : active.name + ' transferred to ' + resolvedTransferField.name
    trade((f) => transferTractor(f, machineId, targetId), message)
  }

  const activeTractorSpec = active.kind === 'tractor' ? tractors[active.model] : undefined
  const activeHarvesterSpec = active.kind === 'harvester' ? machineSpecs[active.model] : undefined
  const activeHarvesterCrops = active.kind === 'harvester' ? harvesterCrops(active.model) : []

  const renameErrorId = idPrefix + '-rename-error'
  const transferReasonId = idPrefix + '-transfer-reason'
  const transferSelectId = idPrefix + '-transfer-field'

  return (
    <div className="machineManager">
      <header className="mmTopBar">
        <div className="mmSummary">
          <div className="mmFleetMeta">
            <span className="mmCount">
              <Tractor aria-hidden="true" />
              {plural(tractorUnits.length, 'tractor')}
            </span>
            <span aria-hidden="true" className="mmDot">
              ·
            </span>
            <span className="mmCount">
              <Wheat aria-hidden="true" />
              {plural(harvesterUnits.length, 'harvester')}
            </span>
          </div>
          <div className="mmFilters" role="group" aria-label="Filter machines">
            {(
              [
                ['all', 'All', roster.length],
                ['tractor', 'Tractors', tractorUnits.length],
                ['harvester', 'Harvesters', harvesterUnits.length],
              ] as const
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                className="mmFilterBtn"
                aria-pressed={filter === key}
                onClick={() => chooseFilter(key)}
              >
                {label} <span>{count}</span>
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          className={buying ? 'smallButton mmBuyToggle' : 'primary smallButton mmBuyToggle'}
          aria-pressed={buying}
          onClick={() => setBuying(!buying)}
        >
          {buying ? (
            <>
              <ArrowLeft aria-hidden="true" /> Back to {active.name}
            </>
          ) : (
            <>
              <Plus aria-hidden="true" /> Buy extra unit
            </>
          )}
        </button>
      </header>

      <div className="mmLayout">
        <section className="mmRosterSection" aria-label="Owned machines">
          <div
            className="mmRoster"
            role="group"
            aria-label="Physical machines"
            onKeyDown={handleRosterKeyDown}
          >
            {visibleRoster.map((unit) => {
              const unitField =
                unit.fieldId !== undefined ? fieldsById.get(unit.fieldId) : undefined
              const scriptCount = linkedCounts.get(unit.id) ?? 0
              const isSelected = !buying && unit.id === active.id
              return (
                <button
                  key={unit.id}
                  ref={(el) => {
                    rosterRefs.current.set(unit.id, el)
                  }}
                  type="button"
                  className="mmCard"
                  aria-pressed={isSelected}
                  onClick={() => chooseMachine(unit.id)}
                >
                  <div className="mmCardThumb">
                    <img src={modelImage(unit.model)} alt="" />
                    <span
                      className="mmStatusDot"
                      data-parked={unit.parked}
                      title={unit.parked ? 'Parked in bay' : 'In field'}
                    />
                  </div>
                  <div className="mmCardBody">
                    <div className="mmCardTitle">
                      <b>{unit.name}</b>
                      <span className="mmSlotTag" data-primary={unit.primary}>
                        {unit.primary ? 'Primary' : 'Extra'}
                      </span>
                    </div>
                    <div className="mmCardMeta">
                      <span>{modelTitle(unit.model)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{unitField ? unitField.name : 'All fields'}</span>
                    </div>
                    <div className="mmCardFooter">
                      <span className="mmCardStat">
                        {Math.max(0, SHIFT_MINUTES - unit.minutes)} min left
                      </span>
                      <span className="mmCardStat" data-has-scripts={scriptCount > 0}>
                        {scriptCount ? plural(scriptCount, 'script') : 'No scripts'}
                      </span>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        {buying ? (
          <MachineOrder
            farm={farm}
            field={field}
            active={active}
            busy={busy}
            trade={trade}
            cancel={() => setBuying(false)}
            bought={(added) => {
              if (filter !== 'all' && filter !== added.kind) setFilter('all')
              chooseMachine(added.id)
              pendingScrollId.current = added.id
            }}
          />
        ) : (
          <section className="mmPanel mmDetailPanel" aria-label={active.name + ' details'}>
            <div className="mmHero">
              <div className="mmStage mmHeroStage">
                <img src={modelImage(active.model)} alt="" />
              </div>

              <div className="mmHeroInfo">
                <div className="mmBadges">
                  <span className="mmBadge" data-tone={active.primary ? 'primary' : 'extra'}>
                    {active.primary ? 'Primary' : 'Extra unit'}
                  </span>
                  <span className="mmBadge" data-tone={active.parked ? 'parked' : 'active'}>
                    <i aria-hidden="true" />
                    {active.parked ? 'Parked' : 'In field'}
                  </span>
                  <span className="mmIdPill" title="Stable machine ID for scripts">
                    {active.id}
                  </span>
                </div>

                {renaming ? (
                  <form
                    className="mmRenameForm"
                    onSubmit={submitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault()
                        e.stopPropagation()
                        cancelRename()
                      }
                    }}
                  >
                    <label className="mmSrOnly" htmlFor={idPrefix + '-rename'}>
                      Machine name
                    </label>
                    <input
                      ref={renameInputRef}
                      id={idPrefix + '-rename'}
                      type="text"
                      maxLength={MAX_NAME}
                      value={draftName}
                      disabled={busy}
                      aria-invalid={!!renameError}
                      aria-describedby={renameError ? renameErrorId : undefined}
                      onChange={(e) => {
                        setDraftName(e.target.value)
                        if (renameError) setRenameError('')
                      }}
                    />
                    <div className="mmRenameActions">
                      <button type="submit" className="smallButton primary" disabled={busy}>
                        <Check aria-hidden="true" /> Save
                      </button>
                      {hasCustomName && (
                        <button
                          type="button"
                          className="smallButton"
                          disabled={busy}
                          onClick={() => {
                            const oldName = active.name
                            const machineId = active.id
                            const resetTo = defaultActiveName
                            setRenaming(false)
                            setRenameError('')
                            trade(
                              (f) => renameMachine(f, machineId, resetTo),
                              oldName + ' reset to ' + resetTo,
                            )
                            renameTriggerRef.current?.focus()
                          }}
                        >
                          Reset ({defaultActiveName})
                        </button>
                      )}
                      <button type="button" className="smallButton" onClick={cancelRename}>
                        <X aria-hidden="true" /> Cancel
                      </button>
                    </div>
                    {renameError ? (
                      <p className="warning mmInlineAlert" id={renameErrorId} role="alert">
                        {renameError}
                      </p>
                    ) : (
                      <small className="mmMuted">
                        Calls using {active.id} keep working. Update any plans that use the old
                        name.
                      </small>
                    )}
                  </form>
                ) : (
                  <div className="mmTitleRow">
                    <h2 aria-live="polite">{active.name}</h2>
                    <button
                      ref={renameTriggerRef}
                      type="button"
                      className="quiet mmIconBtn"
                      disabled={busy}
                      aria-label={'Rename ' + active.name}
                      onClick={startRename}
                    >
                      <Pencil aria-hidden="true" /> Rename
                    </button>
                  </div>
                )}

                <p className="mmIdentityLine">
                  <strong>{modelTitle(active.model)}</strong> · {modelSubtitle(active.model)} ·{' '}
                  {activeField ? (
                    <>
                      <MapPin aria-hidden="true" className="mmInlineIcon" />
                      {activeField.name}
                      {activeField.id === field.id ? ' (active field)' : ''}
                    </>
                  ) : (
                    <>
                      <MapPin aria-hidden="true" className="mmInlineIcon" />
                      Shared farm bay · All fields
                    </>
                  )}
                </p>

                {activeHarvesterSpec && (
                  <p className="mmCropsLine">
                    {activeHarvesterCrops.map((c) => cropInfo[c].name).join(' · ')}
                  </p>
                )}

                <div className="mmHeroActions">
                  {linkedCounts.has(active.id) && (
                    <button
                      type="button"
                      className="primary smallButton"
                      disabled={busy}
                      onClick={() => select(active.id)}
                    >
                      <Play aria-hidden="true" /> Select &amp; test
                    </button>
                  )}
                  <button
                    type="button"
                    className={linkedCounts.has(active.id) ? 'smallButton' : 'smallButton primary'}
                    disabled={busy}
                    onClick={() => create(active.id)}
                  >
                    <Plus aria-hidden="true" /> New script
                  </button>
                </div>
              </div>
            </div>

            {/* Live telemetry & model capacity */}
            <div className="mmGauges">
              <div className="mmGauge">
                <div className="mmGaugeLabel">
                  <Clock3 aria-hidden="true" /> Shift left
                </div>
                <b>
                  {shiftLeft} <span>/ {SHIFT_MINUTES} min</span>
                </b>
                <meter
                  min={0}
                  max={SHIFT_MINUTES}
                  value={shiftLeft}
                  aria-label="Shift time remaining"
                />
              </div>

              <div className="mmGauge">
                <div className="mmGaugeLabel">
                  <Fuel aria-hidden="true" /> Fuel tank
                </div>
                <b>
                  {active.fuel} <span>/ {active.tank} L</span>
                </b>
                <meter min={0} max={active.tank} value={active.fuel} aria-label="Fuel remaining" />
              </div>

              {active.kind === 'tractor' && activeTractorSpec ? (
                <div className="mmGauge">
                  <div className="mmGaugeLabel">
                    <Wrench aria-hidden="true" /> Tool &amp; speed
                  </div>
                  <b>{names[active.tool]}</b>
                  <small>
                    {activeField
                      ? passMinutes({ ...activeField, tractor: active.model })
                      : activeTractorSpec.pass}{' '}
                    min/pass · {activeTractorSpec.fuel} L/pass · {active.metres} m
                  </small>
                </div>
              ) : (
                <div className="mmGauge">
                  <div className="mmGaugeLabel">
                    <Wrench aria-hidden="true" /> Service in
                  </div>
                  <b>{serviceLeft} m</b>
                  <small>
                    {active.metres} m total · {money(serviceCost)} / {serviceMinutes}m
                  </small>
                </div>
              )}
            </div>

            <div className="mmSpecsBar">
              {active.kind === 'tractor' && activeTractorSpec ? (
                <>
                  <span>
                    <Gauge aria-hidden="true" /> {activeTractorSpec.hp} HP
                  </span>
                  <span>
                    <Route aria-hidden="true" /> {activeTractorSpec.travel}m travel ·{' '}
                    {activeTractorSpec.attach}m hitch
                  </span>
                  <span>
                    <MoveHorizontal aria-hidden="true" />{' '}
                    {activeField && hasWide({ ...activeField, tractor: active.model })
                      ? 'Two-row wide active'
                      : activeTractorSpec.wide
                        ? 'Wide-ready'
                        : 'Single row'}
                  </span>
                  {activeField?.turbo && <span>Engine upgrade active</span>}
                  {activeField?.drill && <span>Direct drill active</span>}
                </>
              ) : activeHarvesterSpec ? (
                <>
                  <span>
                    <Clock3 aria-hidden="true" /> {activeHarvesterSpec.pass} min / 40 m row
                  </span>
                  <span>
                    <Fuel aria-hidden="true" /> {activeHarvesterSpec.fuel} L / row
                  </span>
                  <span>
                    <Route aria-hidden="true" /> {bayTravel} min bay travel each way
                  </span>
                </>
              ) : null}
            </div>

            <MachineJobs
              key={active.id}
              active={active}
              byId={byId}
              machinePrograms={machinePrograms}
              busy={busy}
              openFile={openFile}
              assign={assign}
            />

            {/* Transfer & Custody */}
            <section className="mmSection" aria-labelledby={idPrefix + '-transfer-heading'}>
              <div className="mmSectionHead">
                <div>
                  <h3 id={idPrefix + '-transfer-heading'}>
                    <ArrowLeftRight aria-hidden="true" />{' '}
                    {active.kind === 'tractor' ? 'Garage transfer' : 'Field deployment'}
                  </h3>
                </div>
                {active.kind === 'tractor' && <span className="mmFreeTag">Free</span>}
              </div>

              {active.kind === 'harvester' ? (
                <p className="mmCustodyNote">
                  This machine can work on any owned field from its farm bay. Linked scripts stay
                  attached to {active.name} ({active.id}).
                </p>
              ) : (
                <div className="mmTransferBox">
                  {otherFields.length > 0 && resolvedTransferField ? (
                    <>
                      <div className="mmTransferControls">
                        <label htmlFor={transferSelectId}>
                          {active.primary ? 'Swap garage with' : 'Move to garage'}
                          <select
                            id={transferSelectId}
                            value={resolvedTransferField.id}
                            disabled={busy}
                            onChange={(e) => {
                              setTransferTarget(Number(e.target.value))
                            }}
                          >
                            {otherFields.map((f) => {
                              const primary = roster.find(
                                (m) => m.kind === 'tractor' && m.primary && m.fieldId === f.id,
                              )
                              return (
                                <option key={f.id} value={f.id}>
                                  {f.name}
                                  {active.primary && primary ? ' (' + primary.name + ')' : ''}
                                </option>
                              )
                            })}
                          </select>
                        </label>
                        <button
                          type="button"
                          className="smallButton"
                          disabled={!!transferReason}
                          aria-describedby={transferReason ? transferReasonId : undefined}
                          onClick={handleTransfer}
                        >
                          <ArrowLeftRight aria-hidden="true" />
                          {active.primary ? 'Swap garages' : 'Transfer tractor'}
                        </button>
                      </div>

                      <p className="mmCustodyNote">
                        {active.primary && targetPrimary ? (
                          <>
                            Swaps <strong>{active.name}</strong> and{' '}
                            <strong>{targetPrimary.name}</strong> between{' '}
                            {activeField?.name ?? field.name} and {resolvedTransferField.name}. Each
                            tractor keeps its scripts, tool, fuel and shift. Plans and upgrades stay
                            with the field.
                          </>
                        ) : (
                          <>
                            Moves <strong>{active.name}</strong> to {resolvedTransferField.name}.{' '}
                            The tractor keeps its scripts, tool, fuel and shift. Plans and upgrades
                            stay with the field.
                          </>
                        )}
                      </p>
                    </>
                  ) : null}

                  {transferReason && (
                    <p className="warning mmInlineAlert" id={transferReasonId}>
                      <LockKeyhole aria-hidden="true" />
                      {transferReason}
                    </p>
                  )}
                </div>
              )}
            </section>
          </section>
        )}
      </div>
    </div>
  )
}

function MachineOrder({
  farm,
  field,
  active,
  busy,
  trade,
  cancel,
  bought,
}: Pick<MachineManagerProps, 'farm' | 'field' | 'trade' | 'busy'> & {
  active: Machine
  cancel: () => void
  bought: (unit: Machine) => void
}) {
  const buyReasonId = useId()
  const buyFieldSelectId = useId()
  const [buyModel, setBuyModel] = useState<MachineModel>(active.model)
  const [buyFieldId, setBuyFieldId] = useState(active.fieldId ?? field.id)
  const resolvedBuyField = farm.fields[buyFieldId] ?? field
  const unlockedTractors = tractorModels.filter((model) => farm.ownedTractors.includes(model))
  const unlockedHarvesters = harvesterIds.filter((kind) => farm.ownedHarvesters.includes(kind))
  const lockedCount =
    tractorModels.length + harvesterIds.length - unlockedTractors.length - unlockedHarvesters.length
  const extraCount = (farm.extraTractors?.length ?? 0) + (farm.extraHarvesters?.length ?? 0)
  const roster = machines(farm)
  const unitPrice = machinePrice(buyModel)
  const buySpecTractor = isTractorModel(buyModel) ? tractors[buyModel] : undefined
  const buySpecHarvester = isHarvester(buyModel) ? machineSpecs[buyModel] : undefined
  const buyCrops = isHarvester(buyModel) ? harvesterCrops(buyModel) : []
  let buyReason = ''
  let order: Farm | undefined
  if (busy) buyReason = 'Finish or stop the current run before buying equipment.'
  else {
    try {
      order = buyMachine(farm, buyModel, resolvedBuyField.id)
    } catch (e) {
      buyReason = (e as Error).message
    }
  }

  function handleBuy() {
    const next = order
    if (!next) return
    const added = machines(next).find((unit) => !roster.some((m) => m.id === unit.id))!
    const destination = added.kind === 'tractor' ? resolvedBuyField.name : 'the shared bay'
    trade(() => next, added.name + ' added to ' + destination + ' · −' + money(unitPrice))
    bought(added)
  }

  function models(type: string, Icon: LucideIcon, choices: MachineModel[]) {
    return (
      <div className="mmModelGroup">
        <h3>
          <Icon aria-hidden /> Unlocked {type.toLowerCase()}s
        </h3>
        <div className="mmModelGrid" role="group" aria-label={type + ' models'}>
          {choices.map((model) => (
            <button
              key={model}
              type="button"
              className="mmModelCard"
              aria-pressed={buyModel === model}
              onClick={() => setBuyModel(model)}
            >
              <img src={modelImage(model)} alt="" />
              <div className="mmModelCardText">
                <b>
                  {modelTitle(model)} {isTractorModel(model) && <em>· {tractors[model].role}</em>}
                </b>
                <small>{roster.filter((m) => m.model === model).length} in fleet</small>
                <strong>{money(machinePrice(model))}</strong>
              </div>
            </button>
          ))}
        </div>
      </div>
    )
  }
  return (
    <section className="mmPanel mmBuyPanel" aria-label="Buy extra machine">
      <div className="mmPanelHead">
        <div>
          <span className="mmEyebrow">
            Expand fleet · {extraCount} / {MAX_EXTRA_MACHINES} extra units
          </span>
          <h2>Buy extra unit</h2>
        </div>
        <div className="mmFunds" title="Available balance and protected seed reserve">
          <strong>
            <Coins aria-hidden="true" />
            {money(farm.balance)}
          </strong>
          <span>
            <Sprout aria-hidden="true" />
            {money(seedReserve(farm))} seed reserve
          </span>
        </div>
      </div>

      <div className="mmModelGroups">
        {models('Tractor', Tractor, unlockedTractors)}
        {models('Harvester', Wheat, unlockedHarvesters)}
      </div>

      <div className="mmBuyInspect">
        <div className="mmBuyPreview">
          <div className="mmStage">
            <img src={modelImage(buyModel)} alt="" />
          </div>
          <div className="mmBuyPreviewInfo">
            <span className="mmEyebrow">{modelSubtitle(buyModel)}</span>
            <h3>{modelTitle(buyModel)}</h3>
            {buySpecHarvester && (
              <p className="mmCropsLine">
                Harvests {buyCrops.map((c) => cropInfo[c].name).join(' · ')}
              </p>
            )}
            <dl className="mmSpecGrid">
              {buySpecTractor && isTractorModel(buyModel) ? (
                <>
                  <SpecRow icon={Gauge} label="Power">
                    {buySpecTractor.hp} HP
                  </SpecRow>
                  <SpecRow icon={Clock3} label="Pass time">
                    {resolvedBuyField.turbo && <s>{buySpecTractor.pass}</s>}{' '}
                    {passMinutes({ ...resolvedBuyField, tractor: buyModel })} min
                  </SpecRow>
                  <SpecRow icon={Fuel} label="Fuel & tank">
                    {buySpecTractor.fuel} L/pass · {TANK_LITRES} L
                  </SpecRow>
                  <SpecRow icon={Route} label="Travel / hitch">
                    {buySpecTractor.travel}m / {buySpecTractor.attach}m
                  </SpecRow>
                  <SpecRow icon={MoveHorizontal} label="Implements">
                    {buySpecTractor.wide
                      ? resolvedBuyField.wide
                        ? 'Two-row wide'
                        : 'Wide-ready'
                      : 'Single row'}
                  </SpecRow>
                  <SpecRow icon={Clock3} label="Daily shift">
                    {SHIFT_MINUTES} min · {REFILL_MINUTES} min refill
                  </SpecRow>
                </>
              ) : buySpecHarvester ? (
                <>
                  <SpecRow icon={Clock3} label="Row pass">
                    {buySpecHarvester.pass} min / 40 m
                  </SpecRow>
                  <SpecRow icon={Fuel} label="Fuel & tank">
                    {buySpecHarvester.fuel} L/row · {buySpecHarvester.tank} L
                  </SpecRow>
                  <SpecRow icon={Route} label="Bay travel">
                    {bayTravel} min each way
                  </SpecRow>
                  <SpecRow icon={Wrench} label="Service">
                    Every {serviceInterval} m ({serviceMinutes} min · {money(serviceCost)})
                  </SpecRow>
                  <SpecRow icon={MapPin} label="Coverage">
                    All owned fields
                  </SpecRow>
                  <SpecRow icon={Clock3} label="Daily shift">
                    {SHIFT_MINUTES} min · {REFILL_MINUTES} min refill
                  </SpecRow>
                </>
              ) : null}
            </dl>
          </div>
        </div>

        <div className="mmCheckout">
          {isTractorModel(buyModel) ? (
            <div className="mmFieldPick">
              <label htmlFor={buyFieldSelectId}>Assign garage</label>
              <select
                id={buyFieldSelectId}
                value={resolvedBuyField.id}
                disabled={busy}
                onChange={(e) => {
                  setBuyFieldId(Number(e.target.value))
                }}
              >
                {farm.fields.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.rows.length} rows)
                  </option>
                ))}
              </select>
              <small>
                Starts parked in {resolvedBuyField.name} with its own shift and tank. You can
                transfer extra tractors between fields anytime while parked.
              </small>
            </div>
          ) : (
            <small className="mmCheckoutNote">
              Starts parked in the shared farm bay with its own shift, tank and service counter.
              Runs concurrently with your other harvesters.
            </small>
          )}

          {buyReason && (
            <p className="warning mmInlineAlert" id={buyReasonId}>
              <LockKeyhole aria-hidden="true" />
              {buyReason}
            </p>
          )}

          <div className="mmCheckoutActions">
            <button
              type="button"
              className="primary mmBuySubmit"
              disabled={!!buyReason}
              aria-describedby={buyReason ? buyReasonId : undefined}
              onClick={handleBuy}
            >
              <ShoppingCart aria-hidden="true" />
              <span>
                Buy {modelTitle(buyModel)}
                {isTractorModel(buyModel) ? ' for ' + resolvedBuyField.name : ''}
              </span>
              <strong>{money(unitPrice)}</strong>
            </button>
            <button type="button" className="smallButton" onClick={cancel}>
              Cancel
            </button>
          </div>
          {lockedCount > 0 && (
            <small className="mmMuted">
              {plural(lockedCount, 'more model')} can be unlocked in the Equipment shop before
              buying duplicates here.
            </small>
          )}
        </div>
      </div>
    </section>
  )
}

function MachineJobs({
  active,
  byId,
  machinePrograms,
  busy,
  openFile,
  assign,
}: Pick<MachineManagerProps, 'busy' | 'openFile' | 'assign'> & {
  active: Machine
  byId: Map<string, Machine>
  machinePrograms: Program[]
}) {
  const idPrefix = useId()
  const [scriptError, setScriptError] = useState('')
  function handleAssign(name: string, enabled: boolean) {
    try {
      setScriptError('')
      assign(name, active.id, enabled)
    } catch (err) {
      setScriptError((err as Error).message)
    }
  }
  const linkedScripts = machinePrograms.filter((p) => p.machines?.includes(active.id))
  const availableScripts = machinePrograms.filter((p) => {
    if (p.machines?.includes(active.id)) return false
    const kind = scriptKind(p, byId)
    return kind === 'any' || kind === active.kind
  })

  return (
    <section className="mmSection" aria-labelledby={idPrefix + '-scripts-heading'}>
      <div className="mmSectionHead">
        <div>
          <h3 id={idPrefix + '-scripts-heading'}>
            <FileCode2 aria-hidden="true" /> Machine scripts
          </h3>
          <small>
            Linked routines run directly on {active.name} and can be called by name from field
            plans.
          </small>
        </div>
      </div>

      {scriptError && (
        <p className="warning mmInlineAlert" role="alert">
          {scriptError}
        </p>
      )}

      {linkedScripts.length > 0 ? (
        <ul className="mmScriptList" aria-label={'Scripts linked to ' + active.name}>
          {linkedScripts.map((program) => {
            const lang = programLanguage(program)
            const lines = countLines(program.draft ?? program.code)
            const otherMachineNames = (program.machines ?? [])
              .filter((id) => id !== active.id)
              .map((id) => byId.get(id)?.name ?? id)
            return (
              <li key={program.name} className="mmScriptRow" data-linked="true">
                <div className="mmScriptInfo">
                  <ScriptIcon language={lang} />
                  <div className="mmScriptText">
                    <div className="mmScriptName">
                      <b>{program.name}</b>
                      {program.draft !== undefined && (
                        <span className="mmDraftTag">Unsaved draft</span>
                      )}
                    </div>
                    <small>
                      {languages[lang].name} · {plural(lines, 'line')}
                      {otherMachineNames.length > 0 && ' · Also on ' + otherMachineNames.join(', ')}
                    </small>
                  </div>
                </div>
                <div className="mmScriptActions">
                  <button
                    type="button"
                    className="smallButton"
                    disabled={busy}
                    onClick={() => openFile(program.name, active.id)}
                  >
                    <Play aria-hidden="true" /> Open &amp; test
                  </button>
                  <button
                    type="button"
                    className="quiet mmUnlinkBtn"
                    disabled={busy}
                    aria-label={'Unlink ' + program.name + ' from ' + active.name}
                    onClick={() => handleAssign(program.name, false)}
                  >
                    <Unlink aria-hidden="true" /> Unlink
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="mmEmptyScripts">
          <p>
            No scripts linked to {active.name} yet.{' '}
            {availableScripts.length > 0
              ? 'Create a new script or link a compatible script below.'
              : 'Create a new script to automate this unit or call it from a field plan.'}
          </p>
        </div>
      )}

      {availableScripts.length > 0 && (
        <div className="mmAvailableBlock">
          <h4>Link existing {active.kind} script</h4>
          <ul className="mmScriptList" aria-label="Compatible scripts to link">
            {availableScripts.map((program) => {
              const lang = programLanguage(program)
              const linkedIds = program.machines ?? []
              const dormant = linkedIds.length === 0
              const linkedNames = linkedIds.map((id) => byId.get(id)?.name ?? id)
              return (
                <li key={program.name} className="mmScriptRow" data-linked="false">
                  <div className="mmScriptInfo">
                    <ScriptIcon language={lang} />
                    <div className="mmScriptText">
                      <div className="mmScriptName">
                        <b>{program.name}</b>
                        {dormant && <span className="mmDormantTag">Dormant</span>}
                      </div>
                      <small>
                        {languages[lang].name} ·{' '}
                        {dormant
                          ? 'Not linked to any machine'
                          : 'Linked to ' + linkedNames.join(', ')}
                      </small>
                    </div>
                  </div>
                  <div className="mmScriptActions">
                    <button
                      type="button"
                      className="smallButton"
                      disabled={busy}
                      aria-label={'Link ' + program.name + ' to ' + active.name}
                      onClick={() => handleAssign(program.name, true)}
                    >
                      <Link2 aria-hidden="true" /> Link
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
