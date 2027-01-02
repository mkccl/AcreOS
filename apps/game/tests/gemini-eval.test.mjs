import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  evaluateScenario,
  evalScenarios,
  inProcessPlanner,
  judge,
  main,
  parseOptions,
  percentile,
  selectScenarios,
  summarize,
  timedPlanner,
} from '../benchmarks/gemini-eval.mjs'
import { validCoachContext } from '../src/game/coachContext.ts'
import { coachDemoProgress, debugPresets } from '../src/game/coachDemo.ts'
import { coachInput, coachPrompt, fileKey, mainFile } from '../src/game/coachPrompt.ts'
import { reportLimit } from '../src/game/coachReport.ts'
import { retryFailureLimit } from '../src/game/coachRetry.ts'
import { defaultModel } from '../src/game/geminiTransport.server.ts'
import { guestContext, guestRequest } from '../src/game/guestCoach.ts'
import { languages } from '../src/game/language.ts'
import { planRequest } from '../src/game/planRequest.ts'
import { timeline } from '../src/game/playback.ts'
import { practiceGuide } from '../src/game/practice/coachGuide.ts'
import { coachNotes } from '../src/game/practice/coachNotes.ts'
import { lessons } from '../src/game/practice/lessons.ts'
import { runners } from './fixtures/scriptWorker.mjs'

// Every request in this file goes to a fake transport.
const realFetch = globalThis.fetch
const strays = []
globalThis.fetch = async (url) => {
  strays.push(String(url))
  throw Error('Unexpected network request')
}
after(() => {
  globalThis.fetch = realFetch
  assert.deepEqual(strays, [])
})

const expected = {
  'debug-py-slice': ['debug', 'python'],
  'debug-ts-odd-skip': ['debug', 'typescript'],
  'debug-py-short-route': ['debug', 'python'],
  'practice-py-sections': ['practice', 'python'],
  'practice-ts-water': ['practice', 'typescript'],
  'practice-py-helper': ['practice', 'python'],
  'practice-ts-harvest': ['practice', 'typescript'],
  'practice-py-deadline': ['practice', 'python'],
  'practice-ts-fleet': ['practice', 'typescript'],
  'farm-py-called-wrong-spot': ['farm', 'python'],
  'farm-ts-mixed-called-job': ['farm', 'typescript'],
  'farm-py-unlinked-job': ['farm', 'python'],
  'farm-py-harvester-missing-work': ['farm', 'python'],
  'farm-ts-plant-bare-soil': ['farm', 'typescript'],
  'farm-py-tool-swap-without-detach': ['farm', 'python'],
}

const scenario = (id) => evalScenarios.find((s) => s.id === id)
const cache = new Map()
function built(id) {
  if (!cache.has(id)) cache.set(id, scenario(id).build(runners))
  return cache.get(id)
}
const reportOf = (id) => JSON.parse(built(id).context.report)

test('the suite has 15 distinct scenarios across categories and languages', () => {
  assert.equal(evalScenarios.length, 15)
  assert.equal(new Set(evalScenarios.map((s) => s.id)).size, 15)
  assert.deepEqual(
    Object.fromEntries(evalScenarios.map((s) => [s.id, [s.category, s.language]])),
    expected,
  )
  for (const s of evalScenarios) {
    assert.ok(s.description.trim())
    assert.equal(typeof s.build, 'function')
  }
})

