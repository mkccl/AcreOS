import { MAX_PROGRAMS, type Farm, type Program } from './farm.ts'
import type { Language } from './language.ts'
import { fleetExamples, harvesterStarter } from './machineExamples.ts'
import { forFarm } from './yardScripts.ts'
import { harvesterId, machineById, machineView, tractorId, type Machine } from './machines.ts'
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

// What a new file holds when the player picks no example.
export function startingCode(farm: Farm, target: FleetTarget | 'global', language: Language) {
  return target !== 'global' &&
    target.role === 'machine' &&
    machineById(farm, target.machineId).kind === 'harvester'
    ? harvesterStarter(language)
    : ''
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
  return rotation(farm, programs, fieldId, language, schedule)
}

const rotationName = (farm: Farm, fieldId: number) =>
  farm.fields[fieldId].name.split(' ')[0] + ' rotation'

// The jobs a rotation plan calls. A saved job counts only when it is linked
// to the same machine and still holds the example's code in either language.
function rotationJobs(farm: Farm, programs: Program[], fieldId: number, language: Language) {
  const field = farm.fields[fieldId]
  return (['tractor', 'harvester'] as const).flatMap((role) => {
    const machineId = role === 'tractor' ? tractorId(field) : harvesterId('grain')
    // The rotation calls only the first harvester example.
    const examples = fleetExamples(role, language).slice(0, role === 'harvester' ? 1 : undefined)
    return examples.map((example, i) => {
      const code = forFarm(farm, example.code, language, fieldId)
      const saved = programs.find((p) => {
        if (p.role !== 'machine' || !p.scriptId || !p.machines?.includes(machineId)) return false
        const own = p.language ?? 'python'
        return (
          p.code ===
          (own === language ? code : forFarm(farm, fleetExamples(role, own)[i].code, own, fieldId))
        )
      })
      return { name: example.name, code, machineId, saved }
    })
  })
}

function rotation(
  farm: Farm,
  programs: Program[],
  fieldId: number,
  language: Language,
  schedule: boolean,
  title?: string,
) {
  const field = farm.fields[fieldId]
  let next = programs
  const references = new Map<string, string>()
  // Reserve the player's chosen name so a new job cannot take it.
  const reserved = title === undefined ? [] : [{ name: title, code: '', fields: [] }]
  for (const job of rotationJobs(farm, programs, fieldId, language)) {
    if (title !== undefined && job.saved) {
      references.set(job.name, job.saved.scriptId!)
      continue
    }
    next = createFleetFile(
      farm,
      next,
      { role: 'machine', machineId: job.machineId },
      language,
      availableName([...next, ...reserved], job.name),
      job.code,
      false,
    )
    references.set(job.name, next.at(-1)!.scriptId!)
  }
  const plan = fleetExamples('field', language)[0]
  const name = title ?? availableName(next, rotationName(farm, fieldId))
  let code = plan.code.replaceAll('North Field', field.name)
  for (const [original, reference] of references) {
    code = code.replaceAll('.run("' + original + '"', '.run("' + reference + '"')
  }
  next = createFleetFile(farm, next, { role: 'field', fieldId }, language, name, code, schedule)
  return { programs: next, name }
}

const summaries: Record<string, string> = {
  Cultivate: 'Cultivates every row of bare soil.',
  Plant: 'Plants prepared rows with the crop a plan asks for, or wheat.',
  Water: 'Waters dry crops and protects them from frost.',
  Harvest: 'Collects the ripe rows this machine can harvest in one trip.',
  'Drive and harvest': 'Drives to each ripe row and harvests it one section at a time.',
  'North rotation': 'Harvests, delivers, waters and replants wheat on this field.',
  'Farm priorities': 'Lets North Field go first, then runs every scheduled field plan.',
  'Ripe fields first':
    'With the Farm computer, runs fields with ripe crops first. Without it, keeps your priorities.',
}

const list = (names: string[]) =>
  names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0]

export type FleetChoice = {
  id: string
  label: string
  // A free name for the new file.
  name: string
  summary: string
}

// The examples offered beside a blank script when creating a job or plan.
export function fleetChoices(
  farm: Farm,
  programs: Program[],
  target: FleetTarget,
  language: Language,
): FleetChoice[] {
  if (target.role === 'field') {
    const { fieldId } = target
    if (!farm.fields[fieldId]) return []
    const [example] = fleetExamples('field', language)
    const jobs = rotationJobs(farm, programs, fieldId, language)
    const added = jobs.filter((job) => !job.saved).map((job) => job.name)
    const reused = jobs.flatMap((job) => (job.saved ? [job.saved.name] : []))
    const full = programs.length + added.length + 1 > MAX_PROGRAMS
    return [
      {
        id: example.name,
        label: rotationName(farm, fieldId),
        name: availableName(programs, rotationName(farm, fieldId)),
        summary: [
          summaries[example.name],
          added.length && `Adds ${list(added)} to your machines.`,
          reused.length && `Reuses your ${list(reused)} ${reused.length === 1 ? 'job' : 'jobs'}.`,
          full &&
            `Delete unused scripts to make room for ${added.length ? added.length + 1 + ' files' : '1 file'}.`,
        ]
          .filter(Boolean)
          .join(' '),
      },
    ]
  }
  const role = target.role === 'machine' ? machineById(farm, target.machineId).kind : 'farm'
  return fleetExamples(role, language).map(({ name }) => ({
    id: name,
    label: name,
    name: availableName(programs, name),
    summary: summaries[name] ?? '',
  }))
}

// Create an unscheduled job or plan from one of its examples. A field plan
// brings the jobs it calls, so none of its calls points at a missing file.
export function createFromExample(
  farm: Farm,
  programs: Program[],
  target: FleetTarget,
  language: Language,
  title: string,
  id: string,
) {
  const name = validateProgramName(programs, title)
  if (target.role === 'field') {
    if (!farm.fields[target.fieldId]) throw Error('Choose an owned field.')
    if (id !== fleetExamples('field', language)[0].name) throw Error('Choose an example.')
    return rotation(farm, programs, target.fieldId, language, false, name)
  }
  let code: string | undefined
  if (target.role === 'machine') {
    const unit = machineById(farm, target.machineId)
    code = fleetExamples(unit.kind, language).find((example) => example.name === id)?.code
    // Read the parking spots and held tool of this tractor.
    if (code && unit.kind === 'tractor')
      code = forFarm(machineView(farm, unit.id, unit.fieldId), code, language, unit.fieldId)
  } else code = fleetExamples('farm', language).find((example) => example.name === id)?.code
  if (!code) throw Error('Choose an example.')
  return { programs: createFleetFile(farm, programs, target, language, name, code, false), name }
}
