import {
  canSow,
  currentRow,
  facesRight,
  garaged,
  hasWide,
  names,
  nextTool,
  plan,
  position,
  returnHome,
  rowRoute,
  SECTIONS,
  sectionResult,
  STEP_LENGTH,
  type Farm,
  type Field,
  type Row,
  type Stage,
  type Step,
  type Tool,
} from './farm.ts'
import { calendar, cropInfo } from './crops.ts'
import { eventTonight } from './events.ts'
import {
  careTools,
  frostSafe,
  pickBy,
  rainCovers,
  rainMoisture,
  rowNeedsWater,
  rowYield,
  type Care,
} from './growing.ts'

export type MapSection = { state: Stage; worked: boolean; gap: boolean }
export type Command = { kind: Step['kind']; value: string }

// A practice retry can replace an expanded field while the map is open.
export function mapSelection(field: Field, picked?: number) {
  if (picked !== undefined && field.rows[picked]) return { index: picked, following: false }
  return { index: currentRow(field), following: true }
}

const jobs: Record<Tool, { verb: string; done: string }> = {
  cultivator: { verb: 'Cultivate', done: 'cultivated' },
  seeder: { verb: 'Plant', done: 'planted' },
  sprayer: { verb: 'Water', done: 'watered' },
  harvester: { verb: 'Harvest', done: 'harvested' },
}
const carePast: Record<Care, string> = { weed: 'weeded', clear: 'cleared', fertilize: 'fertilized' }
function rowJob(field: Field, row: Row) {
  const tool = nextTool(field, row)
  const care = row.progress?.care
  return care
    ? { tool: careTools[care], verb: sentence(care), done: carePast[care] }
    : { tool, ...jobs[tool] }
}
const all = Array.from({ length: SECTIONS }, (_, i) => i)
const sentence = (text: string) => text[0].toUpperCase() + text.slice(1)
const list = (parts: string[]) =>
  parts.length < 2 ? parts.join('') : parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1)

// Group neighbours so a gap reads as one stretch of the row.
function spans(sections: number[]) {
  const groups: [number, number][] = []
  for (const n of [...sections].sort((a, b) => a - b)) {
    const last = groups.at(-1)
    if (last?.[1] === n - 1) last[1] = n
    else groups.push([n, n])
  }
  return groups
}
export function sectionNames(sections: number[], metres = false) {
  const text = spans(sections).map(
    ([from, to]) =>
      (from === to ? String(from + 1) : from + 1 + '–' + (to + 1)) +
      (metres ? ' (' + from * STEP_LENGTH + '–' + (to + 1) * STEP_LENGTH + ' m)' : ''),
  )
  return (sections.length === 1 ? 'section ' : 'sections ') + list(text)
}

// A partly worked row stores one stage for its untouched sections. Resolve both halves.
export function mapSections(row: Row, day: number, irrigation: boolean): MapSection[] {
  const { progress } = row
  const result =
    progress &&
    sectionResult(row, progress.seed ?? 'wheat', day, irrigation, undefined, progress.care)
  return all.map((i) => {
    const worked = !!progress?.sections.includes(i)
    return { state: worked ? result!.state : row.state, worked, gap: !!progress && !worked }
  })
}

export function tractorPlace(field: Field) {
  if (field.last === -1) return { place: 'garage' as const, text: 'Parked in the garage' }
  if (field.last === 'entrance')
    return { place: 'entrance' as const, text: 'At the field entrance, next to row 1' }
  const row = currentRow(field)
  const at = position(field)
  const where =
    at === 0
      ? 'left end'
      : at === SECTIONS
        ? 'right end'
        : 'between sections ' + at + ' and ' + (at + 1)
  return {
    place: 'row' as const,
    row,
    position: at,
    pair: field.lastPair,
    right: facesRight(field),
    text:
      (field.lastPair ? 'Rows ' + (row + 1) + '–' + (row + 2) : 'Row ' + (row + 1)) +
      ' · ' +
      at * STEP_LENGTH +
      ' m, ' +
      where +
      ' · facing ' +
      (facesRight(field) ? 'right' : 'left'),
  }
}

