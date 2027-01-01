import { completeFromList, ifNotIn } from '@codemirror/autocomplete'
import { member, pythonValues } from './pythonValues.ts'

const namespaces = completeFromList(
  Object.keys(pythonValues).map((label) => ({ label, type: 'enum' })),
)
const contexts = [
  ['RowState', /\.state\s*[!=]==?\s*\w*$/],
  ['Direction', /\btractor\.move\(\s*\w*$/],
  ['Attachment', /(?:\btractor\.attach\(\s*|\btractor\.tool\s*[!=]==?\s*)\w*$/],
  ['Crop', /\.crop\s*[!=]==?\s*\w*$/],
  ['TractorModel', /\btractor\.model\s*[!=]==?\s*\w*$/],
  ['Gear', /\bfarm\.buy\(\s*\w*$/],
] as const

export const gameCompletions = ifNotIn(
  ['String', 'FormatString', 'Comment', 'TemplateString', 'LineComment', 'BlockComment'],
  (context) => {
    const prefix = context.matchBefore(/\b\w+\.\w*$/)
    if (prefix) {
      const [name] = prefix.text.split('.')
      if (!Object.hasOwn(pythonValues, name)) return null
      const ids = pythonValues[name as keyof typeof pythonValues]
      return {
        from: prefix.from + name.length + 1,
        options: ids.map((id) => ({ label: member(id), type: 'enum' })),
        validFor: /^\w*$/,
      }
    }
    const name = contexts.find(([, pattern]) => context.matchBefore(pattern))?.[0]
    if (!name) return namespaces(context)

    // Match either half of Attachment.Seeder. CodeMirror's default filter
    // would drop the qualified name on the first "S".
    const word = context.matchBefore(/\w+$/)
    const typed = word?.text.toLowerCase() ?? ''
    return {
      from: word?.from ?? context.pos,
      filter: false,
      options: pythonValues[name]
        .filter((id) => id.toLowerCase().startsWith(typed) || name.toLowerCase().startsWith(typed))
        .map((id) => ({ label: name + '.' + member(id), type: 'enum' })),
    }
  },
)
