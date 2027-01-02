import { withRunLimits, type Farm, type Program, type RunLimits } from './farm.ts'
import type { Language } from './language.ts'
import type { RunOptions } from './planner.ts'

// Everything the script worker needs to plan one run.
export type PlanRequest = Omit<RunOptions, 'onBundle' | 'debugHelpers'> & {
  language: Language
  code: string
  farm: Farm
  fieldId: number
  programs: Program[]
  fromGarage: boolean
}

// The text a file shows in the editor. Every run uses it, so an unfinished
// edit is reported where the file is called.
export const currentCode = (program: Program) => program.draft ?? program.code

export function withEdits(program: Program): Program {
  const { draft, ...saved } = program
  return draft === undefined ? saved : { ...saved, code: draft }
}

// The library scripts a run can reach.
export const runnable = (programs: Program[]) =>
  programs
    .filter((p) => p.fields.length || p.helper || p.role === 'machine' || p.enabled)
    .map(withEdits)

// Real runs and the coach's test runs share these options.
export function planRequest({
  code,
  language,
  farm,
  fieldId,
  programs,
  file,
  machineId,
  limits,
  scheduled = false,
  practice = false,
}: {
  code: string
  language: Language
  farm: Farm
  fieldId: number
  programs: Program[]
  file?: string
  machineId?: string
  limits?: RunLimits
  scheduled?: boolean
  practice?: boolean
}): PlanRequest {
  const program = !scheduled && file ? programs.find((p) => p.name === file) : undefined
  return {
    language,
    code: scheduled ? 'farm.wait(1)' : code,
    farm: withRunLimits(farm, limits),
    fieldId: practice ? 0 : fieldId,
    program,
    machineId: program?.role === 'machine' ? machineId : undefined,
    programs: runnable(programs),
    fromGarage: !scheduled && !practice && !program?.role,
  }
}
