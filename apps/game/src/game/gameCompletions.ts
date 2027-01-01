import { completeFromList, ifNotIn, type CompletionContext } from '@codemirror/autocomplete'
import { rowArgument } from './completions.ts'
import { member, pythonValues } from './pythonValues.ts'

const namespaces = completeFromList(
  Object.keys(pythonValues).map((label) => ({ label, type: 'enum', detail: 'enum', boost: 10 })),
)
const contexts = [
  ['Buyer', /\bfarm\.buyer\s*[!=]==?\s*\w*$/],
  ['RowState', /\.state\s*[!=]==?\s*\w*$/],
  ['FarmEvent', /(?:\.kind\s*[!=]==?|\bfarm\.(?:event_tonight|eventTonight)\()\s*\w*$/],
  ['Direction', /\btractor\.move\(\s*\w*$/],
  ['Attachment', /(?:\btractor\.attach\(\s*|\btractor\.tool\s*[!=]==?\s*)\w*$/],
  ['Crop', /\.(?:crop|seed)\s*[!=]==?\s*\w*$/],
  [
    'Crop',
    /\bfarm\.(?:harvest|ship|ship_limit|shipLimit|haul|haul_limit|haulLimit|local_stock|localStock|margin|shortage|sow_by|sowBy|sowing_need|sowingNeed|can_plant|canPlant|affordable_rows|affordableRows|in_season|inSeason|expires|water_use|waterUse)\(\s*\w*$/,
  ],
  ['Crop', /\btractor\.shuttle\(\s*\w*$/],
  ['Crop', /\btractor\.(?:work|work_pair|workPair|can_work|canWork|plant)\(\s*[^,()]+,\s*\w*$/],
  [
    'Item',
    /\bfarm\.(?:stock|surplus|price|need|unlocked|sell|target|discount|demand|expiring_tonight|expiringTonight)\(\s*\w*$/,
  ],
  ['TractorModel', /\btractor\.model\s*[!=]==?\s*\w*$/],
  [
    'Product',
    /\bfarm\.(?:build|can_build|canBuild|has_plant|hasPlant|process|process_limit|processLimit|processing|in_transit|inTransit|space|inputs)\(\s*\w*$/,
  ],
  ['Buyer', /\bfarm\.(?:supplied|accept|can_accept|canAccept|ready_for|readyFor)\(\s*\w*$/],
  ['Gear', /\bfarm\.buy\(\s*\w*$/],
  ['Rule', /\bfarm\.(?:has_rule|hasRule)\(\s*\w*$/],
] as const

export function valueContext(context: CompletionContext) {
  return contexts.find(([, pattern]) => context.matchBefore(pattern))?.[0]
}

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
        options: ids.map((id) => ({ label: member(id), type: 'constant' })),
        validFor: /^\w*$/,
      }
    }
    if (context.matchBefore(/\.\w*$/)) return null
    const name = valueContext(context)
    if (!name) return rowArgument(context) ? null : namespaces(context)

    // Match either half of Attachment.Seeder. CodeMirror's default filter
    // would drop the qualified name on the first "S".
    const word = context.matchBefore(/\w+$/)
    const typed = word?.text.toLowerCase() ?? ''
    const groups = name === 'Item' ? (['Crop', 'Product'] as const) : [name]
    return {
      from: word?.from ?? context.pos,
      filter: false,
      getMatch: ({ label }) => {
        if (!typed) return []
        const start = label.toLowerCase().startsWith(typed) ? 0 : label.indexOf('.') + 1
        return [start, start + typed.length]
      },
      options: groups.flatMap((group) =>
        pythonValues[group]
          .filter(
            (id) =>
              member(id).toLowerCase().startsWith(typed) || group.toLowerCase().startsWith(typed),
          )
          .map((id) => ({ label: group + '.' + member(id), type: 'constant' })),
      ),
    }
  },
)