export function rowStatus(field: Field, row: Row, farm?: Farm) {
  const job = rowJob(field, row)
  const done = row.progress && row.progress.sections.length + '/' + SECTIONS
  const dry = !field.irrigation && rowNeedsWater(row, farm)
  let text: string
  if (row.progress?.care) text = done + ' ' + job.done
  else if (dry && farm && rainCovers(row, farm)) text = 'Rain tonight'
  else if (dry) text = 'Water now' + (done ? ' · ' + done : '')
  else if (done) text = done + ' ' + job.done
  else if (farm && !frostSafe(row, field) && eventTonight(farm, 'frost')) text = 'Frost tonight'
  else if (farm && row.state === 'ripe' && eventTonight(farm, 'gale')) text = 'Gale tonight'
  else if (row.state === 'growing') text = 'Ripe day ' + row.readyDay
  else if (row.state === 'ripe') text = 'Ready'
  else text = job.verb
  // The exact reading stays hidden until the field has a sensor.
  const moisture = field.sensor && row.crop ? row.moisture + '%' : ''
  return { text, dry, moisture }
}

function route(field: Field, index: number, left: number[]) {
  const row = field.rows[index]
  const { tool } = rowJob(field, row)
  const steps: string[] = []
  const commands: Command[] = []
  const swap = field.tool !== tool
  let start = field
  if (swap) {
    if (field.last !== -1) commands.push({ kind: 'park', value: '' })
    commands.push({ kind: 'attach', value: tool })
    steps.push(
      (field.last === -1 ? 'Attach the ' : 'Park in the garage and attach the ') +
        names[tool].toLowerCase() +
        '.',
    )
  }
  if (swap || field.last === -1) {
    commands.push({ kind: 'drive', value: '' })
    steps.push('Drive to the field.')
    start = { ...field, last: 'entrance', position: 0, pendingSection: undefined }
  }
  if (currentRow(start) !== index) {
    commands.push({ kind: 'move', value: String(index) })
    steps.push('Move to row ' + (index + 1) + '.')
    start = { ...start, last: index, position: position(start), pendingSection: undefined }
  }
  const pending = start.pendingSection
  let rest = left
  if (pending !== undefined && left.includes(pending)) {
    commands.push({ kind: 'work', value: String(index) })
    steps.push('Work section ' + (pending + 1) + ' now, before you move again.')
    rest = left.filter((n) => n !== pending)
  }
  if (rest.length) {
    const rows = [...field.rows]
    rows[index] = { ...row, progress: { sections: all.filter((n) => !rest.includes(n)) } }
    const legs: { way: string; count: number }[] = []
    let at = position(start)
    const open = new Set(rest)
    for (const way of rowRoute({ ...start, rows })) {
      const leg = legs.at(-1)
      if (leg?.way === way) leg.count++
      else legs.push({ way, count: 1 })
      commands.push({ kind: 'move', value: way })
      const next = at + (way === 'right' ? 1 : -1)
      if (open.delete(Math.min(at, next))) commands.push({ kind: 'work', value: String(index) })
      at = next
    }
    steps.push(
      'Move ' +
        legs.map((leg) => leg.way + ' ×' + leg.count).join(', then ') +
        '. Work ' +
        sectionNames(rest) +
        ' as you reach ' +
        (rest.length === 1 ? 'it.' : 'them.'),
    )
  }
  return { steps, commands }
}

