import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PixelButton } from '@/components/ui/pixel-button'
import type { FarmStore } from '@/lib/farmStore'
import { slotLabel, type SavedFarm, type Slot } from '@/lib/saves'
import { MAX_NAME, MAX_PROGRAMS, type Program } from './farm'
import { languages, type Language } from './language'
import { FULL_LIBRARY_IMPORT_ERROR, importProgram } from './programFiles'
import { countLines } from './programLibrary'
import { ScriptCodePreview, ScriptImportReviewForm } from './SavedScriptsImport'
import {
  addSharedScriptToSave,
  checkSharedScriptSyntax,
  clearScriptShareHash,
  parseScriptShareHash,
  replaceBrowserHash,
  suggestSharedScriptName,
  type ParsedScriptShare,
  type SharedScript,
} from './scriptShare'
import './programs.css'
import './scriptShare.css'

export function useSharedScriptHash() {
  const [incoming, setIncoming] = useState<ParsedScriptShare | null>(null)
  const request = useRef(0)

  const readHash = useCallback(() => {
    if (typeof window === 'undefined') return
    const id = ++request.current
    const hash = window.location.hash
    void parseScriptShareHash(hash).then((parsed) => {
      if (id === request.current) setIncoming(parsed)
    })
  }, [])

  useEffect(() => {
    readHash()
    window.addEventListener('hashchange', readHash)
    return () => {
      request.current++
      window.removeEventListener('hashchange', readHash)
    }
  }, [readHash])

  const dismiss = useCallback(() => {
    request.current++
    setIncoming(null)
    if (typeof window !== 'undefined') {
      replaceBrowserHash(clearScriptShareHash(window.location.hash))
    }
  }, [])

  return { incoming, dismiss }
}

export function ManualCopyUrlDialog({
  url,
  title = 'Copy script link',
  description = 'Clipboard access is unavailable. Copy this link manually — the script stays after # so it is never sent to the server.',
  label = 'Shareable script link',
  onClose,
}: {
  url: string | null
  title?: string
  description?: string
  label?: string
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const titleId = useId()

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (url) {
      if (!element.open) element.showModal()
      input.current?.focus()
      input.current?.select()
    } else if (element.open) {
      element.close()
    }
  }, [url])

  return (
    <dialog
      ref={dialog}
      className="sharedScriptDialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) onClose()
      }}
    >
      {url && (
        <article>
          <header>
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="icon" aria-label="Close" onClick={onClose}>
              <X />
            </button>
          </header>
          <p className="sharedScriptNotice">{description}</p>
          <input
            ref={input}
            className="sharedScriptUrl"
            type="text"
            readOnly
            aria-label={label}
            value={url}
            onFocus={(e) => e.currentTarget.select()}
          />
          <div className="sharedScriptActions">
            <button type="button" className="smallButton" onClick={onClose}>
              Done
            </button>
          </div>
        </article>
      )}
    </dialog>
  )
}