for (const { id, category, language } of evalScenarios) {
  test(`${id}: valid request, failing starter and passing reference fix`, async () => {
    const { context, check, verify, brokenFix, referenceFix } = built(id)
    assert.equal(context.language, language)
    assert.equal(context.image, '')
    assert.equal(context.code, brokenFix.code)
    assert.ok(context.report.length <= reportLimit)
    const report = JSON.parse(context.report)
    assert.ok(Array.isArray(report.rows) && report.rows.length > 0)
    if (category === 'farm') assert.ok(validCoachContext(context.context))
    else assert.equal(context.context, undefined)

    if (category === 'practice') {
      const lesson = lessons.find((l) => l.id === context.exercise)
      assert.ok(lesson && id.endsWith('-' + lesson.id))
      assert.equal(context.code, lesson.starter[language])
      assert.equal(report.lastAttempt.outcome, 'finished')
      assert.equal(report.lastAttempt.solved, false)
    } else {
      assert.equal(context.exercise, undefined)
      assert.ok(report.run, 'the report describes the broken run')
    }

    const broken = await check(brokenFix)
    assert.ok(!broken.passed || !verify(broken.totals, broken), 'the broken script must fail')
    if (category !== 'farm') assert.equal(broken.passed, false)

    const fixed = await check(referenceFix)
    assert.equal(fixed.passed, true, fixed.failure)
    assert.equal(verify(fixed.totals, fixed), true)
    assert.deepEqual(fixed.totals.errors, [])
    assert.deepEqual(fixed.added, [])
  })
}

const debugCases = [
  { id: 'debug-py-slice', preset: 'skipped', crates: 3, worked: [1, 3, 5] },
  { id: 'debug-ts-odd-skip', preset: 'skipped', crates: 3, worked: [1, 3, 5] },
  { id: 'debug-py-short-route', preset: 'sections', crates: 0, worked: [1, 2, 3, 4, 5, 6] },
]
const presetCode = (preset, language) =>
  debugPresets.find((p) => p.id === preset).starters[language]

test('debug scenarios continue from the expected harvest', async () => {
  for (const { id, crates } of debugCases) {
    const { check, referenceFix } = built(id)
    const fixed = await check(referenceFix)
    assert.equal(fixed.progress, `${crates} of 6 crates → 6 of 6`)
    assert.equal(fixed.totals.crates, 6 - crates)
  }
  assert.match(built('debug-py-slice').context.code, /field\.rows\[::2\]/)
  assert.match(built('debug-ts-odd-skip').context.code, /row\.index % 2 === 1/)
  const short = presetCode('sections', 'python')
  assert.match(short, /tractor\.route\[:4\]/)
  assert.equal(built('debug-py-short-route').referenceFix.code, short.replace('[:4]', ''))
  const { rows, columns } = reportOf('debug-py-short-route')
  const names = columns.split(',')
  assert.equal(rows.length, 6)
  for (const row of rows) {
    assert.equal(row[names.indexOf('state')], 'ripe')
    const done = row[names.indexOf('completedSections')].length
    assert.ok(done > 0 && done < 5)
  }
  assert.equal(rows[0][names.indexOf('completedSections')].length, 4)
})

test('debug scenarios send the guest request for a real /debug preset', async () => {
  assert.deepEqual(
    debugCases.map((c) => c.id),
    selectScenarios({ filter: 'debug' }).map((s) => s.id),
  )
  for (const { id, preset, crates, worked } of debugCases) {
    const { language } = scenario(id)
    const { context } = built(id)
    const code = presetCode(preset, language)
    const before = coachDemoProgress(preset).farm
    const planned = await inProcessPlanner(runners)(
      planRequest({ code, language, farm: structuredClone(before), fieldId: 0, programs: [] }),
    )
    const steps = timeline(before, planned.steps).map((clip) => clip.step)
    const after = steps.at(-1).state
    const logs = ['Running ' + languages[language].file + '…', ...steps.map((s) => s.message)]
    const history = {
      code,
      fieldId: 0,
      scheduled: false,
      outcome: 'finished',
      before,
      after,
      steps,
    }
    const request = guestRequest(
      after,
      language,
      code,
      '',
      logs.map((text) => ({ text })),
      history,
    )
    assert.equal(request.scenario, 'debug')
    assert.deepEqual(context, guestContext(JSON.parse(JSON.stringify(request))), id)

    assert.deepEqual(Object.keys(context).sort(), ['code', 'image', 'language', 'report'])
    const report = reportOf(id)
    assert.deepEqual(report.run, {
      outcome: 'finished',
      field: 'North Field',
      steps: steps.length,
      rowsWorked: worked,
    })
    assert.equal(report.stock.wheat ?? 0, crates)
    assert.equal(report.error, '')
    assert.equal(report.last.length, 8)
  }
})

