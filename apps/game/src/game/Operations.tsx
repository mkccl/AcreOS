import { useState } from 'react'
import { Eye, FileCode2, MapPinned, Play, Plus, Sunrise } from 'lucide-react'
import type { Farm, Field, Program } from './farm'
import { machines, tractorId } from './machines'
import { siteName } from './logistics'
import { assignProgram, enableFarmPlan } from './programLibrary'
import type { Activity, Clip } from './playback'
import { MachineTimeline } from './MachineTimeline'
import './fleetOperations.css'

type Props = {
  farm: Farm
  field?: Field
  programs: Program[]
  busy: boolean
  save: (programs: Program[], message: string) => void
  trade: (change: (farm: Farm) => Farm, message: string) => void
  create: (role: 'field' | 'farm', fieldId: number) => void
  openFile: (name: string, fieldId: number, machineId?: string) => void
  preview: () => void
  run: () => void
  clips: Clip[]
  activities: Activity[]
}

export function Operations({
  farm,
  field: selected = farm.fields[0],
  programs,
  busy,
  save,
  trade,
  create,
  openFile,
  preview,
  run,
  clips,
  activities,
}: Props) {
  const [error, setError] = useState('')
  const fleet = machines(farm)
  const farmPlans = programs.filter((p) => p.role === 'farm')
  const fieldPlans = programs.filter((p) => p.role === 'field')
  const tractors = programs.filter((p) => !p.role && (!p.helper || p.fields.length))
  const manager = farmPlans.find((p) => p.enabled)
  const unused = [...farmPlans, ...fieldPlans].filter((p) => !p.enabled && !p.fields.length)
  const scheduled =
    !!manager ||
    programs.some((p) => p.fields.length) ||
    farm.ownedHarvesters.some((k) => farm.fleet?.[k]?.morning !== undefined)

  function setPlan(name: string, fieldId?: number) {
    if (busy) return
    try {
      const field = fieldId === undefined ? undefined : farm.fields[fieldId]
      const next = field ? assignProgram(programs, field.id, name) : enableFarmPlan(programs, name)
      save(
        next,
        (field?.name ?? 'Farm plan') + (name ? ' · ' + name + ' scheduled' : ' · Script off'),
      )
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const timeline = (
    <MachineTimeline
      clips={clips}
      fleet={fleet}
      activities={activities}
      edit={(job) => {
        const saved = programs.find((p) => p.name === job.program)
        // A preview can purchase a field that the live farm doesn't own yet.
        if (busy || !farm.fields[job.fieldId] || !saved || (!saved.role && !farm.workspace)) return
        if (saved.role === 'machine' && !saved.machines?.includes(job.machineId)) return
        return () =>
          openFile(saved.name, job.fieldId, saved.role === 'machine' ? job.machineId : undefined)
      }}
    />
  )

  return (
    <div className="fleetOperations">
      {busy && timeline}
      <div className="operationHeading">
        <h2>
          <Sunrise size={21} /> Day {farm.day + 1} · 06:00
        </h2>
        <div className="actions">
          <button
            type="button"
            className="smallButton"
            disabled={busy || !scheduled}
            onClick={preview}
          >
            <Eye /> Preview morning
          </button>
          <button type="button" className="primary" disabled={busy || !scheduled} onClick={run}>
            <Play /> Run morning
          </button>
        </div>
      </div>
      <small>
        {scheduled
          ? 'Preview uses saved scripts. Run morning advances one day.'
          : 'Schedule a plan to preview or run the next morning.'}
      </small>
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <div className="operationPlan operationFarm">
        <div>
          <h3>Farm plan</h3>
          <small>Runs before field plans and can change priorities.</small>
        </div>
        <select
          aria-label="Farm plan at 06:00"
          disabled={busy || !farmPlans.length}
          value={manager?.name ?? ''}
          onChange={(e) => setPlan(e.target.value)}
        >
          <option value="">Off</option>
          {farmPlans.map((p) => (
            <option key={p.name} value={p.name}>{p.name}</option>
          ))}
        </select>
        <div className="operationTools">
          {manager && (
            <button
              type="button"
              className="icon"
              disabled={busy}
              title="Open farm plan"
              aria-label="Open farm plan"
              onClick={() => openFile(manager.name, selected.id)}
            >
              <FileCode2 />
            </button>
          )}
          <button
            type="button"
            className="smallButton"
            disabled={busy}
            onClick={() => create('farm', selected.id)}
          >
            <Plus /> New farm plan
          </button>
        </div>
      </div>
      <h3>Field plans</h3>
      <small>
        Lower numbers book shared machines first. A field started by the farm plan won’t run twice.
      </small>
      {[...farm.fields]
        .sort((a, b) => (a.priority ?? a.id + 1) - (b.priority ?? b.id + 1))
        .map((field) => {
          const { id, name } = field
          const plan = programs.find((p) => p.fields.includes(id))
          const priority = field.priority ?? id + 1
          const routes = fleet.filter(
            (m) => m.kind === 'harvester' && m.primary && farm.fleet?.[m.model]?.morning === id,
          )
          return (
            <div className="operationPlan" key={id}>
              <div className="operationField">
                <label>
                  Priority
                  <input
                    key={priority}
                    type="number"
                    min={1}
                    max={99}
                    step={1}
                    required
                    aria-label={'Priority for ' + name}
                    defaultValue={priority}
                    disabled={busy}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                    }}
                    onBlur={(e) => {
                      const value = e.currentTarget.valueAsNumber
                      if (!e.currentTarget.validity.valid) {
                        e.currentTarget.value = String(priority)
                        setError('Choose a priority from 1 to 99 for ' + name + '.')
                        return
                      }
                      setError('')
                      if (value !== priority && !busy)
                        trade(
                          (f) => ({
                            ...f,
                            fields: f.fields.map((item) =>
                              item.id === id ? { ...item, priority: value } : item,
                            ),
                          }),
                          name + ' · Priority ' + value,
                        )
                    }}
                  />
                </label>
                <div>
                  <b>{name}</b>
                  <small>
                    {siteName(id)} · {fleet.find((m) => m.id === tractorId(field))?.name}
                  </small>
                </div>
              </div>
              <select
                aria-label={'Morning plan for ' + name}
                disabled={busy || (!fieldPlans.length && !tractors.length)}
                value={plan?.name ?? ''}
                onChange={(e) => setPlan(e.target.value, id)}
              >
                <option value="">No script</option>
                {fieldPlans.length > 0 && (
                  <optgroup label="Field plans">
                    {fieldPlans.map((p) => (
                      <option key={p.name} value={p.name}>{p.name}</option>
                    ))}
                  </optgroup>
                )}
                {tractors.length > 0 && (
                  <optgroup label="Tractor scripts">
                    {tractors.map((p) => (
                      <option key={p.name} value={p.name}>{p.name}</option>
                    ))}
                  </optgroup>
                )}
              </select>
              <div className="operationTools">
                {plan && (plan.role || farm.workspace) && (
                  <button
                    type="button"
                    className="icon"
                    title={'Open ' + plan.name}
                    aria-label={'Open ' + plan.name + ' on ' + name}
                    disabled={busy}
                    onClick={() => openFile(plan.name, id)}
                  >
                    <FileCode2 />
                  </button>
                )}
                <button
                  type="button"
                  className="smallButton"
                  disabled={busy}
                  aria-label={'New plan for ' + name}
                  onClick={() => create('field', id)}
                >
                  <Plus /> New plan
                </button>
              </div>
              {!!routes.length && (
                <small className="operationRoute">
                  <MapPinned size={14} /> {routes.map((m) => m.name).join(', ')} ·{' '}
                  {plan?.role === 'field'
                    ? 'Garage route paused by field plan'
                    : 'Garage route runs first'}
                </small>
              )}
            </div>
          )
        })}
      {!!unused.length && (
        <details className="operationUnused">
          <summary>Unscheduled plans ({unused.length})</summary>
          {unused.map((p) => (
            <button
              key={p.name}
              type="button"
              disabled={busy}
              onClick={() => openFile(p.name, selected.id)}
            >
              <FileCode2 size={16} /> {p.name} <small>{p.role === 'farm' ? 'Farm' : 'Field'}</small>
            </button>
          ))}
        </details>
      )}
      {!busy && timeline}
    </div>
  )
}
