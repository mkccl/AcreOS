import { MAX_PROGRAMS, type Farm, type Program } from './farm.ts'
import type { Language } from './language.ts'
import { fleetExamples } from './machineExamples.ts'
import { forFarm } from './yardScripts.ts'
import { harvesterId, machineById, tractorId, type Machine } from './machines.ts'
import { newScriptId } from './scriptReferences.ts'
import { prepare } from './prepare.ts'
import {
  assignProgram,
  enableFarmPlan,
  suggestCopyName,
  validateProgramName,
} from './programLibrary.ts'

export type FleetTarget =
  { role: 'machine'; machineId: string } | { role: 'field' | 'farm'; fieldId: number }

export type ScriptSetup = FleetTarget | 'global' | 'save'

export function jobMachine(roster: Machine[], job: Program, fieldId: number, picked?: string) {
  const linked = roster.filter((m) => job.machines?.includes(m.id))
  return (
    linked.find((m) => m.id === picked) ?? linked.find((m) => m.fieldId === fieldId) ?? linked[0]
  )
}

export function scriptsForTarget(programs: Program[], active?: Program, machineId?: string) {
  if (machineId) return programs.filter((p) => p.machines?.includes(machineId))
  if (active?.role === 'machine') return [active] // Explicitly opened unlinked job.
  return programs.filter((p) => p.role === active?.role)
}

export function preferredJob(
  programs: Program[],
  id: string,
  choices: Record<string, string>,
  active?: Program,
) {
  const linked = scriptsForTarget(programs, active, id)
  return (
    linked.find((p) => p.name === choices[id]) ??
    (active && linked.includes(active) ? active : linked[0])
  )
}

// File names are the library's identifiers. Follow renames, but forget
// removed links so a later file with the same name cannot take their place.
export function reconcileMachineFiles(
  choices: Record<string, string>,
  programs: Program[],
  renamed?: string,
) {
  const next: Record<string, string> = {}
  for (const [id, name] of Object.entries(choices)) {
    const file =
      programs.find((p) => p.name === name) ?? (renamed && programs.find((p) => p.name === renamed))
    if (file && file.machines?.includes(id)) next[id] = file.name
  }
  return next
}

export function scriptKind(
  program: Program,
  byId: Map<string, Machine>,
): 'tractor' | 'harvester' | 'any' {
  if (program.machines?.length) return byId.get(program.machines[0])?.kind ?? 'any'
  const source = program.draft ?? program.code
  const usesHarvester = /\bharvester\./.test(source)
  const usesTractor = /\btractor\./.test(source)
  if (usesHarvester && !usesTractor) return 'harvester'
  if (usesTractor && !usesHarvester) return 'tractor'
  return 'any'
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
  target: FleetTarget | 'global',
  language: Language,
  title: string,
  code: string,
  schedule: boolean,
) {
  if (programs.length >= MAX_PROGRAMS) throw Error('Delete an unused script to make room.')
  const name = validateProgramName(programs, title)
  if (code !== '' || schedule) prepare(code, target !== 'global', language)
  const program: Program = { name, code, language, fields: [] }
  if (target === 'global') return [...programs, program]
  program.role = target.role
  const next = [...programs, program]
  if (target.role === 'machine') {
    program.scriptId = newScriptId(programs)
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
  const references = new Map<string, string>()
  for (const role of ['tractor', 'harvester'] as const) {
    const machineId = role === 'tractor' ? tractorId(field) : harvesterId('grain')
    for (const example of fleetExamples(role, language)) {
      const title = availableName(next, example.name)
      next = createFleetFile(
        farm,
        next,
        { role: 'machine', machineId },
        language,
        title,
        forFarm(farm, example.code, language, fieldId),
        false,
      )
      references.set(example.name, next.at(-1)!.scriptId!)
    }
  }
  const plan = fleetExamples('field', language)[0]
  const name = availableName(next, field.name.split(' ')[0] + ' rotation')
  let code = plan.code.replaceAll('North Field', field.name)
  for (const [original, reference] of references) {
    code = code.replaceAll('.run("' + original + '"', '.run("' + reference + '"')
  }
  next = createFleetFile(farm, next, { role: 'field', fieldId }, language, name, code, schedule)
  return { programs: next, name }
}
