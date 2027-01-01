import { parser as javascript } from '@lezer/javascript'
import { parser as python } from '@lezer/python'
import { MAX_CODE, MAX_NAME, MAX_PROGRAMS, type Program } from './farm.ts'
import type { Language } from './language.ts'
import { legacySeed } from './legacyDaily.ts'
import { prepare } from './prepare.ts'
import { samplesFor } from './scripts.ts'

export function programLanguage(program: Pick<Program, 'language'>): Language {
  return program.language ?? 'python'
}

export function countLines(code: string): number {
  return code ? code.split(/\r?\n/).length : 0
}

export function editFile(programs: Program[], name: string, code: string): Program[] {
  return programs.map((p) => {
    if (p.name !== name) return p
    const { draft, ...saved } = p
    return code === p.code ? saved : { ...saved, draft: code }
  })
}

export function saveFile(program: Program, code: string, language: Language): Program {
  prepare(code, !!program.role || program.fields.length > 0, language)
  const { draft, ...saved } = program
  return { ...saved, code, language }
}

export function assignProgram(programs: Program[], fieldId: number, name: string): Program[] {
  if (name) {
    const target = programs.find((p) => p.name === name)
    if (!target || (target.role && target.role !== 'field'))
      throw Error('Choose a field plan or a tractor routine.')
    prepare(target.code, true, target.language)
  }
  return programs.map((p) => ({
    ...p,
    fields:
      p.name === name
        ? [...new Set([...p.fields, fieldId])]
        : p.fields.filter((id) => id !== fieldId),
  }))
}

export function enableFarmPlan(programs: Program[], name: string): Program[] {
  if (name) {
    const target = programs.find((p) => p.name === name && p.role === 'farm')
    if (!target) throw Error('Choose a farm plan.')
    prepare(target.code, true, target.language)
  }
  return programs.map((p) => (p.role === 'farm' ? { ...p, enabled: p.name === name } : p))
}

const typescript = javascript.configure({ dialect: 'ts' })

// Keep saved plans working across rename/delete. Only inspect literal arguments
// in actual calls. A comment or a log quoting an example is not a dependency.
export function checkMachineCallers(programs: Program[], script: Program) {
  if (script.role !== 'machine') return
  for (const program of programs) {
    if (!program.helper && program.role !== 'field' && program.role !== 'farm') continue
    const parser = program.language === 'typescript' ? typescript : python
    const { code } = program
    parser.parse(code).iterate({
      enter({ name, node }) {
        if (name !== 'ArgList') return
        const method = node.prevSibling?.lastChild
        let argument = node.getChild('(')?.nextSibling
        while (argument?.name.endsWith('Comment')) argument = argument.nextSibling
        if (
          !method ||
          method.name !== 'PropertyName' ||
          code.slice(method.from, method.to) !== 'run' ||
          !argument ||
          (argument.name !== 'String' && argument.name !== 'TemplateString')
        )
          return
        const literal = code.slice(argument.from + 1, argument.to - 1)
        if (literal.replace(/\\(['"\\])/g, '$1') === script.name)
          throw Error('Update the call to “' + script.name + '” in “' + program.name + '” first.')
      },
    })
  }
}

export function validateProgramName(
  programs: Program[],
  rawName: string,
  options?: { currentName?: string; duplicateMessage?: string },
): string {
  const title = rawName.trim()
  if (!title) throw new Error('Name this script first.')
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
  checkMachineCallers(programs, source)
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
  if (!source.code.trim()) throw new Error('Write a script or open an example first.')
  if (source.code.length > MAX_CODE) throw new Error('Keep your script under 12,000 characters.')
  const title = validateProgramName(programs, nextName)
  const { draft, ...saved } = source
  const copy: Program = {
    ...saved,
    name: title,
    fields: [],
    ...(saved.role === 'machine' && { machines: [] }),
    ...(saved.enabled && { enabled: false }),
  }
  const next = [...programs.slice(0, index + 1), copy, ...programs.slice(index + 1)]
  return {
    programs: next,
    program: copy,
    message: sourceName + ' duplicated as ' + title,
  }
}

export function dailyReplacement(program: Program): Program | undefined {
  if (program.role) return
  const seed = legacySeed(program)
  if (seed === undefined) return
  const daily = samplesFor(programLanguage(program))['Daily routine']
  return { ...program, code: daily.replace('Crop.Wheat', seed) }
}
