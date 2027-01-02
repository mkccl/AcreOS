import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Upload } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MAX_NAME, MAX_PROGRAMS, type Program } from './farm'
import { languages, type Language } from './language'
import { countLines } from './programLibrary'
import { addBundleLabel, bundleHint, BundleReview, useBundlePlan } from './BundleReview'
import {
  bundleRoomError,
  suggestBundleName,
  type BundleTarget,
} from './scriptBundle'
import {
  BUNDLE_EXTENSION,
  FULL_LIBRARY_IMPORT_ERROR,
  importProgram,
  readProgramFile,
  suggestImportName,
  type ImportedProgramDraft,
} from './programFiles'

export function ScriptCodePreview({
  code,
  language,
  label,
  meta,
  className,
}: {
  code: string
  language: Language
  label?: string
  meta?: string
  className?: string
}) {
  const lines = countLines(code)
  return (
    <div
      className={cn('programCode programImportPreview', className)}
      role="region"
      aria-label={label ?? `${languages[language].name} code preview`}
    >
      <div className="programCodeBar">
        <span className="programCodeMeta">{meta ?? `${languages[language].file} · Preview`}</span>
        <span>
          {lines} {lines === 1 ? 'line' : 'lines'}
        </span>
      </div>
      <pre tabIndex={0}>
        <code>{code}</code>
      </pre>
    </div>
  )
}

export type ScriptImportReviewFormProps = {
  formId: string
  ariaLabel?: string
  title?: string
  subtitle?: string
  code: string
  language: Language
  previewLabel?: string
  review?: ReactNode
  name: string
  onNameChange: (value: string) => void
  nameDisabled?: boolean
  error?: string
  warning?: string | null
  busy?: boolean
  busyMessage?: string
  hint: string
  submitLabel?: string
  cancelLabel?: string
  submitDisabled?: boolean
  extraActions?: ReactNode
  inputRef?: RefObject<HTMLInputElement | null>
  className?: string
  onSubmit: () => void
  onCancel: () => void
}

export function ScriptImportReviewForm({
  formId,
  ariaLabel = 'Import script',
  title = 'Import script',
  subtitle,
  code,
  language,
  previewLabel,
  review,
  name,
  onNameChange,
  nameDisabled = false,
  error,
  warning,
  busy = false,
  busyMessage = 'Finish or stop the current run before importing.',
  hint,
  submitLabel = 'Add script',
  cancelLabel = 'Cancel',
  submitDisabled = false,
  extraActions,
  inputRef,
  className,
  onSubmit,
  onCancel,
}: ScriptImportReviewFormProps) {
  const inputId = `${formId}-name`
  const hintId = `${formId}-hint`
  const errId = `${formId}-err`

  return (
    <form
      id={formId}
      className={cn('programInlineForm programImportForm', className)}
      aria-label={ariaLabel}
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onCancel()
        }
      }}
    >
      {(title || subtitle) && (
        <div className="programImportMeta">
          {title && <b>{title}</b>}
          {subtitle && <small>{subtitle}</small>}
        </div>
      )}
      {review ?? (
        <ScriptCodePreview
          code={code}
          language={language}
          label={previewLabel ?? `Imported ${languages[language].name} code preview`}
        />
      )}
      {warning && (
        <p className="warning" role="status">
          {warning}
        </p>
      )}
      <label htmlFor={inputId}>Script name</label>
      <input
        id={inputId}
        ref={inputRef}
        type="text"
        maxLength={MAX_NAME}
        disabled={busy || nameDisabled}
        value={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${hintId} ${errId}` : hintId}
        onChange={(e) => onNameChange(e.target.value)}
      />
      <small id={hintId}>{hint}</small>
      {busy && (
        <p className="warning" role="status">
          {busyMessage}
        </p>
      )}
      {error && (
        <p id={errId} className="warning" role="alert">
          {error}
        </p>
      )}
      <div className="programInlineActions">
        <button type="button" className="smallButton" onClick={onCancel}>
          {cancelLabel}
        </button>
        {extraActions}
        <button type="submit" className="smallButton" disabled={busy || submitDisabled}>
          {submitLabel}
        </button>
      </div>
    </form>
  )
}

type PendingImport = ImportedProgramDraft & {
  id: number
  name: string
  error: string
}

type SavedScriptsImportProps = {
  programs: Program[]
  target: BundleTarget
  busy: boolean
  activeCardEdit: boolean
  save: (programs: Program[], message: string) => void
  onInteract: () => void
}

export function SavedScriptsImport({
  programs,
  target,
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
  const targetRef = useRef(target)
  targetRef.current = target
  const bundle = pending?.bundle
  const plan = useBundlePlan(programs, bundle, target, pending?.name ?? '')
  const noRoom = bundle ? bundleRoomError(programs, bundle) : ''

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
        name: draft.bundle
          ? suggestBundleName(programsRef.current, draft.bundle, targetRef.current.drafts)
          : suggestImportName(programsRef.current, draft.filename),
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
      const result = importProgram(programs, pending, pending.name, target)
      setPending(undefined)
      setError('')
      save(result.programs, result.message)
      triggerButton.current?.focus()
    } catch (e) {
      setPending((current) => (current ? { ...current, error: (e as Error).message } : current))
    }
  }

  const formId = `${idPrefix}-import-form`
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
          accept={'.py,.ts,' + BUNDLE_EXTENSION}
          aria-label="Import .py, .ts or .acreos.json script file"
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
        <ScriptImportReviewForm
          formId={formId}
          title="Import script"
          subtitle={
            bundle
              ? pending.filename
              : `${pending.filename} · ${languages[pending.language].name} · ${lines} ${
                  lines === 1 ? 'line' : 'lines'
                }`
          }
          code={pending.code}
          language={pending.language}
          review={bundle && <BundleReview bundle={bundle} plan={plan} />}
          submitLabel={bundle && addBundleLabel(bundle)}
          submitDisabled={!!noRoom}
          name={pending.name}
          onNameChange={(value) =>
            setPending((current) => (current ? { ...current, name: value, error: '' } : current))
          }
          error={noRoom || pending.error}
          busy={busy}
          hint={
            bundle
              ? bundleHint(bundle) + ' Your editor stays unchanged.'
              : `Adds an unassigned ${languages[pending.language].name} script. Nothing runs, and your editor stays unchanged.`
          }
          inputRef={nameInput}
          onSubmit={submitImport}
          onCancel={cancelImport}
        />
      )}
      {programs.length === 0 && !pending && (
        <p className="programLibraryEmpty">
          No saved scripts yet. Save your editor above or import a .py or .ts file.
        </p>
      )}
    </>
  )
}
