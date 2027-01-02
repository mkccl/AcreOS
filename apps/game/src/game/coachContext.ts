import { MAX_CODE, MAX_NAME, MAX_PROGRAMS, SHIFT_MINUTES, tractorModels } from './farm.ts'
import { isHarvester } from './harvesters.ts'
import { isLanguage, type Language } from './language.ts'
import type { FleetRole } from './machineExamples.ts'
import { MAX_MACHINES } from './machines.ts'
import { isScriptId } from './scriptReferences.ts'

export const coachRoles: readonly FleetRole[] = ['global', 'tractor', 'harvester', 'field', 'farm']

export const contextLimits = {
  files: 8,
  // Characters across all called files. A file is sent whole or left out.
  code: 24000,
  machines: MAX_MACHINES,
  links: 12,
  totalLinks: 80,
}

// A saved script that the diagnosed script calls or loads.
export type CalledFile = {
  name: string
  id?: string
  // A helper runs inside its caller and follows the caller's role.
  role: FleetRole
  helper?: true
  language: Language
  code: string
  machine?: string
}

export type CoachMachine = {
  id: string
  name: string
  kind: 'tractor' | 'harvester'
  model: string
  field: string | null
  fuel: number
  minutesLeft: number
  scripts: { name: string; id?: string }[]
}

// What the coach knows about a script beyond its source. Every part is
// optional and has its own check below, so a later mode can add another part.
export type CoachContext = {
  role?: FleetRole
  // The machine that runs the diagnosed job.
  machine?: string
  files?: CalledFile[]
  // Called files left out to stay within the limits.
  omitted?: number
  machines?: CoachMachine[]
  // The called file and line named by the error.
  fault?: { file: string; line: number }
}

type Fields = Record<string, unknown>
const isObject = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const only = (value: Fields, keys: string[]) => Object.keys(value).every((k) => keys.includes(k))
const isName = (value: unknown): value is string =>
  typeof value === 'string' && !!value && value.length <= MAX_NAME && value === value.trim()
const isRole = (value: unknown): value is FleetRole => coachRoles.includes(value as FleetRole)
const isMachineId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= MAX_NAME &&
  /^(tractor|harvester)-[a-z0-9-]+$/.test(value)
const isCount = (value: unknown, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max
const isAmount = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max
const optional = (value: unknown, check: (value: unknown) => boolean) =>
  value === undefined || check(value)
const isList = (
  value: unknown,
  max: number,
  check: (item: unknown) => boolean,
): value is unknown[] => Array.isArray(value) && value.length <= max && value.every(check)
const unique = (values: unknown[]) => new Set(values).size === values.length

function isFile(value: unknown): value is CalledFile {
  return (
    isObject(value) &&
    only(value, ['name', 'id', 'role', 'helper', 'language', 'code', 'machine']) &&
    isName(value.name) &&
    optional(value.id, isScriptId) &&
    isRole(value.role) &&
    optional(value.helper, (flag) => flag === true) &&
    isLanguage(value.language) &&
    typeof value.code === 'string' &&
    !!value.code.trim() &&
    value.code.length <= MAX_CODE &&
    optional(value.machine, isMachineId)
  )
}

function isLink(value: unknown) {
  return (
    isObject(value) &&
    only(value, ['name', 'id']) &&
    isName(value.name) &&
    optional(value.id, isScriptId)
  )
}

function isMachine(value: unknown): value is CoachMachine {
  if (
    !isObject(value) ||
    !only(value, ['id', 'name', 'kind', 'model', 'field', 'fuel', 'minutesLeft', 'scripts']) ||
    !isMachineId(value.id) ||
    !isName(value.name) ||
    typeof value.model !== 'string' ||
    !value.id.startsWith(value.kind + '-') ||
    !isAmount(value.fuel, 1000) ||
    !isAmount(value.minutesLeft, SHIFT_MINUTES) ||
    !isList(value.scripts, contextLimits.links, isLink)
  )
    return false
  if (value.kind === 'tractor')
    return (tractorModels as readonly string[]).includes(value.model) && isName(value.field)
  return value.kind === 'harvester' && isHarvester(value.model) && value.field === null
}

const checks: { [K in keyof CoachContext]-?: (value: unknown, all: CoachContext) => boolean } = {
  role: isRole,
  machine: isMachineId,
  files: (value) =>
    isList(value, contextLimits.files, isFile) &&
    unique((value as CalledFile[]).map((f) => f.name)) &&
    (value as CalledFile[]).reduce((sum, f) => sum + f.code.length, 0) <= contextLimits.code,
  omitted: (value) => isCount(value, MAX_PROGRAMS),
  machines: (value) =>
    isList(value, contextLimits.machines, isMachine) &&
    unique((value as CoachMachine[]).map((m) => m.id)) &&
    (value as CoachMachine[]).reduce((sum, m) => sum + m.scripts.length, 0) <=
      contextLimits.totalLinks,
  fault: (value, all) => {
    if (!isObject(value) || !only(value, ['file', 'line']) || !Array.isArray(all.files))
      return false
    const file = all.files.find((f) => f?.name === value.file)
    return typeof file?.code === 'string' && isCount(value.line, file.code.split('\n').length)
  },
}

export function validCoachContext(value: unknown): value is CoachContext {
  return (
    isObject(value) &&
    Object.entries(value).every(
      ([key, part]) =>
        Object.hasOwn(checks, key) &&
        checks[key as keyof CoachContext](part, value as CoachContext),
    )
  )
}
