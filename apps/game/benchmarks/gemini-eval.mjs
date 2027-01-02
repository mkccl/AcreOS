// Opt-in live evaluation of the Gemini coach on 15 broken scripts. Requests may be billed.
// Run with: GEMINI_API_KEY=... node apps/game/benchmarks/gemini-eval.mjs
// or: node --env-file=apps/game/.env.local apps/game/benchmarks/gemini-eval.mjs
// Honors GEMINI_MODEL and GEMINI_THINKING_LEVEL like the server does.
// Importing this module sends nothing. tests/gemini-eval.test.mjs checks the scenarios offline.
import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { coachDemoProgress, debugPresets, harvestGoal } from '../src/game/coachDemo.ts'
import { diagnosis } from '../src/game/coachRequest.ts'
import { retryFailureLimit } from '../src/game/coachRetry.ts'
import { newGame } from '../src/game/farm.ts'
import { createFixCheck } from '../src/game/fixCheck.ts'
import { createFleetFile } from '../src/game/fleetPrograms.ts'
import { getAdvice } from '../src/game/gemini.server.ts'
import { defaultModel, thinkingLevel } from '../src/game/geminiTransport.server.ts'
import { sown } from '../src/game/growing.ts'
import { guestContext, guestRequest } from '../src/game/guestCoach.ts'
import { harvesterNames } from '../src/game/harvesters.ts'
import { isLanguage, languages } from '../src/game/language.ts'
import { harvesterId, tractorId } from '../src/game/machines.ts'
import { compilePlan } from '../src/game/planner.ts'
import { planRequest } from '../src/game/planRequest.ts'
import { timeline } from '../src/game/playback.ts'
import { findExercise, practiceCoach, validPracticeRequest } from '../src/game/practice/coach.ts'
import { practiceContext } from '../src/game/practice/coachGuide.ts'
import { pythonRunner } from '../src/game/python.ts'
import { freshScripts } from '../src/game/starterScripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'

export async function loadRunners() {
  return {
    python: pythonRunner(await loadMicroPython()),
    typescript: await loadTypeScript(),
  }
}

const messageOf = (error) => (error instanceof Error ? error.message : String(error))

function planNow(runners, { code, farm, ...options }) {
  try {
    return { steps: compilePlan(runners, code, farm, options) }
  } catch (error) {
    return { error: messageOf(error) || 'The script failed.' }
  }
}

// Stands in for the browser's script worker.
export const inProcessPlanner = (runners) => async (request) => planNow(runners, request)

const plannerWorker = 'gemini-eval-planner'
const timeLimit = 'Time limit reached. Check your loops and daily scripts.'
const workerExited = 'Worker exited unexpectedly.'
const spawnPlanner = () => new Worker(new URL(import.meta.url), { workerData: plannerWorker })

// The live run tests unknown code. Like the browser, it stops a script that never ends.
// The browser allows 2200 ms per plan. The extra 300 ms cover the worker's messages.
export function timedPlanner(limit = 2500, { startLimit = 10000, spawn = spawnPlanner } = {}) {
  let worker
  let ready
  let busy = false
  function dispose() {
    const current = worker
    worker = undefined
    ready = undefined
    busy = false
    void current?.terminate()
  }
  function start() {
    const current = spawn()
    worker = current
    ready = new Promise((resolve, reject) => {
      const settle = () => {
        clearTimeout(timer)
        current.off('message', loaded)
        current.off('error', fail)
        current.off('exit', exited)
      }
      const loaded = () => {
        settle()
        // A worker that dies between plans is replaced on the next one.
        const lost = () => {
          if (worker === current && !busy) dispose()
        }
        current.on('error', lost)
        current.on('exit', lost)
        resolve()
      }
      const fail = (error) => {
        settle()
        if (worker === current) dispose()
        reject(error)
      }
      const exited = () => fail(Error(workerExited))
      const timer = setTimeout(
        () => fail(Error(`Worker did not start within ${startLimit} ms.`)),
        startLimit,
      )
      current.once('message', loaded)
      current.once('error', fail)
      current.once('exit', exited)
    })
  }
  return {
    dispose,
    async plan(request) {
      if (!worker) start()
      const current = worker
      await ready
      if (worker !== current) return { steps: [], error: workerExited }
      return new Promise((resolve, reject) => {
        const settle = (broken) => {
          clearTimeout(timer)
          current.off('message', done)
          current.off('error', fail)
          current.off('exit', exited)
          if (worker !== current) return
          if (broken) dispose()
          else busy = false
        }
        const done = (reply) => {
          settle(false)
          resolve(reply)
        }
        const fail = (error) => {
          settle(true)
          reject(error)
        }
        const exited = () => {
          settle(true)
          resolve({ steps: [], error: workerExited })
        }
        const timer = setTimeout(() => {
          settle(true)
          resolve({ error: timeLimit })
        }, limit)
        busy = true
        current.once('message', done)
        current.once('error', fail)
        current.once('exit', exited)
        try {
          current.postMessage(request)
        } catch (error) {
          fail(error)
        }
      })
    },
  }
}

