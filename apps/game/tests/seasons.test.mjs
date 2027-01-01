import { harvesterPrices } from '../src/game/harvesters.ts'
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { apiReferenceFor, filterApiEntries } from '../src/game/apiSearch.ts'
import { codeSize } from '../src/game/challenges/codeSize.ts'
import { coachReport } from '../src/game/coachReport.ts'
import { calendar } from '../src/game/crops.ts'
import { DEFAULT_EVENTS, MAX_EVENTS } from '../src/game/events.ts'
import { forecast, buyHarvester, initial, purchase, quote, resetFarm, tomorrow } from '../src/game/farm.ts'
import { rowReport, rowStatus } from '../src/game/fieldReport.ts'
import {
  cropPlan,
  rainCovers,
  rainMoisture,
  rowNeedsWater,
  rowUpkeep,
  sown,
  upkeep,
  waterUse,
} from '../src/game/growing.ts'
import {
  accept,
  cancel,
  deliver,
  demand,
  offers,
  saleValue,
  storeCrop,
  surplusPercent,
  unavailable,
} from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { bundledCodeSize } from '../src/game/prepare.ts'
import { build } from '../src/game/production.ts'
import { pythonRunner } from '../src/game/python.ts'
import { mission, samplesFor } from '../src/game/scripts.ts'
import {
  COMPACT_LIMIT,
  activeRules,
  codeLimit,
  recordedSeasons,
  seasonMastery,
  seasonNumber,
  seasonRuleIds,
  validSeasonState,
} from '../src/game/seasons.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { createBackup, parseBackup, restoreBackup } from '../src/lib/backups.ts'
import {
  createNewSeasonSave,
  parseFarm,
  readFarm,
  slots,
  writeFarm,
} from '../src/lib/saves.ts'
import { playMorning } from './playFarm.mjs'
import { compactScripts } from './seasonScripts.ts'

const vite = await createServer({
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  cacheDir: 'node_modules/.vite-test',
  optimizeDeps: { noDiscovery: true },
  resolve: { tsconfigPaths: true },
  server: { middlewareMode: true, hmr: false, ws: false },
})
after(() => vite.close())

const { Contracts } = await vite.ssrLoadModule('/src/game/Business.tsx')
const { BuyerWin } = await vite.ssrLoadModule('/src/game/BuyerPath.tsx')
const { CashFlow } = await vite.ssrLoadModule('/src/game/CashFlowPanel.tsx')
const { CropBook } = await vite.ssrLoadModule('/src/game/CropBook.tsx')
const { Production } = await vite.ssrLoadModule('/src/game/ProductionPanel.tsx')

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const run = (farm, code, options) => compilePlan(runners, code, farm, options)

const storage = new Map()
beforeEach(() => {
  storage.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  })
})

const servedAll = (extra = {}) => ({
  ...initial(),
  day: 88,
  balance: 45_000,
  contract: null,
  deliveries: offers.length,
  served: offers.map((o) => o.id),
  ...extra,
})