test('multi-file fixes replace the called file', async () => {
  for (const [id, file, role] of [
    ['farm-py-called-wrong-spot', 'Whole field', 'global'],
    ['farm-ts-mixed-called-job', 'Cultivate', 'field'],
  ]) {
    const { context, check, referenceFix } = built(id)
    assert.equal(referenceFix.file, file)
    assert.equal(context.context.role, role)
    assert.equal(context.context.fault.file, file)
    const called = context.context.files.find((f) => f.name === file)
    assert.equal(called.language, 'python')
    assert.equal(called.role, 'tractor')
    const still = await check({ code: called.code, file })
    assert.equal(still.passed, false)
    assert.match(still.error, new RegExp(file))
  }
  const spot = built('farm-py-called-wrong-spot')
  assert.match(spot.context.context.files[0].code, /parking\.get\(7\)/)
  assert.match(spot.referenceFix.code, /parking\.get\(3\)/)
  // Without its target the same code would run in the TypeScript caller.
  const mixed = built('farm-ts-mixed-called-job')
  assert.equal((await mixed.check({ code: mixed.referenceFix.code })).passed, false)
})

test('farm scenarios use their roles and reject fixes that miss the point', async () => {
  const roles = Object.fromEntries(
    evalScenarios
      .filter((s) => s.category === 'farm')
      .map((s) => [s.id, built(s.id).context.context.role]),
  )
  assert.deepEqual(Object.values(roles), [
    'global',
    'field',
    'field',
    'harvester',
    'global',
    'tractor',
  ])
  const unlinked = built('farm-py-unlinked-job')
  assert.match(unlinked.context.code, /machines\.tractor\(\)\.run\("Till"\)/)
  assert.equal(unlinked.context.context.machines[0].scripts[0].name, 'Whole field')

  for (const { id, language, category } of evalScenarios) {
    if (category !== 'farm') continue
    const idle = await judge(built(id), {
      code: language === 'python' ? 'print(1)' : 'console.log(1);',
    })
    assert.equal(idle.result.passed, true, idle.failure)
    assert.equal(idle.passed, false)
    assert.match(idle.failure, /missed the goal/)
  }

  // Cultivating alone works rows but plants nothing.
  const swap = built('farm-py-tool-swap-without-detach')
  const half = await judge(swap, {
    code: swap.brokenFix.code.split('\n\n')[0] + '\ntractor.park()',
  })
  assert.equal(half.result.totals.rows, 1)
  assert.equal(half.passed, false)
})

test('building a scenario twice gives the same request', () => {
  const id = 'farm-py-called-wrong-spot'
  assert.deepEqual(scenario(id).build(runners).context, built(id).context)
})

const tractorApi = (language) => [
  'field.rows',
  'row.state',
  'tractor.move(row)',
  'tractor.route',
  'tractor.work()',
  'tractor.park()',
  language === 'python' ? 'tractor.drive_to_field()' : 'tractor.driveToField()',
  language === 'python' ? 'tractor.can_work(' : 'tractor.canWork(',
]
const debugRules = [
  /Attachment\.Harvester is already attached/,
  /tractor\.work\(\) harvests the section just crossed/,
  /completedSections/,
  /one-line edit/,
  /Do not replace it with farm\.harvest\(\)/,
]
const yardApi = [
  'parking.get(',
  'tractor.attach()',
  'tractor.park(spot)',
  'tractor.detach()',
  'tractor.tool',
  'tractor.cultivate(row)',
  'tractor.plant(row, ',
  'field.drill',
]
const yardRules = [
  /report\.tool_spots gives the spot number/,
  /While the tractor holds a tool, tractor\.attach\(\) fails/,
  /first return the held tool with tractor\.park\(number\) and tractor\.detach\(\), and only then move/,
  /requires RowState\.Tilled\. Cultivate RowState\.Soil with the cultivator first/,
]
const practiceApi = [
  'tractor.cultivate(row)',
  'tractor.plant(row, ',
  'tractor.harvest(row)',
  'tractor.water(row)',
  'Attachment.Cultivator',
  'Attachment.Seeder',
  'Attachment.Harvester',
  'Attachment.Sprayer',
]

