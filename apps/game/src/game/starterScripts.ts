import type { Progress } from '../lib/saves.ts'
import type { EditorDrafts } from './drafts.ts'
import { MAX_PROGRAMS, type Farm, type Program } from './farm.ts'
import { availableName, createFleetFile } from './fleetPrograms.ts'
import type { Language } from './language.ts'
import { tractorId } from './machines.ts'
import { machineCall, withScriptIds } from './scriptReferences.ts'
import { samplesFor } from './scripts.ts'

export function tractorStarter(language: Language) {
  // A standalone machine job is responsible for its own return trip.
  return (
    samplesFor(language)['First row'] +
    (language === 'python' ? '\ntractor.park()' : '\ntractor.park();')
  )
}

function globalStarter(
  language: Language,
  id: string,
  reference: string,
  hint = 'Click an underlined script ID to open it.',
) {
  const call = machineCall({ kind: 'tractor', id }, reference)
  return language === 'python'
    ? `# ${hint}
for unit in machines.all:
    print(unit.name, unit.id, unit.script_ids)

${call}`
    : `// ${hint}
for (const unit of machines.all) {
  console.log(unit.name, unit.id,
    JSON.stringify(unit.scriptIds));
}

${call};`
}

// Keep the previous starter text independent of future example edits.
function oldCaller(language: Language, id: string, name: string) {
  const call = machineCall({ kind: 'tractor', id }, name)
  return language === 'python'
    ? `# Click a vehicle to edit its scripts.
for unit in machines.all:
    print(unit.name, unit.id, unit.scripts)

${call}`
    : `// Click a vehicle to edit its scripts.
for (const unit of machines.all) {
  console.log(unit.name, unit.id, unit.scripts);
}

${call};`
}

// Reuse an intact starter, even when called from the other language.
// Restoring never replaces a player's job, draft, or machine links.
export function firstRowScripts(
  farm: Farm,
  fieldId: number,
  language: Language,
  programs: Program[],
) {
  programs = withScriptIds(programs)
  const id = tractorId(farm.fields[fieldId])
  const existing = programs.find(
    (p) => p.machines?.includes(id) && p.code === tractorStarter(p.language ?? 'python'),
  )
  const name = existing?.name ?? availableName(programs, 'First row')
  const files = existing
    ? programs
    : createFleetFile(
        farm,
        programs,
        { role: 'machine', machineId: id },
        language,
        name,
        tractorStarter(language),
        false,
      )
  const reference = (existing ?? files.at(-1)!).scriptId!
  return { programs: files, code: globalStarter(language, id, reference), id, reference }
}

export function isFirstRowCaller(
  farm: Farm,
  fieldId: number,
  programs: Program[],
  language: Language,
  code: string,
) {
  const id = tractorId(farm.fields[fieldId])
  return programs.some((job) =>
    job.scriptId && job.machines?.includes(id) && code === globalStarter(language, id, job.scriptId)
    && job.code === tractorStarter(job.language ?? 'python'),
  )
}

export function freshScripts(farm: Farm, language: Language = 'python', programs: Program[] = []) {
  const start = firstRowScripts(farm, 0, language, programs)
  const other = language === 'python' ? 'typescript' : 'python'
  const editor: EditorDrafts = {
    language,
    code: start.code,
    otherDrafts: { [other]: { code: globalStarter(other, start.id, start.reference) } },
  }
  return { editor, programs: start.programs }
}

export function initialScripts(farm: Farm, progress?: Progress) {
  if (!progress) return freshScripts(farm)
  const language = progress.language ?? 'python'
  const other = language === 'python' ? 'typescript' : 'python'
  const programs = withScriptIds(progress.programs ?? [])
  const editor: EditorDrafts = {
    language,
    code: progress.code,
    ...(progress.backup !== undefined && { backup: progress.backup }),
    ...(progress.loadedScript !== undefined && { loadedScript: progress.loadedScript }),
    ...(progress.otherDrafts && { otherDrafts: progress.otherDrafts }),
  }
  // Match complete generated callers so custom drafts retain their exact text.
  function upgradeCaller(code: string, lang: Language) {
    const oldHint = 'Ctrl-click or Cmd-click a script ID to open it.'
    for (const job of programs) {
      if (!job.scriptId) continue
      for (const id of job.machines ?? []) {
        if (
          code === globalStarter(lang, id, job.scriptId, oldHint) ||
          (code === oldCaller(lang, id, job.name) &&
            job.code === tractorStarter(job.language ?? 'python'))
        )
          return globalStarter(lang, id, job.scriptId)
      }
    }
    return code
  }
  editor.code = upgradeCaller(editor.code, language)
  const draft = editor.otherDrafts?.[other]
  if (draft)
    editor.otherDrafts = {
      ...editor.otherDrafts,
      [other]: { ...draft, code: upgradeCaller(draft.code, other) },
    }
  // Upgrade only exact copies of the old starter. Leave customized drafts,
  // full libraries and saves that already use the new caller alone.
  const currentStarter = editor.code === samplesFor(language)['First row']
  const alternate = editor.otherDrafts?.[other]
  const otherStarter = alternate?.code === samplesFor(other)['First row']
  if ((!currentStarter && !otherStarter) || programs.length >= MAX_PROGRAMS)
    return { editor, programs }

  const result = firstRowScripts(
    farm,
    progress.fieldId ?? 0,
    currentStarter ? language : other,
    programs,
  )
  if (currentStarter) editor.code = globalStarter(language, result.id, result.reference)
  if (otherStarter || !alternate) {
    editor.otherDrafts = {
      ...editor.otherDrafts,
      [other]: { ...alternate, code: globalStarter(other, result.id, result.reference) },
    }
  }
  return { editor, programs: result.programs }
}