test('Dry climate increases water use, halves rain moisture, and updates forecasts and hints', () => {
  const normal = initial()
  const dry = { ...initial(), season: 2, rules: ['dry'] }
  assert.equal(waterUse('wheat', normal), 25)
  assert.equal(waterUse('wheat', dry), 38)
  assert.equal(waterUse('rice', dry), 68)
  assert.equal(rainMoisture(normal), 50)
  assert.equal(rainMoisture(dry), 25)

  // Carrots start at 60 moisture: after night 1 they drop to 22 (< 38), so they need water before night 2.
  const planted = {
    ...dry,
    contract: null,
    fields: [
      {
        ...dry.fields[0],
        rows: dry.fields[0].rows.map((r) => sown(r, 'carrot', 1, false)),
      },
    ],
  }
  const day2 = tomorrow(planted)
  assert.equal(day2.fields[0].rows[0].moisture, 22)
  assert.equal(rowNeedsWater(day2.fields[0].rows[0], day2), true)
  assert.equal(forecast({ ...day2, contract: { id: 'grocer', due: 5 } }, 'carrot').dry, 6)
  assert.match(mission(day2, 0, 'python').title, /Water/)

  // Rainy night (day 6 on unseeded farm) adds +25 under Dry climate: 10 + 25 = 35 < 38, so rain does NOT cover it.
  const rainy = {
    ...day2,
    day: 6,
    fields: [
      {
        ...day2.fields[0],
        rows: day2.fields[0].rows.map((r) => ({ ...r, moisture: 10, readyDay: 7 })),
      },
    ],
  }
  assert.equal(calendar(rainy.day, rainy.seed).rain, true)
  assert.equal(rainCovers(rainy.fields[0].rows[0], rainy), false)
  assert.equal(rowStatus(rainy.fields[0], rainy.fields[0].rows[0], rainy).text, 'Water now')
  assert.ok(
    rowReport(rainy, rainy.fields[0], 0).facts.some((f) => f.includes('+25%') && f.includes('won’t')),
  )
  assert.equal(tomorrow(rainy).fields[0].rows[0].state, 'growing')
  assert.equal(tomorrow(rainy).fields[0].rows[0].moisture, 35)

  const cropHtml = renderToStaticMarkup(
    createElement(CropBook, {
      farm: rainy,
      field: rainy.fields[0],
      busy: false,
      trade() {},
      open() {},
      language: 'python',
      load() {},
    }),
  )
  assert.ok(cropHtml.includes('+25 moisture'))
  assert.ok(cropHtml.includes('38%'))
})

test('High upkeep doubles maintenance from day 1 while still protecting wheat seed reserve', () => {
  const normal = initial()
  const high = { ...initial(), season: 2, rules: ['upkeep'] }
  assert.equal(rowUpkeep(normal, normal.fields[0]), 0)
  assert.equal(rowUpkeep(high, high.fields[0]), 32)
  assert.equal(upkeep(high), 6 * 32)
  const equipped = {
    ...high,
    fields: [{ ...high.fields[0], greenhouse: true, irrigation: true }],
  }
  assert.equal(rowUpkeep(equipped, equipped.fields[0]), (16 + 35 + 8) * 2)
  assert.ok(cropPlan(high, high.fields[0], 'wheat').margin < cropPlan(normal, normal.fields[0], 'wheat').margin)

  // Low cash still protects 6 * $25 = $150 for wheat seed.
  const low = { ...high, balance: 200 }
  assert.equal(upkeep(low), 50)
  assert.equal(tomorrow(low).balance, 150)

  const cashHtml = renderToStaticMarkup(createElement(CashFlow, { farm: high }))
  assert.ok(cashHtml.includes('$32'))
  assert.ok(cashHtml.includes('$70'))
  assert.ok(cashHtml.includes('$16'))
})

test('Tight market halves daily demand and lowers overflow price to 50%', () => {
  const normal = initial()
  const tight = { ...initial(), season: 2, rules: ['market'] }
  assert.equal(surplusPercent(normal), 65)
  assert.equal(surplusPercent(tight), 50)
  assert.equal(demand(tight, 'wheat'), Math.max(1, Math.floor(demand(normal, 'wheat') / 2)))
  const quota = demand(tight, 'wheat')
  const unit = saleValue(tight, 'wheat', 1)
  assert.equal(
    saleValue(tight, 'wheat', quota + 4),
    quota * unit + 4 * Math.round(unit * 0.5),
  )
  const prodHtml = renderToStaticMarkup(
    createElement(Production, {
      farm: tight,
      field: tight.fields[0],
      busy: false,
      trade() {},
      open() {},
      grow() {},
      language: 'python',
      load() {},
    }),
  )
  assert.ok(prodHtml.includes('50%'))
})

