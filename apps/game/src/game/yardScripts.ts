import type { Farm } from './farm.ts'
import type { Language } from './language.ts'
import { toolSpots, yardTools, type Implement, type ToolSpots } from './yard.ts'

export const usesYard = (farm: Farm) => !!farm.parking

const name = (tool: Implement) => 'Attachment.' + tool[0].toUpperCase() + tool.slice(1)
const kind = (constant: string) => constant.slice('Attachment.'.length).toLowerCase() as Implement

const tool = '(Attachment\\.(?:Cultivator|Seeder|Sprayer)|tool)'
const python = new RegExp(
  `^( *)(?:changing = tractor\\.tool != ${tool}\\n *if changing|if tractor\\.tool != ${tool}):\\n *tractor\\.park\\(\\)\\n *tractor\\.attach\\((?:\\2|\\3)\\)\\n *(?:if tractor\\.in_garage:\\n *)?tractor\\.drive_to_field\\(\\)$`,
  'gm',
)
const typescript = new RegExp(
  `^( *)(?:const changing = tractor\\.tool !== ${tool};\\n *if \\(changing\\)|if \\(tractor\\.tool !== ${tool}\\)) \\{\\n *tractor\\.park\\(\\);\\n *tractor\\.attach\\((?:\\2|\\3)\\);\\n *\\}\\n *(?:if \\(tractor\\.inGarage\\) )?tractor\\.driveToField\\(\\);$`,
  'gm',
)
const harvestBlock = {
  python:
    /# Harvest the crop\nif tractor\.tool != Attachment\.Harvester:[\s\S]*?tractor\.work\(row\)/,
  typescript:
    /if \(tractor\.tool !== Attachment\.Harvester\) \{[\s\S]*?tractor\.work\(row\);\n {4}\}\n {2}\}\n\}/,
}

// Rewrite a bundled script for a farm with a parking yard. Every tool has a
// fixed spot number written into the code, and goes back to that same spot.
export function yardScript(
  code: string,
  language: Language,
  spots: ToolSpots,
  held: string = 'none',
) {
  const py = language === 'python'
  const note = py ? '# ' : '// '
  const end = py ? '' : ';'
  const unit = py ? '    ' : '  '
  const nest = (lines: string[], by = unit) => lines.map((line) => by + line)
  const when = (test: string, lines: string[]) =>
    py ? [`if ${test}:`, ...nest(lines)] : [`if (${test}) {`, ...nest(lines), '}']
  const call = (text: string) => text + end
  const pattern = py ? python : typescript
  const drive = call(py ? 'tractor.drive_to_field()' : 'tractor.driveToField()')
  const harvest = call('farm.harvest(Crop.Wheat)')

  let next = code.replace(harvestBlock[language], note + 'Send the combine\n' + harvest)
  const used = new Set([...next.matchAll(pattern)].map((m) => m[2] ?? m[3]))
  if (!used.size) return next
  const [only] = used
  const single =
    used.size === 1 && only !== 'tool' && (held === 'none' || held === kind(only))
      ? spots[kind(only)]
      : undefined
  const ending = py
    ? '\nif tractor.in_field and machine.minutes_left >= tractor.travel_minutes:\n    tractor.park()'
    : '\nif (tractor.inField && machine.minutesLeft >= tractor.travelMinutes) tractor.park();'
  const job = next.endsWith(ending)
  if (job) next = next.slice(0, -ending.length)

  const stow = single
    ? [call(`tractor.park(${single})`), call('tractor.detach()')]
    : [call('stow()')]
  next = next.replace(pattern, (_, indent: string, a?: string, b?: string) => {
    const wanted = (a ?? b)!
    const target = single ?? `spots[${wanted}]`
    return nest(
      [
        ...when(`tractor.tool ${py ? '!=' : '!=='} ${wanted}`, [
          ...(single ? [] : [call('stow()')]),
          note +
            (single
              ? `The ${kind(wanted)} is kept in spot ${single}`
              : 'Go to the spot for this tool'),
          call(`tractor.move(parking.get(${target}))`),
          call('tractor.attach()'),
        ]),
        drive,
      ],
      indent,
    ).join('\n')
  })

  if (!single) {
    next = next
      .replace(/ *if tool == Attachment\.Harvester and .*\n *continue\n/, '')
      .replace(/ *if \(tool === Attachment\.Harvester && .*continue;\n/, '')
      .replace(/tend\(Attachment\.Harvester, RowState\.Ripe\);?/g, py ? 'reap()' : 'reap();')
      .replace(/work\(Attachment\.Harvester, RowState\.Ripe\);?/, harvest)
    const table = yardTools.map((t) =>
      py ? `${name(t)}: ${spots[t]}` : `[${name(t)}]: ${spots[t]}`,
    )
    const body = [
      ...(py ? ['held = tractor.tool'] : ['const held = tractor.tool;']),
      ...when('held', [call('tractor.park(spots[held])'), call('tractor.detach()')]),
    ]
    const fn = (title: string, lines: string[]) =>
      py ? [`def ${title}():`, ...nest(lines)] : [`function ${title}() {`, ...nest(lines), '}']
    const header = [
      note + 'The parking spot where each tool is kept',
      py ? `spots = {${table.join(', ')}}` : `const spots = {${table.join(', ')}};`,
      ...fn('stow', body),
      ...(next.includes('reap()')
        ? fn(
            'reap',
            py
              ? [
                  'sent = []',
                  'for row in field.rows:',
                  '    if row.state == RowState.Ripe and not row.care and row.crates <= farm.local_left and row.crop not in sent:',
                  '        sent.append(row.crop)',
                  '        farm.harvest(row.crop)',
                ]
              : [
                  'const sent = new Set();',
                  'for (const row of field.rows) {',
                  '  if (row.isReady && !row.care && row.crates <= farm.localLeft && !sent.has(row.crop)) {',
                  '    sent.add(row.crop);',
                  '    farm.harvest(row.crop);',
                  '  }',
                  '}',
                ],
          )
        : []),
    ]
    const title = next.startsWith(note) ? next.indexOf('\n') + 1 : 0
    next = next.slice(0, title) + header.join('\n') + '\n\n' + next.slice(title)
  }

  const left = job ? 'machine' : 'farm'
  const holding = !single ? 'tractor.tool' : `tractor.tool ${py ? '==' : '==='} ${only}`
  const time = py
    ? `${holding} and (tractor.is_parked or ${left}.minutes_left >= tractor.travel_minutes)`
    : `${holding} && (tractor.isParked || ${left}.minutesLeft >= tractor.travelMinutes)`
  // Routines keep their last tool overnight, which saves a hitch each morning.
  if (used.has('tool')) return next
  const back = when(time, stow)
  return (
    next.replace('get back to the garage.', 'get back to the parking yard.') +
    '\n\n' +
    note +
    'Put the tool back in its spot\n' +
    back.join('\n')
  )
}

export const forFarm = (farm: Farm, code: string, language: Language, fieldId = 0) =>
  usesYard(farm)
    ? yardScript(code, language, toolSpots(farm, fieldId), farm.fields[fieldId].tool)
    : code

// The starter always uses the cultivator's spot, whatever the tractor holds now.
export function yardStarter(code: string, language: Language, spot: number) {
  return yardScript(code, language, { cultivator: spot, seeder: spot, sprayer: spot })
}

export function isYardStarter(code: string, base: string, language: Language) {
  const spot = /parking\.get\((\d+)\)/.exec(code)?.[1]
  return !!spot && code === yardStarter(base, language, Number(spot))
}
