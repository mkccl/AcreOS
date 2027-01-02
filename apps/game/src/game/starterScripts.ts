import type { Progress } from '../lib/saves.ts'
import type { EditorDrafts } from './drafts.ts'
import {
  garaged,
  MAX_PROGRAMS,
  nextTool,
  SHIFT_MINUTES,
  tractors,
  workMinutes,
  type Farm,
  type Field,
  type Program,
} from './farm.ts'
import { availableName, createFleetFile } from './fleetPrograms.ts'
import type { Language } from './language.ts'
import { tractorId } from './machines.ts'
import { machineCall, withScriptIds } from './scriptReferences.ts'
import { samplesFor } from './scripts.ts'

const starterName = 'Whole field'

// A standalone machine job is responsible for its own return trip.
function withReturn(code: string, language: Language) {
  return code + (language === 'python' ? '\ntractor.park()' : '\ntractor.park();')
}

export function tractorStarter(language: Language) {
  return withReturn(samplesFor(language)[starterName], language)
}

// The previous starter cultivated only the first row.
export const firstRowStarter: Record<Language, string> = {
  python: `# Cultivate row 1, one 8 m section at a time.
if tractor.tool != Attachment.Cultivator:
    tractor.park()
    tractor.attach(Attachment.Cultivator)
if tractor.in_garage:
    tractor.drive_to_field()
for direction in tractor.route:
    tractor.move(direction)
    tractor.work()`,
  typescript: `// Cultivate row 1, one 8 m section at a time.
if (tractor.tool !== Attachment.Cultivator) {
  tractor.park();
  tractor.attach(Attachment.Cultivator);
}
if (tractor.inGarage) tractor.driveToField();
for (const direction of tractor.route) {
  tractor.move(direction);
  tractor.work();
}`,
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
export function starterJobScripts(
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
  const name = existing?.name ?? availableName(programs, starterName)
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

export function isStarterCaller(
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

// Whether the whole starter, including its return trip, fits in this shift.
// Later in the day the suggested script, which stops in time, is the safer offer.
export function starterFits(field: Field) {
  const start = garaged(field)
  const rows = start.rows.flatMap((row, index) =>
    !row.progress?.care && nextTool(start, row) === 'cultivator' ? [index] : [],
  )
  if (!rows.length) return false
  const out = { ...start, tool: 'cultivator' as const, last: rows[0], position: 0 }
  const minutes = rows.reduce(
    (sum, index, n) => sum + workMinutes(n ? out : start, index),
    start.minutes + tractors[start.tractor].travel,
  )
  return minutes <= SHIFT_MINUTES
}

export function freshScripts(farm: Farm, language: Language = 'python', programs: Program[] = []) {
  const start = starterJobScripts(farm, 0, language, programs)
  const other = language === 'python' ? 'typescript' : 'python'
  const editor: EditorDrafts = {
    language,
    code: start.code,
    otherDrafts: { [other]: { code: globalStarter(other, start.id, start.reference) } },
  }
  return { editor, programs: start.programs }
}

function isFirstRowJob(job: Program) {
  const language = job.language ?? 'python'
  return (
    job.role === 'machine' &&
    job.draft === undefined &&
    job.code === withReturn(firstRowStarter[language], language)
  )
}

type InitialScripts = {
  editor: EditorDrafts
  programs: Program[]
  // Present only when an upgraded job was renamed.
  activeFile?: string
  machineFiles?: Record<string, string>
}

export function initialScripts(farm: Farm, progress?: Progress): InitialScripts {
  if (!progress) return freshScripts(farm)
  const language = progress.language ?? 'python'
  const other = language === 'python' ? 'typescript' : 'python'
  const saved = withScriptIds(progress.programs ?? [])
  const editor: EditorDrafts = {
    language,
    code: progress.code,
    ...(progress.backup !== undefined && { backup: progress.backup }),
    ...(progress.loadedScript !== undefined && { loadedScript: progress.loadedScript }),
    ...(progress.otherDrafts && { otherDrafts: progress.otherDrafts }),
  }
  // Upgrade untouched first-row jobs in place so calls by ID keep working.
  // A generated name changes only when no other script may call the job by it.
  const drafts = [progress, ...Object.values(progress.otherDrafts ?? {})]
  const sources = [
    ...drafts.flatMap((d) => [d?.code, d?.backup]),
    ...saved.flatMap((p) => [p.code, p.draft]),
  ]
  const renamed = new Map<string, string>()
  const programs = saved.some(isFirstRowJob) ? saved.slice() : saved
  for (const [index, job] of saved.entries()) {
    if (!isFirstRowJob(job)) continue
    const generated = /^First row( copy( \d+)?)?$/.test(job.name)
    const callers = (job.machines ?? []).flatMap((id) => [
      oldCaller(language, id, job.name),
      oldCaller(other, id, job.name),
    ])
    const called = sources.some(
      (code) =>
        code?.includes(job.name) &&
        !(callers.includes(code) && drafts.some((d) => d?.code === code)),
    )
    const name = generated && !called ? availableName(programs, starterName) : job.name
    if (name !== job.name) renamed.set(job.name, name)
    programs[index] = { ...job, name, code: tractorStarter(job.language ?? 'python') }
  }
  const current = (name: string) => renamed.get(name) ?? name
  const selection = renamed.size
    ? {
        ...(progress.activeFile !== undefined && { activeFile: current(progress.activeFile) }),
        ...(progress.machineFiles && {
          machineFiles: Object.fromEntries(
            Object.entries(progress.machineFiles).map(([id, name]) => [id, current(name)]),
          ),
        }),
      }
    : {}
  // Match complete generated callers so custom drafts retain their exact text.
  function upgradeCaller(code: string, lang: Language) {
    const oldHint = 'Ctrl-click or Cmd-click a script ID to open it.'
    for (const [index, job] of programs.entries()) {
      if (!job.scriptId) continue
      for (const id of job.machines ?? []) {
        if (
          code === globalStarter(lang, id, job.scriptId, oldHint) ||
          (code === oldCaller(lang, id, saved[index].name) &&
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
  const currentStarter = editor.code === firstRowStarter[language]
  const alternate = editor.otherDrafts?.[other]
  const otherStarter = alternate?.code === firstRowStarter[other]
  if ((!currentStarter && !otherStarter) || programs.length >= MAX_PROGRAMS)
    return { editor, programs, ...selection }

  const result = starterJobScripts(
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
  return { editor, programs: result.programs, ...selection }
}
