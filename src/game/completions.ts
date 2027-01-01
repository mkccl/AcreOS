import { ifNotIn, type Completion, type CompletionSource } from '@codemirror/autocomplete'
import { apiFor } from './api.ts'
import type { Language } from './language.ts'

// Use the same names, call examples and descriptions as the API tab.
export function farmCompletions(language: Language): CompletionSource {
  const members = new Map<string, Completion[]>()
  for (const [heading, info] of apiFor(language)) {
    for (const entry of heading.split(' · ')) {
      const match = /^([a-z]\w*)\.(\w+)(\(.*\))?$/.exec(entry)
      if (!match) continue
      const [, object, label, detail] = match
      const options = members.get(object) ?? []
      options.push({ label, detail, info, type: detail ? 'method' : 'property' })
      members.set(object, options)
    }
  }
  return ifNotIn(
    ['String', 'FormatString', 'TemplateString', 'LineComment', 'BlockComment', 'Comment'],
    (context) => {
      const member = context.matchBefore(/\b\w+\.\w*$/)
      if (!member) return null
      const [object, prefix] = member.text.split('.')
      const options = members.get(object)
      return options ? { from: context.pos - prefix.length, options, validFor: /^\w*$/ } : null
    },
  )
}
