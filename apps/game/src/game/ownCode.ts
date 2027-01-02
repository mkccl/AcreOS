import { dayLesson, type Guidance } from './dayLesson.ts'
import {
  canSow,
  nextTool,
  returnHome,
  type Farm,
  type Field,
  type Program,
  type Row,
  type Tool,
} from './farm.ts'
import { careTools, fertilizerCost, rainCovers, rowNeedsWater, type Care } from './growing.ts'
import { languages, type Language } from './language.ts'
import type { Lesson } from './lesson.ts'
import { machineView, tractorId, type Machine } from './machines.ts'
import { activeOffer, cropInfo, crops, type Crop } from './market.ts'
import { member } from './pythonValues.ts'
import { samplesFor, type Mission } from './scripts.ts'
import { isImplement, spotsOf, toolSpots } from './yard.ts'

/**
 * Ready-made scripts guide the first two buyers. After that, and from the
 * start of every later season, field work is the player's own to write.
 */
export const writesOwnCode = (farm: Farm) => !dayLesson(farm)

const settingKey = 'acreos:readyMadeScripts'

export function readReadyMade() {
  try {
    return localStorage.getItem(settingKey) === 'true'
  } catch {
    return false
  }
}

export function saveReadyMade(on: boolean) {
  try {
    localStorage.setItem(settingKey, String(on))
  } catch {
    // The choice still holds until the page closes.
  }
}

export type FieldWork =
  | 'cultivate'
  | 'finishCultivating'
  | 'plant'
  | 'resumePlanting'
  | 'plantForCash'
  | 'water'
  | 'harvest'
  | Care

export type OwnCodeTask = {
  work: FieldWork
  title: string
  goal: string
  // Backticks mark the one or two commands that help.
  hint: string
  // The open script cannot run these commands, so they belong in the global draft.
  elsewhere: boolean
}

// The saved file in the editor, when it is a machine job or a plan.
export type OpenScript = { role: NonNullable<Program['role']>; machine?: Machine }

// Every suggestion that is neither navigation, a lesson nor plain waiting is field work.
export function isFieldWork(goal: Guidance, language: Language) {
  return (
    !goal.action &&
    goal.target === undefined &&
    !goal.lesson &&
    goal.code !== samplesFor(language).Grow
  )
}

const cropNamed = (name: string) => crops.find((crop) => member(crop) === name)
const cropsIn = (code: string) =>
  [...code.matchAll(/Crop\.(\w+)/g)].flatMap(([, name]) => cropNamed(name) ?? [])
const constant = (crop: Crop) => 'Crop.' + member(crop)
const lower = (crop: Crop) => cropInfo[crop].name.toLowerCase()
const code = (text: string) => '`' + text + '`'

function list(items: string[]) {
  return items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items.at(-1)
}
const rowCount = (n: number, kind = '') => `${n} ${kind}${n === 1 ? 'row' : 'rows'}`
function rowNames(field: Field, test: (row: Row) => boolean) {
  const rows = field.rows.flatMap((row, i) => (test(row) ? [String(i + 1)] : []))
  if (rows.length === field.rows.length) return `all ${rows.length} rows`
  return (rows.length === 1 ? 'row ' : 'rows ') + list(rows)
}

// What the suggested planting script sows, read back from its code.
function plannedCrops(goal: Mission, field: Field) {
  const mixed = /crops = \[([^\]]*)\]/.exec(goal.code)
  if (mixed) return cropsIn(mixed[1])
  const [crop] = cropsIn(goal.code)
  const rows = field.rows.filter((row) => canSow(field, row))
  return crop ? rows.map((row) => row.progress?.seed ?? crop) : []
}

function workOf(goal: Mission, field: Field): FieldWork {
  const care = /tractor\.(fertilize|weed|clear)\(row\)/.exec(goal.code)
  if (care) return care[1] as Care
  if (goal.stage === 'ripe') return 'harvest'
  if (goal.stage === 'growing') return 'water'
  if (goal.stage === 'soil') return field.drill ? 'finishCultivating' : 'cultivate'
  if (field.rows.some((row) => row.progress?.seed)) return 'resumePlanting'
  return goal.title === 'Plant wheat for cash' ? 'plantForCash' : 'plant'
}