// What each scenario's prompt has to contain for a first-try fix.
const promptNeeds = {
  'debug-py-slice': { api: tractorApi('python'), rules: debugRules },
  'debug-ts-odd-skip': { api: tractorApi('typescript'), rules: debugRules },
  'debug-py-short-route': { api: [...tractorApi('python'), 'row.completed'], rules: debugRules },
  'practice-py-sections': {
    api: [...tractorApi('python'), 'field.sections', 'tractor.move(Direction.Right)'],
    rules: [/set its count to field\.sections/],
    lacks: [/Use a loop over tractor\.route/],
  },
  'practice-ts-water': {
    api: [...tractorApi('typescript'), 'row.needsWater', 'row.moisture'],
    rules: [/tractor\.water\(row\) water the section/, /guard them with row\.needsWater/],
  },
  'practice-py-helper': {
    api: [...tractorApi('python'), 'tractor.work(row, ', 'Crop.Carrot'],
    rules: [/Without a crop argument tractor\.work\(row\) plants Crop\.Wheat/, /None raises/],
  },
  'practice-ts-harvest': {
    api: [...tractorApi('typescript'), 'tractor.workPair(row', 'field.wide', 'farm.deliver()'],
    rules: [/Call tractor\.workPair\(row\) after each horizontal move/],
    lacks: [/second machine/],
  },
  'practice-py-deadline': {
    api: [
      ...tractorApi('python'),
      'farm.shortage(',
      'farm.sow_by(',
      'farm.sleep(',
      'farm.deliver()',
      'farm.can_deliver',
      'tractor.tool',
    ],
    rules: [/another wave of cultivating, planting, waiting and harvesting is expected/],
    lacks: [/repeated statements/],
  },
  'practice-ts-fleet': {
    api: [
      ...tractorApi('typescript'),
      'farm.need(',
      'farm.shortage(',
      'farm.sowBy(',
      'farm.sleep(',
      'farm.deliver()',
      'row.isReady',
    ],
    rules: [/farm\.shortage\(crop\) subtracts them/],
  },
  'farm-py-called-wrong-spot': {
    api: [...tractorApi('python'), ...yardApi, 'machines.tractor().run('],
    rules: [...yardRules, /fault, when present/],
  },
  'farm-ts-mixed-called-job': {
    api: [...tractorApi('python'), ...yardApi, 'machines.tractor().run(', 'field.hasSoil'],
    rules: [...yardRules, /called files that are a tractor job in Python/],
  },
  'farm-py-unlinked-job': {
    api: ['machines.tractor().run(', 'machines.tractor().scripts', 'field.has_soil'],
    rules: [/exact name or id listed in that machine's scripts/],
  },
  'farm-py-harvester-missing-work': {
    api: [
      'harvester.drive_to_field()',
      'harvester.move(row)',
      'harvester.route',
      'harvester.work()',
      'harvester.park()',
    ],
    rules: [/Moving alone harvests nothing/, /keep that loop/],
  },
  'farm-ts-plant-bare-soil': {
    api: [...tractorApi('typescript'), ...yardApi, 'Crop.Wheat'],
    rules: yardRules,
  },
  'farm-py-tool-swap-without-detach': {
    api: [...tractorApi('python'), ...yardApi, 'Crop.Wheat'],
    rules: yardRules,
  },
}

function promptFor({ language, report, context, exercise }) {
  const guide = exercise === undefined ? undefined : practiceGuide(exercise, language)
  return coachPrompt(language, report, context, guide)
}

// Every command named in the headings of an API listing.
const listed = (guide) =>
  new Set(
    guide
      .split('\n')
      .filter((line) => line.includes(' — '))
      .flatMap((line) => line.split(' — ')[0].split(/ · | → /))
      .map((part) => part.split(/[\s(]/)[0]),
  )

test('every scenario prompt holds the API and rules its fix needs', () => {
  assert.deepEqual(Object.keys(promptNeeds), Object.keys(expected))
  for (const { id, category } of evalScenarios) {
    const { context, referenceFix } = built(id)
    const { api, rules, lacks = [] } = promptNeeds[id]
    const prompt = promptFor(context)
    const split = prompt.indexOf('API guide:\n')
    assert.ok(split > 0, id)
    // Practice prompts quote the starter script, so look for commands in the guide only.
    const instructions = prompt.slice(0, split)
    const guide =
      prompt.slice(split).split('\nExample:\n')[0] +
      (prompt.split('Additional API for them:\n')[1] ?? '')
    const wanted = category === 'practice' ? [...api, ...practiceApi] : api
    for (const name of wanted) assert.ok(guide.includes(name), `${id} lacks ${name}`)
    for (const rule of rules)
      assert.ok(
        rule.test(instructions) || rule.test(prompt.split('\nExample:\n')[1] ?? ''),
        `${id} lacks ${rule}`,
      )
    for (const rule of lacks) assert.ok(!rule.test(prompt), `${id} has ${rule}`)

    const known = listed(guide)
    for (const [, name] of referenceFix.code.matchAll(
      /\b((?:farm|tractor|harvester|field|weather|row|parking|Crop)\.\w+)/g,
    ))
      assert.ok(known.has(name), `${id}: the guide does not list ${name}`)

    const input = coachInput(context.code, context.report, context.context)
    assert.equal(input.script, context.code)
    assert.equal(input.game, context.report)
  }
})

test('debug prompts offer a harvest example that passes the goal', async () => {
  for (const { id, category } of evalScenarios) {
    if (category !== 'debug') continue
    const { context, check } = built(id)
    const prompt = promptFor(context)
    assert.ok(!listed(prompt).has('farm.harvest'), id)
    const result = await check({ code: prompt.split('\nExample:\n')[1] })
    assert.equal(result.passed, true, result.failure)
  }
})

test('practice guides list every command in both languages', () => {
  const camel = (name) => name.replace(/_([a-z])/g, (_, c) => c.toUpperCase())
  const core = `tractor.cultivate tractor.plant tractor.water tractor.harvest tractor.work_pair
    tractor.can_work tractor.park tractor.tool row.needs_water row.crates field.sections
    farm.minutes_left`.split(/\s+/)
  for (const lesson of lessons) {
    const delivers = coachNotes[lesson.id].needs?.includes('deliver')
    for (const language of ['python', 'typescript']) {
      const guide = practiceGuide(lesson.id, language)
      const known = listed(guide.api.map(([key, text]) => key + ' — ' + text).join('\n'))
      const wanted = delivers ? [...core, 'farm.shortage', 'farm.sow_by', 'farm.can_deliver'] : core
      for (const name of wanted)
        assert.ok(known.has(language === 'python' ? name : camel(name)), `${lesson.id} ${name}`)
      const text = [guide.intro, guide.fix, guide.rules, ...guide.api.flat()].join('\n')
      assert.doesNotMatch(text, /\{\w+\}|second machine|Direct drill|Rule\.Dry|Buy a sensor/)
    }
  }
})

// Answers each request with the next fix, in the shape Gemini returns.
function fakeGemini(...fixes) {
  const calls = []
  const send = async (url, init) => {
    const body = JSON.parse(init.body)
    const input = JSON.parse(body.contents[0].parts[0].text)
    calls.push({ url, body, input, key: init.headers['x-goog-api-key'] })
    const fix = fixes[Math.min(calls.length, fixes.length) - 1]
    if (fix instanceof Response) return fix
    const index = input.files?.findIndex((f) => f.name === fix.file) ?? -1
    const lesson = {
      ...(input.files && { file: index < 0 ? mainFile : fileKey(index) }),
      note: 'Something went wrong.',
      rows: [],
      line: 0,
      quiz: { question: 'Which?', choices: ['One', 'Two'], correct: 0, explanation: 'Because.' },
      code: fix.code,
    }
    return Response.json({
      candidates: [
        { finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(lesson) }] } },
      ],
      usageMetadata: {
        promptTokenCount: 100,
        thoughtsTokenCount: 30,
        candidatesTokenCount: 20,
        totalTokenCount: 150,
      },
    })
  }
  return { calls, send }
}

