import {
  ifNotIn,
  insertBracket,
  insertCompletionText,
  pickedCompletion,
  type Completion,
  type CompletionContext,
  type CompletionSource,
} from '@codemirror/autocomplete'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import { apiFor } from './api.ts'
import { MAX_CODE } from './farm.ts'
import { machineHandle, type FleetContext } from './fleetCompletions.ts'
import type { FleetRole } from './machineExamples.ts'
import type { Language } from './language.ts'

// Use the editor's bracket pairing so typing ")" skips the closing bracket.
function insertMethod(view: EditorView, option: Completion, from: number, to: number) {
  const { state } = view
  const existing = /^\s*\(/.test(state.sliceDoc(to, state.doc.lineAt(to).to))
  if (existing || option.detail === '()') {
    view.dispatch(insertCompletionText(state, option.label + (existing ? '' : '()'), from, to))
    return
  }
  const name = state.update(insertCompletionText(state, option.label, from, to))
  const pair = insertBracket(name.state, '(')
  // Before a comma or existing argument CodeMirror won't auto-close the call.
  const call = pair
    ? {
        changes: name.changes.compose(pair.changes),
        selection: pair.selection,
        effects: pair.effects,
      }
    : insertCompletionText(state, option.label + '(', from, to)
  view.dispatch({
    ...call,
    annotations: pickedCompletion.of(option),
    scrollIntoView: true,
    userEvent: 'input.complete',
  })
}

// Only infer a loop variable inside the loop that binds it.
function loopItem(
  { state, pos }: CompletionContext,
  kind: 'row' | 'field' | 'vehicle' | 'order' = 'row',
) {
  // Farm manager extends past CodeMirror's initial viewport. For runnable
  // scripts, bound parsing by the 12k code limit instead of a wall-clock race.
  const parsed = state.doc.length <= MAX_CODE && ensureSyntaxTree(state, pos, Infinity)
  const tree = parsed || syntaxTree(state)
  for (let node = tree.resolveInner(pos, -1).parent; node; node = node.parent) {
    if (node.name !== 'ForStatement') continue
    const header = state.sliceDoc(node.from, Math.min(pos, state.doc.lineAt(node.from).to))
    const match =
      kind === 'vehicle'
        ? (/^for\s+(\w+)\s+in\s+machines\.(?:all|tractors|harvesters)\s*:/.exec(header) ??
          /^for\s*\(\s*(?:const|let|var)\s+(\w+)\s+of\s+machines\.(?:all|tractors|harvesters)\s*\)/.exec(
            header,
          ))
        : kind === 'order'
          ? (/^for\s+(\w+)\s+in\s+(?:sorted\()?farm\.orders\b/.exec(header) ??
            /^for\s*\(\s*(?:const|let|var)\s+(\w+)\s+of\s+farm\.orders\s*\)/.exec(header))
          : kind === 'field'
            ? (/^for\s+(\w+)\s+in\s+(?:sorted\()?fields\.all\b/.exec(header) ??
              /^for\s*\(\s*(?:const|let|var)\s+(\w+)\s+of\s+fields\.all\s*\)/.exec(header))
            : (/^for\s+(\w+)\s+in\s+field\.rows(?:\[[^\]]*:[^\]]*\])?\s*:/.exec(header) ??
              /^for\s*\(\s*(?:const|let|var)\s+(\w+)\s+of\s+field\.rows\s*\)/.exec(header))
    if (match) return match[1]
  }
}

function rowMethods(role?: FleetRole) {
  return new Set(
    [...apiFor('python', role), ...apiFor('typescript', role)]
      .flatMap(([heading]) => heading.split(' · '))
      .filter((entry) => entry.includes('(row'))
      .map((entry) => entry.split('(')[0]),
  )
}
const freeRows = rowMethods()
const tractorRows = rowMethods('tractor')
const harvesterRows = rowMethods('harvester')

export function rowArgument(context: CompletionContext, role?: FleetRole) {
  const call = context.matchBefore(/\b\w+\.\w+\(\s*\w*$/)
  if (!call || role === 'farm' || role === 'field') return null
  const methods = role === 'tractor' ? tractorRows : role === 'harvester' ? harvesterRows : freeRows
  if (!methods.has(call.text.split('(')[0])) return null
  return loopItem(context) ?? 'field.rows[0]'
}

// CodeMirror already handles missing letters, but skips adjacent swaps like "tractro".
function swapped(typed: string, label: string) {
  if (typed.length < 4 || typed.length !== label.length) return false
  let i = 0
  while (i < typed.length && typed[i] === label[i]) i++
  return (
    i < typed.length - 1 &&
    typed[i] === label[i + 1] &&
    typed[i + 1] === label[i] &&
    typed.slice(i + 2) === label.slice(i + 2)
  )
}

// Use the same names, call examples and descriptions as the API tab.
export function farmCompletions(
  language: Language,
  role?: FleetRole,
  current?: () => FleetContext | undefined,
  practice = false,
): CompletionSource {
  const members = new Map<string, Completion[]>()
  for (const [heading, info] of apiFor(language, role, practice)) {
    for (const entry of heading.split(' · ')) {
      const match = /^([a-z]\w*(?:\.\w+)*)(?:\([^)]*\))?\.(\w+)(\(.*\))?$/.exec(entry)
      if (!match) continue
      const [, object, label, detail] = match
      const options = members.get(object) ?? []
      // Overloads share one completion, with the simplest call listed first.
      if (options.some((option) => option.label === label)) continue
      options.push(
        detail
          ? { label, detail, info, type: 'method', apply: insertMethod }
          : { label, info, type: 'property' },
      )
      members.set(object, options)
    }
  }
  const globals: Completion[] = [...members.keys()]
    .filter((name) => !name.includes('.') && !['row', 'event', 'order', 'spot'].includes(name))
    .map((label) => ({
      label,
      type: 'variable',
      detail: 'object',
      // Preserve TypeScript's "const" completion for "cons".
      boost: label === 'console' ? -1 : 20,
    }))

  globals.push({
    label: 'use',
    detail: '("Helper name")',
    type: 'function',
    apply: insertMethod,
    info: 'Load a same-language helper enabled in Schedules.',
  })
  return ifNotIn(
    ['String', 'FormatString', 'TemplateString', 'LineComment', 'BlockComment', 'Comment'],
    (context) => {
      const word = context.matchBefore(/\w*$/)!
      const receiver = context.matchBefore(/\b(?:field\.rows\[[^\]\n]+\]|\w+(?:\.\w+)*)\.\w*$/)
      const row = rowArgument(context, role)
      let options: Completion[] | undefined
      if ((role === 'field' || role === 'global') && context.matchBefore(/\.\w*$/)) {
        const { state, pos } = context
        const handle = machineHandle(
          context,
          state.sliceDoc(state.doc.lineAt(pos).from, word.from - 1),
        )
        // Selectors and vehicles from the inventory expose the same members.
        if (
          handle ||
          context.matchBefore(/\bmachines\.(?:all|tractors|harvesters)\[\d+\]\.\w*$/) ||
          (receiver &&
            receiver.text.slice(0, receiver.text.lastIndexOf('.')) === loopItem(context, 'vehicle'))
        )
          options = members.get('machines.tractor')
      }
      if (role === 'farm' && context.matchBefore(/\bfields\.(?:get\(\d+\)|all\[\d+\])\.\w*$/))
        options = members.get('fields.north')
      if (!options && receiver) {
        const name = receiver.text.slice(0, receiver.text.lastIndexOf('.'))
        options = members.get(name)
        if (role === 'farm') {
          const names = current?.()?.fields.map((f) => f.name.split(' ')[0].toLowerCase()) ?? []
          if (name === 'fields' && options) {
            options = options.concat(
              names
                .filter((label) => label !== 'north')
                .map((label) => ({ label, type: 'property' })),
            )
          } else if (
            (name.startsWith('fields.') && names.includes(name.slice(7))) ||
            name === loopItem(context, 'field')
          ) {
            options = members.get('fields.north')
          }
        }
        if (!options && name === loopItem(context, 'order')) options = members.get('order')
        if (
          !options &&
          members.has('parking') &&
          (name === 'spot' ||
            name === 'tractor.spot' ||
            name === 'harvester.spot' ||
            name.startsWith('parking.all['))
        )
          options = members.get('spot')
        if (
          !options &&
          ((name === 'tractor.row' && members.has('tractor')) ||
            (name === 'harvester.row' && members.has('harvester')) ||
            name.startsWith('field.rows[') ||
            name === loopItem(context))
        )
          options = members.get('row')
      } else if (row) {
        const type = row === 'field.rows[0]' ? 'property' : 'variable'
        return { from: word.from, options: [{ label: row, type, boost: 30 }], validFor: /^\w*$/ }
      } else if ((word.text || context.explicit) && !context.matchBefore(/\.\w*$/)) {
        options = globals
      }
      if (!options) return null
      const correction = options.find(({ label }) => swapped(word.text, label))
      if (correction) return { from: word.from, options: [correction], filter: false }
      return {
        from: word.from,
        options,
        validFor: (text) =>
          /^\w*$/.test(text) && !options.some(({ label }) => swapped(text, label)),
      }
    },
  )
}

// Replace paired quotes as well as a partially typed helper name.
export function helperCompletions(context: CompletionContext, names?: string[]) {
  if (!names?.length) return null
  const { state, pos } = context
  const line = state.doc.lineAt(pos)
  const prefix = state.sliceDoc(line.from, pos)
  const call = /^\s*use\(\s*("?)((?:[^"\\]|\\.)*)$/.exec(prefix)
  if (!call) return null
  const typed = call[2].toLowerCase()
  const suffix = state.sliceDoc(pos, line.to)
  return {
    from: pos - call[2].length,
    // CodeMirror's default matcher includes the closing quote in the search.
    filter: false,
    options: names
      .filter((name) => JSON.stringify(name).slice(1, -1).toLowerCase().includes(typed))
      .map((name) => ({
        label: name,
        type: 'file',
        apply:
          (call[1] ? JSON.stringify(name).slice(1) : JSON.stringify(name)) +
          (/^"?\s*\)/.test(suffix) ? '' : ')'),
      })),
    to: pos + (suffix.startsWith('"') ? 1 : 0),
  }
}
