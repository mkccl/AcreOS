import { parser as javascript } from '@lezer/javascript'
import { parser as python } from '@lezer/python'
import { constantNames, type DebugFrame } from './debug.ts'
import type { Language } from './language.ts'

type Node = ReturnType<typeof javascript.parse>['topNode']
type Value = string | number | boolean | null
const constants = new Set(Object.values(constantNames))

// Watches read bounded previews captured by the disposable replay. Never call
// guest functions or evaluate the user's text in the browser's JS environment.
export function watchValue(expression: string, frame: DebugFrame, language: Language) {
  const values = new Map([...frame.variables, ...Object.entries(frame.members ?? {})])
  const py = language === 'python'
  const unavailable = () => {
    throw Error('Not recorded')
  }
  function literal(text: string): Value {
    if (text === 'True' || text === 'true') return true
    if (text === 'False' || text === 'false') return false
    if (text === 'None' || text === 'null') return null
    if (constants.has(text)) return text
    if (/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(text)) return Number(text)
    if (text.startsWith('"') && text.endsWith('"')) return JSON.parse(text)
    if (text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1)
    return unavailable()
  }
  function evaluate(node: Node): Value {
    const text = expression.slice(node.from, node.to)
    const first = node.firstChild,
      last = node.lastChild
    if (node.name === 'VariableName') return literal(values.get(text) ?? text)
    if (node.name === 'MemberExpression' && first && last) {
      if (values.has(text)) return literal(values.get(text)!)
      if (constants.has(text)) return text
      const value = values.get(expression.slice(first.from, first.to))
      if (!value) return unavailable()
      const key = expression.slice(first.to, node.to).replace(/^\.|^\[|\]$/g, '')
      // A complete, recorded scalar array supports indexing. Truncated
      // previews and non-JSON values remain available by name.
      if (value.startsWith('[') && /^\d+$/.test(key)) {
        const item = JSON.parse(value)[Number(key)]
        if (item === null || ['string', 'boolean', 'number'].includes(typeof item)) return item
      }
      return unavailable()
    }
    if (node.name === 'ParenthesizedExpression' && first?.nextSibling)
      return evaluate(first.nextSibling)
    if (node.name === 'UnaryExpression' && first && last) {
      const arg = evaluate(last)
      const op = expression.slice(first.from, first.to)
      if (op === '!' || op === 'not') return !arg
      if (typeof arg === 'number' && (op === '-' || op === '+')) return op === '-' ? -arg : arg
      return unavailable()
    }
    if (node.name === 'BinaryExpression' && first && last) {
      const a = evaluate(first),
        b = evaluate(last)
      const op = expression.slice(first.to, last.from).trim()
      if (op === '==' || op === '===') return a === b
      if (op === '!=' || op === '!==') return a !== b
      if (op === 'and' || op === '&&') return a && b
      if (op === 'or' || op === '||') return a || b
      if (typeof a !== 'number' || typeof b !== 'number') return unavailable()
      switch (op) {
        case '+':
          return a + b
        case '-':
          return a - b
        case '*':
          return a * b
        case '/':
          return a / b
        case '//':
          return Math.floor(a / b)
        case '%':
          return py ? a - Math.floor(a / b) * b : a % b
        case '>':
          return a > b
        case '<':
          return a < b
        case '>=':
          return a >= b
        case '<=':
          return a <= b
      }
      return unavailable()
    }
    if (['Number', 'String', 'Boolean', 'BooleanLiteral', 'None', 'null'].includes(node.name))
      return literal(text)
    return unavailable()
  }
  if (values.has(expression)) return values.get(expression)!
  try {
    if (expression.length > 120) return unavailable()
    const tree = (py ? python : javascript).parse(expression)
    tree.iterate({
      enter({ type }) {
        if (type.isError) unavailable()
      },
    })
    const statement = tree.topNode.firstChild
    const node = statement?.firstChild
    if (
      statement?.name !== 'ExpressionStatement' ||
      statement.nextSibling ||
      !node ||
      node.nextSibling
    )
      return unavailable()
    const result = evaluate(node)
    if (typeof result === 'number' && !Number.isFinite(result)) return 'Undefined'
    if (py && typeof result === 'boolean') return result ? 'True' : 'False'
    return result === null && py ? 'None' : String(result)
  } catch {
    return 'Unavailable'
  }
}
