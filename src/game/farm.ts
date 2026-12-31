export type Stage = 'soil' | 'tilled' | 'growing' | 'ripe'
export const tools = ['cultivator', 'seeder', 'harvester'] as const
export type Tool = (typeof tools)[number]
export const names = { cultivator: 'Cultivator', seeder: 'Seeder', harvester: 'Harvester' }
export interface Farm {
  rows: Stage[]
  stubble?: number[]
  day: number
  balance: number
  harvests: number
  turbo: boolean
  tool: Tool
  last: number
  distance: number
}
export type Step = {
  kind: 'work' | 'attach' | 'wait' | 'expand' | 'upgrade' | 'print'
  value: string
  line: number
  state: Farm
  message: string
}
export const initial = (): Farm => ({
  rows: Array<Stage>(6).fill('soil'),
  day: 1,
  balance: 1250,
  harvests: 0,
  turbo: false,
  tool: 'cultivator',
  last: -1,
  distance: 0,
})
export const stages: Stage[] = ['soil', 'tilled', 'growing', 'ripe']
export const jobs: Record<Stage, { title: string; description: string; action: string }> = {
  soil: {
    title: 'Cultivate the field',
    description: 'Use the cultivator to prepare every row.',
    action: 'Cultivating',
  },
  tilled: {
    title: 'Plant wheat',
    description: 'Use the seeder. Seeds cost $25 per row.',
    action: 'Seeding',
  },
  growing: {
    title: 'Grow the wheat',
    description: 'Advance one day for the wheat to ripen.',
    action: 'Growing',
  },
  ripe: {
    title: 'Harvest the wheat',
    description: 'Harvest and sell each row for $125.',
    action: 'Harvesting',
  },
}
export const scriptFor = (stage: Stage) =>
  stage === 'growing'
    ? '# Let the wheat ripen\nfarm.wait(1)\n\nprint("Harvest time!")'
    : [
        '# ' + jobs[stage].title,
        'tractor.attach("' + { soil: 'cultivator', tilled: 'seeder', ripe: 'harvester' }[stage] + '")',
        '',
        'for row in field.rows:',
        '    if row.state == "' + stage + '":',
        '        tractor.work(row)',
        '',
        'print("' +
          { soil: 'Field prepared!', tilled: 'Wheat planted!', ripe: 'Harvest complete!' }[stage] +
          '")',
      ].join('\n')
export const starter = scriptFor('soil')
export const samples = {
  Cultivate: starter,
  'Plant wheat': scriptFor('tilled'),
  Grow: scriptFor('growing'),
  Harvest: scriptFor('ripe'),
  'Full season': [starter, scriptFor('tilled'), scriptFor('growing'), scriptFor('ripe')].join('\n\n'),
  'Debug skipped rows': starter
    .replace('field.rows:', 'field.rows[::2]:')
    .replace('Field prepared!', 'Route complete.'),
  'Automate three seasons': [
    '# Reuse a function to farm three seasons',
    'def work(tool, state):',
    '    tractor.attach(tool)',
    '    for row in field.rows:',
    '        if row.state == state:',
    '            tractor.work(row)',
    '',
    'for season in range(3):',
    '    work("cultivator", "soil")',
    '    work("seeder", "tilled")',
    '    farm.wait(1)',
    '    work("harvester", "ripe")',
    '    print("Balance", farm.balance)',
  ].join('\n'),
  'Expand field': '# Two extra rows for $600\nfarm.expand()',
  'Engine upgrade': '# Permanent 50% speed boost for $900\nfarm.upgrade()',
}
export function mission(f: Farm) {
  const stage =
    f.tool === 'harvester' && f.rows.includes('ripe') ? 'ripe' : stages.find((x) => f.rows.includes(x))!
  const count = f.rows.filter((r) => r !== stage).length
  return { ...jobs[stage], stage, count, total: f.rows.length }
}
// Work is planned against a private copy. Only completed animation steps are committed.
export function plan(state: Farm, kind: Step['kind'], value: string, line: number): Step {
  const f = { ...state, rows: [...state.rows] }
  let message = ''
  const index = Number(value)
  switch (kind) {
    case 'attach':
      if (!tools.includes(value as Tool)) throw Error('Choose "cultivator", "seeder" or "harvester".')
      f.tool = value as Tool
      message = names[f.tool] + ' attached'
      break
    case 'work': {
      if (!Number.isInteger(index) || index < 0 || index >= f.rows.length)
        throw Error('Choose a row in field.rows.')
      const stage = f.rows[index]
      const need: Record<Tool, Stage> = { cultivator: 'soil', seeder: 'tilled', harvester: 'ripe' }
      if (stage !== need[f.tool])
        throw Error('Row ' + (index + 1) + ' is ' + stage + '. ' + jobs[stage].description)
      if (stage === 'soil') {
        f.rows[index] = 'tilled'
        if (f.stubble) f.stubble = f.stubble.filter((row) => row !== index)
      }
      if (stage === 'tilled') {
        if (f.balance < 25) throw Error('Not enough cash for seed. Harvest a ripe row first.')
        f.balance -= 25
        f.rows[index] = 'growing'
      }
      if (stage === 'ripe') {
        f.rows[index] = 'soil'
        f.balance += 125
        f.stubble = [...(f.stubble ?? []), index]
        f.harvests++
      }
      message =
        'Row ' +
        (index + 1) +
        { soil: ' cultivated', tilled: ' seeded  −$25', ripe: ' harvested  +$125', growing: '' }[stage]
      f.distance += 40
      f.last = index
      break
    }
    case 'wait':
      if (!Number.isInteger(index) || index < 1 || index > 30) throw Error('Wait between 1 and 30 days.')
      f.day += index
      f.rows = f.rows.map((r) => (r === 'growing' ? 'ripe' : r))
      message = 'Day ' + f.day + ' · Growth updated'
      break
    case 'upgrade':
    case 'expand': {
      const expand = kind === 'expand'
      if (expand && f.rows.length >= 12) throw Error('Maximum field size reached.')
      if (!expand && f.turbo) throw Error('Engine already upgraded.')
      const price = expand ? 600 : 900
      const reserve = (f.rows.length + (expand ? 2 : 0)) * 25
      if (f.balance < price + reserve)
        throw Error('You need $' + price + ' plus $' + reserve + ' reserved for a full planting.')
      f.balance -= price
      if (expand) f.rows.push('soil', 'soil')
      else f.turbo = true
      message = expand ? 'Added two rows  −$600' : 'Engine upgraded  −$900'
      break
    }
    case 'print':
      message = value.slice(0, 300)
      break
    default:
      throw Error('Unknown command.')
  }
  return { kind, value, line, state: f, message }
}
export function advise(f: Farm, code: string, error: string) {
  const { stage, description } = mission(f)
  const missing = f.rows.flatMap((r, i) => (r === stage ? [i + 1] : []))
  const partial = missing.length < f.rows.length
  const tip = error
    ? error + ' '
    : code.includes('::2')
      ? 'The slice [::2] visits every other row. Remove it to cover the full field. '
      : ''
  return {
    note:
      tip +
      (partial ? 'Rows ' + missing.join(', ') + ' are still ' + stage + '. ' : '') +
      description +
      ' ' +
      (stage === 'growing'
        ? 'Use farm.wait(1).'
        : 'Check row.state so the tractor skips rows already done.'),
    code: scriptFor(stage),
  }
}