// Edits a script and refuses to continue when the source no longer has that text.
function edit(code, from, to) {
  if (!code.includes(from)) throw Error(`Scenario source has no "${from}"`)
  return code.replace(from, to)
}

const endState = (farm, clips) => clips.at(-1)?.state ?? farm

// Plays the player's run the way useSimulation does and keeps what the coach reads.
function playRun(runners, { farm, code, language, programs = [], file, machineId }) {
  const before = structuredClone(farm)
  const planned = planNow(
    runners,
    planRequest({
      code,
      language,
      farm: structuredClone(farm),
      fieldId: 0,
      programs,
      file,
      machineId,
    }),
  )
  const logs = [{ text: 'Running ' + (file ?? languages[language].file) + '…', tone: 'success' }]
  const history = { code, file, machineId, fieldId: 0, scheduled: false, before }
  if (planned.error !== undefined) {
    logs.push({ text: planned.error, tone: 'error' })
    return {
      error: planned.error,
      logs,
      lastRun: { ...history, outcome: 'failed', after: before, steps: [] },
    }
  }
  const steps = timeline(before, planned.steps).map((clip) => clip.step)
  for (const step of steps) {
    const label = step.program
      ? [step.state.fields[step.field].name, step.machineName, step.program]
          .filter(Boolean)
          .join(' · ') + ' · '
      : ''
    const model = step.vehicle?.from.activeHarvester
    const message =
      model && step.machineName
        ? step.message.replace(harvesterNames[model] + ' · ', '')
        : step.message
    const tone = step.error
      ? 'error'
      : ['print', 'deliver', 'rush', 'sell'].includes(step.kind)
        ? 'success'
        : undefined
    logs.push({ text: label + message, tone })
  }
  return {
    error: '',
    logs,
    lastRun: { ...history, outcome: 'finished', after: endState(before, steps), steps },
  }
}

function diagnose({ error, logs, lastRun }, code, language, library) {
  const farm = lastRun.after
  const sim = { farm, field: farm.fields[0], fieldId: 0, logs, lastRun: () => lastRun }
  return diagnosis(sim, code, language, error, '', library).request
}

const goalDecides = () => true

// /debug: the request takes the path of a guest's request, and the fix continues
// on the field the broken run left behind.
function debugScenario(id, presetId, language, description, solve) {
  const preset = debugPresets.find((p) => p.id === presetId)
  if (!preset) throw Error(`Unknown debug preset ${presetId}`)
  const code = preset.starters[language]
  const fix = solve(code)
  return {
    id,
    category: 'debug',
    language,
    description,
    build(runners, plan = inProcessPlanner(runners)) {
      const run = playRun(runners, { farm: coachDemoProgress(presetId).farm, code, language })
      const { logs, lastRun } = run
      const error = run.error || (lastRun.steps.find((step) => step.error)?.message ?? '')
      const context = guestContext(
        guestRequest(lastRun.after, language, code, error, logs, lastRun),
      )
      if (!context) throw Error(`Invalid guest request for ${id}`)
      return {
        context,
        check: createFixCheck(
          { farm: lastRun.after, fieldId: 0, code, language, lastRun },
          plan,
          harvestGoal,
        ),
        verify: goalDecides,
        brokenFix: { code },
        referenceFix: { code: fix },
      }
    },
  }
}

