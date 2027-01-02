import { cropInfo, crops, inSeason, type Crop } from './crops.ts'
import { eventTonight } from './events.ts'
import { SECTIONS, tomorrow, type Farm, type Field, type Program, type Step } from './farm.ts'
import { frostSafe } from './growing.ts'
import { harvesterIds } from './harvesters.ts'
import { productInfo, products } from './industry.ts'
import { isLanguage, languages as scriptLanguages, type Language } from './language.ts'
import { estates, fieldNames, warehouseCapacity } from './logistics.ts'
import { offers, offersFor } from './market.ts'
import { programLanguage } from './programLibrary.ts'
import { activeRules, seasonNumber, seasonRuleIds } from './seasons.ts'
import { parseSeed } from './seeds.ts'

const ALL_FIELDS = fieldNames.length
const ALL_FARMS = estates.length + 1
const ALL_ROWS = ALL_FIELDS * 12
const WEEK = 7
const RUSHES = 3
const FORTUNE = 100_000
const SPOILED = 10
const PRICE_CUT = 40
// Weather only counts as survived with something in the ground.
const EXPOSED_ROWS = 6

export type Tier = 'Bronze' | 'Silver' | 'Gold' | 'Legend' | 'Oops'
export const shelves = [
  'Campaign and growth',
  'Coding and automation',
  'Crops and industry',
  'Machines and money',
  'Weather and seasons',
  'Secret packets',
] as const
export type Shelf = (typeof shelves)[number]
type Entry = {
  id: string
  shelf: Shelf
  // Legend and Oops titles need two lines for the full-width scene.
  title: readonly [string] | readonly [string, string]
  tier: Tier
  stat: string
  earned: string
  // Oops packets stay secret until they are found, so theirs is only a hint.
  goal: string
}
export const achievements = [
  {
    id: 'first-delivery',
    shelf: 'Campaign and growth',
    title: ['Fresh Out of', 'the Garage'],
    tier: 'Bronze',
    stat: '6 crates',
    earned: 'Delivered the first 6 wheat crates to the Local bakery.',
    goal: 'Deliver 6 wheat crates to the Local bakery.',
  },
  {
    id: 'double-digits',
    shelf: 'Campaign and growth',
    title: ['Double', 'Digits'],
    tier: 'Silver',
    stat: '10 buyers',
    earned: 'Supplied 10 different buyers from one farm.',
    goal: 'Supply 10 different buyers.',
  },
  {
    id: 'first-plant',
    shelf: 'Campaign and growth',
    title: ['Industrial', 'Revolution'],
    tier: 'Bronze',
    stat: 'First plant',
    earned: 'Built the first processing plant.',
    goal: 'Build a processing plant.',
  },
  {
    id: 'all-plants',
    shelf: 'Campaign and growth',
    title: ['Vertical', 'Integration'],
    tier: 'Gold',
    stat: `${products.length} plants`,
    earned: `Built all ${products.length} processing plants, from flour to fabric.`,
    goal: `Build all ${products.length} processing plants.`,
  },
  {
    id: 'riverbend',
    shelf: 'Campaign and growth',
    title: ['Cross', 'the River'],
    tier: 'Silver',
    stat: 'Riverbend',
    earned: 'Bought the Riverbend farm.',
    goal: 'Buy the Riverbend farm.',
  },
  {
    id: 'empire',
    shelf: 'Campaign and growth',
    title: ['Three-Farm', 'Empire'],
    tier: 'Gold',
    stat: `${ALL_FARMS} farms`,
    earned: 'Owned the home farm, Riverbend and Highmoor.',
    goal: `Own all ${ALL_FARMS} farms.`,
  },
  {
    id: 'legend',
    shelf: 'Campaign and growth',
    title: ['AcreOS', 'Legend'],
    tier: 'Legend',
    stat: `${offers.length} buyers`,
    earned: `Supplied all ${offers.length} buyers, down to the National retailers.`,
    goal: `Supply all ${offers.length} buyers in one season.`,
  },
  {
    id: 'furrow',
    shelf: 'Coding and automation',
    title: ['Hello,', 'Furrow'],
    tier: 'Bronze',
    stat: 'No gaps',
    earned: 'Worked every section of a whole field in one run.',
    goal: 'Work every section of a whole field in one script run.',
  },
  {
    id: 'hands-off',
    shelf: 'Coding and automation',
    title: ['Hands-Off', 'Morning'],
    tier: 'Silver',
    stat: '3 fields',
    earned: 'Let scheduled scripts work 3 fields in one morning.',
    goal: 'Have scheduled scripts work 3 fields in one morning.',
  },
  {
    id: 'orchestra',
    shelf: 'Coding and automation',
    title: ['Full', 'Orchestra'],
    tier: 'Gold',
    stat: `${ALL_FIELDS} tractors`,
    earned: `Ran all ${ALL_FIELDS} scheduled tractors in one morning across all ${ALL_FARMS} farms.`,
    goal: `Have scheduled tractors work all ${ALL_FIELDS} fields across ${ALL_FARMS} farms in one morning.`,
  },
  {
    id: 'polyglot',
    shelf: 'Coding and automation',
    title: ['Polyglot', 'Farmer'],
    tier: 'Silver',
    stat: '2 languages',
    earned: 'Ran a Python script and a TypeScript script on the same farm.',
    goal: 'Work the land with a Python script and with a TypeScript script.',
  },
  {
    id: 'helper',
    shelf: 'Coding and automation',
    title: ['Clean', 'Architecture'],
    tier: 'Silver',
    stat: 'Shared code',
    earned: 'Worked the land with a script that loads a shared helper.',
    goal: 'Work the land with a script that loads a helper with use().',
  },
  {
    id: 'memory',
    shelf: 'Coding and automation',
    title: ['Long-Term', 'Memory'],
    tier: 'Silver',
    stat: 'Day after day',
    earned: 'Read farm memory that a script stored on an earlier day.',
    goal: 'Store a value with memory.set() and read it with memory.get() on a later day.',
  },
  {
    id: 'autonomous-week',
    shelf: 'Coding and automation',
    title: ['Autonomous', 'Week'],
    tier: 'Gold',
    stat: `${WEEK} mornings`,
    earned: `Left ${WEEK} mornings in a row to the schedule, delivery included.`,
    goal: `Let schedules run ${WEEK} mornings in a row, with a scripted delivery and no help from you.`,
  },
  {
    id: 'botanist',
    shelf: 'Crops and industry',
    title: ['Botanist'],
    tier: 'Gold',
    stat: `${crops.length} crops`,
    earned: `Harvested all ${crops.length} crops on one farm.`,
    goal: `Harvest all ${crops.length} crops.`,
  },
  {
    id: 'perennial',
    shelf: 'Crops and industry',
    title: ['Perennial', 'Harvest'],
    tier: 'Silver',
    stat: 'Second pick',
    earned: 'Picked a row of fruit again after it grew back.',
    goal: 'Harvest strawberries, grapes or apples from a row that has grown back.',
  },
  {
    id: 'sommelier',
    shelf: 'Crops and industry',
    title: ['Sommelier'],
    tier: 'Silver',
    stat: 'Vineyard hotel',
    earned: 'Delivered wine to the Vineyard hotel.',
    goal: 'Supply the Vineyard hotel with wine.',
  },
  {
    id: 'couture',
    shelf: 'Crops and industry',
    title: ['Haute', 'Couture'],
    tier: 'Silver',
    stat: 'Fine fabric',
    earned: 'Delivered fabric to the Tailor’s workshop.',
    goal: 'Supply the Tailor’s workshop with fabric.',
  },
  {
    id: 'greenhouse',
    shelf: 'Crops and industry',
    title: ['Greenhouse', 'Effect'],
    tier: 'Silver',
    stat: 'Out of season',
    earned: 'Harvested a greenhouse crop out of season.',
    goal: 'Harvest a crop in a greenhouse outside its season.',
  },
  {
    id: 'fertility',
    shelf: 'Crops and industry',
    title: ['Peak', 'Fertility'],
    tier: 'Gold',
    stat: 'Perfect field',
    earned: 'Harvested every row of a field weed-free and on its preferred soil.',
    goal: 'Harvest every row of one field without weeds and on its preferred soil.',
  },
  {
    id: 'warehouse',
    shelf: 'Crops and industry',
    title: ['Silo to', 'Warehouse'],
    tier: 'Silver',
    stat: `${warehouseCapacity} crates`,
    earned: `Grew home storage from 24 crates to ${warehouseCapacity}.`,
    goal: `Build the silo, then the ${warehouseCapacity}-crate warehouse.`,
  },
  {
    id: 'garage',
    shelf: 'Machines and money',
    title: ['Full', 'Garage'],
    tier: 'Silver',
    stat: '3 models',
    earned: 'Owned the A84, C65 and H180 tractors.',
    goal: 'Own all 3 tractor models.',
  },
  {
    id: 'machinery',
    shelf: 'Machines and money',
    title: ['Machinery', 'Collector'],
    tier: 'Gold',
    stat: `${harvesterIds.length} harvesters`,
    earned: `Owned all ${harvesterIds.length} harvesters, one for every kind of crop.`,
    goal: `Own all ${harvesterIds.length} kinds of harvester.`,
  },
  {
    id: 'acres',
    shelf: 'Machines and money',
    title: [`${ALL_ROWS} Rows`, 'Strong'],
    tier: 'Gold',
    stat: `${ALL_ROWS} rows`,
    earned: `Expanded all ${ALL_FIELDS} fields to 12 rows.`,
    goal: `Expand all ${ALL_FIELDS} fields to 12 rows.`,
  },
  {
    id: 'fortune',
    shelf: 'Machines and money',
    title: ['Six-Figure', 'Farmer'],
    tier: 'Gold',
    stat: '$100,000',
    earned: 'Had $100,000 in the bank.',
    goal: 'Reach a balance of $100,000.',
  },
  {
    id: 'conveyor',
    shelf: 'Machines and money',
    title: ['Conveyor', 'Belt'],
    tier: 'Silver',
    stat: `${estates.length} routes`,
    earned: 'Ran automatic pickup at both outlying depots.',
    goal: 'Turn on automatic pickup at Riverbend and Highmoor.',
  },
  {
    id: 'frostproof',
    shelf: 'Weather and seasons',
    title: ['Frostproof'],
    tier: 'Silver',
    stat: 'No damage',
    earned: 'Came through a frost without a single row set back.',
    goal: `Get through a frost with at least ${EXPOSED_ROWS} growing rows and none set back.`,
  },
  {
    id: 'hatches',
    shelf: 'Weather and seasons',
    title: ['Batten Down', 'the Hatches'],
    tier: 'Silver',
    stat: 'All parked',
    earned: 'Came through a gale with every tractor parked and no ripe crops lost.',
    goal: `Get through a gale with ${EXPOSED_ROWS} planted rows, none of them ripe, and every tractor parked.`,
  },
  {
    id: 'express',
    shelf: 'Weather and seasons',
    title: ['Express', 'Delivery'],
    tier: 'Silver',
    stat: `${RUSHES} rush orders`,
    earned: `Delivered ${RUSHES} rush orders.`,
    goal: `Deliver ${RUSHES} rush orders.`,
  },
  {
    id: 'spotless',
    shelf: 'Weather and seasons',
    title: ['Spotless', 'Record'],
    tier: 'Legend',
    stat: '0 missed',
    earned: `Supplied all ${offers.length} buyers without a missed order or a spoiled crate.`,
    goal: `Supply all ${offers.length} buyers in a season with no missed orders and no spoiled crates.`,
  },
  {
    id: 'grandmaster',
    shelf: 'Weather and seasons',
    title: ['Grandmaster', 'of the Soil'],
    tier: 'Legend',
    stat: `${seasonRuleIds.length} rules`,
    earned: `Supplied all ${offers.length} buyers with all ${seasonRuleIds.length} season rules on.`,
    goal: `Supply all ${offers.length} buyers in a season with all ${seasonRuleIds.length} rules on.`,
  },
  {
    id: 'bailout',
    shelf: 'Secret packets',
    title: ['Bailout', 'Recipient'],
    tier: 'Oops',
    stat: 'Broke',
    earned: 'Went broke with empty fields and took the wheat seed aid.',
    goal: 'Every farmer has a bad season.',
  },
  {
    id: 'umbrella',
    shelf: 'Secret packets',
    title: ['Forgot the', 'Umbrella'],
    tier: 'Oops',
    stat: '3 h of repairs',
    earned: 'Left a tractor out in a gale and spent the morning on repairs.',
    goal: 'Somebody should check the forecast.',
  },
  {
    id: 'compost',
    shelf: 'Secret packets',
    title: ['Compost', 'Enthusiast'],
    tier: 'Oops',
    stat: `${SPOILED} crates`,
    earned: `Let ${SPOILED} crates of fresh produce rot in storage and on the field.`,
    goal: 'Fresh food does not wait.',
  },
  {
    id: 'crash',
    shelf: 'Secret packets',
    title: ['Crash Course', 'in Economics'],
    tier: 'Oops',
    stat: `−${PRICE_CUT}% price`,
    earned: `Flooded the market until the price fell by ${PRICE_CUT}%.`,
    goal: 'You can have too much of a good thing.',
  },
  {
    id: 'buzzer',
    shelf: 'Secret packets',
    title: ['Buzzer', 'Beater'],
    tier: 'Oops',
    stat: 'Last day',
    earned: 'Delivered an order on the very last day.',
    goal: 'Why hurry?',
  },
] as const satisfies readonly Entry[]
export type AchievementId = (typeof achievements)[number]['id']
export type Achievement = Entry & { id: AchievementId }