export function GameSharedScriptDialog({
  incoming,
  programs,
  busy,
  onSaveProgram,
  onLoadEditor,
  onClose,
}: {
  incoming: ParsedScriptShare | null
  programs: Program[]
  busy: boolean
  onSaveProgram: (programs: Program[], message: string) => void
  onLoadEditor: (code: string, language: Language) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const formId = useId()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const programsRef = useRef(programs)
  programsRef.current = programs

  const script = incoming?.ok ? incoming.script : null
  const syntaxWarning = script ? checkSharedScriptSyntax(script) : null
  const full = programs.length >= MAX_PROGRAMS

  useEffect(() => {
    if (!script) return
    setName(suggestSharedScriptName(programsRef.current, script))
    setError('')
  }, [script])

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (incoming) {
      element.scrollTop = 0
      if (!element.open) element.showModal()
    } else if (element.open) {
      element.close()
    }
  }, [incoming])

  function submitSave() {
    if (busy || !script) return
    try {
      const result = importProgram(programs, script, name)
      setError('')
      onSaveProgram(result.programs, result.message)
      onClose()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  function loadIntoEditor() {
    if (busy || !script) return
    onLoadEditor(script.code, script.language)
    onClose()
  }

  const lines = script ? countLines(script.code) : 0

  return (
    <dialog
      ref={dialog}
      className="operations sharedScriptDialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) onClose()
      }}
    >
      {incoming && (
        <article>
          <header>
            <h2 id={titleId}>
              {incoming.ok
                ? 'Review shared script'
                : incoming.kind === 'too-long'
                  ? 'Script link is too long'
                  : 'Script link could not be opened'}
            </h2>
            <button type="button" className="icon" aria-label="Close" onClick={onClose}>
              <X />
            </button>
          </header>
          {!incoming.ok ? (
            <>
              <p className="warning" role="alert">
                {incoming.message}
              </p>
              <div className="sharedScriptActions">
                <button type="button" className="smallButton" onClick={onClose}>
                  Dismiss
                </button>
              </div>
            </>
          ) : (
            script && (
              <>
                <p className="sharedScriptNotice">
                  Review this shared {languages[script.language].name} script before using it.
                  Nothing runs automatically, and your editor and saved scripts stay unchanged until
                  you choose.
                </p>
                <ScriptImportReviewForm
                  formId={formId}
                  ariaLabel="Save shared script"
                  title={script.name ?? 'Shared script'}
                  subtitle={`${languages[script.language].name} · ${lines} ${
                    lines === 1 ? 'line' : 'lines'
                  } · ${script.code.length.toLocaleString()} chars`}
                  code={script.code}
                  language={script.language}
                  previewLabel={`Shared ${languages[script.language].name} code preview`}
                  name={name}
                  onNameChange={(value) => {
                    setName(value)
                    setError('')
                  }}
                  nameDisabled={full}
                  warning={
                    syntaxWarning
                      ? `Syntax check: ${syntaxWarning} You can still load it into the editor to edit it.`
                      : null
                  }
                  error={full ? FULL_LIBRARY_IMPORT_ERROR : error}
                  busy={busy}
                  busyMessage="Finish or stop the current run before importing or loading this script."
                  hint={`Adds an unassigned ${languages[script.language].name} script to Saved scripts (${programs.length} / ${MAX_PROGRAMS}). Nothing runs, and your editor stays unchanged.`}
                  submitLabel="Add to saved scripts"
                  submitDisabled={full}
                  inputRef={nameInput}
                  onSubmit={submitSave}
                  onCancel={onClose}
                />
                <div className="sharedScriptEditorOption">
                  <small>
                    Or replace your {languages[script.language].name} editor draft without running
                    it. You can restore your previous draft from the console.
                  </small>
                  <Button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={loadIntoEditor}
                  >
                    Load into editor
                  </Button>
                </div>
              </>
            )
          )}
        </article>
      )}
    </dialog>
  )
}