// Practice: every attempt and every test starts on the exercise's own field.
function practiceScenario(id, exerciseId, language, description, solve) {
  return {
    id,
    category: 'practice',
    language,
    description,
    build(runners, plan = inProcessPlanner(runners)) {
      const exercise = findExercise(exerciseId)
      if (!exercise) throw Error(`Unknown exercise ${exerciseId}`)
      const code = exercise.starter[language]
      const before = exercise.start()
      const planned = planNow(
        runners,
        planRequest({
          code,
          language,
          farm: structuredClone(before),
          fieldId: 0,
          programs: exercise.programs?.[language] ?? [],
          practice: true,
        }),
      )
      let attempt
      if (planned.error !== undefined) attempt = { code, error: planned.error }
      else {
        const { steps } = planned
        const after = endState(
          before,
          timeline(before, steps).map((clip) => clip.step),
        )
        attempt = { code, result: exercise.check(after, steps), before, after, steps }
      }
      const coach = practiceCoach(exercise, exercise.start(), code, language, attempt)
      const request = coach.request()
      if (!validPracticeRequest(request)) throw Error(`Invalid practice request for ${id}`)
      return {
        context: practiceContext(request),
        check: createFixCheck({ farm: coach.start, fieldId: 0, code, language }, plan, coach.goal),
        verify: goalDecides,
        brokenFix: { code },
        referenceFix: { code: solve(code) },
      }
    },
  }
}

// freshScripts picks random script IDs. Fixed ones keep every request identical.
function starterLibrary(farm, language = 'python') {
  const { editor, programs } = freshScripts(farm, language)
  const [job] = programs
  const scriptId = '#EVAL23'
  return {
    caller: edit(editor.code, job.scriptId, scriptId),
    job: { ...job, scriptId },
  }
}

function addFile(farm, programs, target, language, name, code) {
  const files = createFleetFile(farm, programs, target, language, name, code, false)
  return files.map((p) => (p.name === name && p.scriptId ? { ...p, scriptId: '#EVAL45' } : p))
}

const fieldPlan = { role: 'field', fieldId: 0 }
const onMachine = (machineId) => ({ role: 'machine', machineId })

const countRows = (farm, test) => farm.fields[0].rows.filter(test).length
const tilled = (row) => row.state === 'tilled' && !row.progress
const wheat = (row) => row.state === 'growing' && row.crop === 'wheat' && !row.progress

const cultivates = {
  expectation: 'The fix should cultivate bare soil.',
  met: (totals, after) => totals.rows > 0 && countRows(after, tilled) > 0,
}
const harvests = {
  expectation: 'The fix should harvest the ripe wheat.',
  met: (totals) => totals.rows > 0 && totals.crates > 0,
}
const plants = {
  expectation: 'The fix should plant wheat on the field.',
  met: (totals, after) => totals.rows > 0 && countRows(after, wheat) > 0,
}

// Farm fixes have no goal in the game, so any script that runs passes createFixCheck.
// `verify` adds what this scenario needs. Its verdict only scores the fix and never
// reaches Gemini. `check` also returns the farm after the run.
function farmScenario(id, language, description, { expectation, met }, setup) {
  return {
    id,
    category: 'farm',
    language,
    description,
    build(runners, plan = inProcessPlanner(runners)) {
      const { farm, code, programs, file, machineId, referenceFix } = setup()
      const run = playRun(runners, { farm, code, language, programs, file, machineId })
      const library = { programs, file, machineId }
      const { lastRun } = run
      let first
      const watched = async (request) => {
        const slot = first
        const planned = await plan(request)
        slot.planned ??= { before: request.farm, planned }
        return planned
      }
      const test = createFixCheck(
        { farm: lastRun.after, fieldId: 0, code, language, programs, file, machineId, lastRun },
        watched,
      )
      // createFixCheck plans the fix itself before anything else.
      async function check(fix) {
        const slot = (first = {})
        const result = await test(fix)
        if (!result.passed) return result
        const { before, planned } = slot.planned
        const steps = timeline(before, planned.steps).map((clip) => clip.step)
        return { ...result, after: endState(before, steps) }
      }
      return {
        context: diagnose(run, code, language, library),
        check,
        verify: (totals, result) =>
          !!result?.passed && !!totals && totals.errors.length === 0 && met(totals, result.after),
        expectation,
        brokenFix: { code },
        referenceFix,
      }
    },
  }
}

