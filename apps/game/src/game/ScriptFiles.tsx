import { Check, CircleAlert, CircleDashed, FilePlus2 } from 'lucide-react'
import type { Farm, Program } from './farm'
import { isLanguage, languages, type Language } from './language'
import { scriptsForTarget } from './fleetPrograms'
import { fileProblem, programLanguage } from './programLibrary'

function FileStatus({ file }: { file: Program }) {
  const text = file.draft ?? file.code
  const empty = !text.trim()
  const problem = !empty && file.draft !== undefined ? fileProblem(file, file.draft) : undefined
  const Icon = empty ? CircleDashed : problem ? CircleAlert : Check
  const label = empty ? 'Empty' : problem ? 'Needs a fix' : 'Saved'
  const title = empty
    ? 'This script is empty. Add some code to run it.'
    : problem
      ? `${problem} Your edits are kept, but this script cannot run until you fix it.`
      : 'Edits save automatically. Other scripts and schedules use them on their next run.'
  return (
    <span
      className="fileStatus"
      role="img"
      aria-label={label + '. ' + title}
      title={title}
      data-problem={!!problem || undefined}
    >
      <Icon aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}

export function ScriptFiles({
  farm,
  programs,
  active,
  machineId,
  language,
  locked,
  busy,
  open,
  newFile,
}: {
  farm: Farm
  programs: Program[]
  active?: Program
  machineId?: string
  language: Language
  locked: boolean
  busy: boolean
  open: (name?: string, scratch?: Language) => void
  newFile?: () => void
}) {
  const files = scriptsForTarget(programs, active, machineId)
  return (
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
                {p.draft !== undefined ? '● ' : ''}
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
      {active && <FileStatus file={active} />}
    </div>
  )
}