export function PracticeSharedScriptDialog({
  incoming,
  lessonTitle,
  contextHint,
  busy,
  onLoadEditor,
  onClose,
}: {
  incoming: ParsedScriptShare | null
  lessonTitle: string
  contextHint?: string
  busy: boolean
  onLoadEditor: (code: string, language: Language) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  const script = incoming?.ok ? incoming.script : null
  const syntaxWarning = script ? checkSharedScriptSyntax(script) : null

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (incoming) {
      element.scrollTop = 0
      if (!element.open) element.showModal()
    } else if (element.open) {
      element.close()
    }
  }, [incoming])

  return (
    <dialog
      ref={dialog}
      className="operations sharedScriptDialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === dialog.current) onClose()
      }}
    >
      {incoming && (
        <article>
          <header>
            <h2 id={titleId}>
              {incoming.ok
                ? 'Review shared script'
                : incoming.kind === 'too-long'
                  ? 'Script link is too long'
                  : 'Script link could not be opened'}
            </h2>
            <button type="button" className="icon" aria-label="Close" onClick={onClose}>
              <X />
            </button>
          </header>
          {!incoming.ok ? (
            <>
              <p className="warning" role="alert">
                {incoming.message}
              </p>
              <div className="sharedScriptActions">
                <button type="button" className="smallButton" onClick={onClose}>
                  Dismiss
                </button>
              </div>
            </>
          ) : (
            script && (
              <>
                <p className="sharedScriptNotice">
                  Review this shared {languages[script.language].name} script before loading it.
                  Nothing runs automatically, and your drafts stay unchanged until you choose.
                </p>
                <ScriptCodePreview
                  code={script.code}
                  language={script.language}
                  label={`Shared ${languages[script.language].name} code preview`}
                  meta={`${script.name ?? languages[script.language].file} · ${languages[script.language].name}`}
                />
                {syntaxWarning && (
                  <p className="warning" role="status">
                    Syntax check: {syntaxWarning} You can still load it into the editor to edit it.
                  </p>
                )}
                <p className="sharedScriptNotice">
                  {contextHint ?? (
                    <>
                      Loading replaces your {languages[script.language].name} draft for{' '}
                      <b>{lessonTitle}</b> without running it. Other exercises and drafts stay
                      intact.
                    </>
                  )}
                </p>
                {busy && (
                  <p className="warning" role="status">
                    Finish or stop the current run before loading this script.
                  </p>
                )}
                <div className="sharedScriptActions">
                  <button type="button" className="smallButton" onClick={onClose}>
                    Cancel
                  </button>
                  <Button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() => {
                      onLoadEditor(script.code, script.language)
                      onClose()
                    }}
                  >
                    Load into editor
                  </Button>
                </div>
              </>
            )
          )}
        </article>
      )}
    </dialog>
  )
}