const cultivateJob = `# Cultivate every bare row.
tractor.drive_to_field()
for row in field.rows:
    if row.state == RowState.Soil:
        tractor.move(row)
        for step in tractor.route:
            tractor.move(step)
            tractor.work()
tractor.park()`

const harvesterDrive = `# Harvest the ripe wheat on this field.
harvester.drive_to_field()
for row in field.rows:
    if row.state == RowState.Ripe:
        harvester.move(row)
        for step in harvester.route:
            harvester.move(step)
harvester.park()`

const plantBare = `// Plant wheat on every row.
tractor.move(parking.get(4));
tractor.attach();
tractor.driveToField();
for (const row of field.rows) {
  tractor.move(row);
  for (const step of tractor.route) {
    tractor.move(step);
    tractor.plant(row, Crop.Wheat);
  }
}`

const cultivateFirst = `tractor.move(parking.get(3));
tractor.attach();
tractor.driveToField();
for (const row of field.rows) {
  if (row.state !== RowState.Soil) continue;
  tractor.move(row);
  for (const step of tractor.route) {
    tractor.move(step);
    tractor.cultivate(row);
  }
}
tractor.park(3);
tractor.detach();
`

const toolSwap = `# Cultivate row 1, then plant wheat on it.
tractor.move(parking.get(3))
tractor.attach()
tractor.drive_to_field()
row = field.rows[0]
tractor.move(row)
for step in tractor.route:
    tractor.move(step)
    tractor.work()

tractor.move(parking.get(4))
tractor.attach()
tractor.drive_to_field()
tractor.move(row)
for step in tractor.route:
    tractor.move(step)
    tractor.plant(row, Crop.Wheat)
tractor.park()`