test('every reference fix survives the round trip through getAdvice', async () => {
  for (const s of evalScenarios) {
    const { referenceFix, context } = built(s.id)
    const { calls, send } = fakeGemini(referenceFix)
    const result = await evaluateScenario(s, runners, { key: 'test', send })
    assert.equal(result.outcome, 'pass', `${s.id}: ${result.attempts[0].failure}`)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].input.game, context.report)
    assert.equal(result.file, referenceFix.file)
  }
})

test('a failed fix gets one retry that carries the failure', async () => {
  const id = 'farm-py-called-wrong-spot'
  const { context, referenceFix } = built(id)
  const wrong = { code: context.context.files[0].code, file: 'Whole field' }
  const { calls, send } = fakeGemini(wrong, referenceFix)
  const result = await evaluateScenario(scenario(id), runners, { key: 'test', send })
  assert.equal(result.outcome, 'retry')
  assert.equal(result.file, 'Whole field')
  assert.equal(result.tokens.total, 300)
  assert.equal(calls.length, 2)
  assert.equal(calls[0].input.failedFix, undefined)
  assert.deepEqual(calls[1].input.failedFix, {
    file: fileKey(0),
    code: wrong.code,
    failure: result.attempts[0].failure,
  })
  assert.ok(calls[1].input.failedFix.failure.length <= retryFailureLimit)
  assert.equal(calls[1].input.script, context.code)
})