export function TitleSharedScriptDialog({
  incoming,
  saves,
  store,
  onSaved,
  onOpenFarm,
  onTryDemo,
  onClose,
}: {
  incoming: ParsedScriptShare
  saves: SavedFarm[]
  store: FarmStore
  onSaved: (updated?: SavedFarm) => void
  onOpenFarm: (save: SavedFarm) => void
  onTryDemo: (script: SharedScript) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const titleId = useId()
  const nameInputId = useId()

  const script = incoming.ok ? incoming.script : null
  const [selectedSlot, setSelectedSlot] = useState<Slot | undefined>(saves[0]?.slot)
  const target = saves.find((entry) => entry.slot === selectedSlot) ?? saves[0]
  const targetPrograms = target?.farm.progress?.programs ?? []
  const targetFull = target ? targetPrograms.length >= MAX_PROGRAMS : false

  const [name, setName] = useState(() =>
    script ? suggestSharedScriptName(targetPrograms, script) : '',
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [added, setAdded] = useState<{ savedFarm: SavedFarm; message: string } | null>(null)
  const targetProgramsRef = useRef(targetPrograms)
  targetProgramsRef.current = targetPrograms

  useEffect(() => {
    setAdded(null)
    setError(null)
    setName(script ? suggestSharedScriptName(targetProgramsRef.current, script) : '')
  }, [incoming, script])

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    heading.current?.focus()
    return () => element.close()
  }, [])

  function selectFarm(slot: Slot) {
    setSelectedSlot(slot)
    setError(null)
    const next = saves.find((entry) => entry.slot === slot)
    if (script && next) {
      setName(suggestSharedScriptName(next.farm.progress?.programs ?? [], script))
    }
  }

  async function submitSave() {
    if (!script || !target || saving) return
    setSaving(true)
    setError(null)
    try {
      const result = addSharedScriptToSave(target.farm, script, name)
      const savedFarm: SavedFarm = { slot: target.slot, farm: result.save }
      await store.write(target.slot, target.farm, result.save)
      onSaved(savedFarm)
      setAdded({ savedFarm, message: result.message })
    } catch (e) {
      const message = (e as Error).message
      setError(
        message === 'Save changed'
          ? 'That save changed in another tab. Refresh or pick another slot.'
          : message,
      )
      onSaved()
    } finally {
      setSaving(false)
    }
  }

  const lines = script ? countLines(script.code) : 0
  const syntaxWarning = script ? checkSharedScriptSyntax(script) : null

  return (
    <dialog
      ref={dialog}
      className="farm-dialog restore-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        if (!saving) onClose()
      }}
    >
      <div className="game-panel">
        <h2 id={titleId} ref={heading} tabIndex={-1}>
          {incoming.ok
            ? 'Review shared script'
            : incoming.kind === 'too-long'
              ? 'Script link is too long'
              : 'Script link could not be opened'}
        </h2>
        {!incoming.ok ? (
          <>
            <p role="alert">{incoming.message}</p>
            <div className="panel-actions">
              <PixelButton type="button" tone="primary" onClick={onClose}>
                Dismiss
              </PixelButton>
            </div>
          </>
        ) : added ? (
          <>
            <p className="shared-script-status" role="status">
              {added.message} in {added.savedFarm.farm.name}. Added as an unassigned script —
              nothing ran, and your drafts and schedules stayed unchanged.
            </p>
            <div className="panel-actions">
              <PixelButton type="button" onClick={onClose}>
                Done
              </PixelButton>
              <PixelButton
                type="button"
                tone="primary"
                onClick={() => {
                  onClose()
                  onOpenFarm(added.savedFarm)
                }}
              >
                Open {added.savedFarm.farm.name}
              </PixelButton>
            </div>
          </>
        ) : (
          script && (
            <>
              <dl className="backup-summary">
                {script.name && (
                  <div>
                    <dt>Name</dt>
                    <dd>{script.name}</dd>
                  </div>
                )}
                <div>
                  <dt>Language</dt>
                  <dd>{languages[script.language].name}</dd>
                </div>
                <div>
                  <dt>Lines</dt>
                  <dd>{lines}</dd>
                </div>
                <div>
                  <dt>Characters</dt>
                  <dd>{script.code.length.toLocaleString()}</dd>
                </div>
              </dl>

              <p>
                Only use scripts from people you trust. Nothing runs automatically, and your saves
                stay unchanged until you choose.
              </p>

              <pre
                className="shared-script-code"
                tabIndex={0}
                aria-label={`Shared ${languages[script.language].name} code preview`}
              >
                <code>{script.code}</code>
              </pre>

              {syntaxWarning && (
                <p className="schedule-warning" role="status">
                  Syntax check: {syntaxWarning} You can still open it in the demo editor to edit it.
                </p>
              )}

              {saves.length > 0 && target ? (
                <form
                  className="backup-scripts"
                  inert={saving}
                  onSubmit={(e) => {
                    e.preventDefault()
                    submitSave()
                  }}
                >
                  <fieldset>
                    <legend>Add to a saved farm</legend>
                    {saves.map(({ slot, farm }) => {
                      const count = farm.progress?.programs?.length ?? 0
                      return (
                        <label key={slot}>
                          <input
                            type="radio"
                            name="shared-script-slot"
                            checked={target.slot === slot}
                            onChange={() => selectFarm(slot)}
                          />
                          <span>
                            {slotLabel(slot)} · {farm.name} ({count} / {MAX_PROGRAMS} scripts)
                          </span>
                        </label>
                      )
                    })}
                  </fieldset>

                  <label htmlFor={nameInputId}>
                    Script name
                    <input
                      id={nameInputId}
                      type="text"
                      maxLength={MAX_NAME}
                      disabled={targetFull}
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value)
                        setError(null)
                      }}
                    />
                  </label>
                  <p className="shared-script-hint">
                    Adds an unassigned {languages[script.language].name} script to Saved scripts.
                    Your editor drafts and schedules stay untouched. If this farm is open in
                    another tab, close it there first or open this link in that tab so it can keep
                    saving.
                  </p>
                  {targetFull && <p role="alert">{FULL_LIBRARY_IMPORT_ERROR}</p>}
                  {error && <p role="alert">{error}</p>}
                  <div className="panel-actions">
                    <PixelButton type="button" onClick={onClose}>
                      Cancel
                    </PixelButton>
                    <PixelButton type="button" onClick={() => onTryDemo(script)}>
                      Open in demo editor
                    </PixelButton>
                    <PixelButton type="submit" tone="primary" disabled={targetFull}>
                      {saving ? 'Saving…' : 'Add to saved scripts'}
                    </PixelButton>
                  </div>
                </form>
              ) : (
                <>
                  <p className="shared-script-hint">
                    No saved farms yet. Open this script in the in-memory automation demo to inspect
                    or try it without creating a save.
                  </p>
                  <div className="panel-actions">
                    <PixelButton type="button" onClick={onClose}>
                      Cancel
                    </PixelButton>
                    <PixelButton
                      type="button"
                      tone="primary"
                      onClick={() => onTryDemo(script)}
                    >
                      Open in demo editor
                    </PixelButton>
                  </div>
                </>
              )}
            </>
          )
        )}
      </div>
    </dialog>
  )
}

