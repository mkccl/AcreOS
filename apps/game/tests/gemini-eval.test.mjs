import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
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
import { fileKey, mainFile } from '../src/game/coachPrompt.ts'
import { reportLimit } from '../src/game/coachReport.ts'
import { retryFailureLimit } from '../src/game/coachRetry.ts'
import { defaultModel } from '../src/game/geminiTransport.server.ts'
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

test('debug scenarios continue from the expected harvest', async () => {
  for (const [id, crates] of [
    ['debug-py-slice', 3],
    ['debug-ts-odd-skip', 3],
    ['debug-py-short-route', 0],
  ]) {
    const { check, referenceFix } = built(id)
    assert.equal((await check(referenceFix)).progress, `${crates} of 6 crates → 6 of 6`)
  }
  assert.match(built('debug-py-slice').context.code, /field\.rows\[::2\]/)
  assert.match(built('debug-ts-odd-skip').context.code, /row\.index % 2 === 1/)
  assert.match(built('debug-py-short-route').context.code, /tractor\.route\[:4\]/)
  const { rows, columns } = reportOf('debug-py-short-route')
  const done = columns.split(',').indexOf('completedSections')
  assert.equal(rows.length, 6)
  for (const row of rows) assert.equal(row[done].length, 4)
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
  assert.equal(calls[1].input.script, context.code)
})

test('a fix that fails the post-condition is retried once and then fails', async () => {
  const id = 'farm-py-harvester-missing-work'
  const { calls, send } = fakeGemini(built(id).brokenFix)
  const result = await evaluateScenario(scenario(id), runners, { key: 'test', send })
  assert.equal(result.outcome, 'fail')
  assert.equal(calls.length, 2)
  assert.match(calls[1].input.failedFix.failure, /harvest the ripe wheat/)
  assert.ok(calls[1].input.failedFix.failure.length <= retryFailureLimit)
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