test('a farm fix that runs but misses the post-condition fails without a retry', async () => {
  const id = 'farm-py-harvester-missing-work'
  const { brokenFix, referenceFix } = built(id)
  const verdict = await judge(built(id), brokenFix)
  assert.equal(verdict.result.passed, true)
  assert.equal(verdict.passed, false)

  const { calls, send } = fakeGemini(brokenFix, referenceFix)
  const result = await evaluateScenario(scenario(id), runners, { key: 'test', send })
  assert.equal(result.outcome, 'fail')
  assert.equal(result.passed, false)
  assert.equal(calls.length, 1)
  assert.equal(result.attempts.length, 1)
  assert.equal(result.attempts[0].passed, false)
  assert.equal(result.attempts[0].totals.crates, 0)
  assert.match(result.attempts[0].failure, /harvest the ripe wheat/)
})

test('a farm fix that raises a runtime error gets one retry', async () => {
  const id = 'farm-py-harvester-missing-work'
  const { brokenFix, check } = built(id)
  const crash = { code: 'raise ValueError("The harvester is stuck")' }
  const checked = await check(crash)
  assert.equal(checked.passed, false)

  const { calls, send } = fakeGemini(crash, brokenFix)
  const result = await evaluateScenario(scenario(id), runners, { key: 'test', send })
  assert.equal(result.outcome, 'fail')
  assert.equal(result.passed, false)
  assert.equal(calls.length, 2)
  assert.equal(result.attempts.length, 2)
  assert.match(calls[1].input.failedFix.failure, /The harvester is stuck/)
  assert.equal(calls[1].input.failedFix.failure, checked.failure)
  assert.match(result.attempts[1].failure, /harvest the ripe wheat/)
})

test('a fix that misses its goal on /debug or in practice gets one retry', async () => {
  for (const id of ['debug-py-short-route', 'practice-py-sections']) {
    const { brokenFix, referenceFix, check } = built(id)
    const { calls, send } = fakeGemini(brokenFix, referenceFix)
    const result = await evaluateScenario(scenario(id), runners, { key: 'test', send })
    assert.equal(result.outcome, 'retry', id)
    assert.equal(result.attempts.length, 2)
    assert.equal(calls[1].input.failedFix.failure, (await check(brokenFix)).failure)
  }
})