export const evalScenarios = [
  debugScenario(
    'debug-py-slice',
    'skipped',
    'python',
    'field.rows[::2] harvests every second row, leaving 3 of 6 crates.',
    (code) => edit(code, '[::2]', ''),
  ),
  debugScenario(
    'debug-ts-odd-skip',
    'skipped',
    'typescript',
    'row.index % 2 === 1 skips every second row, leaving 3 of 6 crates.',
    (code) => edit(code, '  if (row.index % 2 === 1) continue;\n', ''),
  ),
  debugScenario(
    'debug-py-short-route',
    'sections',
    'python',
    'tractor.route[:4] takes only 4 steps per row, so every row stays partly harvested.',
    (code) => edit(code, '[:4]', ''),
  ),
  practiceScenario(
    'practice-py-sections',
    'sections',
    'python',
    'The loop cultivates 1 of 5 sections on row 1.',
    (code) => edit(code, 'range(1)', 'range(field.sections)'),
  ),
  practiceScenario(
    'practice-ts-water',
    'water',
    'typescript',
    'An extra condition waters only the first dry corn row.',
    (code) => edit(code, ' && row.index === 0', ''),
  ),
  practiceScenario(
    'practice-py-helper',
    'helper',
    'python',
    'The row helper has no crop parameter and the planting pass is missing.',
    (code) =>
      edit(
        edit(code, 'def work_row(row):', 'def work_row(row, crop=Crop.Wheat):'),
        'tractor.work(row)',
        'tractor.work(row, crop)',
      ) +
      '\nfor row in field.rows:\n    if row.state == RowState.Tilled:\n        work_row(row, Crop.Carrot)',
  ),
  practiceScenario(
    'practice-ts-harvest',
    'harvest',
    'typescript',
    'Single-row passes run out of time before the order can be delivered.',
    (code) =>
      edit(
        edit(code, 'canWork(row)', 'canWork(row, Crop.Wheat, true)'),
        'tractor.work(row)',
        'tractor.workPair(row)',
      ),
  ),
  practiceScenario(
    'practice-py-deadline',
    'deadline',
    'python',
    'One wave of carrots falls short of the order before its deadline.',
    (code) =>
      code +
      `
switch_tool(Attachment.Cultivator)
work_all(RowState.Soil)
switch_tool(Attachment.Seeder)
work_all(RowState.Tilled, Crop.Carrot)
farm.sleep(2)
switch_tool(Attachment.Harvester)
work_all(RowState.Ripe)
farm.deliver()`,
  ),
  practiceScenario(
    'practice-ts-fleet',
    'fleet',
    'typescript',
    'farm.need() ignores the wheat growing on the partner field.',
    (code) => edit(code, 'farm.need(crop)', 'farm.shortage(crop)'),
  ),
  farmScenario(
    'farm-py-called-wrong-spot',
    'python',
    'The called job "Whole field" looks for the cultivator in empty spot 7.',
    cultivates,
    () => {
      const farm = newGame()
      const { caller, job } = starterLibrary(farm)
      return {
        farm,
        code: caller,
        programs: [{ ...job, code: edit(job.code, 'parking.get(3)', 'parking.get(7)') }],
        referenceFix: { code: job.code, file: job.name },
      }
    },
  ),
  farmScenario(
    'farm-ts-mixed-called-job',
    'typescript',
    'A TypeScript field plan calls a Python job that works without attaching the cultivator.',
    cultivates,
    () => {
      const farm = newGame()
      const code = `// Prepare the field for planting.
if (field.hasSoil) {
  machines.tractor().run("Cultivate");
}`
      const tractor = onMachine(tractorId(farm.fields[0]))
      const jobs = addFile(farm, [], tractor, 'python', 'Cultivate', cultivateJob)
      return {
        farm,
        code,
        programs: addFile(farm, jobs, fieldPlan, 'typescript', 'North plan', code),
        file: 'North plan',
        referenceFix: {
          file: 'Cultivate',
          code: edit(
            cultivateJob,
            'tractor.drive_to_field()',
            'tractor.move(parking.get(3))\ntractor.attach()\ntractor.drive_to_field()',
          ),
        },
      }
    },
  ),
  farmScenario(
    'farm-py-unlinked-job',
    'python',
    'A field plan calls "Till", but the linked job is "Whole field".',
    cultivates,
    () => {
      const farm = newGame()
      const { job } = starterLibrary(farm)
      const code = `# Cultivate the bare soil on this field.
if field.has_soil:
    machines.tractor().run("Till")`
      return {
        farm,
        code,
        programs: addFile(farm, [job], fieldPlan, 'python', 'North plan', code),
        file: 'North plan',
        referenceFix: { code: edit(code, '"Till"', '"Whole field"') },
      }
    },
  ),
  farmScenario(
    'farm-py-harvester-missing-work',
    'python',
    'The harvester drives over every ripe row without calling harvester.work().',
    harvests,
    () => {
      const farm = newGame()
      const field = farm.fields[0]
      field.rows = field.rows.map((row) => ({
        ...sown(row, 'wheat', 0, false),
        state: 'ripe',
        readyDay: farm.day,
      }))
      const machineId = harvesterId('grain')
      return {
        farm,
        code: harvesterDrive,
        programs: addFile(farm, [], onMachine(machineId), 'python', 'Cut wheat', harvesterDrive),
        file: 'Cut wheat',
        machineId,
        referenceFix: {
          code: edit(
            harvesterDrive,
            'harvester.move(step)',
            'harvester.move(step)\n            harvester.work()',
          ),
        },
      }
    },
  ),
  farmScenario(
    'farm-ts-plant-bare-soil',
    'typescript',
    'The seeder tries to plant wheat on bare soil without a Direct drill.',
    plants,
    () => {
      const farm = newGame()
      return {
        farm,
        code: plantBare,
        programs: [starterLibrary(farm, 'typescript').job],
        referenceFix: {
          code: edit(
            plantBare,
            'tractor.move(parking.get(4));',
            cultivateFirst + 'tractor.move(parking.get(4));',
          ),
        },
      }
    },
  ),
  farmScenario(
    'farm-py-tool-swap-without-detach',
    'python',
    'The tractor tries to attach the seeder while it still holds the cultivator.',
    plants,
    () => {
      const farm = newGame()
      const machineId = tractorId(farm.fields[0])
      return {
        farm,
        code: toolSwap,
        programs: addFile(farm, [], onMachine(machineId), 'python', 'Sow row 1', toolSwap),
        file: 'Sow row 1',
        machineId,
        referenceFix: {
          code: edit(
            toolSwap,
            'tractor.move(parking.get(4))',
            'tractor.park(3)\ntractor.detach()\ntractor.move(parking.get(4))',
          ),
        },
      }
    },
  ),
]

