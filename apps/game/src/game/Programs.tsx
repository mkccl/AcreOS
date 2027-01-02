import { useEffect, useId, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  Link2,
  Pencil,
  Play,
  ScanEye,
  Save,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { copySnippet } from './apiSearch'
import { MAX_NAME, MAX_PROGRAMS, type Farm, type Field, type Program } from './farm'
import { harvesterId, machines, tractorId } from './machines'
import { languages, type Language } from './language'
import { bundledCodeSize, prepare } from './prepare'
import { codeLimit } from './seasons'
import { downloadSavedProgram, exportFilename } from './programFiles'
import { SavedScriptsImport } from './SavedScriptsImport'
import { newScriptId } from './scriptReferences'
import { buildScriptShareUrl, shareInput } from './scriptShare'
import {
  assignProgram,
  checkMachineCallers,
  countLines,
  dailyReplacement,
  duplicateProgram,
  programLanguage,
  renameProgram,
  saveFile,
  suggestCopyName,
  validateProgramName,
} from './programLibrary'
import './programs.css'
import './scriptShare.css'
import { IncomeStallHelp } from './IncomeStall.tsx'
import { siteName } from './logistics'
import { farmSamples } from './scripts'

type Props = {
  farm: Farm
  field: Field
  language: Language
  code: string
  programs: Program[]
  drafts?: string[]
  save: (programs: Program[], message: string, renamed?: string) => void
  activeFile?: string
  openFile?: (name: string) => void
  load: (code: string, language: Language) => void
  advance: (days: number) => void
  preview: (days: number) => void
  garage?: () => void
  onOpenMachines?: () => void
  onOpenOperations?: () => void
  clearMemory: () => void
  busy: boolean
}

type LibraryEdit = {
  mode: 'rename' | 'duplicate'
  source: string
  value: string
  error: string
}

export function Programs({
  farm,
  field,
  language,
  code,
  programs,
  drafts,
  save,
  activeFile,
  openFile,
  load,
  advance,
  preview,
  garage,
  onOpenMachines,
  onOpenOperations,
  clearMemory,
  busy,
}: Props) {
  const file = activeFile ?? languages[language].file
  const active = programs.find((p) => p.name === activeFile)
  const routines = programs.filter((p) => !p.role)
  const machineNames = new Map(machines(farm).map((m) => [m.id, m.name]))
  const [filter, setFilter] = useState('')
  const scoped = routines.length < programs.length
  const visible =
    scoped && filter ? programs.filter((p) => (p.role ?? 'routine') === filter) : programs
  const idPrefix = useId()
  const [name, setName] = useState('')
  const [days, setDays] = useState(1)
  const [error, setError] = useState('')
  const [clearing, setClearing] = useState(false)
  const [confirm, setConfirm] = useState<{ program: Program; action: 'Update' | 'Delete' }>()
  const [expanded, setExpanded] = useState<string[]>([])
  const [edit, setEdit] = useState<LibraryEdit>()
  const [cardError, setCardError] = useState<{ source: string; text: string }>()
  const [copiedCard, setCopiedCard] = useState<string>()
  const [manualLinkCard, setManualLinkCard] = useState<{ source: string; url: string }>()
  const copyCardTimer = useRef<number | undefined>(undefined)
  const editInput = useRef<HTMLInputElement>(null)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const assigned = (id: number) => programs.find((p) => p.fields.includes(id))
  const keyCount = Object.keys(farm.memory ?? {}).length
  const routes = farm.ownedHarvesters.filter((k) => farm.fleet?.[k]?.morning !== undefined)
  const farmPlan = programs.find((p) => p.enabled)
  const scheduled = !!routes.length || !!farmPlan || programs.some((p) => p.fields.length > 0)
  const canSchedule = !active?.role && assigned(field.id)?.role !== 'field'

  useEffect(() => () => window.clearTimeout(copyCardTimer.current), [])

  async function copyProgramLink(program: Program) {
    const lang = programLanguage(program)
    try {
      const base = window.location.origin + window.location.pathname
      const url = await buildScriptShareUrl(
        base,
        shareInput(farm, programs, { code: program.code, language: lang, name: program.name }, program),
      )
      const method = await copySnippet(url)
      setCardError(undefined)
      if (method === 'manual') {
        setManualLinkCard({ source: program.name, url })
      } else {
        setManualLinkCard(undefined)
        setCopiedCard(program.name)
        window.clearTimeout(copyCardTimer.current)
        copyCardTimer.current = window.setTimeout(() => setCopiedCard(undefined), 2000)
      }
    } catch (e) {
      setCardError({ source: program.name, text: (e as Error).message })
    }
  }

  const updates = programs.flatMap((program) => {
    const replacement = program.fields.length && dailyReplacement(program, farm)
    return replacement ? [{ program, replacement }] : []
  })

  useEffect(() => {
    if (!edit) return
    const input = editInput.current
    if (!input) return
    input.focus()
    input.select()
  }, [edit?.mode, edit?.source])

  function create(schedule: boolean) {
    if (busy || (schedule && !canSchedule)) return
    let title: string
    try {
      title = validateProgramName(programs, name, {
        duplicateMessage: 'This name is taken. Choose a different name for the copy.',
      })
      if (programs.length >= MAX_PROGRAMS) throw new Error('Delete an unused script to make room.')
      prepare(code, schedule || !!active?.role, language)
    } catch (e) {
      return setError((e as Error).message)
    }
    const next = [
      ...programs,
      {
        name: title,
        fields: [],
        code,
        language,
        ...(active?.role && { role: active.role }),
        ...(active?.role === 'machine' && { machines: [], scriptId: newScriptId(programs) }),
      },
    ]
    save(
      schedule ? assignProgram(next, field.id, title) : next,
      title + (schedule ? ' scheduled on ' + field.name + ' from day ' + (farm.day + 1) : ' saved'),
    )
    setName('')
    setFilter('')
    setError('')
    setCardError(undefined)
  }

  function toggleCode(programName: string) {
    setExpanded((current) =>
      current.includes(programName)
        ? current.filter((item) => item !== programName)
        : [...current, programName],
    )
  }

  function cancelEdit() {
    setEdit(undefined)
    returnFocus.current?.focus()
  }

  function startEdit(mode: LibraryEdit['mode'], program: Program, trigger: HTMLButtonElement) {
    if (busy) return
    setError('')
    setCardError(undefined)
    if (edit?.mode === mode && edit.source === program.name) {
      cancelEdit()
      return
    }
    if (mode === 'duplicate' && programs.length >= MAX_PROGRAMS) {
      setEdit(undefined)
      setCardError({ source: program.name, text: 'Delete an unused script to make room.' })
      return
    }
    returnFocus.current = trigger
    setEdit({
      mode,
      source: program.name,
      value: mode === 'rename' ? program.name : suggestCopyName(programs, program.name),
      error: '',
    })
  }

  function submitEdit() {
    if (busy || !edit) return
    try {
      const change = edit.mode === 'rename' ? renameProgram : duplicateProgram
      const result = change(programs, edit.source, edit.value)
      if (edit.mode === 'rename') {
        setExpanded((current) =>
          current.map((item) => (item === edit.source ? result.program.name : item)),
        )
      }
      setEdit(undefined)
      setCardError(undefined)
      save(
        result.programs,
        result.message,
        edit.mode === 'rename' ? result.program.name : undefined,
      )
    } catch (e) {
      setEdit((current) => (current ? { ...current, error: (e as Error).message } : current))
    }
  }

  if (confirm) {
    const { program, action } = confirm
    return (
      <section aria-labelledby="program-confirm">
        <h3 id="program-confirm">
          {action} {program.name}?
        </h3>
        <p>
          {action === 'Update'
            ? program.role
              ? 'Publish this draft? The next run uses your saved changes.'
              : `Replace this saved ${languages[programLanguage(program)].name} script with ${file}? Assigned tractors will use the new code tomorrow.`
            : program.draft !== undefined
              ? 'Remove this saved script, its draft and its assignments.'
              : 'Remove this saved script and its assignments.'}
        </p>
        <div className="actions">
          <button
            type="button"
            className="smallButton"
            onClick={() => {
              setConfirm(undefined)
              setError('')
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            className={cn('smallButton', action === 'Delete' && 'danger')}
            disabled={busy}
            onClick={() => {
              if (busy) return
              if (action === 'Update') {
                let updated: Program
                try {
                  updated = saveFile(program, code, language)
                } catch (e) {
                  return setError((e as Error).message)
                }
                save(
                  programs.map((p) => (p === program ? updated : p)),
                  program.name + ' updated',
                )
              } else {
                setExpanded((current) => current.filter((item) => item !== program.name))
                save(
                  programs.filter((p) => p !== program),
                  program.name + ' deleted',
                )
              }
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
      <IncomeStallHelp
        farm={farm}
        busy={busy}
        load={() => load(farmSamples(farm, language, field.id)['Farm manager'], language)}
      />
      <details className="routineUpdate">
        <summary>
          Farm memory · {keyCount} {keyCount === 1 ? 'key' : 'keys'}
        </summary>
        <p>
          Shared by all machines and plans in both languages. Limit 8 KiB. Read with
          memory.get("day") and write with memory.set("day", farm.day).
        </p>
        <div className="programCode">
          <pre tabIndex={0}>{JSON.stringify(farm.memory ?? {}, null, 2)}</pre>
        </div>
        {clearing ? (
          <section aria-label="Clear farm memory">
            <p>Clear all stored values for every machine and plan?</p>
            <div className="actions">
              <button className="smallButton" onClick={() => setClearing(false)}>
                Cancel
              </button>
              <button
                className="smallButton danger"
                disabled={busy || !keyCount}
                onClick={() => {
                  setClearing(false)
                  clearMemory()
                }}
              >
                Clear all values
              </button>
            </div>
          </section>
        ) : (
          <button
            className="smallButton"
            disabled={busy || !keyCount}
            onClick={() => setClearing(true)}
          >
            Clear memory
          </button>
        )}
      </details>
      <h3>Morning schedule</h3>
      <div className="actions">
        {onOpenOperations && (
          <button className="smallButton" onClick={onOpenOperations}>
            Operations <ArrowRight />
          </button>
        )}
        {onOpenMachines && (
          <button className="smallButton" onClick={onOpenMachines}>
            Machines <ArrowRight />
          </button>
        )}
        {garage && (
          <button className="smallButton" onClick={garage}>
            Fleet and parking <ArrowRight />
          </button>
        )}
      </div>
      {routes.map((k) => {
        const id = farm.fleet![k]!.morning!
        return (
          <p key={k}>
            {machineNames.get(harvesterId(k))} · {farm.fields[id].name} ·{' '}
            {assigned(id)?.role === 'field'
              ? 'paused while a field plan is active'
              : 'before plans and tractors'}
          </p>
        )
      })}
      {farmPlan && <p>Farm plan · {farmPlan.name} · before field routines</p>}
      <p>
        Assign a tractor routine here or a field plan in Operations. Each field runs one saved
        program at 06:00. Leave farm.wait() out of daily scripts.
      </p>
      {farm.fields.map((f) => {
        const current = assigned(f.id)
        const planned = current?.role === 'field'
        return (
          <label key={f.id} className="listing assignment">
            <CalendarClock aria-hidden="true" />
            <span className="listingBody">
              <b>{f.name}</b>
              <small>
                {siteName(f.id)} · {planned ? 'Field plan' : machineNames.get(tractorId(f))}
              </small>
            </span>
            <select
              aria-label={'Schedule for ' + f.name}
              disabled={busy || (!planned && !routines.length)}
              value={current?.name ?? ''}
              onChange={(e) => {
                if (busy) return
                const title = e.target.value
                try {
                  save(
                    assignProgram(programs, f.id, title),
                    f.name +
                      (title ? ' · ' + title + ' from day ' + (farm.day + 1) : ' · Manual control'),
                  )
                } catch (e) {
                  return setError((e as Error).message)
                }
                setError('')
                setCardError(undefined)
              }}
            >
              <option value="">Manual</option>
              {planned && <option value={current.name}>{current.name}</option>}
              {!planned &&
                routines.map((p) => (
                  <option value={p.name} key={p.name}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
        )
      })}
      {updates.length > 0 && (
        <p className="warning" role="status">
          Daily routines now need scripted movement. Review each update or switch to Manual before
          advancing.
        </p>
      )}
      {updates.map(({ program, replacement }) => (
        <details key={program.name} className="routineUpdate">
          <summary>
            Review update for {program.name} · {languages[programLanguage(program)].name}
          </summary>
          <small>
            Only the saved code changes. Your crop, assignments and editor stay the same.
          </small>
          <div className="programCode">
            <pre tabIndex={0} aria-label={'New Daily routine for ' + program.name}>
              <code>{replacement.code}</code>
            </pre>
          </div>
          <button
            type="button"
            className="smallButton"
            disabled={busy}
            onClick={() => {
              if (busy) return
              setError('')
              save(
                programs.map((p) => (p === program ? replacement : p)),
                program.name + ' updated',
              )
            }}
          >
            Apply Daily routine
          </button>
        </details>
      ))}
      {scheduled ? (
        <>
          <div className="actions scheduleActions">
            <select
              aria-label="Mornings to run"
              value={days}
              disabled={busy}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              {[1, 2, 3, 5, 7, 14, 28].map((n) => (
                <option value={n} key={n}>
                  {n} {n === 1 ? 'morning' : 'mornings'}
                  {n === 28 ? ' · Full year' : n === 14 ? ' · Half year' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="smallButton"
              disabled={busy || updates.length > 0 || days > 7}
              aria-label="Preview schedule"
              onClick={() => preview(days)}
            >
              <ScanEye /> Preview
            </button>
            <Button
              className="primary"
              disabled={busy || updates.length > 0}
              onClick={() => advance(days)}
            >
              <Play /> Run schedule
            </Button>
          </div>
          <small>
            {days > 7
              ? 'Fast run. Choose up to 7 mornings to preview. Each morning saves as a whole. Runs through deliveries, due dates and full stores. Stops on a missed order or script error. You can pause or stop between mornings.'
              : 'Stops for deliveries, deadlines, full storage or errors. You can edit ' +
                file +
                ' during playback.'}
          </small>
        </>
      ) : (
        <button
          type="button"
          className="link"
          disabled={busy}
          onClick={() => load(farmSamples(farm, language, field.id)['Daily routine'], language)}
        >
          Load daily routine example <ArrowRight />
        </button>
      )}
      <div className="actions">
        <button
          className="link"
          disabled={busy}
          onClick={() => load(farmSamples(farm, language, field.id)['Farm manager'], language)}
        >
          Load Farm manager <ArrowRight />
        </button>
      </div>
      <small>
        Start on your home field. Buy the carrot top-lifter for the grocer and the corn combine for
        the full Farm manager rotation. Try adding soybeans or peas to restore fertility, timing
        sales or taking more orders.
      </small>
      <h3>
        {activeFile ? 'Save a copy of ' : 'Save '}
        {file}
      </h3>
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
          disabled={busy}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError('')
            setCardError(undefined)
          }}
        />
        <button className="smallButton" type="submit" disabled={busy}>
          <Save /> Save
        </button>
        {canSchedule && (
          <button
            className="smallButton"
            type="button"
            disabled={busy}
            onClick={() => create(true)}
          >
            Save & schedule
          </button>
        )}
      </form>
      {canSchedule ? (
        <small>
          Save & schedule assigns the new script to {field.name}
          {assigned(field.id) ? ', replacing ' + assigned(field.id)!.name : ''}.
        </small>
      ) : (
        <small>
          Copies start unassigned.{' '}
          {active?.role === 'machine'
            ? 'Link a machine script in Machines.'
            : 'Manage field and farm plans in Operations.'}
        </small>
      )}
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <SavedScriptsImport
        programs={programs}
        target={{ farm, fieldId: field.id, drafts }}
        busy={busy}
        activeCardEdit={edit !== undefined}
        save={save}
        onInteract={() => {
          setEdit(undefined)
          setCardError(undefined)
          setError('')
          setFilter('')
        }}
      />
      {scoped && (
        <label className="lineTitle">
          Show
          <select
            aria-label="Filter saved scripts"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setEdit(undefined)
            }}
          >
            <option value="">All scripts</option>
            <option value="routine">Tractor routines and helpers</option>
            <option value="machine">Machine scripts</option>
            <option value="field">Field plans</option>
            <option value="farm">Farm plans</option>
          </select>
        </label>
      )}
      {!!programs.length && !visible.length && <p>No scripts match this filter.</p>}
      {visible.length > 0 && (
        <ul className="programLibrary">
          {visible.map((p, index) => {
            const lang = programLanguage(p)
            const lines = countLines(p.code)
            const open = openFile
            const limit = codeLimit(farm, lang)
            const tokens = limit !== null ? bundledCodeSize(p.code, lang, programs) : null
            const assignedFields = p.fields.length
              ? p.fields.map((i) => farm.fields[i].name).join(', ')
              : ''
            const assignments =
              p.role === 'farm'
                ? 'Farm plan · ' + (p.enabled ? 'Every morning' : 'Manual')
                : p.role === 'machine'
                  ? 'Machine script · ' +
                    (p.machines?.map((id) => machineNames.get(id)).join(', ') || 'Unlinked')
                  : (p.role === 'field' ? 'Field plan · ' : '') + (assignedFields || 'Unassigned')
            const isExpanded = expanded.includes(p.name)
            const isEditing = edit?.source === p.name
            const isRenaming = isEditing && edit.mode === 'rename'
            const isDuplicating = isEditing && edit.mode === 'duplicate'
            const codeId = `${idPrefix}-code-${index}`
            const formId = `${idPrefix}-form-${index}`
            const inputId = `${idPrefix}-input-${index}`
            const hintId = `${idPrefix}-hint-${index}`
            const errId = `${idPrefix}-err-${index}`
            const hasCardError = cardError?.source === p.name

            return (
              <li className="programCard" key={p.name}>
                <div className="programCardHeader">
                  <FileCode2 className="programCardIcon" aria-hidden="true" />
                  <div className="listingBody">
                    <b>{p.name}</b>
                    <small>
                      {languages[lang].name} · {assignments} · {lines}{' '}
                      {lines === 1 ? 'line' : 'lines'}
                      {p.draft !== undefined && ' · Draft edits'}
                      {limit !== null && tokens !== null && (
                        <span className={tokens > limit ? 'warning' : undefined}>
                          {' · '}
                          {tokens}/{limit} tokens
                        </span>
                      )}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="smallButton"
                    disabled={busy}
                    aria-label={(open ? 'Open ' : 'Load ') + p.name}
                    onClick={() => (open ? open(p.name) : load(p.code, lang))}
                  >
                    {open ? 'Open' : 'Load'}
                  </button>
                </div>
                <div className="programCardActions">
                  {!p.role && (
                    <label>
                      <input
                        type="checkbox"
                        aria-label={'Use ' + p.name + ' as helper'}
                        checked={!!p.helper}
                        disabled={busy || !p.code}
                        onChange={() =>
                          save(
                            programs.map((item) =>
                              item === p ? { ...item, helper: !p.helper } : item,
                            ),
                            p.name + (p.helper ? ' helper disabled' : ' enabled as a helper'),
                          )
                        }
                      />
                      Helper {p.helper && <code>use({JSON.stringify(p.name)})</code>}
                    </label>
                  )}
                  <button
                    type="button"
                    className="quiet"
                    aria-expanded={isExpanded}
                    aria-controls={isExpanded ? codeId : undefined}
                    aria-label={(isExpanded ? 'Hide' : 'Show') + ' code for ' + p.name}
                    onClick={() => toggleCode(p.name)}
                  >
                    {isExpanded ? (
                      <ChevronDown aria-hidden="true" />
                    ) : (
                      <ChevronRight aria-hidden="true" />
                    )}
                    {isExpanded ? 'Hide code' : 'Code'}
                  </button>
                  {((!active?.role && !p.role) || active === p) && (
                    <button
                      type="button"
                      className="quiet"
                      disabled={
                        busy ||
                        (code === p.code && language === lang) ||
                        (p.draft !== undefined && p.name !== activeFile)
                      }
                      title={
                        p.draft !== undefined && p.name !== activeFile
                          ? 'Open this file to save or discard its draft first.'
                          : undefined
                      }
                      aria-label={'Update ' + p.name}
                      onClick={() => {
                        setEdit(undefined)
                        setCardError(undefined)
                        setConfirm({ program: p, action: 'Update' })
                        setError('')
                      }}
                    >
                      {p.role ? 'Publish' : 'Update'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy}
                    aria-expanded={isRenaming}
                    aria-controls={isRenaming ? formId : undefined}
                    aria-label={'Rename ' + p.name}
                    onClick={(e) => startEdit('rename', p, e.currentTarget)}
                  >
                    <Pencil aria-hidden="true" />
                    Rename
                  </button>
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy}
                    aria-expanded={isDuplicating}
                    aria-controls={isDuplicating ? formId : undefined}
                    aria-label={'Duplicate ' + p.name}
                    onClick={(e) => startEdit('duplicate', p, e.currentTarget)}
                  >
                    <Copy aria-hidden="true" />
                    Duplicate
                  </button>
                  <button
                    type="button"
                    className="icon"
                    aria-label={'Delete ' + p.name}
                    disabled={busy}
                    onClick={() => {
                      setEdit(undefined)
                      try {
                        checkMachineCallers(programs, p)
                      } catch (error) {
                        return setCardError({ source: p.name, text: (error as Error).message })
                      }
                      setCardError(undefined)
                      setConfirm({ program: p, action: 'Delete' })
                      setError('')
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                </div>
                {hasCardError && (
                  <p className="warning programCardError" role="alert">
                    {cardError.text}
                  </p>
                )}
                {isEditing && edit && (
                  <form
                    id={formId}
                    className="programInlineForm"
                    onSubmit={(e) => {
                      e.preventDefault()
                      submitEdit()
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault()
                        e.stopPropagation()
                        cancelEdit()
                      }
                    }}
                  >
                    <label htmlFor={inputId}>
                      {edit.mode === 'rename' ? 'Rename script' : 'Name for copy'}
                    </label>
                    <input
                      id={inputId}
                      ref={editInput}
                      type="text"
                      maxLength={MAX_NAME}
                      disabled={busy}
                      value={edit.value}
                      aria-invalid={edit.error ? true : undefined}
                      aria-describedby={edit.error ? `${hintId} ${errId}` : hintId}
                      onChange={(e) =>
                        setEdit((current) =>
                          current ? { ...current, value: e.target.value, error: '' } : current,
                        )
                      }
                    />
                    <small id={hintId}>
                      {edit.mode === 'rename'
                        ? assignedFields
                          ? `Keeps schedule on ${assignedFields}. Editor stays unchanged.`
                          : `Updates the saved ${languages[lang].name} routine name. Editor stays unchanged.`
                        : `Creates an unassigned ${languages[lang].name} copy. Editor stays unchanged.`}
                      {isRenaming &&
                        p.helper &&
                        ' Update use() in every file that calls this helper.'}
                      {isRenaming &&
                        p.role === 'machine' &&
                        ' Update plans that call this script by name first.'}
                      {isDuplicating && p.draft !== undefined && ' Only saved code is copied.'}
                    </small>
                    {edit.error && (
                      <p id={errId} className="warning" role="alert">
                        {edit.error}
                      </p>
                    )}
                    <div className="programInlineActions">
                      <button type="button" className="smallButton" onClick={cancelEdit}>
                        Cancel
                      </button>
                      <button type="submit" className="smallButton" disabled={busy}>
                        {edit.mode === 'rename' ? 'Save name' : 'Create copy'}
                      </button>
                    </div>
                  </form>
                )}
                {isExpanded && (
                  <div
                    id={codeId}
                    className="programCode"
                    role="region"
                    aria-label={p.name + ' code'}
                  >
                    <div className="programCodeBar">
                      <span className="programCodeMeta">
                        {languages[lang].file} · {lines} {lines === 1 ? 'line' : 'lines'}
                      </span>
                      <div className="programCodeActions">
                        <button
                          type="button"
                          className="quiet programCodeDownload"
                          aria-label={
                            copiedCard === p.name
                              ? `Link copied for ${p.name}`
                              : `Copy shareable link for ${p.name}`
                          }
                          onClick={() => void copyProgramLink(p)}
                        >
                          {copiedCard === p.name ? (
                            <Check aria-hidden="true" />
                          ) : (
                            <Link2 aria-hidden="true" />
                          )}
                          {copiedCard === p.name ? 'Copied' : 'Copy link'}
                        </button>
                        <button
                          type="button"
                          className="quiet programCodeDownload"
                          aria-label={`Download ${p.name} as ${exportFilename(p, programs)}`}
                          onClick={() => {
                            try {
                              downloadSavedProgram(p, { farm, programs })
                              setCardError(undefined)
                            } catch (e) {
                              setCardError({ source: p.name, text: (e as Error).message })
                            }
                          }}
                        >
                          <Download aria-hidden="true" />
                          Download
                        </button>
                      </div>
                    </div>
                    {manualLinkCard?.source === p.name && (
                      <div className="programCodeBar">
                        <input
                          className="sharedScriptUrl"
                          type="text"
                          readOnly
                          aria-label={`Shareable link for ${p.name}`}
                          value={manualLinkCard.url}
                          onFocus={(e) => e.currentTarget.select()}
                        />
                      </div>
                    )}
                    <pre tabIndex={0}>
                      <code>{p.code}</code>
                    </pre>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
