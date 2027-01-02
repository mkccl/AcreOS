import type { Farm } from './farm.ts'
import { runCalls } from './scriptCalls.ts'
import { MAX_CODE, MAX_NAME, MAX_PROGRAMS, type Program } from './farm.ts'
import type { Language } from './language.ts'
import { legacySeed } from './legacyDaily.ts'
import { isScriptId, newScriptId } from './scriptReferences.ts'
import { prepare } from './prepare.ts'
import { farmSamples, samplesFor } from './scripts.ts'

export function programLanguage(program: Pick<Program, 'language'>): Language {
  return program.language ?? 'python'
}

export function countLines(code: string): number {
  return code ? code.split(/\r?\n/).length : 0
}

const scheduledOnly = (program: Program) => !!program.role || program.fields.length > 0

// Why this text cannot be stored as the file's code.
export function fileProblem(program: Program, code: string): string | undefined {
  try {
    prepare(code, scheduledOnly(program), programLanguage(program))
  } catch (error) {
    return (error as Error).message
  }
}

// Edits save as the player types. Unfinished text waits in `draft`, because
// schedules, helpers and exports need code that parses.
function autosaved(program: Program, code: string): Program {
  const { draft, ...saved } = program
  if (code === program.code) return saved
  return fileProblem(program, code) ? { ...saved, draft: code } : { ...saved, code }
}

export function editFile(programs: Program[], name: string, code: string): Program[] {
  return programs.map((p) => (p.name === name ? autosaved(p, code) : p))
}

// Farms from before autosave can hold valid edits that were never saved.
export function saveDrafts(programs: Program[]): Program[] {
  if (!programs.some((p) => p.draft !== undefined)) return programs
  return programs.map((p) => (p.draft === undefined ? p : autosaved(p, p.draft)))
}

export function saveFile(program: Program, code: string, language: Language): Program {
  prepare(code, scheduledOnly(program), language)
  const { draft, ...saved } = program
  return { ...saved, code, language }
}

function schedulable(program: Program) {
  const code = program.draft ?? program.code
  if (!code.trim()) throw Error(`“${program.name}” is empty. Add some code before scheduling it.`)
  try {
    prepare(code, true, program.language)
  } catch (error) {
    if (program.draft === undefined) throw error
    throw Error(`Fix “${program.name}” before scheduling it. ${(error as Error).message}`)
  }
}

export function assignProgram(programs: Program[], fieldId: number, name: string): Program[] {
  if (name) {
    const target = programs.find((p) => p.name === name)
    if (!target || (target.role && target.role !== 'field'))
      throw Error('Choose a field plan or a tractor routine.')
    schedulable(target)
  }
  // Edits with farm.wait() become valid once their file has no schedule.
  return saveDrafts(
    programs.map((p) => ({
      ...p,
      fields:
        p.name === name
          ? [...new Set([...p.fields, fieldId])]
          : p.fields.filter((id) => id !== fieldId),
    })),
  )
}

export function enableFarmPlan(programs: Program[], name: string): Program[] {
  if (name) {
    const target = programs.find((p) => p.name === name && p.role === 'farm')
    if (!target) throw Error('Choose a farm plan.')
    schedulable(target)
  }
  return programs.map((p) => (p.role === 'farm' ? { ...p, enabled: p.name === name } : p))
}