// Runs the game's fix check and then the scenario's own post-condition.
export async function judge(scenario, fix) {
  const result = await scenario.check(fix)
  if (!result.passed) return { passed: false, failure: result.failure, result }
  if (scenario.verify(result.totals, result)) return { passed: true, result }
  const { rows, crates, errors } = result.totals
  const why = errors.length ? errors[0] : (scenario.expectation ?? '')
  const failure = `The fix ran but missed the goal (${rows} rows worked, ${crates} crates). ${why}`
  return { passed: false, failure: failure.trim(), result }
}

const tokenKinds = ['input', 'cached', 'thinking', 'output', 'total']

function sumTokens(list) {
  const sum = Object.fromEntries(tokenKinds.map((kind) => [kind, 0]))
  for (const tokens of list) {
    if (!tokens) continue
    for (const kind of tokenKinds) sum[kind] += tokens[kind] ?? 0
    // Cached tokens are part of the input.
    if (tokens.total == null)
      sum.total += (tokens.input ?? 0) + (tokens.thinking ?? 0) + (tokens.output ?? 0)
  }
  return sum
}

function requestFailure(entry, error) {
  if (!entry) return messageOf(error)
  const details = [
    `HTTP ${entry.status ?? 'none'}${entry.providerStatus ? ' ' + entry.providerStatus : ''}`,
    entry.finishReason,
    entry.blockReason && 'blocked ' + entry.blockReason,
  ].filter(Boolean)
  return `Request failed: ${entry.reason} (${details.join(', ')})`
}

// One diagnosis and, when its fix fails createFixCheck, the single retry the game allows.
export async function evaluateScenario(
  scenario,
  runners,
  { key, model = defaultModel, thinking, send = fetch, retryDelay, plan } = {},
) {
  const { id, category, language, description } = scenario
  const built = await scenario.build(runners, plan)
  const multiFile = !!built.context.context?.files?.length
  const attempts = []
  let failedFix
  for (let n = 1; n <= 2; n++) {
    let entry
    const started = Date.now()
    const attempt = { attempt: n, passed: false }
    attempts.push(attempt)
    let lesson
    try {
      lesson = await getAdvice(
        built.context,
        key,
        model,
        send,
        { thinking, ...(retryDelay !== undefined && { retryDelay }), log: (e) => (entry = e) },
        failedFix,
      )
    } catch (error) {
      // The game offers a retry only after a fix that failed its test.
      Object.assign(attempt, {
        latencyMs: entry?.latencyMs ?? Date.now() - started,
        tokens: entry?.tokens ?? null,
        requestError: entry?.reason ?? 'internal',
        failure: requestFailure(entry, error),
      })
      break
    }
    Object.assign(attempt, {
      latencyMs: entry?.latencyMs ?? Date.now() - started,
      tokens: entry?.tokens ?? null,
      ...(multiFile && { file: lesson.file ?? 'main' }),
      note: lesson.note,
      code: lesson.code,
    })
    let verdict
    try {
      verdict = await judge(built, lesson)
    } catch (error) {
      attempt.failure = 'The fix could not be tested: ' + messageOf(error)
      break
    }
    attempt.passed = verdict.passed
    if (verdict.result.totals) attempt.totals = verdict.result.totals
    if (verdict.result.progress) attempt.progress = verdict.result.progress
    if (verdict.passed) break
    attempt.failure = verdict.failure
    // The game accepts any farm fix that runs, so a missed `verify` gets no retry.
    if (verdict.result.passed) break
    failedFix = {
      code: lesson.code,
      file: lesson.file,
      failure: verdict.failure.slice(0, retryFailureLimit),
    }
  }
  const last = attempts.at(-1)
  return {
    id,
    category,
    language,
    description,
    outcome: !last.passed ? 'fail' : attempts.length === 1 ? 'pass' : 'retry',
    passed: last.passed,
    latencyMs: attempts.reduce((sum, a) => sum + a.latencyMs, 0),
    tokens: sumTokens(attempts.map((a) => a.tokens)),
    ...(multiFile && { file: last.file ?? null, expectedFile: built.referenceFix.file ?? 'main' }),
    attempts,
  }
}

