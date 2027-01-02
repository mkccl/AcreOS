import { parser as python } from '@lezer/python'
import { parser as javascript } from '@lezer/javascript'
import type { Language } from './language.ts'
import { constantValue, member, pythonValues } from './pythonValues.ts'

export type DebugFrame = {
  language?: Language
  script?: string
  // A farm plan may pause in an assigned script on another field.
  fieldId?: number
  line: number
  fn: string
  variables: [string, string][]
  members?: Record<string, string>
}
export type Snapshot = DebugFrame & {
  callers?: DebugFrame[]
  actions: number
}
export type Trace = {
  frames: Snapshot[]
  truncated?: boolean
  failure?: string
}
export const constantNames = Object.fromEntries(
  Object.entries(pythonValues).flatMap(([group, values]) =>
    values.map((value) => [constantValue(group, value), group + '.' + member(value)]),
  ),
)

// Only the second, disposable interpreter sees these probes. Resolve names in
// the guest's lexical scope, including function parameters (MicroPython's
// locals() returns globals). A missing or uninitialized binding is skipped.
export function instrument(source: string, language: Language) {
  const ts = language === 'typescript'
  const tree = (ts ? javascript.configure({ dialect: 'ts' }) : python).parse(source)
  const scopes = [{ fn: '', names: new Set<string>() }]
  const edits: { at: number; text: string; order?: number }[] = []
  // Nested expressions may end at the same offset as an unbraced statement.
  // Close the innermost probe first, before opening anything else there.
  function close(at: number, text: string) {
    edits.push({ at, text, order: -edits.length })
  }
  let line = 1,
    next = source.indexOf('\n'),
    size = 0
  const functions = [
    'FunctionDefinition',
    'FunctionDeclaration',
    'FunctionExpression',
    'ArrowFunction',
    'MethodDeclaration',
  ]
  const scope = (name: string) =>
    functions.includes(name) || (ts && ['Block', 'ForStatement', 'CatchClause'].includes(name))
  tree.iterate({
    enter({ node, from, to, name }) {
      while (next >= 0 && from > next) {
        line++
        next = source.indexOf('\n', next + 1)
      }
      const parent = node.parent?.name
      const current = scopes.at(-1)!
      const fn = functions.includes(name)
      const arrowBody =
        parent === 'ArrowFunction' && node.prevSibling?.name === 'Arrow' && name !== 'Block'
      const statement = ts
        ? (name.endsWith('Statement') || name === 'VariableDeclaration') &&
          name !== 'EmptyStatement' &&
          parent !== 'ForSpec'
        : (name.endsWith('Statement') || name === 'StatementGroup') && parent !== 'StatementGroup'
      if (statement || arrowBody || name === 'elif') {
        const names = [...new Set(scopes.flatMap((s) => [...s.names]).reverse())].slice(0, 20)
        const values = names.map((n) => JSON.stringify(n) + ':' + (ts ? '()=>' : 'lambda: ') + n)
        const probe =
          (ts ? '__acreTrace' : '_trace') +
          '(' +
          line +
          ',' +
          JSON.stringify(current.fn) +
          ',{' +
          values.join(',') +
          '})'
        size += probe.length
        if (size > 512000) throw Error('Too many probes')
        if (arrowBody) {
          edits.push({ at: from, text: '(' + probe + ',' })
          close(to, ')')
        } else if (ts && name === 'WhileStatement') {
          const condition = node.getChild('ParenthesizedExpression')!
          edits.push({ at: condition.from + 1, text: probe + ',' })
        } else if (ts) {
          const wrap = !['Script', 'Block', 'CaseLabel', 'SwitchBody'].includes(parent ?? '')
          edits.push({ at: from, text: (wrap ? '{' : '') + ';' + probe + ';' })
          if (wrap) close(to, '}')
        } else if (name === 'elif' && node.nextSibling) {
          edits.push(
            { at: node.nextSibling.from, text: '(' + probe + ' or (' },
            { at: node.nextSibling.to, text: '))' },
          )
        } else if (
          [
            'IfStatement',
            'WhileStatement',
            'ForStatement',
            'TryStatement',
            'WithStatement',
          ].includes(name)
        ) {
          const indent = source.slice(source.lastIndexOf('\n', from - 1) + 1, from)
          // Compound statements cannot follow a semicolon. Probe their
          // condition or iterable without inserting a physical line.
          const keyword = node.getChild(
            name === 'ForStatement'
              ? 'in'
              : name === 'WithStatement'
                ? 'with'
                : name === 'IfStatement'
                  ? 'if'
                  : 'while',
          )
          const expr = keyword?.nextSibling
          if (expr && !indent.trim())
            edits.push({ at: expr.from, text: '(' + probe + ' or (' }, { at: expr.to, text: '))' })
        } else edits.push({ at: from, text: probe + '; ' })
      }
      if (name === 'FunctionDefinition') {
        // MicroPython has no _getframe. Count actual calls, including recursion,
        // in the disposable replay only. Probe numbers stay source-relative.
        const indent = source.slice(source.lastIndexOf('\n', from - 1) + 1, from)
        edits.push({ at: from, text: '@_frame\n' + indent })
      }
      if (scope(name)) {
        const id =
          name === 'ArrowFunction'
            ? node.parent?.getChild('VariableDefinition')
            : (node.getChild(ts ? 'VariableDefinition' : 'VariableName') ??
              node.getChild('PropertyDefinition') ??
              node.parent?.getChild('VariableDefinition'))
        scopes.push({
          fn: fn ? (id ? source.slice(id.from, id.to) : 'anonymous') : current.fn,
          names: new Set(),
        })
      }
      let variable =
        ts &&
        name === 'VariableDefinition' &&
        (!functions.includes(parent ?? '') || parent === 'ArrowFunction')
      if (!ts && name === 'VariableName') {
        let target = node.parent
        while (target && ['TupleExpression', 'ArrayExpression'].includes(target.name))
          target = target.parent
        if (target?.name === 'ForStatement') variable = to <= target.getChild('in')!.from
        else if (target?.name === 'AssignStatement')
          variable = to <= (target.getChild('AssignOp')?.from ?? 0)
        else variable = parent === 'ParamList'
      }
      if (variable) scopes.at(-1)!.names.add(source.slice(from, to))
    },
    leave({ name }) {
      if (scope(name)) scopes.pop()
    },
  })
  let result = '',
    pos = 0
  for (const { at, text } of edits.sort((a, b) => a.at - b.at || (a.order ?? 0) - (b.order ?? 0))) {
    result += source.slice(pos, at) + text
    pos = at
  }
  return result + source.slice(pos)
}
