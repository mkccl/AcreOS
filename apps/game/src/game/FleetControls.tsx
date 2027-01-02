import { useId, useMemo, useState, type ReactNode } from 'react'
import { Code2, FilePlus2, ListTree, MapPin, Tractor, Wheat } from 'lucide-react'
import { MAX_NAME, MAX_PROGRAMS, type Farm, type Field, type Program } from './farm'
import { importProgram } from './programFiles'
import {
  createFleetFile,
  createFromExample,
  fleetChoices,
  scriptKind,
  startingCode,
  wheatRotation,
  type FleetTarget,
  type ScriptSetup,
} from './fleetPrograms'
import { isLanguage, languages, type Language } from './language'
import { machineById, machines, type Machine } from './machines'
import './fleetControls.css'

export function FleetControls({
  roster,
  field,
  active,
  selected,
  running,
  choose,
  creating,
  children,
  create,
}: {
  roster: Machine[]
  field: Field
  active?: Program
  selected?: Machine
  running: boolean
  choose: (target?: FleetTarget) => void
  creating?: ScriptSetup
  children?: ReactNode
  create: (target: FleetTarget) => void
}) {
  const role = typeof creating === 'string' ? undefined : (creating?.role ?? active?.role)
  const Icon = selected
    ? selected.kind === 'tractor'
      ? Tractor
      : Wheat
    : role === 'field'
      ? MapPin
      : role === 'farm'
        ? ListTree
        : Code2
  const target: FleetTarget | undefined = selected
    ? { role: 'machine', machineId: selected.id }
    : role === 'field' || role === 'farm'
      ? { role, fieldId: field.id }
      : undefined
  return (
    <div className="fleetControls" role="group" aria-label="Fleet programming">
      <label>
        <Icon size={16} aria-hidden />
        <select
          aria-label="Script target"
          disabled={running}
          value={selected?.id ?? role ?? ''}
          onChange={(e) => {
            const value = e.target.value
            if (!value) choose()
            else if (value === 'field' || value === 'farm')
              choose({ role: value, fieldId: field.id })
            else choose({ role: 'machine', machineId: value })
          }}
        >
          <option value="">Global scripts</option>
          {selected?.kind === 'tractor' && selected.fieldId !== field.id && (
            <option value={selected.id}>{selected.name} · another field</option>
          )}
          {role === 'machine' && !selected && (
            <option disabled value="machine">
              Unlinked script
            </option>
          )}
          <optgroup label="Plans">
            <option value="field">{field.name} plan</option>
            <option value="farm">Farm plan</option>
          </optgroup>
          <optgroup label={field.name + ' · Tractors'}>
            {roster
              .filter((m) => m.fieldId === field.id)
              .map((m) => (
                <option value={m.id} key={m.id}>
                  {m.name}
                </option>
              ))}
          </optgroup>
          <optgroup label="Shared harvesters">
            {roster
              .filter((m) => m.kind === 'harvester')
              .map((m) => (
                <option value={m.id} key={m.id}>
                  {m.name}
                </option>
              ))}
          </optgroup>
        </select>
      </label>
      {children}
      {target && !creating && (
        <button
          type="button"
          disabled={running}
          title="Add a script for this target"
          aria-label="New script for this target"
          onClick={() => create(target)}
        >
          <FilePlus2 size={16} />
        </button>
      )}
    </div>
  )
}

