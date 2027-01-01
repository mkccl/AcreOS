import { useState } from 'react'
import { ArrowRight, CalendarClock, FileCode2, Play, Save, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { MAX_NAME, MAX_PROGRAMS, tractorName, type Farm, type Field, type Program } from './farm'
import { languages, type Language } from './language'
import { prepare } from './prepare'
import { samplesFor } from './scripts'

type Props = {
  farm: Farm
  field: Field
  language: Language
  code: string
  programs: Program[]
  save: (programs: Program[], message: string) => void
  load: (code: string, language: Language) => void
  advance: (days: number) => void
  busy: boolean
}

function assign(programs: Program[], id: number, name: string) {
  return programs.map((p) => ({
    ...p,
    fields: p.name === name ? [...new Set([...p.fields, id])] : p.fields.filter((i) => i !== id),
  }))
}

export function Programs({
  farm,
  field,
  language,
  code,
  programs,
  save,
  load,
  advance,
  busy,
}: Props) {
  const { file } = languages[language]
  const [name, setName] = useState('')
  const [days, setDays] = useState(1)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<{ program: Program; action: 'Update' | 'Delete' }>()
  const assigned = (id: number) => programs.find((p) => p.fields.includes(id))
  const scheduled = programs.some((p) => p.fields.length > 0)

  function create(schedule: boolean) {
    const title = name.trim()
    if (!title) return setError('Name this script first.')
    if (programs.some((p) => p.name === title))
      return setError('This name is taken. Use Update below to replace the saved code.')
    if (programs.length >= MAX_PROGRAMS) return setError('Delete an unused script to make room.')
    try {
      prepare(code, schedule, language)
    } catch (e) {
      return setError((e as Error).message)
    }
    const next = [...programs, { name: title, fields: [], code, language }]
    save(
      schedule ? assign(next, field.id, title) : next,
      title + (schedule ? ' scheduled on ' + field.name + ' from day ' + (farm.day + 1) : ' saved'),
    )
    setName('')
    setError('')
  }

  if (confirm) {
    const { program, action } = confirm
    return (
      <section role="alertdialog" aria-labelledby="program-confirm">
        <h3 id="program-confirm">
          {action} {program.name}?
        </h3>
        <p>
          {action === 'Update'
            ? `Replace this saved ${languages[program.language ?? 'python'].name} script with ${file}? Assigned tractors will use the new code tomorrow.`
            : 'Remove this saved script and its assignments. Your current editor stays as it is.'}
        </p>
        <div className="actions">
          <button
            className="smallButton"
            onClick={() => {
              setConfirm(undefined)
              setError('')
            }}
          >
            Cancel
          </button>
          <button
            className={cn('smallButton', action === 'Delete' && 'danger')}
            disabled={busy}
            onClick={() => {
              if (action === 'Update') {
                try {
                  prepare(code, program.fields.length > 0, language)
                } catch (e) {
                  return setError((e as Error).message)
                }
                save(
                  programs.map((p) => (p === program ? { ...p, code, language } : p)),
                  program.name + ' updated',
                )
              } else
                save(
                  programs.filter((p) => p !== program),
                  program.name + ' deleted',
                )
              setConfirm(undefined)
              setError('')
            }}
          >
            {action} script
          </button>
        </div>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
      </section>
    )
  }
  return (
    <>
      <h3>Morning schedule</h3>
      <p>
        Each tractor can run one saved script at 06:00. Advance the day to start. Leave farm.wait()
        out of daily scripts.
      </p>
      {farm.fields.map((f) => (
        <label key={f.id} className="listing assignment">
          <CalendarClock />
          <span className="listingBody">
            <b>{f.name}</b>
            <small>{tractorName(f)}</small>
          </span>
          <select
            aria-label={'Schedule for ' + f.name}
            disabled={busy || !programs.length}
            value={assigned(f.id)?.name ?? ''}
            onChange={(e) => {
              const title = e.target.value
              const target = programs.find((p) => p.name === title)
              try {
                if (target) prepare(target.code, true, target.language)
              } catch (e) {
                return setError((e as Error).message)
              }
              setError('')
              save(
                assign(programs, f.id, title),
                f.name +
                  (title ? ' · ' + title + ' from day ' + (farm.day + 1) : ' · Manual control'),
              )
            }}
          >
            <option value="">Manual</option>
            {programs.map((p) => (
              <option value={p.name} key={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      ))}
      {scheduled ? (
        <>
          <div className="actions">
            <select
              aria-label="Mornings to run"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              {[1, 2, 3, 5, 7].map((n) => (
                <option value={n} key={n}>
                  {n} {n === 1 ? 'morning' : 'mornings'}
                </option>
              ))}
            </select>
            <Button className="primary" disabled={busy} onClick={() => advance(days)}>
              <Play /> Run schedule
            </Button>
          </div>
          <small>
            Stops for deliveries, deadlines, full storage or errors. You can edit {file} during
            playback.
          </small>
        </>
      ) : (
        <button
          className="link"
          disabled={busy}
          onClick={() => load(samplesFor(language)['Daily routine'], language)}
        >
          Load daily routine example <ArrowRight />
        </button>
      )}
      <h3>Save {file}</h3>
      <form
        className="saveScript"
        onSubmit={(e) => {
          e.preventDefault()
          create(false)
        }}
      >
        <input
          aria-label="Script name"
          placeholder="Script name"
          maxLength={MAX_NAME}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError('')
          }}
        />
        <button className="smallButton" type="submit" disabled={busy}>
          <Save /> Save
        </button>
        <button className="smallButton" type="button" disabled={busy} onClick={() => create(true)}>
          Save & schedule
        </button>
      </form>
      <small>
        Save & schedule assigns the new script to {field.name}
        {assigned(field.id) ? ', replacing ' + assigned(field.id)!.name : ''}.
      </small>
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      {programs.length > 0 && <h3>Saved scripts</h3>}
      {programs.map((p) => (
        <div className="listing scriptItem" key={p.name}>
          <FileCode2 />
          <div className="listingBody">
            <b>{p.name}</b>
            <small>
              {languages[p.language ?? 'python'].name} ·{' '}
              {p.fields.length ? p.fields.map((i) => farm.fields[i].name).join(', ') : 'Unassigned'}
            </small>
          </div>
          <button
            className="smallButton"
            disabled={busy}
            aria-label={'Load ' + p.name}
            onClick={() => load(p.code, p.language ?? 'python')}
          >
            Load
          </button>
          <button
            className="quiet"
            disabled={busy || (code === p.code && language === (p.language ?? 'python'))}
            aria-label={'Update ' + p.name}
            onClick={() => {
              setConfirm({ program: p, action: 'Update' })
              setError('')
            }}
          >
            Update
          </button>
          <button
            className="icon"
            aria-label={'Delete ' + p.name}
            disabled={busy}
            onClick={() => {
              setConfirm({ program: p, action: 'Delete' })
              setError('')
            }}
          >
            <Trash2 />
          </button>
        </div>
      ))}
    </>
  )
}