export function ChallengeListSharedScriptDialog({
  incoming,
  unknownId,
  options,
  onOpenChallenge,
  onClose,
}: {
  incoming: ParsedScriptShare
  unknownId?: string
  options: readonly { id: string; title: string }[]
  onOpenChallenge: (challengeId: string, script: SharedScript) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const titleId = useId()
  const [selectedId, setSelectedId] = useState(options[0]?.id ?? '')

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    heading.current?.focus()
    return () => element.close()
  }, [])

  const script = incoming.ok ? incoming.script : null
  const lines = script ? countLines(script.code) : 0
  const syntaxWarning = script ? checkSharedScriptSyntax(script) : null

  return (
    <dialog
      ref={dialog}
      className="farm-dialog restore-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="game-panel">
        <h2 id={titleId} ref={heading} tabIndex={-1}>
          {incoming.ok
            ? 'Review shared challenge script'
            : incoming.kind === 'too-long'
              ? 'Script link is too long'
              : 'Script link could not be opened'}
        </h2>
        {!incoming.ok ? (
          <>
            <p role="alert">{incoming.message}</p>
            <div className="panel-actions">
              <PixelButton type="button" tone="primary" onClick={onClose}>
                Dismiss
              </PixelButton>
            </div>
          </>
        ) : (
          script && (
            <>
              {unknownId && (
                <p role="alert">
                  Challenge “{unknownId}” was not found. Review the script below and choose a
                  challenge to open it in.
                </p>
              )}
              <dl className="backup-summary">
                {script.name && (
                  <div>
                    <dt>Name</dt>
                    <dd>{script.name}</dd>
                  </div>
                )}
                <div>
                  <dt>Language</dt>
                  <dd>{languages[script.language].name}</dd>
                </div>
                <div>
                  <dt>Lines</dt>
                  <dd>{lines}</dd>
                </div>
                <div>
                  <dt>Characters</dt>
                  <dd>{script.code.length.toLocaleString()}</dd>
                </div>
              </dl>

              <p>
                Only use scripts from people you trust. Opening replaces your{' '}
                {languages[script.language].name} draft for the chosen challenge without running it
                or changing your personal bests. Run it after loading to compute its medal and
                score—if it beats your best, it replaces your best score and script.
              </p>

              <pre
                className="shared-script-code"
                tabIndex={0}
                aria-label={`Shared ${languages[script.language].name} code preview`}
              >
                <code>{script.code}</code>
              </pre>

              {syntaxWarning && (
                <p className="schedule-warning" role="status">
                  Syntax check: {syntaxWarning} You can still load it into a challenge to edit it.
                </p>
              )}

              <form
                className="backup-scripts"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (selectedId) onOpenChallenge(selectedId, script)
                }}
              >
                <fieldset>
                  <legend>Choose a challenge</legend>
                  {options.map((item) => (
                    <label key={item.id}>
                      <input
                        type="radio"
                        name="shared-challenge-id"
                        checked={selectedId === item.id}
                        onChange={() => setSelectedId(item.id)}
                      />
                      <span>{item.title}</span>
                    </label>
                  ))}
                </fieldset>
                <div className="panel-actions">
                  <PixelButton type="button" onClick={onClose}>
                    Cancel
                  </PixelButton>
                  <PixelButton type="submit" tone="primary" disabled={!selectedId}>
                    Open in editor
                  </PixelButton>
                </div>
              </form>
            </>
          )
        )}
      </div>
    </dialog>
  )
}
