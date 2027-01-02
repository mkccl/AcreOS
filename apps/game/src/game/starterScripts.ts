import type { Progress } from '../lib/saves.ts'
import type { EditorDrafts } from './drafts.ts'
import {
  currentRow,
  MAX_PROGRAMS,
  nextTool,
  plan,
  returnHome,
  rowRoute,
  workRows,
  type Farm,
  type Program,
  type Step,
} from './farm.ts'
import { availableName, createFleetFile } from './fleetPrograms.ts'
import type { Language } from './language.ts'
import { tractorId } from './machines.ts'
import { machineCall, withScriptIds } from './scriptReferences.ts'
import { farmSamples, samplesFor, type Mission } from './scripts.ts'
import { toolSpots } from './yard.ts'
import { isYardStarter, yardStarter } from './yardScripts.ts'

const starterName = 'Whole field'

// A standalone machine job is responsible for its own return trip.
function withReturn(code: string, language: Language) {
  return code + (language === 'python' ? '\ntractor.park()' : '\ntractor.park();')
}

export function tractorStarter(language: Language, farm?: Farm, fieldId = 0) {
  const code = samplesFor(language)[starterName]
  return farm?.parking
    ? yardStarter(code, language, toolSpots(farm, fieldId).cultivator)
    : withReturn(code, language)
}

function isStarter(job: Program) {
  const language = job.language ?? 'python'
  return (
    job.code === tractorStarter(language) ||
    isYardStarter(job.code, samplesFor(language)[starterName], language)
  )
}

const jobField = (farm: Farm, job: Program) =>
  farm.fields.find((f) => job.machines?.includes(tractorId(f)))?.id ?? 0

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
    (p) =>
      p.machines?.includes(id) &&
      (farm.parking
        ? isYardStarter(p.code, samplesFor(p.language ?? 'python')[starterName], p.language ?? 'python')
        : p.code === tractorStarter(p.language ?? 'python')),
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
        tractorStarter(language, farm, fieldId),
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
    && isStarter(job),
  )
}

// Whether the starter's trip works from here and tills every bare row in this shift.
function starterCompletes(farm: Farm, fieldId: number) {
  let state = farm.fields[fieldId].last === -1 ? farm : returnHome(farm, fieldId).state
  const field = () => state.fields[fieldId]
  const act = (kind: Step['kind'], value = '') => {
    state = plan(state, kind, value, 0, fieldId).state
  }
  try {
    if (field().tool !== 'cultivator') {
      if (farm.parking) {
        act('park', String(toolSpots(farm, fieldId).cultivator))
        act('attach')
      } else act('attach', 'cultivator')
    }
    if (field().tool !== 'cultivator') return false
    act('drive')
    for (const [index, row] of field().rows.entries()) {
      if (row.progress?.care || nextTool(field(), row) !== 'cultivator') continue
      if (currentRow(field()) !== index) act('move', String(index))
      workRows(state, { ...field(), pendingSection: undefined }, index, 'wheat', false)
      for (const direction of rowRoute(field())) {
        act('move', direction)
        act('work', 'current')
      }
    }
    // Without a parking yard the starter always drives home.
    if (!farm.parking) act('park')
    return true
  } catch {
    return false
  }
}

/**
 * Whether the open script is the untouched starter, or its job on this field's
 * tractor, and would do the same work as the suggested cultivation script.
 */
export function starterDoes(
  goal: Mission,
  farm: Farm,
  fieldId: number,
  programs: Program[],
  language: Language,
  code: string,
  open?: { file: Program; machineId?: string },
) {
  const id = tractorId(farm.fields[fieldId])
  const expected = (job: Program) => tractorStarter(job.language ?? 'python', farm, fieldId)
  // A caller runs the saved job, while an open job runs its draft.
  const loaded = open
    ? open.file.role === 'machine' && open.machineId === id && code === expected(open.file)
    : programs.some(
        (job) => isStarterCaller(farm, fieldId, [job], language, code) && job.code === expected(job),
      )
  return (
    loaded &&
    goal.code === farmSamples(farm, language, fieldId).Cultivate &&
    starterCompletes(farm, fieldId)
  )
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
  // Untouched starters from before the parking yard learn to fetch the cultivator.
  const outdated = (job: Program) =>
    !!farm.parking &&
    job.role === 'machine' &&
    job.draft === undefined &&
    job.code === tractorStarter(job.language ?? 'python')
  const programs = saved.some((job) => isFirstRowJob(job) || outdated(job))
    ? saved.slice()
    : saved
  for (const [index, job] of saved.entries()) {
    if (outdated(job)) {
      programs[index] = {
        ...job,
        code: tractorStarter(job.language ?? 'python', farm, jobField(farm, job)),
      }
      continue
    }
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
    programs[index] = { ...job, name, code: tractorStarter(job.language ?? 'python', farm, jobField(farm, job)) }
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
            isStarter(job))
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