test('Compact code enforces language token limits including helpers in both manual and scheduled runs', () => {
  const compact = { ...initial(), season: 2, rules: ['compact'] }
  const helperPy = {
    name: 'Helper',
    helper: true,
    language: 'python',
    fields: [],
    code: Array.from({ length: 150 }, (_, i) => `h${i} = ${i}`).join('\n'),
  }
  const callerPy = 'use("Helper")\nprint(farm.code_limit)'
  assert.equal(
    bundledCodeSize(callerPy, 'python', [helperPy]),
    codeSize(callerPy, 'python') + codeSize(helperPy.code, 'python'),
  )
  assert.throws(
    () => run(compact, callerPy, { language: 'python', programs: [helperPy] }),
    /Compact code limit: \d+\/400 tokens/,
  )
  // Comments and whitespace remain free.
  const commented = '# ' + 'comment '.repeat(500) + '\nprint(farm.code_limit)'
  assert.equal(run(compact, commented, { language: 'python' })[0].message, '400')

  // Scheduled morning routine exceeding TypeScript limit fails that morning cleanly.
  const hugeTs = Array.from({ length: 200 }, (_, i) => `const v${i} = ${i};`).join('\n')
  const steps = run(compact, 'farm.wait(1)', {
    language: 'typescript',
    programs: [{ name: 'Big', language: 'typescript', fields: [0], code: hugeTs }],
  })
  assert.ok(steps.some((s) => s.error && /Compact code limit: \d+\/500 tokens/.test(s.message)))

  // Normal farms without Rule.Compact are unaffected.
  assert.equal(
    run(initial(), callerPy, { language: 'python', programs: [helperPy] })[0].message,
    'None',
  )
})

test('Both Python and TypeScript read season number, active rules, rain moisture, water use and code limit', () => {
  const season2 = { ...initial(), season: 2, rules: ['dry', 'upkeep', 'compact'] }
  const pyCode = `print(farm.season, ",".join(farm.rules), farm.has_rule(Rule.Dry), farm.has_rule(Rule.Market), farm.code_limit, weather.rain_moisture, farm.water_use(Crop.Wheat), farm.water_use(Crop.Rice))`
  const tsCode = `console.log(farm.season, farm.rules.join(","), farm.hasRule(Rule.Dry), farm.hasRule(Rule.Market), farm.codeLimit, weather.rainMoisture, farm.waterUse(Crop.Wheat), farm.waterUse(Crop.Rice));`
  const pyOut = run(season2, pyCode, { language: 'python' })[0].message
  const tsOut = run(season2, tsCode, { language: 'typescript' })[0].message
  assert.equal(pyOut, '2 dry,upkeep,compact True False 400 25 38 68')
  assert.equal(tsOut, '2 dry,upkeep,compact true false 500 25 38 68')

  // Normal Season 1 farm returns defaults cleanly.
  const py1 = run(initial(), pyCode, { language: 'python' })[0].message
  const ts1 = run(initial(), tsCode, { language: 'typescript' })[0].message
  assert.equal(py1, '1  False False None 50 25 45')
  assert.equal(ts1, '1  false false null 50 25 45')

  assert.throws(() => run(season2, 'farm.has_rule("bogus")', { language: 'python' }), /Rule\.Dry/)
  assert.throws(
    () => run(season2, 'farm.hasRule("bogus")', { language: 'typescript' }),
    /Rule\.Dry/,
  )

  // API search exposes Rule.* enum and new commands in both languages.
  for (const lang of ['python', 'typescript']) {
    const entries = apiReferenceFor(lang)
    const ruleHits = filterApiEntries(entries, 'Rule.Dry', 'enum')
    assert.ok(ruleHits.length >= 1)
    assert.ok(ruleHits[0].enumValues.includes('Rule.Compact'))
  }

  // Coach report includes season and rules only when active.
  assert.equal(JSON.parse(coachReport(initial(), initial().fields[0], '', [])).season, undefined)
  const report2 = JSON.parse(coachReport(season2, season2.fields[0], '', []))
  assert.equal(report2.season, 2)
  assert.deepEqual(report2.rules, ['dry', 'upkeep', 'compact'])
})