// Keep saved plans working across rename/delete. Only inspect literal arguments
// in actual calls. A comment or a log quoting an example is not a dependency.
export function checkMachineCallers(
  programs: Program[],
  script: Program,
  action: 'rename' | 'delete' = 'delete',
) {
  if (script.role !== 'machine') return
  for (const program of programs) {
    if (program.role === 'machine') continue
    for (const { literal } of runCalls(program.code, programLanguage(program))) {
      if (
        (action === 'delete' && literal === script.scriptId) ||
        literal.replace(/\\(['"\\])/g, '$1') === script.name
      )
        throw Error('Update the call to “' + script.name + '” in “' + program.name + '” first.')
    }
  }
}

export function validateProgramName(
  programs: Program[],
  rawName: string,
  options?: { currentName?: string; duplicateMessage?: string },
): string {
  const title = rawName.trim()
  if (!title) throw new Error('Name this script first.')
  if (isScriptId(title)) throw Error('This format is reserved for script IDs. Choose another name.')
  if (title.length > MAX_NAME)
    throw new Error('Keep script names to ' + MAX_NAME + ' characters or fewer.')
  if (options?.currentName !== undefined && title === options.currentName)
    throw new Error('Choose a different name or cancel.')
  if (programs.some((p) => p.name === title && p.name !== options?.currentName))
    throw new Error(options?.duplicateMessage ?? 'This name is taken. Choose another name.')
  return title
}

function fitName(base: string, suffix: string): string {
  const limit = MAX_NAME - suffix.length
  // The browser's maxLength counts UTF-16 units. Don't cut an emoji in half.
  const head = base
    .slice(0, limit)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd()
  return (head ? head + suffix : suffix.trim()).slice(0, MAX_NAME)
}

export function suggestCopyName(programs: Program[], sourceName: string): string {
  const taken = new Set(programs.map((p) => p.name))
  const trimmed = sourceName.trim() || 'Script'
  const match = trimmed.match(/^(.*\S)\s+copy(?:\s+(\d+))?$/i)
  const base = match ? match[1] : trimmed
  let start = 1
  if (match) {
    const parsed = match[2] ? Number(match[2]) : 1
    start = Number.isSafeInteger(parsed) && parsed >= 1 && parsed < 10_000 ? parsed + 1 : 2
  }
  for (let n = start; ; n++) {
    const suffix = n === 1 ? ' copy' : ' copy ' + n
    const candidate = fitName(base, suffix)
    if (!taken.has(candidate)) return candidate
  }
}

export function renameProgram(
  programs: Program[],
  currentName: string,
  nextName: string,
): { programs: Program[]; program: Program; message: string } {
  const index = programs.findIndex((p) => p.name === currentName)
  if (index === -1) throw new Error('Saved script not found.')
  const title = validateProgramName(programs, nextName, { currentName })
  const source = programs[index]
  checkMachineCallers(programs, source, 'rename')
  const renamed: Program = { ...source, name: title, fields: [...source.fields] }
  const next = programs.map((p, i) => (i === index ? renamed : p))
  return {
    programs: next,
    program: renamed,
    message: currentName + ' renamed to ' + title,
  }
}

export function duplicateProgram(
  programs: Program[],
  sourceName: string,
  nextName: string,
): { programs: Program[]; program: Program; message: string } {
  const index = programs.findIndex((p) => p.name === sourceName)
  if (index === -1) throw new Error('Saved script not found.')
  if (programs.length >= MAX_PROGRAMS) throw new Error('Delete an unused script to make room.')
  const source = programs[index]
  if (!source.code.trim())
    throw new Error(
      source.draft === undefined
        ? `“${sourceName}” is empty. Add some code before duplicating it.`
        : `Fix “${sourceName}” before duplicating it.`,
    )
  if (source.code.length > MAX_CODE) throw new Error('Keep your script under 12,000 characters.')
  const title = validateProgramName(programs, nextName)
  const { draft, ...saved } = source
  const copy: Program = {
    ...saved,
    name: title,
    fields: [],
    ...(saved.role === 'machine' && { machines: [], scriptId: newScriptId(programs) }),
    ...(saved.enabled && { enabled: false }),
  }
  const next = [...programs.slice(0, index + 1), copy, ...programs.slice(index + 1)]
  return {
    programs: next,
    program: copy,
    message: sourceName + ' duplicated as ' + title,
  }
}

export function dailyReplacement(program: Program, farm?: Farm): Program | undefined {
  if (program.role) return
  const seed = legacySeed(program)
  if (seed === undefined) return
  const language = programLanguage(program)
  const daily = (farm ? farmSamples(farm, language, program.fields[0] ?? 0) : samplesFor(language))[
    'Daily routine'
  ]
  return { ...program, code: daily.replace('Crop.Wheat', seed) }
}
