import { useEffect, useId, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  Pencil,
  Play,
  Save,
  Trash2,
  Upload,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { MAX_NAME, MAX_PROGRAMS, tractorName, type Farm, type Field, type Program } from './farm'
import { languages, type Language } from './language'
import { prepare } from './prepare'
import {
  downloadProgram,
  FULL_LIBRARY_IMPORT_ERROR,
  importProgram,
  programFilename,
  readProgramFile,
  suggestImportName,
} from './programFiles'
import {
  assignProgram,
  countLines,
  dailyReplacement,
  duplicateProgram,
  programLanguage,
  renameProgram,
  suggestCopyName,
  validateProgramName,
} from './programLibrary'
import './programs.css'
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
  save,
  load,
  advance,
  busy,
}: Props) {
  const { file } = languages[language]
  const idPrefix = useId()
  const [name, setName] = useState('')
  const [days, setDays] = useState(1)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<{ program: Program; action: 'Update' | 'Delete' }>()
  const [expanded, setExpanded] = useState<string[]>([])
  const [edit, setEdit] = useState<LibraryEdit>()
  const [cardError, setCardError] = useState<{ source: string; text: string }>()
  const editInput = useRef<HTMLInputElement>(null)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const assigned = (id: number) => programs.find((p) => p.fields.includes(id))
  const scheduled = programs.some((p) => p.fields.length > 0)

  const updates = programs.flatMap((program) => {
    const replacement = program.fields.length && dailyReplacement(program)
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
    if (busy) return
    let title: string
    try {
      title = validateProgramName(programs, name, {
        duplicateMessage: 'This name is taken. Use Update below to replace the saved code.',
      })
      if (programs.length >= MAX_PROGRAMS) throw new Error('Delete an unused script to make room.')
      prepare(code, schedule, language)
    } catch (e) {
      return setError((e as Error).message)
    }
    const next = [...programs, { name: title, fields: [], code, language }]
    save(
      schedule ? assignProgram(next, field.id, title) : next,
      title + (schedule ? ' scheduled on ' + field.name + ' from day ' + (farm.day + 1) : ' saved'),
    )
    setName('')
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
      save(result.programs, result.message)
    } catch (e) {
      setEdit((current) => (current ? { ...current, error: (e as Error).message } : current))
    }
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
            ? `Replace this saved ${languages[programLanguage(program)].name} script with ${file}? Assigned tractors will use the new code tomorrow.`
            : 'Remove this saved script and its assignments. Your current editor stays as it is.'}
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
                try {
                  prepare(code, program.fields.length > 0, language)
                } catch (e) {
                  return setError((e as Error).message)
                }
                save(
                  programs.map((p) => (p === program ? { ...p, code, language } : p)),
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
      <h3>Morning schedule</h3>
      <p>
        Each tractor can run one saved script at 06:00. Advance the day to start. Leave farm.wait()
        out of daily scripts.
      </p>
      {farm.fields.map((f) => (
        <label key={f.id} className="listing assignment">
          <CalendarClock aria-hidden="true" />
          <span className="listingBody">
            <b>{f.name}</b>
            <small>{tractorName(f)}</small>
          </span>
          <select
            aria-label={'Schedule for ' + f.name}
            disabled={busy || !programs.length}
            value={assigned(f.id)?.name ?? ''}
            onChange={(e) => {
              if (busy) return
              const title = e.target.value
              const target = programs.find((p) => p.name === title)
              try {
                if (target) prepare(target.code, true, target.language)
              } catch (e) {
                return setError((e as Error).message)
              }
              setError('')
              setCardError(undefined)
              save(
                assignProgram(programs, f.id, title),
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
            <Button
              className="primary"
              disabled={busy || updates.length > 0}
              onClick={() => advance(days)}
            >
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
          type="button"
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
      <SavedScriptsImport
        programs={programs}
        busy={busy}
        activeCardEdit={edit !== undefined}
        save={save}
        onInteract={() => {
          setEdit(undefined)
          setCardError(undefined)
          setError('')
        }}
      />
      {programs.length > 0 && (
        <ul className="programLibrary">
          {programs.map((p, index) => {
            const lang = programLanguage(p)
            const lines = countLines(p.code)
            const assignedFields = p.fields.length
              ? p.fields.map((i) => farm.fields[i].name).join(', ')
              : ''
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
                      {languages[lang].name} · {assignedFields || 'Unassigned'} · {lines}{' '}
                      {lines === 1 ? 'line' : 'lines'}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="smallButton"
                    disabled={busy}
                    aria-label={'Load ' + p.name}
                    onClick={() => load(p.code, lang)}
                  >
                    Load
                  </button>
                </div>
                <div className="programCardActions">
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
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy || (code === p.code && language === lang)}
                    aria-label={'Update ' + p.name}
                    onClick={() => {
                      setEdit(undefined)
                      setCardError(undefined)
                      setConfirm({ program: p, action: 'Update' })
                      setError('')
                    }}
                  >
                    Update
                  </button>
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
                      <button
                        type="button"
                        className="quiet programCodeDownload"
                        aria-label={`Download ${p.name} as ${programFilename(p)}`}
                        onClick={() => {
                          try {
                            downloadProgram(p)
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

type PendingImport = {
  id: number
  filename: string
  language: Language
  code: string
  name: string
  error: string
}

type SavedScriptsImportProps = {
  programs: Program[]
  busy: boolean
  activeCardEdit: boolean
  save: (programs: Program[], message: string) => void
  onInteract: () => void
}

function SavedScriptsImport({
  programs,
  busy,
  activeCardEdit,
  save,
  onInteract,
}: SavedScriptsImportProps) {
  const idPrefix = useId()
  const [pending, setPending] = useState<PendingImport>()
  const [error, setError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const triggerButton = useRef<HTMLButtonElement>(null)
  const request = useRef(0)
  const programsRef = useRef(programs)
  programsRef.current = programs

  useEffect(
    () => () => {
      request.current++
    },
    [],
  )

  useEffect(() => {
    if (!pending) return
    const input = nameInput.current
    if (!input) return
    input.focus()
    input.select()
  }, [pending?.id])

  useEffect(() => {
    if (!activeCardEdit) return
    request.current++
    setPending(undefined)
    setError('')
  }, [activeCardEdit])

  useEffect(() => {
    if (programs.length < MAX_PROGRAMS && error === FULL_LIBRARY_IMPORT_ERROR) {
      setError('')
    }
  }, [programs.length, error])

  function openPicker() {
    if (busy) return
    onInteract()
    if (programs.length >= MAX_PROGRAMS) {
      setPending(undefined)
      setError(FULL_LIBRARY_IMPORT_ERROR)
      return
    }
    setError('')
    fileInput.current?.click()
  }

  async function handleFile(file: File) {
    if (busy) return
    onInteract()
    const id = ++request.current
    if (programsRef.current.length >= MAX_PROGRAMS) {
      setPending(undefined)
      setError(FULL_LIBRARY_IMPORT_ERROR)
      return
    }
    setError('')
    try {
      const draft = await readProgramFile(file)
      if (id !== request.current) return
      if (programsRef.current.length >= MAX_PROGRAMS) {
        setPending(undefined)
        setError(FULL_LIBRARY_IMPORT_ERROR)
        return
      }
      setPending({
        id,
        ...draft,
        name: suggestImportName(programsRef.current, draft.filename),
        error: '',
      })
    } catch (e) {
      if (id !== request.current) return
      setPending(undefined)
      setError((e as Error).message)
    }
  }

  function cancelImport() {
    request.current++
    setPending(undefined)
    setError('')
    triggerButton.current?.focus()
  }

  function submitImport() {
    if (busy || !pending) return
    try {
      const result = importProgram(programs, pending, pending.name)
      setPending(undefined)
      setError('')
      save(result.programs, result.message)
      triggerButton.current?.focus()
    } catch (e) {
      setPending((current) => (current ? { ...current, error: (e as Error).message } : current))
    }
  }

  const formId = `${idPrefix}-import-form`
  const inputId = `${idPrefix}-import-name`
  const hintId = `${idPrefix}-import-hint`
  const errId = `${idPrefix}-import-err`
  const lines = pending ? countLines(pending.code) : 0

  return (
    <>
      <div className="lineTitle programLibraryHeader">
        <div className="programLibraryHeading">
          <h3>Saved scripts</h3>
          <small>
            {programs.length} / {MAX_PROGRAMS}
          </small>
        </div>
        <button
          ref={triggerButton}
          type="button"
          className="smallButton programImportButton"
          disabled={busy}
          aria-expanded={pending !== undefined}
          aria-controls={pending ? formId : undefined}
          onClick={openPicker}
        >
          <Upload aria-hidden="true" />
          Import
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".py,.ts"
          aria-label="Import .py or .ts script file"
          disabled={busy}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void handleFile(file)
            // Let the player choose the same file again after fixing or cancelling.
            e.target.value = ''
          }}
        />
      </div>
      {error && (
        <p className="warning programImportError" role="alert">
          {error}
        </p>
      )}
      {pending && (
        <form
          id={formId}
          className="programInlineForm programImportForm"
          aria-label="Import script"
          onSubmit={(e) => {
            e.preventDefault()
            submitImport()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              cancelImport()
            }
          }}
        >
          <div className="programImportMeta">
            <b>Import script</b>
            <small>
              {pending.filename} · {languages[pending.language].name} · {lines}{' '}
              {lines === 1 ? 'line' : 'lines'}
            </small>
          </div>
          <div
            className="programCode programImportPreview"
            role="region"
            aria-label={`Imported ${languages[pending.language].name} code preview`}
          >
            <div className="programCodeBar">
              <span className="programCodeMeta">{languages[pending.language].file} · Preview</span>
              <span>
                {lines} {lines === 1 ? 'line' : 'lines'}
              </span>
            </div>
            <pre tabIndex={0}>
              <code>{pending.code}</code>
            </pre>
          </div>
          <label htmlFor={inputId}>Script name</label>
          <input
            id={inputId}
            ref={nameInput}
            type="text"
            maxLength={MAX_NAME}
            disabled={busy}
            value={pending.name}
            aria-invalid={pending.error ? true : undefined}
            aria-describedby={pending.error ? `${hintId} ${errId}` : hintId}
            onChange={(e) =>
              setPending((current) =>
                current ? { ...current, name: e.target.value, error: '' } : current,
              )
            }
          />
          <small id={hintId}>
            Adds an unassigned {languages[pending.language].name} script. Nothing runs, and your
            editor stays unchanged.
          </small>
          {busy && (
            <p className="warning" role="status">
              Finish or stop the current run before importing.
            </p>
          )}
          {pending.error && (
            <p id={errId} className="warning" role="alert">
              {pending.error}
            </p>
          )}
          <div className="programInlineActions">
            <button type="button" className="smallButton" onClick={cancelImport}>
              Cancel
            </button>
            <button type="submit" className="smallButton" disabled={busy}>
              Add script
            </button>
          </div>
        </form>
      )}
      {programs.length === 0 && !pending && (
        <p className="programLibraryEmpty">
          No saved scripts yet. Save your editor above or import a .py or .ts file.
        </p>
      )}
    </>
  )
}
