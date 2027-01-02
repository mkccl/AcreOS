import { parser as javascript } from '@lezer/javascript'
import { parser as python } from '@lezer/python'
import {
  contextLimits,
  type CalledFile,
  type CoachContext,
  type CoachMachine,
} from './coachContext.ts'
import { MAX_CODE, MAX_NAME, SHIFT_MINUTES, type Farm, type Program, type Step } from './farm.ts'
import { jobMachine, scriptKind } from './fleetPrograms.ts'
import { harvesterIds, harvesterNames } from './harvesters.ts'
import type { Language } from './language.ts'
import type { FleetRole } from './machineExamples.ts'
import { harvesterId, machines, machineView, nameKey, tractorId, type Machine } from './machines.ts'
import { currentCode, withEdits } from './planRequest.ts'
import type { RunHistory } from './runHistory.ts'

const typescript = javascript.configure({ dialect: 'ts' })

// The library around the open script on a player's farm.
export type CoachLibrary = { programs: Program[]; file?: string; machineId?: string }

// Where a fix for a called file belongs in the editor.
export type CalledTarget = {
  name: string
  source: string
  machineId?: string
  fieldId: number
}

const languageOf = (program: Program): Language => program.language ?? 'python'

export function coachRole(farm: Farm, program?: Program, machineId?: string): FleetRole {
  if (!program?.role) return 'global'
  if (program.role !== 'machine') return program.role
  const roster = machines(farm)
  const unit = jobMachine(roster, program, 0, machineId)
  if (unit) return unit.kind
  const kind = scriptKind(program, new Map(roster.map((m) => [m.id, m])))
  return kind === 'any' ? 'tractor' : kind
}