const tools: Record<FieldWork, Tool> = {
  cultivate: 'cultivator',
  finishCultivating: 'cultivator',
  plant: 'seeder',
  resumePlanting: 'seeder',
  plantForCash: 'seeder',
  water: 'sprayer',
  harvest: 'harvester',
  ...careTools,
}

// How to get the tool onto the tractor. Empty when it is already attached.
function fetchTool(farm: Farm, fieldId: number, tool: Tool) {
  const held = farm.fields[fieldId].tool
  if (held === tool) return ''
  if (!farm.parking || !isImplement(tool))
    return `Attach the ${tool} with ${code(`tractor.attach(Attachment.${member(tool)})`)}.`
  const home = farm.fields[fieldId].last === -1 ? farm : returnHome(farm, fieldId).state
  const spot = toolSpots(home, fieldId)[tool]
  const info = spotsOf(home, fieldId)[spot - 1]
  const drop = held === 'none' ? '' : `Detach the ${held} first. `
  if (
    info?.tool?.tool !== tool ||
    (info.machine && info.machine !== tractorId(home.fields[fieldId]))
  )
    return `${drop}Free up a ${tool} in the parking yard and pick it up with ${code('tractor.attach()')}.`
  return `${drop}Go to the ${tool} with ${code(`tractor.move(parking.get(${spot}))`)} and attach it.`
}

