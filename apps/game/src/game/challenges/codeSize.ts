import { parser as javascript } from '@lezer/javascript'
import { parser as python } from '@lezer/python'
import type { Language } from '../language.ts'

const parsers = { python, typescript: javascript.configure({ dialect: 'ts' }) }

// Counting characters would reward cryptic names, and counting lines would
// reward cramming. Every word, number and symbol counts once instead. Text
// inside strings counts too, and very long words count once per 20 characters,
// so code cannot be hidden in a literal.
export function codeSize(code: string, language: Language) {
  let visible = ''
  let end = 0
  parsers[language].parse(code).iterate({
    enter({ name, from, to }) {
      if (!/Comment$/.test(name)) return
      visible += code.slice(end, from) + ' '
      end = to
      return false
    },
  })
  visible += code.slice(end)
  const tokens = visible.match(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? []
  return tokens.reduce((sum, token) => sum + Math.ceil(token.length / 20), 0)
}