function literal(text: string, kind: string) {
  if (kind !== 'String' && kind !== 'TemplateString') return
  const match = /^(["'`])((?:[^\\]|\\.)*)\1$/s.exec(text)
  if (!match || (match[1] === '`' && match[2].includes('${'))) return
  return match[2].replace(/\\(['"`\\])/g, '$1')
}

// Read calls even from a draft with syntax errors.
function scan(code: string, language: Language) {
  const helpers: string[] = []
  const jobs: { ref?: string; receiver: string }[] = []
  const plans: string[] = []
  const literals: string[] = []
  let waits = false
  const parser = language === 'typescript' ? typescript : python
  parser.parse(code).iterate({
    enter({ name, node, from, to }) {
      const text = () => code.slice(from, to)
      if (name === 'ExpressionStatement' && node.parent?.name === 'Script') {
        const use = /^use\s*\(\s*("(?:[^"\\\n]|\\.)*")\s*\);?$/.exec(text())
        if (use) {
          try {
            helpers.push(JSON.parse(use[1]))
          } catch {}
          return false
        }
        return
      }
      if (name === 'String' || name === 'TemplateString') {
        const value = literal(text(), name)
        if (value !== undefined) literals.push(value)
        return
      }
      if (name !== 'CallExpression') return
      const callee = node.firstChild
      const method = callee?.name === 'MemberExpression' ? callee.lastChild : null
      const target = callee?.firstChild
      if (!method || method.name !== 'PropertyName' || !target) return
      const called = code.slice(method.from, method.to)
      const receiver = code.slice(target.from, target.to).replace(/\s+/g, '')
      if (called === 'run_plan' || called === 'runPlan') plans.push(receiver)
      else if ((called === 'sleep' || called === 'wait') && receiver === 'farm') waits = true
      else if (called === 'run') {
        let argument = node.getChild('ArgList')?.getChild('(')?.nextSibling
        while (argument?.name.endsWith('Comment')) argument = argument.nextSibling
        if (!argument || argument.name === ')') return
        if (argument.nextSibling?.name === 'AssignOp') argument = argument.nextSibling.nextSibling
        if (!argument) return
        const next = argument.nextSibling?.name
        const whole = next === ',' || next === ')' || next?.endsWith('Comment')
        jobs.push({
          ref: whole ? literal(code.slice(argument.from, argument.to), argument.name) : undefined,
          receiver: code.slice(target.from, target.to),
        })
      }
    },
  })
  return { helpers, jobs, plans, literals, waits }
}

function receiverMachine(farm: Farm, roster: Machine[], receiver: string, fieldId: number) {
  const match = /^machines\s*\.\s*(tractor|harvester)\s*\(\s*(.*?)\s*\)$/s.exec(receiver)
  if (!match) return
  const kind = match[1] as Machine['kind']
  const ref = match[2] ? literal(match[2], 'String') : ''
  if (ref === undefined) return
  const wanted = nameKey(ref)
  if (!wanted)
    return kind === 'tractor'
      ? roster.find((m) => m.id === tractorId(farm.fields[fieldId]))
      : undefined
  const model =
    kind === 'harvester' &&
    harvesterIds.find((k) => k === wanted || nameKey(harvesterNames[k]) === wanted)
  return (
    roster.find((m) => m.id === wanted || m.name === ref) ??
    roster.find((m) => nameKey(m.name) === wanted) ??
    roster.find((m) => model && m.id === harvesterId(model))
  )
}

// Follow "Line 5 · ValueError: Plan · Line 2 · Job · Line 9 · ..." to its innermost file.
export function faultChain(error: string, programs: Program[]) {
  const chain: Program[] = []
  const byLength = [...programs].sort((a, b) => b.name.length - a.name.length)
  let rest = error
  let line = 0
  for (;;) {
    const at = /^Line (\d+) · /.exec(rest)
    line = at ? Number(at[1]) : 0
    if (at) rest = rest.slice(at[0].length)
    const find = (text: string) => byLength.find((p) => text.startsWith(p.name + ' · '))
    let next = find(rest)
    if (!next && rest.startsWith('ValueError: ')) {
      next = find(rest.slice('ValueError: '.length))
      if (next) rest = rest.slice('ValueError: '.length)
    }
    if (!next || chain.includes(next)) break
    chain.push(next)
    rest = rest.slice(next.name.length + 3)
  }
  return { chain, line }
}

// The other file an error points at, so the player can jump to it.
export function failedFile(error: string, programs: Program[], open?: string) {
  const { chain, line } = faultChain(error, programs)
  const file = chain.at(-1)
  return file && file.name !== open ? { name: file.name, line } : undefined
}

type Found = {
  program: Program
  role: FleetRole
  helper: boolean
  machineId?: string
  fieldId: number
}

export function calledFiles(
  farm: Farm,
  fieldId: number,
  code: string,
  language: Language,
  library: CoachLibrary,
  error = '',
  steps: Step[] = [],
) {
  const programs = library.programs.map(withEdits)
  const roster = machines(farm)
  const root = programs.find((p) => p.name === library.file)
  const rootRole = coachRole(farm, root, library.machineId)
  const found = new Map<string, Found>()
  const assigned = (id: number) =>
    programs.find((p) => (!p.role || p.role === 'field') && p.fields.includes(id))
  const linkedJob = (ref: string) => {
    const job = programs.find((p) => p.scriptId === ref || p.name === ref)
    return job?.role === 'machine' && job.machines?.length ? job : undefined
  }
  const firstWait = steps.findIndex((s) => s.kind === 'wait')
  const direct = firstWait < 0 ? steps : steps.slice(0, firstWait)

  function add(program: Program, role: FleetRole, at: number, machineId?: string, helper = false) {
    if (program.name === root?.name || found.has(program.name) || !program.code.trim()) return
    found.set(program.name, { program, role, helper, machineId, fieldId: at })
    visit(program.code, languageOf(program), role, at, machineId, helper ? undefined : program.name)
  }
  function addJob(job: Program, at: number, machineId?: string) {
    const seen = steps.find((s) => s.program === job.name && s.machineId)?.machineId
    const unit = jobMachine(roster, job, at, machineId ?? seen)
    add(job, unit?.kind ?? coachRole(farm, job), unit?.fieldId ?? at, unit?.id)
  }
  function addPlan(id: number) {
    const plan = assigned(id)
    if (plan) add(plan, coachRole(farm, plan), id)
  }

  function visit(
    source: string,
    lang: Language,
    role: FleetRole,
    at: number,
    machineId: string | undefined,
    owner: string | undefined,
  ) {
    const { helpers, jobs, plans, literals, waits } = scan(source, lang)
    for (const title of helpers) {
      const helper = programs.find((p) => p.name === title)
      if (helper?.helper && languageOf(helper) === lang) add(helper, role, at, machineId, true)
    }
    if (role === 'global' || role === 'field') {
      let dynamic = false
      for (const { ref, receiver } of jobs) {
        if (ref === undefined) {
          dynamic = true
          continue
        }
        const job = linkedJob(ref)
        if (!job) continue
        const unit = receiverMachine(farm, roster, receiver, at)
        addJob(job, at, unit && job.machines!.includes(unit.id) ? unit.id : undefined)
      }
      if (dynamic) {
        for (const ref of literals) {
          const job = linkedJob(ref)
          if (job) addJob(job, at)
        }
        for (const step of direct) {
          if (!step.machineId || !step.program) continue
          if (owner && step.planName !== owner) continue
          const job = linkedJob(step.program)
          if (job) addJob(job, step.field, step.machineId)
        }
      }
    }
    if (role === 'farm') {
      for (const receiver of plans) {
        const index = /^fields\.get\((\d+)\)$/.exec(receiver)?.[1]
        const word = /^fields\.([a-z]\w*)$/.exec(receiver)?.[1]
        const named = farm.fields.find((f) => f.name.split(/\s+/)[0].toLowerCase() === word)
        if (index !== undefined) addPlan(Number(index))
        else if (named) addPlan(named.id)
        else for (const field of farm.fields) addPlan(field.id)
      }
    }
    // Morning routines run on their own. Only a failed one explains this run.
    if (role === 'global' && waits && firstWait >= 0) {
      for (const step of steps.slice(firstWait)) {
        if (!step.error || !step.program) continue
        const routine = programs.find((p) => p.name === step.program)
        if (!routine || !(routine.fields.length || routine.enabled)) continue
        add(routine, coachRole(farm, routine), step.field)
        trace(faultChain(step.message, programs).chain, step.field, found.get(routine.name))
      }
    }
  }

  // The error proves that these files ran, even through a computed call.
  function trace(chain: Program[], at: number, caller?: Found) {
    for (const program of chain) {
      const here = caller?.fieldId ?? at
      if (program.helper)
        add(
          program,
          caller?.role ?? rootRole,
          here,
          caller ? caller.machineId : library.machineId,
          true,
        )
      else if (program.role === 'machine') addJob(program, here)
      else
        add(
          program,
          coachRole(farm, program),
          program.fields.includes(here) ? here : (program.fields[0] ?? here),
        )
      caller = found.get(program.name) ?? caller
    }
  }

  visit(code, language, rootRole, fieldId, library.machineId, undefined)
  const { chain, line } = faultChain(error, programs)
  trace(chain, fieldId)

  // Keep the files on the error's path first, then the order of the calls.
  const urgent = new Set(chain.map((p) => p.name))
  const all = [...found.values()]
  const chosen = new Set<Found>()
  let size = 0
  for (const item of [
    ...all.filter((f) => urgent.has(f.program.name)),
    ...all.filter((f) => !urgent.has(f.program.name)),
  ]) {
    const length = item.program.code.length
    if (
      chosen.size >= contextLimits.files ||
      length > MAX_CODE ||
      size + length > contextLimits.code
    )
      continue
    chosen.add(item)
    size += length
  }
  const kept = all.filter((f) => chosen.has(f))
  const last = chain.at(-1)
  const failed = last && kept.find((f) => f.program === last)
  return {
    files: kept,
    omitted: all.length - kept.length,
    fault: failed && {
      file: failed.program.name,
      line: line <= failed.program.code.split('\n').length ? line : 0,
    },
  }
}

const shortName = (name: string) => name.trim().slice(0, MAX_NAME).trim() || '?'
const clamp = (n: number, max: number) => Math.round(Math.min(max, Math.max(0, n || 0)) * 10) / 10

function roster(farm: Farm, programs: Program[], first: Set<string | undefined>): CoachMachine[] {
  const units = machines(farm)
  // Machines involved in this script come first when the limits apply.
  const ordered = [
    ...units.filter((m) => first.has(m.id)),
    ...units.filter((m) => !first.has(m.id)),
  ].slice(0, contextLimits.machines)
  let left = contextLimits.totalLinks
  const entries = new Map(
    ordered.map((m) => {
      const scripts = programs
        .filter((p) => p.machines?.includes(m.id))
        .slice(0, Math.min(contextLimits.links, left))
        .map((p) => ({ name: p.name, ...(p.scriptId && { id: p.scriptId }) }))
      left -= scripts.length
      const entry: CoachMachine = {
        id: m.id,
        name: shortName(m.name),
        kind: m.kind,
        model: m.model,
        field: m.kind === 'tractor' ? shortName(farm.fields[m.fieldId].name) : null,
        fuel: clamp(m.fuel, 1000),
        minutesLeft: clamp(SHIFT_MINUTES - m.minutes, SHIFT_MINUTES),
        scripts,
      }
      return [m.id, entry]
    }),
  )
  return units.flatMap((m) => entries.get(m.id) ?? [])
}

// A run of another file says nothing about this one.
export function historyFor(run: RunHistory | undefined, library?: CoachLibrary) {
  if (!run || !library || run.scheduled) return run
  return run.file === library.file && run.machineId === library.machineId ? run : undefined
}

export function coachContext(
  farm: Farm,
  fieldId: number,
  code: string,
  language: Language,
  library: CoachLibrary,
  error = '',
  run?: RunHistory,
) {
  const { programs, machineId } = library
  const root = programs.find((p) => p.name === library.file)
  const role = coachRole(farm, root, machineId)
  const steps = run && !run.scheduled && run.code === code ? run.steps : []
  const { files, omitted, fault } = calledFiles(
    farm,
    fieldId,
    code,
    language,
    library,
    error,
    steps,
  )
  const called: CalledFile[] = files.map(({ program, role, helper, machineId }) => ({
    name: program.name,
    ...(program.scriptId && { id: program.scriptId }),
    role,
    ...(helper && { helper: true as const }),
    language: languageOf(program),
    code: program.code,
    ...(machineId && { machine: machineId }),
  }))
  const context: CoachContext = {
    role,
    ...(machineId && { machine: machineId }),
    ...(called.length > 0 && { files: called }),
    ...(omitted > 0 && { omitted }),
    machines: roster(farm, programs, new Set([machineId, ...files.map((f) => f.machineId)])),
    ...(fault && { fault }),
  }
  const targets: CalledTarget[] = files.map(({ program, machineId, fieldId }) => ({
    name: program.name,
    source: program.code,
    machineId,
    fieldId,
  }))
  return { context, targets }
}

export function targetState(target: CalledTarget, programs: Program[]) {
  const program = programs.find((p) => p.name === target.name)
  return { stale: !program || currentCode(program) !== target.source }
}

// The farm as the open job's tractor sees it, with that tractor's fuel and tool.
export function coachView(farm: Farm, fieldId: number, machineId?: string) {
  const unit = machineId ? machines(farm).find((m) => m.id === machineId) : undefined
  const view =
    unit?.kind === 'tractor' && unit.fieldId === fieldId
      ? machineView(farm, unit.id, fieldId)
      : farm
  return {
    farm: view,
    field: view.fields[fieldId],
    harvester: unit?.kind === 'harvester' ? unit.model : undefined,
  }
}
