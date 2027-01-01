import { useState, type Ref } from 'react'
import { FilePlus2, RotateCcw, Save } from 'lucide-react'
import { GameMenu } from './GameMenu'
import { MAX_NAME, type Farm, type Program } from './farm'
import { isLanguage, languages, type Language } from './language'
import { importProgram } from './programFiles'
import { programLanguage, saveFile } from './programLibrary'

export function ScriptFiles({
  saveRef,
  farm,
  programs,
  active,
  language,
  locked,
  busy,
  open,
  newFile,
  update,
}: {
  saveRef?: Ref<HTMLButtonElement>
  farm: Farm
  programs: Program[]
  active?: Program
  language: Language
  locked: boolean
  busy: boolean
  open: (name?: string, scratch?: Language) => void
  newFile?: () => void
  update: (file: Program) => void
}) {
  const [failure, setFailure] = useState<{ file: Program; message: string }>()
  const [reverting, setReverting] = useState<Program>()
  const dirty = active?.draft !== undefined
  function save() {
    if (!active || active.draft === undefined) return
    try {
      update(saveFile(active, active.draft, language))
      setFailure(undefined)
    } catch (e) {
      setFailure({ file: active, message: (e as Error).message })
    }
  }
  return (
    <>
      <div className="scriptFiles">
        <select
          aria-label="Open script file"
          title={active?.name ?? languages[language].file}
          value={active ? 'file:' + active.name : language}
          disabled={locked}
          onChange={(e) => {
            const value = e.target.value
            if (isLanguage(value)) open(undefined, value)
            else open(value.slice(5))
          }}
        >
          <optgroup label="Editor drafts">
            {Object.entries(languages).map(([id, option]) => (
              <option key={id} value={id}>
                {option.file}
              </option>
            ))}
          </optgroup>
          {!!programs.length && (
            <optgroup label="Script files">
              {programs.map((p) => (
                <option key={p.name} value={'file:' + p.name}>
                  {p.draft !== undefined ? '● ' : ''}
                  {p.name} · {languages[programLanguage(p)].name}
                  {p.helper && ' · Helper'}
                  {p.role === 'machine' && ' · Machine'}
                  {p.role === 'field' && ' · Field plan'}
                  {p.role === 'farm' && ' · Farm plan'}
                  {p.fields.map((id) => ' · ' + farm.fields[id].name)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {newFile && (
          <button
            disabled={busy}
            onClick={newFile}
            aria-label="New script file"
            title="New script file"
          >
            <FilePlus2 /> New
          </button>
        )}
        {active && (
          <>
            {dirty && (
              <button
                disabled={busy}
                aria-label="Discard file edits"
                title="Revert to the last saved version"
                onClick={() => setReverting(active)}
              >
                <RotateCcw />
              </button>
            )}
            <button
              ref={saveRef}
              disabled={busy || !dirty}
              title="Save changes for schedules and use()"
              onClick={save}
            >
              <Save />
              {dirty ? 'Save' : 'Saved'}
            </button>
          </>
        )}
      </div>
      {active && reverting === active && (
        <GameMenu title="Discard file edits?" back={() => setReverting(undefined)}>
          <p>Revert {active.name} to its last saved version? Your unsaved edits will be lost.</p>
          <div className="actions">
            <button className="smallButton" onClick={() => setReverting(undefined)}>
              Keep editing
            </button>
            <button
              className="smallButton danger"
              disabled={busy}
              onClick={() => {
                const { draft, ...saved } = active
                update(saved)
                setFailure(undefined)
                setReverting(undefined)
              }}
            >
              Discard edits
            </button>
          </div>
        </GameMenu>
      )}
      {failure && failure.file === active && (
        <div role="alert" className="fileError">
          {failure.message}
        </div>
      )}
    </>
  )
}

export function NewScriptFile({
  programs,
  language,
  code,
  create,
}: {
  programs: Program[]
  language: Language
  code: string
  create: (next: Program[], name: string) => void
}) {
  const [name, setName] = useState('')
  const [lang, setLang] = useState(language)
  const [copy, setCopy] = useState(false)
  const [error, setError] = useState('')
  return (
    <form
      className="programInlineForm newScriptFile"
      onSubmit={(e) => {
        e.preventDefault()
        try {
          const starter = lang === 'python' ? 'print(field.name)' : 'console.log(field.name);'
          const result = importProgram(
            programs,
            { code: copy ? code : starter, language: lang },
            name,
          )
          create(result.programs, result.program.name)
        } catch (e) {
          setError((e as Error).message)
        }
      }}
    >
      <label htmlFor="fileName">File name</label>
      <input
        id="fileName"
        autoFocus
        maxLength={MAX_NAME}
        value={name}
        placeholder="North harvest"
        onChange={(e) => {
          setName(e.target.value)
          setError('')
        }}
      />
      <label htmlFor="fileLanguage">Language</label>
      <select
        id="fileLanguage"
        value={lang}
        onChange={(e) => {
          if (isLanguage(e.target.value)) setLang(e.target.value)
          setCopy(false)
          setError('')
        }}
      >
        {Object.entries(languages).map(([id, option]) => (
          <option key={id} value={id}>
            {option.name}
          </option>
        ))}
      </select>
      <label htmlFor="fileStart">Start with</label>
      <select
        id="fileStart"
        value={copy ? 'copy' : 'starter'}
        onChange={(e) => {
          setCopy(e.target.value === 'copy')
          setError('')
        }}
      >
        <option value="starter">Print the field name</option>
        {language === lang && <option value="copy">Copy the current editor</option>}
      </select>
      <small>
        Each file keeps its draft. Choose Preview to check your edits or Run to work the selected
        field. Save updates the version used by schedules and helpers.
      </small>
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <button className="smallButton" type="submit">
        Create file
      </button>
    </form>
  )
}
