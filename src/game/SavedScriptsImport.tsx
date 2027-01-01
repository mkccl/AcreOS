import { useEffect, useId, useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { MAX_NAME, MAX_PROGRAMS, type Program } from './farm'
import { languages } from './language'
import { countLines } from './programLibrary'
import {
  FULL_LIBRARY_IMPORT_ERROR,
  importProgram,
  readProgramFile,
  suggestImportName,
  type ImportedProgramDraft,
} from './programFiles'

type PendingImport = ImportedProgramDraft & {
  id: number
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

export function SavedScriptsImport({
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
