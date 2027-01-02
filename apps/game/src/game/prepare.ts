import { parser } from '@lezer/python'
import { parser as javascript } from '@lezer/javascript'
import { codeSize } from './challenges/codeSize.ts'
import { MAX_CODE, type Program } from './farm.ts'
import type { Language } from './language.ts'

const typescript = javascript.configure({ dialect: 'ts' })
export const waitError =
  'Daily scripts cannot call farm.wait() or farm.sleep(). Each runs once per morning.'
export const emptyScript = 'This script is empty.'
export const emptyHelper = 'This helper is empty.'
export const fixCalled = 'Open that script and fix it.'

// Whether an error says that another file is empty or unfinished.
export const unfinishedFile = (error: string) =>
  [emptyScript, emptyHelper, fixCalled].some((text) => error.includes(text))

export function prepare(source: string, scheduled = false, language: Language = 'python') {
  return parse(source, scheduled, language)(0)
}

function parse(
  source: string,
  scheduled: boolean,
  language: Language,
  include?: (name: string, line: number) => void,
) {
  if (!source.trim()) throw Error('Write a script or open an example first.')
  if (source.length > MAX_CODE) throw Error('Keep your script under 12,000 characters.')
  const edits: { from: number; to: number; text: (offset: number) => string }[] = []
  let marked = 0
  let line = 1
  let nextLine = source.indexOf('\n')
  const ts = language === 'typescript'
  const syntax = ts ? typescript : parser
  syntax.parse(source).iterate({
    enter({ type, from, to, node }) {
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
      if (scheduled && name === 'MemberExpression' && /^farm\s*\.\s*(sleep|wait)$/.test(word))
        throw Error('Line ' + line + ' · ' + waitError)
      if (
        name === 'ExpressionStatement' &&
        node.parent?.name === 'Script' &&
        /^use\s*\(/.test(word)
      ) {
        const match = /^use\s*\(\s*("(?:[^"\\]|\\.)*")\s*\);?$/.exec(word)
        const end = source.indexOf('\n', to)
        if (
          !match ||
          word.includes('\n') ||
          source.slice(source.lastIndexOf('\n', from - 1) + 1, from).trim() ||
          source.slice(to, end < 0 ? undefined : end).trim()
        )
          throw Error('Line ' + line + ' · Write use("Helper name") on its own line.')
        let title: string
        try {
          title = JSON.parse(match[1])
        } catch {
          throw Error('Line ' + line + ' · Invalid helper name.')
        }
        include?.(title, line)
        edits.push({
          from: source.lastIndexOf('\n', from - 1) + 1,
          to: end === -1 ? source.length : end,
          text: () => '',
        })
        return false
      }
      if (ts) {
        if (['import', 'export', 'async', 'await'].includes(name))
          throw Error('Line ' + line + ' · Use synchronous scripts without imports or exports.')
        return
      }
      if (
        name === 'ImportStatement' ||
        (['VariableName', 'PropertyName'].includes(name) &&
          !(word === '__init__' && node.parent?.name === 'FunctionDefinition') &&
          /^_.|^(exec|eval|globals|locals|getattr|setattr|delattr|open|vars|help|dir|compile|breakpoint)$/.test(
            word,
          ))
      )
        throw Error(
          'Line ' + line + ' · Use the built-in farm API. Imports and system access are disabled.',
        )
      // A call in a condition, return or multiline expression has no leading
      // statement marker. Preserve its value and short-circuit evaluation.
      const here = line
      if (name === 'CallExpression' && marked !== here) {
        const method = node.firstChild?.getChild('PropertyName')
        if (method && /^(run|harvest|run_plan)$/.test(source.slice(method.from, method.to)))
          edits.push(
            { from, to: from, text: (offset) => '(_mark(' + (offset + here) + ') or ' },
            { from: to, to, text: () => ')' },
          )
      }
      if (
        name === 'ExpressionStatement' ||
        name === 'AssignStatement' ||
        name === 'UpdateStatement'
      ) {
        const prefix = source.slice(source.lastIndexOf('\n', from - 1) + 1, from)
        if (!prefix.trim() || prefix.trimEnd().endsWith(':')) {
          marked = here
          edits.push({ from, to: from, text: (offset) => '_mark(' + (offset + here) + '); ' })
        }
      }
    },
  })

  // Keep physical line numbers intact in Python tracebacks.
  edits.sort((a, b) => a.from - b.from)
  return (offset: number) => {
    let output = ''
    let position = 0
    for (const edit of edits) {
      output += source.slice(position, edit.from) + edit.text(offset)
      position = edit.to
    }
    return output + source.slice(position)
  }
}

// Resolve only explicitly enabled scripts. Each dependency runs once in the
// caller's fresh scope. Keep a physical line map for both interpreter stacks.
export function bundle(
  source: string,
  scheduled: boolean,
  language: Language = 'python',
  programs: Program[] = [],
) {
  const parts: { name?: string; start: number; code: string; raw: string }[] = []
  const path: string[] = []
  let start = 1
  function visit(text: string, name?: string) {
    const dependencies: { title: string; line: number }[] = []
    let render: (offset: number) => string
    try {
      render = parse(text, scheduled, language, (title, line) => dependencies.push({ title, line }))
    } catch (e) {
      const message = (e as Error).message
      if (!name) throw Error(message)
      throw Error(
        name +
          ' · ' +
          (text.trim()
            ? message + ' ' + fixCalled
            : emptyHelper + ' Open it and add some code, or remove its use() line.'),
      )
    }
    for (const { title, line } of dependencies) {
      const prefix = (name ? name + ' · ' : '') + 'Line ' + line + ' · '
      const helper = programs.find((p) => p.name === title)
      if (!helper?.helper)
        throw Error(
          prefix +
            'Helper “' +
            title +
            '” missing or disabled. Check its name in Schedules and update use() after a rename.',
        )
      if ((helper.language ?? 'python') !== language)
        throw Error(prefix + 'Helper “' + title + '” must use the same language.')
      if (path.includes(title))
        throw Error(prefix + 'Circular helper reference: ' + [...path, title].join(' → '))
      if (parts.some((p) => p.name === title)) continue
      path.push(title)
      visit(helper.code, title)
      path.pop()
    }
    const code = render(start - 1)
    parts.push({ name, start, code, raw: text })
    start += code.split('\n').length + 1
  }
  visit(source)
  const tokens = parts.reduce((sum, part) => sum + codeSize(part.raw, language), 0)
  const code = parts.map((p) => p.code).join(language === 'python' ? '\n\n' : '\n;\n')
  parts.reverse()
  return {
    code,
    uses: (name: string) => parts.some((p) => p.name === name),
    tokens,
    location(line: number) {
      const part = parts.find((p) => line >= p.start)
      const local = line - (part?.start ?? 1) + 1
      return {
        script: part?.name,
        line: local,
        label: (part?.name ? part.name + ' · ' : '') + 'Line ' + local,
        editorLine: part?.name ? 0 : local,
      }
    },
  }
}

// Shared by token counts and editor language services. Return enabled helpers
// in dependency order even when the draft has incomplete syntax mid-edit.
export function helperSources(
  source: string,
  language: Language = 'python',
  programs: Program[] = [],
) {
  const seen = new Set<string>()
  const sources: string[] = []
  function visit(text: string) {
    for (const line of text.split('\n')) {
      const match = /^\s*use\s*\(\s*("(?:[^"\\]|\\.)*")\s*\);?\s*(?:(?:#|\/\/).*)?$/.exec(line)
      if (!match) continue
      let title: string
      try {
        title = JSON.parse(match[1])
      } catch {
        continue
      }
      if (seen.has(title)) continue
      const helper = programs.find((p) => p.name === title)
      if (!helper?.helper || (helper.language ?? 'python') !== language) continue
      seen.add(title)
      visit(helper.code)
      sources.push(helper.code)
    }
  }
  visit(source)
  return sources
}

export function bundledCodeSize(
  source: string,
  language: Language = 'python',
  programs: Program[] = [],
) {
  return helperSources(source, language, programs).reduce(
    (total, text) => total + codeSize(text, language),
    codeSize(source, language),
  )
}
