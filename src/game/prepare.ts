import { parser } from '@lezer/python'
import { parser as javascript } from '@lezer/javascript'
import { MAX_CODE } from './farm.ts'
import type { Language } from './language.ts'

const typescript = javascript.configure({ dialect: 'ts' })
export const waitError = 'Daily scripts cannot call farm.wait(). Each runs once per morning.'
export function prepare(source: string, scheduled = false, language: Language = 'python') {
  if (!source.trim()) throw Error('Write a script or open an example first.')
  if (source.length > MAX_CODE) throw Error('Keep your script under 12,000 characters.')
  const starts = new Map<number, number>()
  let line = 1
  let nextLine = source.indexOf('\n')
  const ts = language === 'typescript'
  const syntax = ts ? typescript : parser
  syntax.parse(source).iterate({
    enter({ type, from, to }) {
      const name = type.name,
        word = source.slice(from, to)
      while (nextLine !== -1 && from > nextLine) {
        line++
        nextLine = source.indexOf('\n', nextLine + 1)
      }
      if (type.isError)
        throw Error(
          'Line ' +
            line +
            (ts ? ' · Check TypeScript syntax.' : ' · Check Python syntax and indentation.'),
        )
      if (scheduled && name === 'MemberExpression' && /^farm\s*\.\s*wait$/.test(word))
        throw Error('Line ' + line + ' · ' + waitError)
      if (ts) {
        if (['import', 'export', 'async', 'await'].includes(name))
          throw Error('Line ' + line + ' · Use synchronous scripts without imports or exports.')
        return
      }
      if (
        name === 'ImportStatement' ||
        name === 'ClassDefinition' ||
        (['VariableName', 'PropertyName'].includes(name) &&
          /^_.|^(exec|eval|globals|locals|getattr|setattr|delattr|open|vars|help|dir|compile|breakpoint)$/.test(
            word,
          ))
      )
        throw Error(
          'Line ' + line + ' · Use the built-in farm API. Imports and system access are disabled.',
        )
      if (
        name === 'ExpressionStatement' ||
        name === 'AssignStatement' ||
        name === 'UpdateStatement'
      ) {
        const prefix = source.slice(source.lastIndexOf('\n', from - 1) + 1, from)
        if (!prefix.trim() || prefix.trimEnd().endsWith(':')) starts.set(line, prefix.length)
      }
    },
  })
  if (ts) return source
  // Keep physical line numbers intact in Python tracebacks.
  return source
    .split('\n')
    .map((text, i) => {
      const start = starts.get(i + 1)
      if (start === undefined) return text
      return text.slice(0, start) + '_mark(' + (i + 1) + '); ' + text.slice(start)
    })
    .join('\n')
}
