import { MAX_PROGRAMS, type Farm, type Program } from './farm.ts'
import type { Language } from './language.ts'
import { fleetExamples } from './machineExamples.ts'
import { harvesterId, machineById, tractorId, type Machine } from './machines.ts'
import { prepare } from './prepare.ts'
import {
  assignProgram,
  enableFarmPlan,
  suggestCopyName,
  validateProgramName,
} from './programLibrary.ts'

export type FleetTarget =
  { role: 'machine'; machineId: string } | { role: 'field' | 'farm'; fieldId: number }

export function jobMachine(roster: Machine[], job: Program, fieldId: number, picked?: string) {
  const linked = roster.filter((m) => job.machines?.includes(m.id))
  return (
    linked.find((m) => m.id === picked) ?? linked.find((m) => m.fieldId === fieldId) ?? linked[0]
  )
}

export function linkJob(farm: Farm, programs: Program[], name: string, id: string, link: boolean) {
  const target = machineById(farm, id)
  const job = programs.find((p) => p.name === name)
  if (job?.role !== 'machine') throw Error('Choose a machine script.')
  const ids = new Set(job.machines)
  if (link) {
    if ([...ids].some((other) => machineById(farm, other).kind !== target.kind))
      throw Error('A tractor and a harvester use different commands. Choose a compatible script.')
    ids.add(id)
  } else ids.delete(id)
  return programs.map((p) => (p === job ? { ...p, machines: [...ids] } : p))
}

export function availableName(programs: Program[], name: string) {
  return programs.some((p) => p.name === name) ? suggestCopyName(programs, name) : name
}

export function createFleetFile(
  farm: Farm,
  programs: Program[],
  target: FleetTarget,
  language: Language,
  title: string,
  code: string,
  schedule: boolean,
) {
  if (programs.length >= MAX_PROGRAMS) throw Error('Delete an unused script to make room.')
  const name = validateProgramName(programs, title)
  prepare(code, true, language)
  const program: Program = { name, code, language, role: target.role, fields: [] }
  const next = [...programs, program]
  if (target.role === 'machine') {
    return linkJob(farm, next, name, target.machineId, true)
  }
  if (!schedule) return next
  if (target.role === 'farm') return enableFarmPlan(next, name)
  if (!farm.fields[target.fieldId]) throw Error('Choose an owned field.')
  return assignProgram(next, target.fieldId, name)
}

// Add a linked example without taking over an existing schedule or calling
// unrelated player code that happens to have the same name as a starter.
export function wheatRotation(
  farm: Farm,
  programs: Program[],
  fieldId: number,
  language: Language,
  schedule: boolean,
) {
  const field = farm.fields[fieldId]
  if (!field) throw Error('Choose an owned field.')
  let next = programs
  const titles = new Map<string, string>()
  for (const role of ['tractor', 'harvester'] as const) {
    const machineId = role === 'tractor' ? tractorId(field) : harvesterId('grain')
    for (const example of fleetExamples(role, language)) {
      const title = availableName(next, example.name)
      titles.set(example.name, title)
      next = createFleetFile(
        farm,
        next,
        { role: 'machine', machineId },
        language,
        title,
        example.code,
        false,
      )
    }
  }
  const plan = fleetExamples('field', language)[0]
  const name = availableName(next, field.name.split(' ')[0] + ' rotation')
  let code = plan.code.replaceAll('North Field', field.name)
  for (const [original, title] of titles) {
    code = code.replaceAll('.run("' + original + '"', '.run("' + title + '"')
  }
  next = createFleetFile(farm, next, { role: 'field', fieldId }, language, name, code, schedule)
  return { programs: next, name }
}
