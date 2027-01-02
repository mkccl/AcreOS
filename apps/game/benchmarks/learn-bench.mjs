// Opt-in live benchmark for the adaptive course at /learn.
// Sends realistic learner cases through adapt() and getHelp() with the real
// simulator engine and live Gemini API (which may be billed).
//
// Run with:
//   GEMINI_API_KEY=... node apps/game/benchmarks/learn-bench.mjs
//   node --env-file=apps/game/.env.local apps/game/benchmarks/learn-bench.mjs --limit 4 --json out.json
import { writeFileSync } from 'node:fs'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { defaultModel, thinkingLevel } from '../src/game/geminiTransport.server.ts'
import { adapt, firstAssignment, getHelp } from '../src/game/learn/adapt.ts'
import { sampleLearners } from '../src/game/learn/samples.ts'
import { buildExercise, generateSpecs, introSpec } from '../src/game/learn/templates.ts'
import { tutorAdapt, tutorHelp } from '../src/game/learn/tutor.server.ts'
import { evidenceOf, grade, runOnce } from '../src/game/learn/verify.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

function parseArgs(argv) {
  let limit = Infinity
  let jsonPath = ''
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--limit') {
      limit = Number(argv[++i])
    } else if (arg.startsWith('--limit=')) {
      limit = Number(arg.slice('--limit='.length))
    } else if (arg === '--json') {
      jsonPath = argv[++i] ?? ''
    } else if (arg.startsWith('--json=')) {
      jsonPath = arg.slice('--json='.length)
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node apps/game/benchmarks/learn-bench.mjs [--limit N] [--json out.json]')
      process.exit(0)
    } else {
      console.error(`Unknown argument: ${arg}`)
      process.exit(2)
    }
  }
  if (limit !== Infinity && (!Number.isInteger(limit) || limit < 1)) {
    console.error('--limit must be a positive integer.')
    process.exit(2)
  }
  return { limit, jsonPath }
}

const { limit, jsonPath } = parseArgs(process.argv.slice(2))
const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
if (!key) {
  console.error('Set GEMINI_API_KEY to run the live /learn benchmark.')
  process.exit(2)
}

const model = process.env.GEMINI_MODEL || defaultModel
const thinking = process.env.GEMINI_THINKING_LEVEL

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