// Nearest-rank percentile.
export function percentile(values, p) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length))) - 1]
}

// Latency percentiles cover each Gemini request, retries included.
export function summarize(results) {
  const total = results.length
  const firstTry = results.filter((r) => r.outcome === 'pass').length
  const passed = results.filter((r) => r.passed).length
  const rate = (n) => (total ? n / total : 0)
  const latencies = results.flatMap((r) => r.attempts.map((a) => a.latencyMs))
  return {
    total,
    passed,
    failed: total - passed,
    firstTry,
    passedOnRetry: passed - firstTry,
    firstTryRate: rate(firstTry),
    postRetryRate: rate(passed),
    requests: latencies.length,
    p50LatencyMs: percentile(latencies, 50),
    p95LatencyMs: percentile(latencies, 95),
    tokens: sumTokens(results.map((r) => r.tokens)),
  }
}

const outcomeLabels = { pass: 'PASS (1st try)', retry: 'PASS (retry)', fail: 'FAIL' }
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const percent = (rate) => (rate * 100).toFixed(1) + '%'
const indent = (text) =>
  text
    .split('\n')
    .map((line) => '      ' + line)
    .join('\n')

export function formatResult(result) {
  const { thinking, output } = result.tokens
  const target =
    result.expectedFile === undefined
      ? ''
      : `, file ${result.file ?? 'none'}` +
        (result.file === result.expectedFile ? '' : ` (expected ${result.expectedFile})`)
  const lines = [
    `${outcomeLabels[result.outcome]}  ${result.id} [${result.language}]  ${result.latencyMs} ms, ` +
      `tokens ${thinking} thinking / ${output} output${target}`,
  ]
  for (const attempt of result.attempts) {
    if (attempt.passed) continue
    lines.push(`  Attempt ${attempt.attempt}: ${attempt.failure}`)
    if (!result.passed && attempt.code) lines.push(indent(attempt.code))
  }
  return lines.join('\n')
}

export function formatSummary(summary) {
  const { input, thinking, output, total } = summary.tokens
  return [
    `Passed ${summary.passed}/${summary.total}`,
    `1st try ${percent(summary.firstTryRate)} (${summary.firstTry}), ` +
      `after retry ${percent(summary.postRetryRate)} (+${summary.passedOnRetry})`,
    `Latency per request: p50 ${summary.p50LatencyMs} ms, p95 ${summary.p95LatencyMs} ms ` +
      `(${plural(summary.requests, 'request')})`,
    `Tokens: ${total} total (${input} input, ${thinking} thinking, ${output} output)`,
  ].join('\n')
}

const thinkingLevels = ['minimal', 'low', 'medium', 'high', 'xhigh']

