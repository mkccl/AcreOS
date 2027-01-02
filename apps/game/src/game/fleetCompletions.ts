import type { CompletionContext } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import type { Field, Program } from './farm.ts'
import { harvesterNames } from './harvesters.ts'
import type { FleetRole } from './machineExamples.ts'
import { nameKey, type Machine } from './machines.ts'

export type FleetContext = {
  role: FleetRole
  machines: Machine[]
  programs: Program[]
  field: Field
  fields: Field[]
}

// Resolve a direct selector or a local handle such as driver = machines.tractor().
// Leave computed names to the runtime rather than suggesting another unit's files.
export function machineHandle(context: CompletionContext, beforeDot: string) {
  const { state, pos } = context
  const alias = /\b(\w+)$/.exec(beforeDot)?.[1]
  let receiver = beforeDot
  if (alias) {
    const previous = state.sliceDoc(0, state.doc.lineAt(pos).from)
    const assignments = /^[ \t]*(?:(?:let|const|var)\s+)?(\w+)\s*=\s*(.*?);?[ \t]*$/gm
    for (const [, name, value] of previous.matchAll(assignments))
      if (name === alias) receiver = value
  }
  const handle = /\bmachines\.(tractor|harvester)\(\s*("(?:[^"\\]|\\.)*"|'[^']*')?\s*\)$/.exec(
    receiver,
  )
  if (!handle) return
  const [, kind, literal] = handle
  if (!literal) return { kind, name: '' }
  if (literal.startsWith("'")) return { kind, name: literal.slice(1, -1) }
  try {
    return { kind, name: JSON.parse(literal) as string }
  } catch {
    return
  }
}

// This source intentionally completes string arguments, including auto-paired
// quotes. Check the call site itself so comments and string examples stay quiet.
export function fleetCompletions(context: CompletionContext, fleet?: FleetContext) {
  if (fleet?.role !== 'field' && fleet?.role !== 'global') return null
  const { state, pos } = context
  const line = state.doc.lineAt(pos)
  const prefix = state.sliceDoc(line.from, pos)
  const call =
    /(\.run|\bmachines\.(tractor|harvester))\(\s*(?:"((?:[^"\\]|\\.)*)|([^"'(),]*))$/.exec(prefix)
  if (!call) return null
  const syntax = syntaxTree(state).resolveInner(line.from + call.index + 1, -1)
  if (/Comment|String/.test(syntax.name)) return null
  const units = fleet.machines.filter((m) => m.kind === 'harvester' || m.fieldId === fleet.field.id)
  let choices: { name: string; scriptId?: string }[]
  if (call[2]) {
    choices = units.filter((m) => m.kind === call[2])
  } else {
    const handle = machineHandle(context, prefix.slice(0, call.index))
    if (!handle) return null
    const key = nameKey(handle.name)
    const unit = units.find((m) => {
      if (m.kind !== handle.kind) return false
      if (m.id === key || nameKey(m.name) === key) return true
      if (!m.primary) return false
      return m.kind === 'tractor'
        ? !key
        : m.model === key || nameKey(harvesterNames[m.model]) === key
    })
    if (!unit) return null
    choices = fleet.programs.filter((p) => p.role === 'machine' && p.machines?.includes(unit.id))
  }
  const typed = call[3] ?? call[4]
  const suffix = state.sliceDoc(pos, line.to)
  return {
    from: pos - typed.length,
    to: pos + (suffix.startsWith('"') ? 1 : 0),
    filter: false,
    options: choices
      .filter(
        ({ name, scriptId }) =>
          nameKey(JSON.stringify(name).slice(1, -1)).includes(nameKey(typed)) ||
          scriptId?.toLowerCase().includes(typed.toLowerCase()),
      )
      .map(({ name, scriptId }) => ({
        label: name,
        detail: scriptId,
        type: 'file',
        apply:
          JSON.stringify(scriptId ?? name).slice(call[3] === undefined ? 0 : 1) +
          (/^"?\s*[,)]/.test(suffix) ? '' : ')'),
      })),
  }
}