export function NewFleetScript({
  farm,
  programs,
  target,
  language,
  code,
  rotation,
  inline,
  link,
  create,
}: {
  farm: Farm
  programs: Program[]
  target: ScriptSetup
  language: Language
  code: string
  rotation?: boolean
  inline?: boolean
  link?: (name: string) => void
  create: (programs: Program[], name: string) => void
}) {
  const [lang, setLang] = useState(language)
  const [error, setError] = useState('')
  const [schedule, setSchedule] = useState(false)
  const [name, setName] = useState('')
  const [example, setExample] = useState('')
  const summaryId = useId()
  const fleet = typeof target === 'object' ? target : undefined
  const unit = fleet?.role === 'machine' ? machineById(farm, fleet.machineId) : undefined
  const field = fleet?.role === 'field' ? farm.fields[fleet.fieldId] : undefined
  const plan = fleet && !unit
  const saving = target === 'save'
  const available = useMemo(() => {
    if (!unit || !link) return []
    const byId = new Map(machines(farm).map((m) => [m.id, m]))
    return programs.filter((p) => {
      if (p.role !== 'machine' || p.machines?.includes(unit.id)) return false
      const kind = scriptKind(p, byId)
      return kind === 'any' || kind === unit.kind
    })
  }, [farm, programs, unit, link])
  const choices = useMemo(
    () => (fleet && !rotation ? fleetChoices(farm, programs, fleet, lang) : []),
    [farm, programs, fleet, rotation, lang],
  )
  const choice = choices.find((c) => c.id === example)
  function choose(id: string) {
    const next = choices.find((c) => c.id === id)
    // Follow the example's name until the player types their own.
    if (!name.trim() || name === choice?.name) setName(next?.name ?? '')
    setExample(id)
    setError('')
  }
  const assigned = rotation && field && programs.find((p) => p.fields.includes(field.id))
  return (
    <form
      className="newFleetScript"
      onSubmit={(event) => {
        event.preventDefault()
        try {
          if (rotation && field) {
            const result = wheatRotation(farm, programs, field.id, lang, schedule)
            create(result.programs, result.name)
          } else if (saving) {
            const result = importProgram(programs, { code, language }, name)
            create(result.programs, result.program.name)
          } else if (fleet && choice) {
            const result = createFromExample(farm, programs, fleet, lang, name, choice.id)
            create(result.programs, result.name)
          } else {
            const next = createFleetFile(
              farm,
              programs,
              target,
              lang,
              name,
              startingCode(farm, target, lang),
              false,
            )
            create(next, next.at(-1)!.name)
          }
        } catch (e) {
          setError((e as Error).message)
        }
      }}
    >
      {!inline && (
        <header>
          {unit?.kind === 'tractor' ? (
            <Tractor />
          ) : unit ? (
            <Wheat />
          ) : field ? (
            <MapPin />
          ) : (
            <ListTree />
          )}
          <h2>{unit?.name ?? field?.name ?? 'Whole farm'}</h2>
        </header>
      )}
      {unit && link && !programs.some((p) => p.machines?.includes(unit.id)) && (
        <p>No scripts linked to {unit.name} yet.</p>
      )}
      {!!choices.length && (
        <div className="exampleChoice">
          <label>
            Start with
            <select
              value={example}
              aria-describedby={choice ? summaryId : undefined}
              onChange={(event) => choose(event.target.value)}
            >
              <option value="">{plan ? 'Blank plan' : 'Blank script'}</option>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} example
                </option>
              ))}
            </select>
          </label>
          {choice && <small id={summaryId}>{choice.summary}</small>}
        </div>
      )}
      <div className="fleetFormRow">
        {!rotation && (
          <label>
            Script name
            <input
              autoFocus
              maxLength={MAX_NAME}
              value={name}
              required
              onChange={(event) => {
                setName(event.target.value)
                setError('')
              }}
            />
          </label>
        )}
        {!saving && (
          <label>
            Language
            <select
              value={lang}
              onChange={(event) => {
                if (isLanguage(event.target.value)) setLang(event.target.value)
              }}
            >
              {Object.entries(languages).map(([id, option]) => (
                <option key={id} value={id}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {rotation && (
        <>
          <p>
            Creates a wheat rotation plan and four linked jobs for cultivating, planting, watering
            and harvesting.
          </p>
          <label className="scheduleChoice">
            <input
              type="checkbox"
              checked={schedule}
              onChange={(event) => setSchedule(event.target.checked)}
            />
            <span>
              Run every morning at 06:00{assigned && ' · replaces “' + assigned.name + '”'}
              <small>
                Separate automatic harvest routes here pause while the plan is scheduled.
              </small>
            </span>
          </label>
        </>
      )}
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="primary">
          {rotation
            ? 'Create wheat rotation'
            : saving
              ? 'Save script'
              : plan
                ? 'Create plan'
                : 'Create script'}
        </button>
        <small>
          {programs.length} / {MAX_PROGRAMS} scripts
        </small>
      </div>
      {!!available.length && (
        <label>
          Link existing script
          <select value="" onChange={(event) => link?.(event.target.value)}>
            <option value="" disabled>
              Choose a script…
            </option>
            {available.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </form>
  )
}
