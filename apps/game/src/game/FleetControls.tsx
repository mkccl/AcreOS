import { useMemo, useState } from 'react'
import { CalendarClock, Code2, FilePlus2, ListTree, MapPin, Tractor, Wheat } from 'lucide-react'
import { MAX_NAME, MAX_PROGRAMS, type Farm, type Field, type Program } from './farm'
import { fleetExamples } from './machineExamples'
import { availableName, createFleetFile, wheatRotation, type FleetTarget } from './fleetPrograms'
import { isLanguage, languages, type Language } from './language'
import { machineById, type Machine } from './machines'
import './fleetControls.css'

export function FleetControls({
  roster,
  field,
  active,
  selected,
  running,
  choose,
  manage,
  operations,
  create,
}: {
  roster: Machine[]
  field: Field
  active?: Program
  selected?: Machine
  running: boolean
  choose: (target?: FleetTarget) => void
  manage: () => void
  operations: () => void
  create: (target: FleetTarget) => void
}) {
  const role = active?.role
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
          <option value="">Free script</option>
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
      {target && (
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
      <button
        type="button"
        onClick={manage}
        aria-label="Machines"
        title="Machines and their scripts"
      >
        <Tractor size={16} />
        <span>Machines</span>
      </button>
      <button
        type="button"
        onClick={operations}
        aria-label="Operations"
        title="Operations and field plans"
      >
        <CalendarClock size={16} />
        <span>Operations</span>
      </button>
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
  create,
}: {
  farm: Farm
  programs: Program[]
  target: FleetTarget
  language: Language
  code: string
  rotation: boolean
  create: (programs: Program[], name: string) => void
}) {
  const [lang, setLang] = useState(language)
  const [error, setError] = useState('')
  const [schedule, setSchedule] = useState(false)
  const unit = target.role === 'machine' ? machineById(farm, target.machineId) : undefined
  const field = target.role === 'field' ? farm.fields[target.fieldId] : undefined
  const examples = fleetExamples(target.role === 'machine' ? unit!.kind : target.role, lang)
  const [template, setTemplate] = useState(rotation ? 'rotation' : field ? 'simple' : '0')
  const bundle = template === 'rotation'
  const starter = useMemo(() => {
    if (!bundle || !field) return
    try {
      return wheatRotation(farm, programs, field.id, lang, schedule)
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [bundle, field, farm, programs, lang, schedule])
  const example = examples[Number(template)]
  const scope = unit?.name ?? field?.name ?? 'Whole farm'
  const assigned = field
    ? programs.find((p) => p.fields.includes(field.id))
    : programs.find((p) => p.enabled)
  const [customName, setCustomName] = useState<string>()
  const title = availableName(
    programs,
    example?.name ?? (field ? field.name + ' plan' : scope + ' script'),
  )
  const source =
    template === 'copy'
      ? code
      : (example?.code ?? (lang === 'python' ? 'print(field.name)' : 'console.log(field.name);'))
  return (
    <form
      className="newFleetScript"
      onSubmit={(event) => {
        event.preventDefault()
        try {
          if (starter) {
            if ('error' in starter) throw Error(starter.error)
            create(starter.programs, starter.name)
          } else {
            const result = createFleetFile(
              farm,
              programs,
              target,
              lang,
              customName ?? title,
              source,
              schedule,
            )
            create(result, result.at(-1)!.name)
          }
        } catch (e) {
          setError((e as Error).message)
        }
      }}
    >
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
        <h2>{scope}</h2>
      </header>
      <div className="fleetFormRow">
        <label>
          Language
          <select
            value={lang}
            onChange={(e) => {
              if (!isLanguage(e.target.value)) return
              setLang(e.target.value)
              setError('')
              if (template === 'copy') setTemplate('simple')
            }}
          >
            {Object.entries(languages).map(([id, option]) => (
              <option key={id} value={id}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Start with
          <select
            value={template}
            onChange={(e) => {
              setTemplate(e.target.value)
              setError('')
            }}
          >
            {field && <option value="rotation">Wheat rotation · 5 files</option>}
            <option value="simple">Print the field name</option>
            {examples.map((item, index) => (
              <option value={index} key={item.name}>
                {item.name}
              </option>
            ))}
            {lang === language && <option value="copy">Copy the current editor</option>}
          </select>
        </label>
      </div>
      {bundle ? (
        <p>
          Creates a field plan, three tractor scripts for cultivating, planting and watering, and a
          grain combine script for harvesting. Existing files stay unchanged.
        </p>
      ) : (
        <>
          <label>
            Script name
            <input
              maxLength={MAX_NAME}
              value={customName ?? title}
              required
              onChange={(e) => {
                setCustomName(e.target.value)
                setError('')
              }}
            />
          </label>
          {field && example && (
            <p>
              This example calls existing Cultivate, Plant, Water and Harvest scripts. Choose Wheat
              rotation to create the full set.
            </p>
          )}
          {unit && (
            <p>
              Run this script on {unit.name} or call it by name from a field plan. You can link it
              to more machines later.
            </p>
          )}
        </>
      )}
      <details>
        <summary>{bundle ? 'Preview field plan' : 'Preview code'}</summary>
        <pre>
          {starter ? ('error' in starter ? starter.error : starter.programs.at(-1)!.code) : source}
        </pre>
      </details>
      {!unit && (
        <label className="scheduleChoice">
          <input
            type="checkbox"
            checked={schedule}
            onChange={(e) => setSchedule(e.target.checked)}
          />
          <span>
            Run every morning at 06:00{assigned && ' · replaces “' + assigned.name + '”'}
            <small>
              {field
                ? 'The plan controls machine calls on this field. Separate automatic harvest routes here pause while it is scheduled.'
                : 'The farm plan runs first. Any scheduled field plans it skips run afterwards in priority order.'}
            </small>
          </span>
        </label>
      )}
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="primary">
          {bundle ? 'Create wheat rotation' : unit ? 'Create script' : 'Create plan'}
        </button>
        <small>
          {programs.length} / {MAX_PROGRAMS} scripts
        </small>
      </div>
    </form>
  )
}