test('Unfinished farms show no season UI; legacy 19-buyer saves load unchanged and get the offer', () => {
  const fresh = initial()
  const freshHtml = renderToStaticMarkup(
    createElement(Contracts, {
      farm: fresh,
      field: fresh.fields[0],
      busy: false,
      trade() {},
      open() {},
      onStartSeason() {},
    }),
  )
  assert.ok(!freshHtml.includes('Start a new season'))
  assert.ok(!freshHtml.includes('Season 2'))
  assert.ok(!freshHtml.includes('Completed seasons'))

  // Legacy completed save has NO season/rules/seasons properties.
  const legacyFinished = servedAll()
  const save = {
    name: 'Legacy Valley',
    createdAt: 100,
    lastPlayedAt: 200,
    progress: {
      farm: legacyFinished,
      code: 'print(farm.day)',
      programs: [{ name: 'Morning', code: 'print(1)', fields: [0] }],
      speed: 5,
      follow: true,
    },
  }
  const loaded = parseFarm(JSON.stringify(save))
  assert.deepEqual(loaded, save)
  assert.equal(seasonNumber(loaded.progress.farm), 1)
  assert.deepEqual(activeRules(loaded.progress.farm), [])

  // Legacy finished farm gets the "Start a new season" offer in Contracts (but NOT in demo).
  const doneHtml = renderToStaticMarkup(
    createElement(Contracts, {
      farm: loaded.progress.farm,
      field: loaded.progress.farm.fields[0],
      busy: false,
      trade() {},
      open() {},
      onStartSeason() {},
    }),
  )
  assert.ok(doneHtml.includes('Start a new season'))
  assert.ok(doneHtml.includes('Completed seasons (1)'))

  const demoHtml = renderToStaticMarkup(
    createElement(Contracts, {
      farm: loaded.progress.farm,
      field: loaded.progress.farm.fields[0],
      busy: false,
      trade() {},
      open() {},
    }),
  )
  assert.ok(!demoHtml.includes('Start a new season'))
})