// The day is missing when an older save had already met the goal.
export type Earned = { id: string; season: number; day?: number; seed?: string; unseen?: boolean }
// What the farm itself does not remember.
type Tally = {
  crops?: Crop[]
  rushes?: number
  // The day farm memory was first filled.
  remembered?: number
  // Rows last harvested weed-free on their preferred soil, as field:row.
  clean?: string[]
  week?: { mornings: number; delivered?: boolean }
}
export type Achievements = { earned: Earned[]; languages?: Language[]; tally?: Tally }

export const titleOf = (a: Achievement) => a.title.join(' ')
export const isRare = (a: Achievement) => a.tier === 'Legend' || a.tier === 'Oops'
export const findAchievement = (id: string): Achievement | undefined =>
  achievements.find((a) => a.id === id)
export const earnedRecord = (state: Achievements, id: string) =>
  state.earned.find((e) => e.id === id)
// Ignore achievements recorded by a newer version of the game.
export const unseenCount = (state: Achievements) =>
  state.earned.filter((e) => e.unseen && findAchievement(e.id)).length

function isCount(n: unknown) {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 1
}
function isList(list: unknown, max: number, valid: (item: unknown) => boolean) {
  return (
    Array.isArray(list) &&
    list.length <= max &&
    list.every(valid) &&
    new Set(list).size === list.length
  )
}
function validTally(tally: Tally) {
  if (!tally || typeof tally !== 'object' || Array.isArray(tally)) return false
  const { crops: grown, rushes, remembered, clean, week } = tally
  return (
    (grown === undefined || isList(grown, crops.length, (c) => crops.includes(c as Crop))) &&
    (rushes === undefined || isCount(rushes)) &&
    (remembered === undefined || isCount(remembered)) &&
    (clean === undefined ||
      isList(clean, ALL_ROWS, (key) => typeof key === 'string' && /^\d:\d{1,2}$/.test(key))) &&
    (week === undefined ||
      (!!week &&
        isCount(week.mornings) &&
        (week.delivered === undefined || week.delivered === true)))
  )
}