test('a failed request ends the scenario without a retry', async () => {
  const { calls, send } = fakeGemini(new Response('{}', { status: 400 }))
  const result = await evaluateScenario(evalScenarios[0], runners, { key: 'test', send })
  assert.equal(result.outcome, 'fail')
  assert.equal(calls.length, 1)
  assert.match(result.attempts[0].failure, /http_error \(HTTP 400\)/)
})

test('the summary counts outcomes, latency percentiles and tokens', () => {
  const tokens = { input: 10, cached: null, thinking: 5, output: 5, total: 20 }
  const make = (outcome, ...latencies) => ({
    outcome,
    passed: outcome !== 'fail',
    tokens,
    attempts: latencies.map((latencyMs) => ({ latencyMs })),
  })
  const summary = summarize([
    make('pass', 100),
    make('pass', 200),
    make('retry', 300, 400),
    make('fail', 500),
  ])
  assert.equal(summary.passed, 3)
  assert.equal(summary.failed, 1)
  assert.equal(summary.firstTryRate, 0.5)
  assert.equal(summary.postRetryRate, 0.75)
  assert.equal(summary.p50LatencyMs, 300)
  assert.equal(summary.p95LatencyMs, 500)
  assert.equal(summary.tokens.total, 80)
  assert.equal(percentile([], 50), 0)
})

test('options select scenarios, model and thinking level', () => {
  const options = parseOptions(
    ['--filter', 'debug', '--language=python', '--model', 'm', '--thinking', 'low', '--json'],
    { GEMINI_MODEL: 'env', GEMINI_THINKING_LEVEL: 'high' },
  )
  assert.deepEqual(options, {
    filter: 'debug',
    language: 'python',
    model: 'm',
    thinking: 'low',
    json: true,
    help: false,
  })
  assert.deepEqual(
    selectScenarios(options).map((s) => s.id),
    ['debug-py-slice', 'debug-py-short-route'],
  )
  assert.equal(selectScenarios().length, 15)
  assert.equal(parseOptions([]).model, defaultModel)
  assert.equal(parseOptions([], { GEMINI_MODEL: 'env' }).model, 'env')
  assert.throws(() => parseOptions(['--language', 'ruby']))
  assert.throws(() => parseOptions(['--thinking', 'extreme']))
  assert.throws(() => parseOptions(['--unknown']))
})

async function cli(args, env, send) {
  const out = []
  const err = []
  const code = await main(args, env, {
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    send,
    runners,
    plan: inProcessPlanner(runners),
  })
  return { code, out: out.join('\n'), err: err.join('\n') }
}

test('the runner prints text or JSON and sets the exit code', async () => {
  const { brokenFix, referenceFix } = built('farm-py-called-wrong-spot')
  const args = ['--filter', 'wrong-spot', '--model', 'gemini-4-neon', '--thinking', 'low']
  const gemini = fakeGemini(brokenFix, referenceFix)
  const text = await cli(args, { GOOGLE_API_KEY: 'k' }, gemini.send)
  assert.equal(text.code, 0)
  assert.equal(gemini.calls[0].key, 'k')
  assert.match(gemini.calls[0].url, /gemini-4-neon/)
  assert.equal(gemini.calls[0].body.generationConfig.thinkingConfig.thinkingLevel, 'LOW')
  assert.match(
    text.out,
    /PASS \(retry\).*farm-py-called-wrong-spot.*\d+ ms, tokens 60 thinking \/ 40 output, file Whole field/,
  )
  assert.match(text.out, /Passed 1\/1/)
  assert.match(text.out, /p50 \d+ ms, p95 \d+ ms/)

  const json = await cli([...args, '--json'], { GEMINI_API_KEY: 'k' }, fakeGemini(brokenFix).send)
  assert.equal(json.code, 1)
  const parsed = JSON.parse(json.out)
  assert.equal(parsed.summary.failed, 1)
  assert.equal(parsed.results[0].attempts.length, 2)

  const none = await cli(['--filter', 'nothing-like-this'], { GEMINI_API_KEY: 'k' }, gemini.send)
  assert.equal(none.code, 2)
})