// Read-only directions for one row. The player still issues every move in a script.
// On a farm the next run starts in the garage. Practice and challenge runs start as shown.
export function rowReport(farm: Farm, field: Field, index: number, fromGarage = true) {
  const row = field.rows[index]
  const job = rowJob(field, row)
  const { tool } = job
  const care = row.progress?.care
  const done = row.progress?.sections ?? []
  const left = all.filter((n) => !done.includes(n))
  const status = rowStatus(field, row, farm)
  const crop = row.crop ? cropInfo[row.crop].name : ''
  const seed = row.progress?.seed
  const facts: string[] = [
    sentence(row.soil) +
      ' · fertility ' +
      row.fertility +
      '/100' +
      (row.previous ? ' · last harvest ' + cropInfo[row.previous].name.toLowerCase() : '') +
      (row.weeds ? ' · weeds' : '') +
      '.',
  ]
  if (care) facts.push('Resume with tractor.' + care + '(row) after each move.')
  if (pickBy(row)) facts.push('Pick by day ' + pickBy(row) + ' to avoid spoilage.')
  const days = row.readyDay - farm.day

  const rain = calendar(farm.day, farm.seed).rain
  const coveredByRain = rainCovers(row, farm)
  if (row.state === 'growing') {
    const count = rowYield(row, field)
    facts.push('Expected harvest · ' + count + (count === 1 ? ' crate.' : ' crates.'))
    facts.push(
      status.dry && coveredByRain
        ? 'Rain tonight will water this row.'
        : status.dry && care
          ? 'Water this row after finishing care. Each dry night adds a day.'
          : status.dry
            ? 'Dry. ' +
              (rain
                ? 'Tonight’s rain (+' + rainMoisture(farm) + '%) won’t be enough. '
                : '') +
              (row.progress ? 'Finish watering' : 'Water the whole row') +
              ' today to ripen on day ' +
              row.readyDay +
              '. Each dry night adds a day.'
            : 'Ripens on day ' +
              row.readyDay +
              (days === 1 ? ', tomorrow.' : ', in ' + days + ' days.') +
              (field.irrigation ? ' Irrigation keeps it watered.' : ''),
    )
  }
  if (row.state === 'ripe' && care !== 'clear') {
    const count = rowYield(row, field)
    facts.push(
      'Ready to harvest. ' +
        count +
        (count === 1 ? ' crate is' : ' crates are') +
        ' stored once all ' +
        SECTIONS +
        ' sections are done.',
    )
  }
  if (row.progress)
    facts.push(
      sentence(sectionNames(done)) + ' ' + job.done + '. Finish ' + sectionNames(left, true) + '.',
    )
  if (seed)
    facts.push(
      'Seed locked to ' +
        cropInfo[seed].name.toLowerCase() +
        ' and paid for. Finish with the same seed.',
    )
  else if (canSow(field, row) && !care)
    facts.push(
      'Choose any unlocked seed in season. The first section locks it and pays for the whole row.',
    )
  if (field.drill && row.state === 'soil' && !seed && !care)
    facts.push(
      tool === 'seeder'
        ? 'The Direct drill prepares and sows each section in one pass. No cultivating needed.'
        : 'Finish cultivating first. The Direct drill only starts on untouched soil.',
    )
  if (row.crop)
    facts.push(
      field.sensor
        ? 'Moisture ' + row.moisture + '%.'
        : 'Install a moisture sensor to see the exact reading.',
    )
  if (row.state === 'growing' && row.progress && !care)
    facts.push('Watering only counts when all ' + SECTIONS + ' sections are done.')
  if (row.progress && !care && hasWide(field)) {
    const match = [index - 1, index + 1].some((i) => {
      const other = field.rows[i]
      return (
        other &&
        nextTool(field, other) === tool &&
        !other.progress?.care &&
        other.progress?.seed === seed &&
        other.progress?.sections.length === done.length &&
        done.every((n) => other.progress!.sections.includes(n))
      )
    })
    if (!match) facts.push('Finish it with single-row work. No neighbour has the same gaps.')
  }

  const needed = row.state !== 'growing' || (status.dry && !coveredByRain) || !!row.progress
  const { steps, commands } = needed
    ? route(fromGarage ? garaged(field) : field, index, left)
    : { steps: [] as string[], commands: [] as Command[] }

  const returning = fromGarage && field.last !== -1 && commands.length > 0
  if (returning) steps.unshift('Start a new run to bring the tractor back to the garage.')

  // Dry-run the directions through the game rules for an honest time and any blocker.
  let minutes = 0
  let blocker = ''
  try {
    let preview = returning ? returnHome(farm, field.id).state : farm
    for (const { kind, value } of commands)
      preview = plan(preview, kind, value, 0, field.id, seed ?? 'wheat', false, care).state
    minutes = preview.fields[field.id].minutes - field.minutes
  } catch (e) {
    blocker = (e as Error).message
  }

  const title = 'Row ' + (index + 1) + ' · ' + (crop || sentence(row.state))
  return {
    title,
    status,
    facts,
    steps,
    commands,
    minutes,
    blocker,
    goal: needed ? (row.progress ? 'Finish this row' : job.verb + ' this row') : '',
  }
}

export function rowLabel(field: Field, index: number, farm?: Farm) {
  const row = field.rows[index]
  const { text, moisture } = rowStatus(field, row, farm)
  const spot = tractorPlace(field)
  const here = spot.place === 'row' && (spot.row === index || (spot.pair && spot.row + 1 === index))
  return [
    'Row ' + (index + 1),
    row.crop && cropInfo[row.crop].name,
    row.progress?.seed && 'seed locked to ' + cropInfo[row.progress.seed].name.toLowerCase(),
    row.state,
    text,
    row.progress && sectionNames(row.progress.sections) + ' done',
    row.state === 'growing' && (row.progress || rowNeedsWater(row, farm)) && 'ripe day ' + row.readyDay,
    moisture && 'moisture ' + moisture,
    here && 'tractor here',
  ]
    .filter(Boolean)
    .join(', ')
}