export function validAchievements(state: unknown): state is Achievements {
  const { earned, languages, tally } = (state ?? {}) as Achievements
  return (
    Array.isArray(earned) &&
    earned.length <= 200 &&
    earned.every(
      (e) =>
        typeof e?.id === 'string' &&
        !!e.id &&
        e.id.length <= 40 &&
        isCount(e.season) &&
        (e.day === undefined || isCount(e.day)) &&
        (e.seed === undefined ||
          (typeof e.seed === 'string' && !!e.seed && parseSeed(e.seed) === e.seed)) &&
        (e.unseen === undefined || e.unseen === true),
    ) &&
    new Set(earned.map((e) => e.id)).size === earned.length &&
    (languages === undefined || isList(languages, 2, isLanguage)) &&
    (tally === undefined || validTally(tally))
  )
}

const hasEveryRule = (rules: readonly unknown[]) => rules.length === seasonRuleIds.length
const fieldRows = (farm: Farm) => farm.fields.reduce((sum, f) => sum + f.rows.length, 0)
// Supplying every buyer takes the plants, all three farms and the warehouse along the way.
const seasonProof: readonly AchievementId[] = [
  'first-delivery',
  'double-digits',
  'first-plant',
  'all-plants',
  'riverbend',
  'empire',
  'legend',
  'sommelier',
  'couture',
  'warehouse',
]

