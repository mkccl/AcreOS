import { completeFromList, ifNotIn, type CompletionContext } from '@codemirror/autocomplete'
import { rowArgument } from './completions.ts'
import { member, pythonValues } from './pythonValues.ts'
import type { FleetRole } from './machineExamples.ts'

const contexts = [
  ['Buyer', /\.buyer\s*[!=]==?\s*\w*$/],
  ['RowState', /\.state\s*[!=]==?\s*\w*$/],
  ['FarmEvent', /(?:\.kind\s*[!=]==?|\bfarm\.(?:event_tonight|eventTonight)\()\s*\w*$/],
  ['Direction', /\b(?:tractor|harvester)\.move\(\s*\w*$/],
  [
    'Attachment',
    /(?:\btractor\.(?:attach|detach)\(\s*|\btractor\.tool\s*[!=]==?\s*)\w*$/,
  ],
  ['Crop', /\.(?:crop|seed)\s*[!=]==?\s*\w*$/],
  ['Crop', /\.(?:has_ripe|hasRipe)\(\s*\w*$/],
  [
    'Crop',
    /\bfarm\.(?:has_harvester|hasHarvester|can_buy_harvester|canBuyHarvester|buy_harvester|buyHarvester)\(\s*\w*$/,
  ],
  ['Crop', /\.run\(\s*"[^"]+"\s*,\s*\w*$/],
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
  if (context.matchBefore(/\bmachine\.kind\s*[!=]==?\s*\w*$/)) return undefined
  return contexts.find(([, pattern]) => context.matchBefore(pattern))?.[0]
}

export function gameCompletionsFor(role?: FleetRole) {
  const visible = (name: string) =>
    !role ||
    role === 'global' ||
    role === 'tractor' ||
    (role === 'harvester' && name === 'Direction') ||
    !['Attachment', 'Direction', 'TractorModel'].includes(name)
  const choices = (group: keyof typeof pythonValues) => {
    const values = pythonValues[group]
    return (role === 'tractor' || role === 'global') && group === 'Attachment'
      ? values.filter((id) => id !== 'harvester')
      : values
  }
  const namespaces = completeFromList(
    Object.keys(pythonValues)
      .filter(visible)
      .map((label) => ({ label, type: 'enum', detail: 'enum', boost: 10 })),
  )
  return ifNotIn(
    ['String', 'FormatString', 'Comment', 'TemplateString', 'LineComment', 'BlockComment'],
    (context) => {
      const prefix = context.matchBefore(/\b\w+\.\w*$/)
      if (prefix) {
        const [name] = prefix.text.split('.')
        if (!Object.hasOwn(pythonValues, name) || !visible(name)) return null
        const ids = choices(name as keyof typeof pythonValues)
        return {
          from: prefix.from + name.length + 1,
          options: ids.map((id) => ({ label: member(id), type: 'constant' })),
          validFor: /^\w*$/,
        }
      }
      if (context.matchBefore(/\.\w*$/)) return null
      const name = valueContext(context)
      if (!name) return rowArgument(context, role) ? null : namespaces(context)
      if (!visible(name)) return null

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
          choices(group)
            .filter(
              (id) =>
                member(id).toLowerCase().startsWith(typed) || group.toLowerCase().startsWith(typed),
            )
            .map((id) => ({ label: group + '.' + member(id), type: 'constant' })),
        ),
      }
    },
  )
}
export const gameCompletions = gameCompletionsFor()