test('Starting a new season carries over scripts unscheduled, keeps finished farm in empty slot, and round-trips backups', () => {
  const [slot1, slot2] = slots
  const finished = servedAll({ seed: 'HARVEST-2' })
  const finishedSave = {
    name: 'Clover',
    createdAt: 1000,
    lastPlayedAt: 2000,
    seed: 'HARVEST-2',
    progress: {
      farm: finished,
      fieldId: 0,
      language: 'typescript',
      code: 'console.log(farm.season);',
      backup: 'console.log(1);',
      otherDrafts: { python: { code: 'print(farm.season)' } },
      programs: [
        { name: 'Worker', language: 'python', code: 'print(1)', fields: [0] },
        { name: 'Shared', helper: true, language: 'python', code: 'def f(): pass', fields: [] },
      ],
      speed: 10,
      follow: false,
    },
  }
  writeFarm(slot1, null, finishedSave)

  const season2Save = createNewSeasonSave(finishedSave, finishedSave.progress, {
    name: 'Clover S2',
    rules: ['compact', 'dry'],
    seed: 'HARVEST-2',
    preserveCreatedAt: false,
  })
  writeFarm(slot2, null, season2Save)

  // Finished farm in slot 1 is completely untouched.
  assert.deepEqual(readFarm(slot1), finishedSave)

  const s2 = readFarm(slot2)
  assert.equal(s2.progress.farm.season, 2)
  assert.deepEqual(s2.progress.farm.rules, ['dry', 'compact'])
  assert.equal(s2.progress.farm.day, 1)
  assert.equal(s2.progress.farm.balance, 1250)
  assert.equal(s2.progress.farm.fields.length, 1)
  assert.equal(s2.progress.farm.served.length, 0)
  assert.deepEqual(s2.progress.farm.seasons, [
    { season: 1, rules: [], days: 88, deliveries: 19, missed: 0 },
  ])
  // Scripts carry over with schedules cleared, helpers intact, drafts preserved.
  assert.deepEqual(
    s2.progress.programs,
    finishedSave.progress.programs.map((p) => ({ ...p, fields: [] })),
  )
  assert.equal(s2.progress.code, finishedSave.progress.code)
  assert.deepEqual(s2.progress.otherDrafts, finishedSave.progress.otherDrafts)
  assert.equal(s2.progress.speed, 10)
  assert.equal(s2.progress.follow, false)

  // Backup and restore round-trips season state and history.
  const backupText = createBackup(slot2, s2)
  const parsed = parseBackup(backupText)
  assert.deepEqual(parsed, s2)
  writeFarm(slot2, s2, null)
  restoreBackup(slot2, parsed, false)
  assert.equal(readFarm(slot2).progress.farm.season, 2)
  assert.deepEqual(readFarm(slot2).progress.farm.rules, ['dry', 'compact'])
  assert.deepEqual(readFarm(slot2).progress.farm.seasons, s2.progress.farm.seasons)

  // More events rule sets MAX_EVENTS (3/week), and a later season without it drops back to DEFAULT_EVENTS (2/week).
  const s2Events = createNewSeasonSave(finishedSave, finishedSave.progress, {
    name: 'Stormy',
    rules: ['events'],
    seed: 'HARVEST-2',
    preserveCreatedAt: false,
  })
  assert.equal(s2Events.events, MAX_EVENTS)
  assert.equal(s2Events.progress.farm.events?.perSeason, MAX_EVENTS)
  const s2Finished = {
    ...s2Events,
    progress: {
      ...s2Events.progress,
      farm: { ...s2Events.progress.farm, served: offers.map((o) => o.id), deliveries: offers.length },
    },
  }
  const s3Calm = createNewSeasonSave(s2Finished, s2Finished.progress, {
    name: 'Stormy S3',
    rules: ['dry'],
    seed: 'HARVEST-2',
    preserveCreatedAt: false,
  })
  assert.equal(s3Calm.events, DEFAULT_EVENTS)
  assert.equal(s3Calm.progress.farm.events?.perSeason, DEFAULT_EVENTS)

  // Resetting a Season 2+ farm keeps its season, rules, event frequency and prior history,
  // while dropping any current-season completion record so the reset save remains valid.
  const s2Won = {
    ...s2Events.progress.farm,
    day: 95,
    served: offers.map((o) => o.id),
    deliveries: offers.length,
    seasons: [
      ...s2Events.progress.farm.seasons,
      { season: 2, rules: ['events'], days: 95, deliveries: offers.length, missed: 0 },
    ],
  }
  const s2Reset = resetFarm(s2Won)
  assert.equal(s2Reset.day, 1)
  assert.equal(s2Reset.balance, 1250)
  assert.equal(s2Reset.served.length, 0)
  assert.equal(s2Reset.season, 2)
  assert.deepEqual(s2Reset.rules, ['events'])
  assert.equal(s2Reset.events?.perSeason, MAX_EVENTS)
  assert.deepEqual(s2Reset.seasons, s2Events.progress.farm.seasons)
  assert.equal(validSeasonState(s2Reset, offers.length), true)
  const resetSave = { ...s2Events, progress: { ...s2Events.progress, farm: s2Reset } }
  assert.deepEqual(parseFarm(JSON.stringify(resetSave)).progress.farm.seasons, s2Reset.seasons)

  // Resetting a completed Season 1 farm drops its Season 1 record cleanly.
  const s1Won = {
    ...finished,
    seasons: [{ season: 1, rules: [], days: 88, deliveries: 19, missed: 0 }],
  }
  const s1Reset = resetFarm(s1Won)
  assert.equal(s1Reset.seasons, undefined)
  assert.equal(validSeasonState(s1Reset, offers.length), true)

  // Built-in routines water low-moisture rows even on rainy nights under Dry climate.
  let rainyDay = 1
  while (!calendar(rainyDay).rain) rainyDay++
  const dryRainFarm = {
    ...initial(),
    day: rainyDay,
    season: 2,
    rules: ['dry'],
    fields: [
      {
        ...initial().fields[0],
        rows: initial().fields[0].rows.map((r, i) =>
          i === 0 ? { ...sown(r, 'carrot', rainyDay, false), moisture: 10 } : r,
        ),
      },
    ],
  }
  for (const lang of ['python', 'typescript']) {
    for (const sampleName of ['Daily routine', 'Prepare for events']) {
      const steps = run(dryRainFarm, samplesFor(lang)[sampleName], { language: lang })
      assert.equal(
        steps.at(-1).state.fields[0].rows[0].moisture,
        100,
        `${sampleName} (${lang}) should water row below rain coverage under Dry climate`,
      )
    }
  }

  // Validation rejects invalid season states.
  assert.equal(validSeasonState({ ...initial(), rules: ['dry'] }, offers.length), false)
  assert.equal(validSeasonState({ ...initial(), season: 2, rules: [] }, offers.length), false)
  assert.equal(
    validSeasonState({ ...initial(), season: 2, rules: ['dry', 'dry'] }, offers.length),
    false,
  )
  assert.equal(
    validSeasonState({ ...initial(), season: 2, rules: ['unknown'] }, offers.length),
    false,
  )
  assert.equal(
    validSeasonState({ ...initial(undefined, DEFAULT_EVENTS), season: 2, rules: ['events'] }, offers.length),
    false,
  )
  assert.equal(
    validSeasonState({ ...initial(undefined, MAX_EVENTS), season: 2, rules: ['events'] }, offers.length),
    true,
  )
  assert.throws(() =>
    createNewSeasonSave(finishedSave, finishedSave.progress, {
      name: 'Clover',
      rules: [],
      preserveCreatedAt: true,
    }),
  )

  // Mastery tracks cleared rules and Master Season when all 5 rules are cleared together.
  const mastery = seasonMastery([
    { season: 1, rules: [], days: 90, deliveries: 19, missed: 0 },
    { season: 2, rules: ['dry', 'upkeep'], days: 110, deliveries: 19, missed: 0 },
    { season: 3, rules: [...seasonRuleIds], days: 150, deliveries: 19, missed: 0 },
  ])
  assert.equal(mastery.completed, 3)
  assert.equal(mastery.bestRuleCount, seasonRuleIds.length)
  assert.equal(mastery.mastered, true)
  assert.deepEqual(mastery.clearedRules, [...seasonRuleIds])
})