test('running the script without a key exits with 2 and shows usage', () => {
  const env = { ...process.env }
  delete env.GEMINI_API_KEY
  delete env.GOOGLE_API_KEY
  const script = fileURLToPath(new URL('../benchmarks/gemini-eval.mjs', import.meta.url))
  const run = spawnSync(process.execPath, [script], { env, encoding: 'utf8' })
  assert.equal(run.status, 2)
  assert.match(run.stderr, /GEMINI_API_KEY/)
  assert.match(run.stderr, /--filter/)
})

test('the timed planner returns results and stops endless loops', async () => {
  const planner = timedPlanner()
  const hasty = timedPlanner(300)
  try {
    const debug = scenario('debug-py-short-route')
    const { check, referenceFix } = debug.build(runners, planner.plan)
    const good = await check(referenceFix)
    assert.equal(good.passed, true, good.failure)
    const endless = await debug.build(runners, hasty.plan).check({ code: 'while True:\n    pass' })
    assert.equal(endless.passed, false)
    assert.match(endless.error, /Time limit/)
  } finally {
    planner.dispose()
    hasty.dispose()
  }
})

// Stands in for the planner's worker. Each script decides what one worker does.
function fakeWorkers(...scripts) {
  const workers = []
  const spawn = () => {
    const {
      start = (w) => w.emit('message', 'ready'),
      answer = (w) => w.emit('message', { steps: [] }),
    } = scripts[workers.length] ?? {}
    const worker = new EventEmitter()
    worker.terminated = false
    worker.crash = (error) => {
      if (error) worker.emit('error', error)
      worker.emit('exit', 1)
    }
    worker.postMessage = (request) => setImmediate(() => answer(worker, request))
    worker.terminate = async () => {
      worker.terminated = true
      setImmediate(() => worker.emit('exit', 1))
      return 1
    }
    workers.push(worker)
    setImmediate(() => start(worker))
    return worker
  }
  return { workers, spawn }
}
const settleEvents = () => new Promise((resolve) => setImmediate(resolve))
const exited = { steps: [], error: 'Worker exited unexpectedly.' }

test('the timed planner starts a fresh worker after a failed start', async () => {
  const { workers, spawn } = fakeWorkers(
    { start: (w) => w.crash(Error('No runtime')) },
    { start: (w) => w.crash() },
    { start: () => {} },
  )
  const planner = timedPlanner(2500, { startLimit: 200, spawn })
  for (const [i, reason] of [/No runtime/, /exited unexpectedly/, /did not start/].entries()) {
    await assert.rejects(planner.plan({}), reason)
    assert.equal(workers.length, i + 1)
    assert.equal(workers[i].terminated, true)
    assert.deepEqual(workers[i].eventNames(), [])
  }
  assert.deepEqual(await planner.plan({}), { steps: [] })
  assert.deepEqual(await planner.plan({}), { steps: [] })
  assert.equal(workers.length, 4)
  assert.equal(workers[3].listenerCount('message'), 0)
  planner.dispose()
})

test('the timed planner notices at once when its worker dies', async () => {
  const { workers, spawn } = fakeWorkers(
    { answer: (w) => w.crash() },
    { answer: (w) => w.crash(Error('Out of memory')) },
  )
  // A missed exit would wait for this limit.
  const planner = timedPlanner(60_000, { spawn })
  assert.deepEqual(await planner.plan({}), exited)
  assert.equal(workers[0].terminated, true)
  await assert.rejects(planner.plan({}), /Out of memory/)
  assert.equal(workers[1].terminated, true)

  assert.deepEqual(await planner.plan({}), { steps: [] })
  workers[2].crash()
  assert.deepEqual(await planner.plan({}), { steps: [] })
  assert.equal(workers.length, 4)
  // Late exits of replaced workers leave the current one alone.
  await settleEvents()
  workers[0].emit('exit', 1)
  assert.deepEqual(await planner.plan({}), { steps: [] })
  assert.equal(workers.length, 4)
  assert.equal(workers[3].terminated, false)
  planner.dispose()
})