const usage = `Usage: GEMINI_API_KEY=... node apps/game/benchmarks/gemini-eval.mjs [options]
   or: node --env-file=apps/game/.env.local apps/game/benchmarks/gemini-eval.mjs [options]

Sends live requests to Gemini for ${evalScenarios.length} broken scripts. These may be billed.
GOOGLE_API_KEY works in place of GEMINI_API_KEY.

Options:
  --filter <substring>            Only scenarios whose ID or category contains this text
  --language python|typescript    Only scenarios in this language
  --model <id>                    Gemini model (default: GEMINI_MODEL or ${defaultModel})
  --thinking <level>              ${thinkingLevels.join('|')} (default: GEMINI_THINKING_LEVEL)
  --json                          Print the results as JSON
  --help                          Show this help`

export function parseOptions(args, env = {}) {
  const { values } = parseArgs({
    args,
    options: {
      filter: { type: 'string' },
      language: { type: 'string' },
      model: { type: 'string' },
      thinking: { type: 'string' },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  if (values.language !== undefined && !isLanguage(values.language))
    throw Error(`--language must be python or typescript, got "${values.language}"`)
  if (values.thinking !== undefined && !thinkingLevels.includes(values.thinking.toLowerCase()))
    throw Error(`--thinking must be one of ${thinkingLevels.join(', ')}, got "${values.thinking}"`)
  if (values.model !== undefined && !values.model.trim()) throw Error('--model needs a model ID')
  return {
    ...values,
    model: values.model?.trim() || env.GEMINI_MODEL || defaultModel,
    thinking: values.thinking ?? env.GEMINI_THINKING_LEVEL,
  }
}

export function selectScenarios({ filter, language } = {}, scenarios = evalScenarios) {
  const wanted = filter?.toLowerCase()
  return scenarios.filter(
    (s) =>
      (!language || s.language === language) &&
      (!wanted || s.id.toLowerCase().includes(wanted) || s.category.includes(wanted)),
  )
}

// Returns the exit code: 0 when every scenario passed, 1 on a failure, 2 on bad usage.
export async function main(
  args,
  env,
  { out = console.log, err = console.error, send = fetch, runners, retryDelay, plan } = {},
) {
  const refuse = (message) => {
    err(`${message}\n\n${usage}`)
    return 2
  }
  let options
  try {
    options = parseOptions(args, env)
  } catch (error) {
    return refuse(messageOf(error))
  }
  if (options.help) {
    out(usage)
    return 0
  }
  const key = env.GEMINI_API_KEY || env.GOOGLE_API_KEY
  if (!key) return refuse('Set GEMINI_API_KEY or GOOGLE_API_KEY to run the Gemini evaluation.')
  const selected = selectScenarios(options)
  if (!selected.length) return refuse('No scenarios match these options.')

  const { model, thinking, json } = options
  const level = thinkingLevel(model, thinking) ?? null
  if (!json)
    out(
      `Model ${model}, thinking ${level ?? 'model default'}, ${plural(selected.length, 'scenario')}`,
    )
  const loaded = runners ?? (await loadRunners())
  const results = []
  for (const scenario of selected) {
    const result = await evaluateScenario(scenario, loaded, {
      key,
      model,
      thinking,
      send,
      retryDelay,
      plan,
    })
    results.push(result)
    if (!json) out(formatResult(result))
  }
  const summary = summarize(results)
  if (json) out(JSON.stringify({ model, thinking: level, summary, results }, null, 2))
  else out('\n' + formatSummary(summary))
  return summary.passed === summary.total ? 0 : 1
}

function isMain() {
  try {
    return (
      !!process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
    )
  } catch {
    return false
  }
}

if (!isMainThread && workerData === plannerWorker) {
  const runners = await loadRunners()
  parentPort.on('message', (request) => parentPort.postMessage(planNow(runners, request)))
  parentPort.postMessage('ready')
} else if (isMain()) {
  const planner = timedPlanner()
  try {
    process.exitCode = await main(process.argv.slice(2), process.env, { plan: planner.plan })
  } finally {
    planner.dispose()
  }
}