// Goals the farm itself proves, whichever way the player reached them.
export function farmGoals(farm: Farm): AchievementId[] {
  const { served, seasons = [] } = farm
  const plants = Object.keys(farm.plants).length
  const finished = served.length === offers.length
  const goals: Partial<Record<AchievementId, boolean | undefined>> = {
    'first-delivery': served.includes('bakery'),
    'double-digits': served.length >= 10,
    'first-plant': plants >= 1,
    'all-plants': plants === products.length,
    riverbend: farm.depots.length >= 1,
    empire: farm.depots.length === estates.length,
    legend: finished,
    sommelier: served.includes('hotel'),
    couture: served.includes('tailor'),
    warehouse: farm.warehouse,
    garage: farm.ownedTractors.length === 3,
    machinery: farm.ownedHarvesters.length === harvesterIds.length,
    acres: fieldRows(farm) >= ALL_ROWS,
    fortune: farm.balance >= FORTUNE,
    conveyor: farm.depots.length === estates.length && farm.depots.every((d) => d.auto),
    spotless: finished && !farm.missed && !farm.spoiled,
    grandmaster:
      (finished && hasEveryRule(activeRules(farm))) || seasons.some((s) => hasEveryRule(s.rules)),
    bailout: farm.cashFlow?.some((day) => day.aid),
    compost: farm.spoiled >= SPOILED,
    crash: Object.values(farm.pressure ?? {}).some((cut) => cut >= PRICE_CUT),
  }
  if (seasons.length) for (const id of seasonProof) goals[id] = true
  return achievements.map((a) => a.id).filter((id) => goals[id])
}