async function plan(request) {
  try {
    const steps = compilePlan(runners, request.code, request.farm, {
      language: request.language,
      fieldId: request.fieldId,
      programs: request.programs,
      fromGarage: request.fromGarage,
      program: request.program,
      machineId: request.machineId,
    })
    return { steps }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

function makeRecord(spec, language, overrides) {
  return {
    spec,
    language,
    outcome: 'solved',
    help: 0,
    runs: 1,
    code: buildExercise(spec).solution[language],
    attempts: [],
    evidence: '',
    gap: '',
    intent: 'start',
    source: 'builtin',
    seconds: 60,
    at: 0,
    ...overrides,
  }
}

function buildCases() {
  const cases = []

  // Both sample learners in Python and TypeScript.
  for (const language of ['python', 'typescript']) {
    for (const learner of sampleLearners) {
      cases.push({
        id: `adapt-sample-${learner.id}-${language}`,
        kind: 'adapt',
        concept: 'conditions',
        language,
        records: [learner.record(language)],
      })
    }
  }

  // Loops shortcut (Python): hard-coded 6 row indices.
  const loopsSpec = introSpec('loops')
  cases.push({
    id: 'adapt-loops-shortcut-python',
    kind: 'adapt',
    concept: 'loops',
    language: 'python',
    records: [
      makeRecord(loopsSpec, 'python', {
        outcome: 'shortcut',
        help: 0,
        runs: 2,
        code: [
          'for i in range(6):',
          '    row = field.rows[i]',
          '    tractor.move(row)',
          '    for step in tractor.route:',
          '        tractor.move(step)',
          '        tractor.cultivate(row)',
        ].join('\n'),
        evidence:
          'The script passed here but missed the goal (6/7 rows) on a different layout of 7 rows.',
      }),
    ],
  })

  // Counters solved with hint (TypeScript): needs variant change or different target.
  const countersSpec = introSpec('counters')
  const countersEx = buildExercise(countersSpec)
  cases.push({
    id: 'adapt-counters-helped-typescript',
    kind: 'adapt',
    concept: 'counters',
    language: 'typescript',
    records: [
      makeRecord(countersSpec, 'typescript', {
        outcome: 'solved',
        help: 2,
        runs: 3,
        code: countersEx.solution.typescript,
        attempts: [
          {
            code: countersEx.starter.typescript,
            summary: 'Planted 1 of 3 carrot rows.',
          },
        ],
      }),
    ],
  })

  // Filters skipped (Python).
  const filtersSpec = introSpec('filters')
  const filtersEx = buildExercise(filtersSpec)
  cases.push({
    id: 'adapt-filters-skipped-python',
    kind: 'adapt',
    concept: 'filters',
    language: 'python',
    records: [
      makeRecord(filtersSpec, 'python', {
        outcome: 'skipped',
        help: 1,
        runs: 2,
        code: filtersEx.starter.python,
        attempts: [
          {
            code: filtersEx.starter.python,
            summary: 'Planted on rows with the wrong soil type.',
          },
        ],
      }),
    ],
  })

  // Sorting clean independent solve (TypeScript) -> advance to while.
  const sortingSpec = introSpec('sorting')
  cases.push({
    id: 'adapt-sorting-advance-typescript',
    kind: 'adapt',
    concept: 'sorting',
    language: 'typescript',
    records: [
      makeRecord(sortingSpec, 'typescript', {
        outcome: 'solved',
        help: 0,
        runs: 1,
      }),
    ],
  })

  // While shortcut (Python): fixed range(3) instead of checking minutes_left.
  const whileSpec = introSpec('while')
  cases.push({
    id: 'adapt-while-shortcut-python',
    kind: 'adapt',
    concept: 'while',
    language: 'python',
    records: [
      makeRecord(whileSpec, 'python', {
        outcome: 'shortcut',
        help: 0,
        runs: 2,
        code: [
          'for i in range(3):',
          '    row = field.rows[i]',
          '    tractor.move(row)',
          '    for step in tractor.route:',
          '        tractor.move(step)',
          '        tractor.cultivate(row)',
          'tractor.park()',
        ].join('\n'),
        evidence:
          'The script passed here but missed the goal (3/4 rows) on a different shift length.',
      }),
    ],
  })

  // Help cases across concepts and both languages.
  const helpSpecs = [
    {
      id: 'help-loops-python',
      spec: introSpec('loops'),
      language: 'python',
      mutate: (ex) => ({
        code: ex.starter.python,
        summary: 'Cultivated 1 of 6 rows. Remaining rows are still soil.',
      }),
    },
    {
      id: 'help-conditions-typescript',
      spec: introSpec('conditions'),
      language: 'typescript',
      mutate: (ex) => ({
        code: ex.solution.typescript.replace('row.needsWater', '!row.needsWater'),
        summary: 'Watered wet rows and skipped dry rows.',
      }),
    },
    {
      id: 'help-counters-python',
      spec: introSpec('counters'),
      language: 'python',
      mutate: (ex) => ({
        code: ex.starter.python,
        summary: 'Planted 1 of 3 carrot rows.',
      }),
    },
    {
      id: 'help-filters-v1-typescript',
      spec: generateSpecs('filters', 1, 'bench', 1)[0],
      language: 'typescript',
      mutate: (ex) => ({
        code: ex.starter.typescript,
        summary: 'Missed tilled rows on matching soil.',
      }),
    },
    {
      id: 'help-sorting-python',
      spec: introSpec('sorting'),
      language: 'python',
      mutate: (ex) => ({
        code: ex.solution.python.replace('reverse=True', 'reverse=False'),
        summary: 'Harvested the lowest-yielding rows instead of the highest.',
      }),
    },
    {
      id: 'help-while-typescript',
      // One minute short of another pass, so forgetting the trip home fails here.
      spec: { ...introSpec('while'), target: 4 },
      language: 'typescript',
      mutate: (ex) => ({
        code: ex.solution.typescript.replace('+ tractor.travelMinutes', ''),
        summary: 'Ran out of shift time before parking at 18:00.',
      }),
    },
  ]

  for (const item of helpSpecs) {
    const exercise = buildExercise(item.spec)
    const { code, summary } = item.mutate(exercise)
    cases.push({
      id: item.id,
      kind: 'help',
      concept: item.spec.concept,
      language: item.language,
      spec: item.spec,
      code,
      summary,
      attempts: [{ code, summary }],
    })
  }

  return cases
}

function percentile(values, p) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
  return sorted[Math.max(0, index)]
}

function sumTokens(logs) {
  const totals = { input: 0, cached: 0, thinking: 0, output: 0, total: 0 }
  for (const log of logs) {
    if (!log.tokens) continue
    totals.input += log.tokens.input ?? 0
    totals.cached += log.tokens.cached ?? 0
    totals.thinking += log.tokens.thinking ?? 0
    totals.output += log.tokens.output ?? 0
    totals.total += log.tokens.total ?? 0
  }
  return totals
}

function createDirectService(logs) {
  const opts = {
    thinking,
    log: (entry) => logs.push(entry),
  }
  return {
    async ask(request) {
      if (request.kind === 'help') {
        const answer = await tutorHelp(request, key, model, fetch, opts)
        return {
          answer,
          retry: (failure) =>
            tutorHelp(request, key, model, fetch, opts, { solution: answer.solution, failure }),
        }
      }
      const answer = await tutorAdapt(request, key, model, fetch, opts)
      return {
        answer,
        retry: (failure) =>
          tutorAdapt(request, key, model, fetch, opts, {
            candidates: answer.candidates,
            failure,
          }),
      }
    },
  }
}

const allCases = buildCases().slice(0, limit)

// Check every fixture in the simulator before spending a call, and send the real results.
const describe = (run) => run.error ?? `${run.progress}. ${run.feedback}`
for (const entry of allCases) {
  const fail = (why) => {
    console.error(`${entry.id}: ${why}`)
    process.exit(2)
  }
  if (entry.kind === 'adapt') {
    const record = entry.records.at(-1)
    const exercise = buildExercise(record.spec)
    const result = await grade(exercise, record.code, record.language, plan)
    const expected = record.outcome === 'skipped' ? 'failed' : record.outcome
    if (result.verdict !== expected) fail(`expected ${expected}, got ${result.verdict}`)
    if (result.verdict === 'shortcut') record.evidence = evidenceOf(result)
    for (const attempt of record.attempts) {
      const run = await runOnce(exercise, attempt.code, record.language, plan)
      if (run.passed) fail('an earlier attempt passes')
      attempt.summary = describe(run)
    }
  } else {
    const run = await runOnce(buildExercise(entry.spec), entry.code, entry.language, plan)
    if (run.passed) fail('the script already passes')
    entry.summary = describe(run)
    entry.attempts = []
  }
}
console.log(
  `Learn benchmark: ${allCases.length} cases | model=${model} | ` +
    `adapt thinking=${thinkingLevel(model, thinking) ?? 'default'} | ` +
    `help thinking=${thinkingLevel(model, thinking || 'low') ?? 'default'}`,
)

const results = []
for (const entry of allCases) {
  const logs = []
  const events = []
  const service = createDirectService(logs)
  const started = Date.now()
  let retried = false
  let accepted = false
  let firstTry = false
  let fallback = ''
  let detail = ''
  let answer = null

  try {
    if (entry.kind === 'adapt') {
      const assignment = await adapt(entry.records, {
        plan,
        service,
        onEvent: (event) => {
          events.push(event)
          if (event.stage === 'retrying') retried = true
        },
      })
      accepted = assignment?.source === 'gemini'
      answer = assignment && {
        gap: assignment.gap,
        reason: assignment.reason,
        spec: assignment.spec,
        solution: assignment.solution,
      }
      firstTry = accepted && !assignment.proof?.retried
      retried = !!assignment?.proof?.retried || retried
      fallback = assignment?.fallback ?? ''
      detail = accepted
        ? `gap="${assignment.gap}" -> ${assignment.spec.concept} v${assignment.spec.variant} (${assignment.spec.crop})`
        : `fallback: ${fallback || 'builtin'}`
    } else {
      const exercise = buildExercise(entry.spec)
      const assignment = {
        ...firstAssignment(entry.spec.concept, entry.language),
        spec: entry.spec,
        solution: exercise.solution[entry.language],
      }
      const help = await getHelp(exercise, assignment, entry.code, entry.summary, entry.attempts, {
        plan,
        service,
        onEvent: (event) => {
          events.push(event)
          if (event.stage === 'retrying') retried = true
        },
      })
      accepted = help.source === 'gemini' && help.solutionSource === 'gemini'
      answer = help
      firstTry = accepted && !retried
      fallback = help.fallback
      detail = accepted
        ? `line=${help.line} rows=[${help.rows.join(',')}] q="${help.question.slice(0, 60)}"`
        : `fallback: ${fallback || 'builtin'}`
    }
  } catch (error) {
    fallback = error instanceof Error ? error.message : String(error)
    detail = `error: ${fallback}`
  }

  const latencyMs = Date.now() - started
  const tokens = sumTokens(logs)
  const status = firstTry ? 'FIRST-TRY' : accepted ? 'AFTER-RETRY' : 'FALLBACK'
  console.log(
    `[${status.padEnd(11)}] ${entry.id.padEnd(36)} ${String(latencyMs).padStart(6)} ms | ` +
      `calls=${logs.length} tok=${tokens.total} (in=${tokens.input} thk=${tokens.thinking} out=${tokens.output}) | ${detail}`,
  )
  results.push({
    id: entry.id,
    kind: entry.kind,
    concept: entry.concept,
    language: entry.language,
    status: firstTry ? 'first_try' : accepted ? 'after_retry' : 'fallback',
    accepted,
    firstTry,
    retried,
    fallback,
    answer,
    latencyMs,
    calls: logs.length,
    tokens,
    events,
    logs,
  })
}

function summarizeGroup(items) {
  const n = items.length || 1
  const firstTryCount = items.filter((r) => r.firstTry).length
  const acceptedCount = items.filter((r) => r.accepted).length
  const fallbackCount = items.filter((r) => !r.accepted).length
  const latencies = items.map((r) => r.latencyMs)
  const tokens = items.reduce(
    (acc, r) => ({
      input: acc.input + r.tokens.input,
      cached: acc.cached + r.tokens.cached,
      thinking: acc.thinking + r.tokens.thinking,
      output: acc.output + r.tokens.output,
      total: acc.total + r.tokens.total,
    }),
    { input: 0, cached: 0, thinking: 0, output: 0, total: 0 },
  )
  return {
    cases: items.length,
    firstTryRate: Number(((firstTryCount / n) * 100).toFixed(1)),
    acceptedAfterRetryRate: Number(((acceptedCount / n) * 100).toFixed(1)),
    fallbackRate: Number(((fallbackCount / n) * 100).toFixed(1)),
    medianLatencyMs: percentile(latencies, 50),
    p90LatencyMs: percentile(latencies, 90),
    medianTotalTokens: percentile(
      items.map((r) => r.tokens.total),
      50,
    ),
    tokens,
  }
}

const summary = {
  overall: summarizeGroup(results),
  adapt: summarizeGroup(results.filter((r) => r.kind === 'adapt')),
  help: summarizeGroup(results.filter((r) => r.kind === 'help')),
}

console.log('\nSummary:')
for (const [label, stats] of Object.entries(summary)) {
  if (!stats.cases) continue
  console.log(
    `  ${label.padEnd(7)} (${stats.cases} cases): ` +
      `first-try ${stats.firstTryRate}% | after-retry ${stats.acceptedAfterRetryRate}% | ` +
      `fallback ${stats.fallbackRate}% | p50 ${stats.medianLatencyMs} ms | p90 ${stats.p90LatencyMs} ms | ` +
      `tokens total=${stats.tokens.total} (in=${stats.tokens.input}, thinking=${stats.tokens.thinking}, out=${stats.tokens.output})`,
  )
}

if (jsonPath) {
  const report = {
    timestamp: new Date().toISOString(),
    model,
    thinking: thinking || null,
    summary,
    results,
  }
  writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n')
  console.log(`Wrote JSON report to ${jsonPath}`)
}