test('Each individual rule (dry, upkeep, market, events) is winnable across all 19 buyers', () => {
  for (const rule of ['dry', 'upkeep', 'market', 'events']) {
    const events = rule === 'events' ? MAX_EVENTS : DEFAULT_EVENTS
    let farm = { ...initial(undefined, events), season: 2, rules: [rule] }
    while (farm.served.length < offers.length && farm.day < 200) farm = playMorning(farm)
    assert.equal(farm.served.length, offers.length, `${rule} stalled at ${farm.served.length}/19`)
    assert.equal(farm.missed, 0)
    const records = recordedSeasons(farm, offers.length)
    assert.equal(records.length, 1)
    assert.equal(records[0].season, 2)
    assert.deepEqual(records[0].rules, [rule])
    assert.ok(records[0].days >= 1 && records[0].days <= farm.day)
    assert.equal(records[0].missed, 0)
  }
})

test('Hardest combination (all 5 rules together) is winnable with real compact scripts, and TS matches Python', () => {
  // Verify compact token budgets in both languages.
  assert.ok(codeSize(compactScripts.python.worker, 'python') <= COMPACT_LIMIT.python)
  assert.ok(codeSize(compactScripts.python.trade, 'python') <= COMPACT_LIMIT.python)
  assert.ok(codeSize(compactScripts.typescript.worker, 'typescript') <= COMPACT_LIMIT.typescript)
  assert.ok(codeSize(compactScripts.typescript.trade, 'typescript') <= COMPACT_LIMIT.typescript)
  assert.equal(codeLimit({ rules: ['compact'] }, 'python'), COMPACT_LIMIT.python)
  assert.equal(codeLimit({ rules: ['compact'] }, 'typescript'), COMPACT_LIMIT.typescript)

  // Verify Python and TypeScript compact scripts agree identically on early mornings under all 5 rules.
  const startAll = { ...initial(undefined, MAX_EVENTS), season: 2, rules: [...seasonRuleIds] }
  let py = run(startAll, compactScripts.python.worker, { language: 'python' }).at(-1).state
  let ts = run(startAll, compactScripts.typescript.worker, { language: 'typescript' }).at(-1).state
  assert.deepEqual(ts, py)
  for (let d = 0; d < 6; d++) {
    py = run(py, 'farm.wait(1)', {
      language: 'python',
      programs: [{ name: 'W', fields: [0], language: 'python', code: compactScripts.python.worker }],
    }).at(-1).state
    ts = run(ts, 'farm.wait(1)', {
      language: 'typescript',
      programs: [
        { name: 'W', fields: [0], language: 'typescript', code: compactScripts.typescript.worker },
      ],
    }).at(-1).state
    assert.deepEqual(ts, py)
  }

  // Full 19-buyer automated playthrough with all 5 rules active simultaneously in Python.
  const { worker, trade } = compactScripts.python
  let farm = startAll
  function morning(code = worker) {
    const pre = run(farm, trade, { language: 'python' })
    if (pre.length) farm = pre.at(-1).state
    const steps = run(farm, 'farm.wait(1)', {
      language: 'python',
      programs: [{ name: 'Worker', fields: farm.fields.map((f) => f.id), language: 'python', code }],
    })
    assert.deepEqual(
      steps.filter((s) => s.error).map((s) => s.message),
      [],
      'Day ' + farm.day,
    )
    farm = steps.at(-1).state
    const post = run(farm, trade, { language: 'python' })
    if (post.length) farm = post.at(-1).state
  }
  function earn(cash) {
    for (let i = 0; farm.balance < cash && i < 120; i++) morning()
    assert.ok(farm.balance >= cash, `Expected $${cash}, had $${farm.balance} on day ${farm.day}`)
  }
  function machines(...kinds) {
    for (const kind of kinds) {
      earn(harvesterPrices[kind] + (farm.fields.length === 1 ? 900 : 2500))
      farm = buyHarvester(farm, kind)
    }
  }
  function order(id) {
    const offer = offers.find((o) => o.id === id)
    for (let i = 0; unavailable(farm, offer) && i < 40; i++) morning()
    farm = accept(farm, id)
    const due = farm.contract.due
    const before = farm.deliveries
    while (farm.deliveries === before && farm.day <= due) {
      if (id === 'supermarket' && farm.contract && farm.served.includes(id)) break
      morning()
    }
    if (id === 'supermarket' && farm.served.includes(id) && farm.contract) farm = cancel(farm)
    assert.ok(farm.served.includes(id), `Failed ${id} on day ${farm.day}`)
  }
  const buy = (fid, ...items) => {
    for (const item of items)
      if (!quote(farm, farm.fields[fid], item).reason) farm = purchase(farm, fid, item)
  }

  farm = run(farm, worker, { language: 'python' }).at(-1).state
  while (!farm.served.includes('bakery')) morning()
  order('stand')
  machines('carrot')
  order('bistro')
  earn(2000)
  buy(0, 'silo')
  earn(3000)
  buy(0, 'field')
  order('grocer')
  order('grain')
  earn(2500)
  farm = build(farm, 'flour')
  while (
    farm.plants.flour.incoming +
      farm.plants.flour.inputs +
      farm.plants.flour.stock +
      farm.plants.flour.queue[0] <
      6 &&
    farm.stock.wheat < 12
  )
    morning()
  order('baker')
  earn(5500)
  buy(0, 'field')
  for (const f of farm.fields) {
    earn(1800)
    buy(f.id, 'wide')
  }
  earn(4500)
  buy(0, 'greenhouse')
  machines('sunflower', 'corn')
  order('cooperative')
  order('maltster')
  machines('sieve', 'pea')
  earn(2500)
  buy(0, 'lifter')
  order('kitchen')
  machines('tomato', 'lettuce')
  order('salad')
  order('paddy')
  const cornCode = worker.replace(
    "crop = next((c for c in av if farm.sowing_need(c)), max([c for c in av if c not in 'strawberry grape apple'] or av, key=farm.margin))",
    'crop = Crop.Corn',
  )
  assert.ok(codeSize(cornCode, 'python') <= COMPACT_LIMIT.python)
  for (let i = 0; i < 3; i++) morning(cornCode)
  order('supermarket')
  earn(4500)
  buy(1, 'greenhouse')
  order('distributor')
  buy(0, 'warehouse')
  order('distributor')
  machines('beet')
  earn(7000)
  farm = build(farm, 'oil')
  farm = build(farm, 'sugar')
  order('pantry')
  machines('cotton')
  earn(7000)
  buy(0, 'picker')
  farm = build(farm, 'fabric')
  order('tailor')
  if (farm.balance < 22800) order('distributor')
  earn(22800)
  buy(0, 'farm')
  for (const f of farm.fields) buy(f.id, 'wide', 'turbo')
  while (calendar(farm.day, farm.seed).season !== 'spring') morning()
  order('port')
  while (calendar(farm.day, farm.seed).season !== 'autumn') morning()
  earn(40000)
  buy(0, 'farm')
  for (const f of farm.fields) buy(f.id, 'wide', 'turbo')
  buy(1, 'lifter')
  buy(1, 'picker')
  // Start in summer so the oats and barley windows overlap the order.
  while (calendar(farm.day, farm.seed).season !== 'summer') morning()
  order('network')
  machines('apple', 'grape', 'strawberry')
  earn(7000)
  farm = build(farm, 'wine')
  while (calendar(farm.day, farm.seed).season !== 'spring') morning()
  order('hotel')
  order('orchard')

  assert.equal(farm.served.length, offers.length)
  assert.equal(farm.missed, 0)
  assert.equal(validSeasonState(farm, offers.length), true)
  assert.equal(farm.seasons.length, 1)
  assert.equal(farm.seasons[0].season, 2)
  assert.deepEqual(farm.seasons[0].rules, [...seasonRuleIds])
  assert.equal(farm.seasons[0].days, farm.day)
  assert.ok(
    farm.seasons[0].deliveries >= offers.length && farm.seasons[0].deliveries <= farm.deliveries,
  )
  assert.equal(farm.seasons[0].missed, 0)
  // BuyerWin shows season number on Season 2+ completion.
  const winHtml = renderToStaticMarkup(
    createElement(BuyerWin, { farm: { ...farm, served: offers.slice(0, 18).map((o) => o.id) }, demo: false, open() {} }),
  )
  assert.ok(!winHtml.includes('buyers supplied'))
})

test('new seasons keep the workspace and unfinished files but remove field assignments', () => {
  const progress = {
    farm: { ...servedAll({}), workspace: true },
    activeFile: 'Worker',
    code: 'print(0)',
    programs: [{ name: 'Worker', code: 'print(1)', draft: 'print(', fields: [0] }],
    speed: 5,
    follow: true,
  }
  const save = { name: 'Clover', createdAt: 1, lastPlayedAt: 2, progress }
  const next = createNewSeasonSave(save, progress, { name: 'Clover', rules: ['dry'] }).progress
  assert.equal(next.farm.workspace, true)
  assert.equal(next.activeFile, 'Worker')
  assert.deepEqual(next.programs, [{ ...progress.programs[0], fields: [] }])
  assert.equal(resetFarm(next.farm).workspace, undefined)
})