export function ownCodeTask(
  farm: Farm,
  fieldId: number,
  language: Language,
  goal: Guidance,
  open?: OpenScript,
): OwnCodeTask | undefined {
  if (!isFieldWork(goal, language)) return
  const ts = language === 'typescript'
  const pick = (python: string, typescript: string) => (ts ? typescript : python)
  const work = workOf(goal, farm.fields[fieldId])
  const dispatch = work === 'harvest' && goal.code.startsWith('farm.harvest(')
  const tractor =
    open?.role === 'machine' && open.machine?.kind === 'tractor' && open.machine.fieldId === fieldId
      ? open.machine
      : undefined
  const elsewhere = !!open && (!tractor || work === 'harvest')
  const view = tractor && !elsewhere ? machineView(farm, tractor.id, fieldId) : farm
  const field = view.fields[fieldId]
  const rows = field.rows
  const task = (text: string, hint: string): OwnCodeTask => ({
    work,
    title: goal.title,
    goal: text,
    hint: elsewhere ? `Switch to ${languages[language].file}. ${hint}` : hint,
    elsewhere,
  })

  if (dispatch) {
    const ripe = cropsIn(goal.code)
    const text = `Collect the ripe ${list(ripe.map(lower))} on ${field.name}.`
    if (ripe.length === 1)
      return task(
        text,
        `Send the matching harvester with ${code(`farm.harvest(${constant(ripe[0])})`)}.`,
      )
    return task(
      text,
      `Check each crop with ${code(`${pick('field.has_ripe', 'field.hasRipe')}(${constant(ripe[0])})`)} and send its harvester with ${code(`farm.harvest(${constant(ripe[0])})`)}.`,
    )
  }

  const fetch = fetchTool(view, fieldId, tools[work])
  // With the tool attached there is room for a second pointer.
  const hint = (pointer: string, act: string) =>
    fetch
      ? `${fetch} Drive out and ${act}`
      : `${pointer} ${act[0].toUpperCase() + act.slice(1)}`
  const out = `Head out with ${code(pick('tractor.drive_to_field()', 'tractor.driveToField()'))}.`
  const along = (call: string, where = 'a row') =>
    `call ${code(call)} on each section you cross in ${where}.`

  switch (work) {
    case 'cultivate': {
      const bare = rows.filter(
        (row) => !row.progress?.care && nextTool(field, row) === 'cultivator',
      )
      return task(
        `Prepare ${rowCount(bare.length, 'bare ')} on ${field.name} for sowing.`,
        hint(out, along('tractor.cultivate(row)', 'a bare row')),
      )
    }
    case 'finishCultivating':
      return task(
        `Finish cultivating ${rowNames(field, (row) => !row.progress?.care && nextTool(field, row) === 'cultivator')} before sowing with the Direct drill.`,
        hint(
          `Look for bare rows with ${code('row.completed')} above 0.`,
          along('tractor.cultivate(row)', 'a started row'),
        ),
      )
    case 'plant': {
      const counts = new Map<Crop, number>()
      for (const crop of plannedCrops(goal, field)) counts.set(crop, (counts.get(crop) ?? 0) + 1)
      const [first = 'wheat'] = counts.keys()
      const order = activeOffer(farm)
      const amounts = list(
        [...counts].map(([crop, n], i) => `${i ? n : rowCount(n)} of ${lower(crop)}`),
      )
      const drill = field.drill && rows.some((row) => row.state === 'soil' && canSow(field, row))
      return task(
        `Sow ${amounts || 'a crop'}${order ? ' for ' + order.name : ''}.` +
          (drill ? ' The Direct drill sows bare soil directly.' : ''),
        hint(
          counts.size > 1
            ? `Check what is missing with ${code(`farm.shortage(${constant(first)})`)}.`
            : `Check each row with ${code(`${pick('tractor.can_work', 'tractor.canWork')}(row, ${constant(first)})`)}.`,
          along(`tractor.plant(row, ${constant(first)})`),
        ),
      )
    }
    case 'resumePlanting': {
      const paid = rows.flatMap((row) => row.progress?.seed ?? [])
      const more = plannedCrops(goal, field).length > paid.length
      return task(
        `Finish sowing ${rowNames(field, (row) => !!row.progress?.seed)} with the seed you paid for` +
          (more ? ', then plant the rest of the order.' : '.'),
        hint(
          `Read the paid seed from ${code('row.seed')}.`,
          along(`tractor.plant(row, ${constant(paid[0])})`, 'a started row'),
        ),
      )
    }
    case 'plantForCash':
      return task(
        'You can’t afford the seed this order needs. Grow wheat and sell it to pay for that seed.',
        hint(out, along('tractor.plant(row, Crop.Wheat)')),
      )
    case 'water': {
      const dry = (row: Row) =>
        !row.progress?.care && rowNeedsWater(row, farm) && !rainCovers(row, farm)
      return task(
        `Water ${rowNames(field, dry)} before nightfall so the crops keep growing.`,
        hint(
          `Find dry rows with ${code(pick('row.needs_water', 'row.needsWater'))}.`,
          along('tractor.water(row)', 'a dry row'),
        ),
      )
    }
    case 'harvest':
      return task(
        `Collect the ripe crops on ${field.name}.`,
        hint(out, along('tractor.harvest(row)', 'a ripe row')),
      )
    default: {
      const doing = { fertilize: 'fertilizing', weed: 'weeding', clear: 'clearing' }[work]
      return task(
        `Finish ${doing} ${rowNames(field, (row) => row.progress?.care === work)}.` +
          (work === 'fertilize' ? ` Each row costs $${fertilizerCost}.` : ''),
        hint(
          `Find started rows with ${code(`row.care ${pick('==', '===')} "${work}"`)}.`,
          along(`tractor.${work}(row)`, 'a started row'),
        ),
      )
    }
  }
}

// The first draft in another language points the way without solving the task.
export function ownCodeDraft(task: OwnCodeTask, language: Language) {
  const note = language === 'typescript' ? '// ' : '# '
  return [task.title, task.goal, task.hint.replaceAll('`', '')]
    .map((line) => note + line)
    .join('\n')
    .concat('\n')
}

// A local hint that would hand over the finished script gives the task instead.
export function ownCodeLesson(lesson: Lesson, goal: Mission, task?: OwnCodeTask): Lesson {
  if (!task || lesson.quiz || lesson.code !== goal.code || !lesson.note.endsWith(goal.description))
    return lesson
  const before = lesson.note.slice(0, lesson.note.length - goal.description.length)
  return { ...lesson, note: `${before}${task.goal} ${task.hint}`, solution: true }
}