export function award(
  state: Achievements,
  ids: readonly AchievementId[],
  farm: Farm,
): { state: Achievements; fresh: AchievementId[] } {
  const fresh = [...new Set(ids)].filter((id) => !earnedRecord(state, id))
  if (!fresh.length) return { state, fresh }
  const record = {
    season: seasonNumber(farm),
    day: farm.day,
    ...(farm.seed && { seed: farm.seed }),
    unseen: true,
  }
  return {
    state: { ...state, earned: [...state.earned, ...fresh.map((id) => ({ id, ...record }))] },
    fresh,
  }
}

// Crops only come from a harvest, so stored, sold and delivered ones were grown here.
function provenCrops(farm: Farm) {
  const served = offersFor(farm).filter((o) => farm.seasons?.length || farm.served.includes(o.id))
  const handled = new Set<string>(served.flatMap((o) => Object.keys(o.needs)))
  for (const { stock } of [farm, ...farm.depots, { stock: farm.sold }])
    for (const [item, count] of Object.entries(stock)) if (count) handled.add(item)
  // A product made from a single crop proves that crop too.
  for (const product of products) {
    const [crop, ...others] = productInfo[product].crops
    if (handled.has(product) && !others.length) handled.add(crop)
  }
  return crops.filter((crop) => handled.has(crop))
}

// Farms from before achievements get what they can still prove, without a made-up date.
export function restoreAchievements(state: Achievements | undefined, farm: Farm): Achievements {
  let next = state
  if (!next) {
    const grown = provenCrops(farm)
    next = { earned: [], ...(grown.length && { tally: { crops: grown } }) }
  }
  const proven = farmGoals(farm)
  if (next.tally?.crops?.length === crops.length) proven.push('botanist')
  for (const id of proven) {
    if (earnedRecord(next, id)) continue
    const past =
      id === 'grandmaster'
        ? farm.seasons?.find((s) => hasEveryRule(s.rules))
        : seasonProof.includes(id)
          ? farm.seasons?.[0]
          : undefined
    const earned: Earned = {
      id,
      season: past?.season ?? seasonNumber(farm),
      // The season ended with its last buyer. Anything else came at some point before that.
      ...(past && (id === 'grandmaster' || id === 'legend') && { day: past.days }),
      ...(farm.seed && (!past || past.season === seasonNumber(farm)) && { seed: farm.seed }),
      unseen: true,
    }
    next = { ...next, earned: [...next.earned, earned] }
  }
  return next
}

