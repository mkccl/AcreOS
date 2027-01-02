import { useState, type Ref } from 'react'
import { FilePlus2, RotateCcw, Save } from 'lucide-react'
import { GameMenu } from './GameMenu'
import type { Farm, Program } from './farm'
import { isLanguage, languages, type Language } from './language'
import { scriptsForTarget } from './fleetPrograms'
import { programLanguage, saveFile } from './programLibrary'

export function ScriptFiles({
  saveRef,
  farm,
  programs,
  active,
  machineId,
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
  machineId?: string
  language: Language
  locked: boolean
  busy: boolean
  open: (name?: string, scratch?: Language) => void
  newFile?: () => void
  update: (file: Program) => void
}) {
  const [failure, setFailure] = useState<{ file: Program; message: string }>()
  const [reverting, setReverting] = useState<Program>()
  const files = scriptsForTarget(programs, active, machineId)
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
          {!active?.role && (
            <optgroup label="Editor drafts">
              {Object.entries(languages).map(([id, option]) => (
                <option key={id} value={id}>
                  {option.file}
                </option>
              ))}
            </optgroup>
          )}
          {!!files.length && (
            <optgroup label="Script files">
              {files.map((p) => (
                <option key={p.name} value={'file:' + p.name}>
                  {(p.name === active?.name ? dirty : p.draft !== undefined) ? '● ' : ''}
                  {p.name} · {languages[programLanguage(p)].name}
                  {p.helper && ' · Helper'}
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
            <FilePlus2 /> <span>New</span>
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
              aria-label={dirty ? 'Save' : 'Saved'}
              disabled={busy || !dirty}
              title="Save changes for schedules and use()"
              onClick={save}
            >
              <Save />
              <span>{dirty ? 'Save' : 'Saved'}</span>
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