// One press of Run or Next day. Leave the source out when a button made the script.
export type Run = {
  source?: string
  language: Language
  filename?: string
  programs: readonly Program[]
  morning: boolean
  // Fields worked this morning by scheduled scripts, and by their tractors alone.
  fields: Set<number>
  tractors: Set<number>
  // Sections covered since dawn, per field and job.
  covered: Map<string, Set<number>>
  // What each script does, read once. The script in the editor has no name here.
  scripts: Map<string | undefined, { language: Language; helpers: boolean; recalls: boolean }>
}
export const startRun = (
  run: Pick<Run, 'source' | 'language' | 'filename' | 'programs'>,
): Run => ({
  ...run,
  morning: false,
  fields: new Set(),
  tractors: new Set(),
  covered: new Map(),
  scripts: new Map(),
})

const helperCall = /^[ \t]*use\s*\(\s*"((?:[^"\\]|\\.)*)"\s*\)/gm
// The script with every helper it loads.
function bundled(source: string, language: Language, programs: readonly Program[]) {
  const loaded = new Map<string, string>()
  function visit(code: string) {
    for (const [, name] of code.matchAll(helperCall)) {
      const helper = programs.find((p) => p.name === name && p.helper)
      if (!helper || loaded.has(name) || programLanguage(helper) !== language) continue
      loaded.set(name, helper.code)
      visit(helper.code)
    }
  }
  visit(source)
  return { helpers: loaded.size, code: [source, ...loaded.values()].join('\n') }
}

function readScript(run: Run, program?: Program) {
  // Mornings run the saved script. Before that, the open file runs as it stands in the editor.
  const saved = program && (run.morning || program.name !== run.filename) ? program : undefined
  let script = run.scripts.get(saved?.name)
  if (!script) {
    const language = program ? programLanguage(program) : run.language
    const { helpers, code } = bundled(saved?.code ?? run.source ?? '', language, run.programs)
    script = { language, helpers: helpers > 0, recalls: /\bmemory\.get\s*\(/.test(code) }
    run.scripts.set(saved?.name, script)
  }
  return script
}

const isSilent = (step: Step) => step.kind === 'notice' || step.kind === 'print'

// Compare the farm just before and after a step, or after a change made by hand.
export function observe(
  state: Achievements,
  before: Farm,
  after: Farm,
  step?: Step,
  run?: Run,
): { state: Achievements; ids: AchievementId[] } {
  const ids: AchievementId[] = []
  const tally: Tally = { ...state.tally }
  const languages = new Set(state.languages)
  const rushed = (after.events?.rushed ?? 0) > (before.events?.rushed ?? 0)

  if (rushed) {
    tally.rushes = (tally.rushes ?? 0) + 1
    if (tally.rushes >= RUSHES) ids.push('express')
  } else if (after.deliveries > before.deliveries) {
    // The very first order has only three days, so cutting it fine there is no feat.
    if (before.deliveries && before.contract?.due === before.day) ids.push('buzzer')
  }

  if (!step) {
    const traded = (['balance', 'stock', 'contract', 'plants', 'depots'] as const).some(
      (key) => before[key] !== after[key],
    )
    if (traded) tally.week = undefined
  } else if (step.kind === 'wait') dawn()
  else if (run && !step.error) act(step, run)

  function dawn() {
    if (run) {
      run.morning = true
      run.fields.clear()
      run.tractors.clear()
      run.covered.clear()
      tally.week = run.programs.some((p) => p.enabled || (!p.helper && p.fields.length))
        ? { ...tally.week, mornings: (tally.week?.mornings ?? 0) + 1 }
        : undefined
      checkWeek()
    }
    // One wait can pass several nights.
    let evening = before
    overnight(evening)
    while (evening.day + 1 < after.day) {
      evening = tomorrow(evening)
      // Aid leaves the books and prices recover before a long wait ends.
      ids.push(...farmGoals(evening))
      overnight(evening)
    }
  }
  function overnight(farm: Farm) {
    const rows = farm.fields.flatMap((field) => field.rows.map((row) => ({ row, field })))
    const growing = rows.filter(({ row }) => row.state === 'growing')
    if (
      eventTonight(farm, 'frost') &&
      growing.length >= EXPOSED_ROWS &&
      growing.every(({ row, field }) => frostSafe(row, field))
    )
      ids.push('frostproof')
    if (eventTonight(farm, 'gale')) {
      const out = [...farm.fields, ...(farm.extraTractors ?? [])].some((t) => t.last !== -1)
      if (out) ids.push('umbrella')
      else if (
        growing.length >= EXPOSED_ROWS &&
        !rows.some(({ row }) => row.state === 'ripe')
      )
        ids.push('hatches')
    }
  }
  function checkWeek() {
    if (tally.week?.delivered && tally.week.mornings >= WEEK) ids.push('autonomous-week')
  }

  function act(step: Step, run: Run) {
    const field = before.fields[step.field]
    const program = run.programs.find((p) => p.name === step.program)
    const scheduled = run.morning && !!step.program
    const harvester = !!step.vehicle?.to.activeHarvester
    if (!scheduled && !isSilent(step)) tally.week = undefined
    if (scheduled && tally.week && (step.kind === 'deliver' || step.kind === 'rush')) {
      tally.week = { ...tally.week, delivered: true }
      checkWeek()
    }
    if (step.kind === 'work' && after.harvests > before.harvests) harvest(step, field)

    // Garage trips and the harvester buttons need no script from the player.
    if (program || (!step.program && run.source !== undefined)) {
      const plan = run.programs.find((p) => p.name === step.planName)
      const scripts = [readScript(run, program)]
      // A global draft has a display filename but no library entry. A scheduled
      // plan can independently have that same name.
      const draftCaller =
        !run.filename &&
        run.source !== undefined &&
        step.planName === scriptLanguages[run.language].file &&
        (!scheduled || !plan)
      if (draftCaller) scripts.push(readScript(run))
      else if (plan) scripts.push(readScript(run, plan))
      if (
        tally.remembered !== undefined &&
        tally.remembered < before.day &&
        Object.keys(before.memory ?? {}).length &&
        scripts.some((s) => s.recalls)
      )
        ids.push('memory')
      if (step.kind === 'work') {
        for (const { language } of scripts) languages.add(language)
        if (languages.size > 1) ids.push('polyglot')
        if (scripts.some((s) => s.helpers)) ids.push('helper')
        cover(step, field, run)
        if (scheduled) {
          run.fields.add(field.id)
          if (!harvester) run.tractors.add(field.id)
          if (run.fields.size >= 3) ids.push('hands-off')
          if (run.tractors.size === ALL_FIELDS) ids.push('orchestra')
        }
      }
    }
    // Setting a field's priority is also a memory step.
    if (step.kind === 'memory' && Object.keys(after.memory ?? {}).length)
      if (tally.remembered === undefined || !Object.keys(before.memory ?? {}).length)
        tally.remembered = after.day
  }

  function cover(step: Step, field: Field, run: Run) {
    if (step.section === undefined) return
    const job = [field.id, step.vehicle?.to.tool ?? field.tool, step.care].join()
    const sections = run.covered.get(job) ?? new Set()
    run.covered.set(job, sections)
    for (const row of step.worked ?? []) sections.add(row * SECTIONS + step.section)
    if (sections.size === field.rows.length * SECTIONS) ids.push('furrow')
  }

  function harvest(step: Step, field: Field) {
    const grown = new Set(tally.crops)
    const clean = new Set(tally.clean)
    for (const index of step.worked ?? []) {
      const row = field.rows[index]
      if (row.state !== 'ripe' || !row.crop) continue
      const info = cropInfo[row.crop]
      grown.add(row.crop)
      // A picked row remembers its crop. Gales pick rows too, but the plants still grew back.
      if (info.regrow && row.previous === row.crop) ids.push('perennial')
      if (field.greenhouse && !inSeason(row.crop, before.day)) ids.push('greenhouse')
      if (info.soil === row.soil && !row.weeds) clean.add(field.id + ':' + index)
      else clean.delete(field.id + ':' + index)
    }
    if (grown.size !== (tally.crops?.length ?? 0)) tally.crops = [...grown]
    if (grown.size === crops.length) ids.push('botanist')
    tally.clean = clean.size ? [...clean] : undefined
    if (field.rows.every((_, index) => clean.has(field.id + ':' + index))) ids.push('fertility')
  }

  const spoken = languages.size !== (state.languages?.length ?? 0)
  const counted = (Object.keys(tally) as (keyof Tally)[]).some(
    (key) => tally[key] !== state.tally?.[key],
  )
  if (!spoken && !counted) return { state, ids }
  const known = Object.fromEntries(Object.entries(tally).filter(([, value]) => value !== undefined))
  const { tally: _, ...rest } = state
  return {
    state: {
      ...rest,
      ...(languages.size && { languages: [...languages] }),
      ...(Object.keys(known).length && { tally: known }),
    },
    ids,
  }
}

// A new season starts with bare fields, empty memory and no schedules.
export function carryAchievements({ tally, ...state }: Achievements): Achievements {
  const { crops, rushes } = tally ?? {}
  if (!crops && !rushes) return state
  return { ...state, tally: { ...(crops && { crops }), ...(rushes && { rushes }) } }
}

// Starting a season again clears only what that season earned.
export function resetAchievements(state: Achievements, farm: Farm): Achievements {
  return { earned: state.earned.filter((e) => e.season < seasonNumber(farm)) }
}

export function seeAchievement(state: Achievements, id: string): Achievements {
  if (!earnedRecord(state, id)?.unseen) return state
  return {
    ...state,
    earned: state.earned.map((e) => {
      if (e.id !== id) return e
      const { unseen: _, ...seen } = e
      return seen
    }),
  }
}

export type GoalProgress = { value: number; total: number; unit: string }
export function goalProgress(
  id: AchievementId,
  state: Achievements,
  farm: Farm,
  programs: readonly Program[],
): GoalProgress | undefined {
  const { tally = {}, languages = [] } = state
  const of = (value: number, total: number, unit: string) => ({
    value: Math.min(value, total),
    total,
    unit,
  })
  const scheduled = () => new Set(programs.flatMap((p) => p.fields)).size
  switch (id) {
    case 'double-digits':
      return of(farm.served.length, 10, 'buyers supplied')
    case 'all-plants':
      return of(Object.keys(farm.plants).length, products.length, 'plants built')
    case 'empire':
      return of(farm.depots.length + 1, ALL_FARMS, 'farms owned')
    case 'legend':
      return of(farm.served.length, offers.length, 'buyers supplied')
    case 'spotless':
      return farm.missed || farm.spoiled
        ? undefined
        : of(farm.served.length, offers.length, 'buyers supplied')
    case 'hands-off':
      return of(scheduled(), 3, 'fields scheduled')
    case 'orchestra':
      return of(scheduled(), ALL_FIELDS, 'fields scheduled')
    case 'polyglot':
      return of(languages.length, 2, 'languages used')
    case 'autonomous-week':
      return of(
        tally.week?.mornings ?? 0,
        WEEK,
        tally.week && !tally.week.delivered
          ? 'mornings in a row, no scripted delivery yet'
          : 'mornings in a row',
      )
    case 'botanist':
      return of(tally.crops?.length ?? 0, crops.length, 'crops harvested')
    case 'fertility': {
      const rows = farm.fields.map(
        (f) => f.rows.filter((_, i) => tally.clean?.includes(f.id + ':' + i)).length,
      )
      const best = rows.indexOf(Math.max(...rows))
      const { name, rows: all } = farm.fields[best]
      return of(rows[best], all.length, 'rows on ' + name)
    }
    case 'garage':
      return of(farm.ownedTractors.length, 3, 'models owned')
    case 'machinery':
      return of(farm.ownedHarvesters.length, harvesterIds.length, 'harvesters owned')
    case 'acres':
      return of(fieldRows(farm), ALL_ROWS, 'rows')
    case 'fortune':
      return of(farm.balance, FORTUNE, 'dollars')
    case 'conveyor':
      return of(farm.depots.filter((d) => d.auto).length, estates.length, 'routes running')
    case 'express':
      return of(tally.rushes ?? 0, RUSHES, 'rush orders')
    case 'grandmaster': {
      const rules = activeRules(farm).length
      return rules === seasonRuleIds.length
        ? of(farm.served.length, offers.length, 'buyers supplied')
        : of(rules, seasonRuleIds.length, 'season rules on')
    }
  }
}
