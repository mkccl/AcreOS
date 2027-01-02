import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { beforeEach, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { retryFailureLimit, retryHeader } from '../src/game/coachRetry.ts'
import { newGame } from '../src/game/farm.ts'
import { createFixCheck, progressChange } from '../src/game/fixCheck.ts'
import { getAdvice } from '../src/game/gemini.server.ts'
import { guestCodeLimit, guestRetry } from '../src/game/guestCoach.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import {
  practiceGoal,
  practiceHint,
  practiceRequest,
  validPracticeRequest,
} from '../src/game/practice/coach.ts'
import { practiceContext, practiceGuide } from '../src/game/practice/coachGuide.ts'
import { coachNotes } from '../src/game/practice/coachNotes.ts'
import { lessonIds, lessons } from '../src/game/practice/lessons.ts'
import { openAccounts } from '../src/server/accounts.server.ts'
import { coachRequest } from '../src/server/coach.server.ts'
import { practiceSolutions } from './fixtures/practice-solutions.mjs'
import { runners } from './fixtures/scriptWorker.mjs'

const languages = ['python', 'typescript']
const exercise = (id) => lessons.find((l) => l.id === id)
const solution = (lesson, language) =>
  practiceSolutions[lesson.id][language](lesson.starter[language])
const advice = {
  note: 'The tractor stopped early.',
  rows: [1],
  line: 1,
  quiz: { question: 'Which?', choices: ['One', 'Two'], correct: 0, explanation: 'Because.' },
  code: 'print(1)',
}
const respond = (body) =>
  Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] } }] })
function read(init) {
  const body = JSON.parse(init.body)
  return {
    prompt: body.systemInstruction.parts[0].text,
    input: JSON.parse(body.contents[0].parts[0].text),
    parts: body.contents[0].parts,
    schema: body.generationConfig.responseSchema,
  }
}

async function ask(request, reply = advice) {
  assert.ok(validPracticeRequest(JSON.parse(JSON.stringify(request))))
  let sent
  const lesson = await getAdvice(
    practiceContext(request),
    'test',
    'test',
    async (_, init) => ((sent = read(init)), respond(reply)),
    { log() {} },
  )
  return { ...sent, report: JSON.parse(sent.input.game), lesson }
}

function attempt(lesson, language, code = lesson.starter[language]) {
  const before = lesson.start()
  try {
    const programs = lesson.programs?.[language] ?? []
    const steps = compilePlan(runners, code, before, { language, fieldId: 0, programs })
    const after = timeline(before, steps).at(-1)?.step.state ?? before
    return { code, result: lesson.check(after, steps), before, after, steps }
  } catch (e) {
    return { code, error: e.message }
  }
}

let jobs = []
async function plan({ code, farm, ...options }) {
  jobs.push({ code, farm, ...options })
  try {
    return { steps: compilePlan(runners, code, farm, options) }
  } catch (e) {
    return { error: e.message }
  }
}
// The visible farm and field must not matter.
const checker = (lesson, language, code = lesson.starter[language]) => {
  jobs = []
  return createFixCheck(
    { farm: newGame(), fieldId: 1, code, language },
    plan,
    practiceGoal(lesson, language),
  )
}

test('every exercise has coach notes and a known solution', () => {
  assert.equal(lessons.length, 12)
  assert.deepEqual(Object.keys(coachNotes).sort(), [...lessonIds].sort())
  assert.deepEqual(Object.keys(practiceSolutions).sort(), [...lessonIds].sort())
})

for (const language of languages) {
  for (const lesson of lessons) {
    const code = lesson.starter[language]
    const notes = coachNotes[lesson.id]
    const needs = notes.needs ?? []

    test(`${lesson.id} (${language}): Gemini gets the exercise and the last attempt`, async () => {
      const last = attempt(lesson, language)
      const request = practiceRequest(lesson, code, language, last)
      assert.deepEqual(Object.keys(request), ['exercise', 'language', 'code', 'attempt'])
      assert.equal(request.exercise, lesson.id)

      const { prompt, input, report, parts, schema } = await ask(request)
      assert.equal(input.script, code)
      assert.equal(parts.length, 1)
      assert.equal(schema.properties.file, undefined)

      assert.ok(prompt.includes('Goal: ' + lesson.goal))
      assert.ok(prompt.includes(lesson.starter[language]))
      for (const hint of lesson.hints[language]) assert.ok(prompt.includes(hint))
      for (const rule of notes.constraints) assert.ok(prompt.includes('- ' + rule))
      assert.doesNotMatch(prompt, /\{\w+\}/)
      for (const partner of lesson.programs?.[language] ?? []) {
        assert.ok(prompt.includes(partner.name))
        assert.ok(prompt.includes(partner.code))
      }
      assert.equal(prompt.includes('Partner script'), !!lesson.programs)

      assert.match(prompt, /solve the whole exercise from the original field/)
      assert.match(prompt, /Keep the concept this exercise teaches: [^.]+\./)
      assert.match(prompt, /smallest change that passes/)
      assert.match(prompt, /farm\.harvest\(\) is disabled/)
      assert.match(prompt, /tractor\.attach\(tool\)/)
      assert.doesNotMatch(
        prompt,
        /Respect completed work|Every run starts in the garage|parking\.get/,
      )

      const api = practiceGuide(lesson.id, language)
        .api.map(([key]) => key)
        .join('\n')
      assert.match(api, /tractor\.attach\(Attachment\.Cultivator\)/)
      assert.match(api, /tractor\.harvest\(row\)/)
      assert.doesNotMatch(api, /farm\.harvest|farm\.buy|farm\.sell|farm\.accept/)
      assert.equal(api.includes('farm.sleep('), needs.includes('wait'))
      assert.equal(api.includes('farm.wait('), needs.includes('wait'))
      assert.equal(api.includes('farm.deliver('), needs.includes('deliver'))
      const limits = practiceGuide(lesson.id, language).limits
      const forbidden = limits.slice(limits.indexOf('Do not add'))
      assert.equal(forbidden.includes('time advances'), !needs.includes('wait'))
      assert.equal(forbidden.includes('deliveries'), !needs.includes('deliver'))

      // Every command the known solution uses is in the guide.
      const guide = prompt.slice(prompt.indexOf('API guide:'))
      assert.doesNotMatch(guide, /parking yard/i)
      for (const [, name] of solution(lesson, language).matchAll(
        /\b((?:farm|tractor|field|weather|row)\.\w+|Crop\.[A-Z]\w*)/g,
      ))
        assert.ok(guide.includes(name), name)

      const start = lesson.start()
      const [field] = start.fields
      assert.equal(report.day, start.day)
      assert.equal(report.tractor.tool, field.tool)
      assert.equal(report.tractor.minutesLeft, 720 - field.minutes)
      assert.deepEqual(
        report.rows.map((r) => [r.state, r.crop ?? null, r.soil]),
        field.rows.map((r) => [r.state, r.crop, r.soil]),
      )
      assert.equal(report.otherFields?.length ?? 0, start.fields.length - 1)
      assert.equal(!!report.order, needs.includes('deliver'))

      assert.equal(report.lastAttempt.outcome, 'finished')
      assert.equal(report.lastAttempt.solved, false)
      assert.equal(report.lastAttempt.progress, last.result.progress)
      assert.equal(report.lastAttempt.feedback, last.result.feedback)
      assert.ok(report.lastAttempt.activity.length > 0)

      const count = field.rows.length
      await assert.rejects(ask(request, { ...advice, rows: [count + 1] }), /Invalid response/)
    })

    test(`${lesson.id} (${language}): local hints come from the exercise`, () => {
      const last = attempt(lesson, language)
      const hint = practiceHint(lesson, code, language, last)
      assert.ok(hint.note.includes(last.result.feedback))
      assert.deepEqual(hint.hints, [...lesson.hints[language]])
      assert.equal(hint.noFix, true)
      assert.equal(hint.code, code)
      assert.deepEqual(hint.rows, [])

      const fresh = practiceHint(lesson, code, language)
      assert.ok(fresh.note.includes(lesson.goal))
      assert.deepEqual(fresh.hints, [...lesson.hints[language]])
    })

    test(`${lesson.id} (${language}): fixes are checked against the exercise`, async () => {
      const last = attempt(lesson, language)
      const fix = solution(lesson, language)
      const solved = attempt(lesson, language, fix)
      assert.equal(solved.result.done, true)

      const check = checker(lesson, language)
      const good = await check({ code: fix })
      assert.equal(good.passed, true, good.failure)
      assert.equal(good.progress, progressChange(last.result.progress, solved.result.progress))
      assert.ok(good.progress.startsWith(last.result.progress + ' → '))
      assert.deepEqual(good.added, [])
      assert.equal(jobs[0].fieldId, 0)
      assert.equal(jobs[0].fromGarage, false)
      assert.equal(jobs[0].farm.tractorHarvest, true)
      assert.deepEqual(jobs[0].farm, lesson.start())
      assert.deepEqual(jobs[0].programs, lesson.programs?.[language] ?? [])

      const bad = await check({ code })
      assert.equal(bad.passed, false)
      assert.equal(bad.error, undefined)
      assert.ok(bad.failure.includes(last.result.feedback))
      assert.ok(bad.detail.includes(last.result.progress))

      // The declared needs match what the solution actually does.
      const used = new Set(solved.steps.filter((s) => !s.program).map((s) => s.kind))
      for (const kind of ['wait', 'deliver']) assert.equal(used.has(kind), needs.includes(kind))

      const shortcut = await check({ code: 'farm.harvest(Crop.Wheat)' })
      assert.equal(shortcut.passed, false)
      assert.match(shortcut.error, /farm\.harvest\(\) is off in practice/)
    })
  }
}

test('the report carries the facts each exercise turns on', async () => {
  const report = (id) =>
    JSON.parse(practiceContext(practiceRequest(exercise(id), 'x', 'python')).report)
  assert.equal(report('sections').lastAttempt, null)
  assert.deepEqual(
    report('water').rows.map((r) => r.needsWater),
    [true, false, true, false, true, false],
  )
  assert.equal(report('water').tractor.location, 'garage')
  assert.deepEqual(
    report('priority').rows.map((r) => r.crates),
    [1, 5, 1, 4, 1, 3],
  )
  assert.equal(report('harvest').wide, true)
  assert.equal(report('perishables').rows[1].pickBy, 6)
  assert.equal(report('deadline').order.sowBy.carrot, 3)
  assert.equal(report('care').weather.rainExpected, true)
  assert.deepEqual(report('fleet').order.shortage, { wheat: 0, carrot: 4 })
  assert.equal(report('fleet').otherFields[0].rows[0].crop, 'wheat')
})

test('failed, edited and solved attempts are described as such', async () => {
  const lesson = exercise('sections')
  const broken = attempt(lesson, 'python', 'print(1)\nmissing()')
  const { report } = await ask(practiceRequest(lesson, broken.code, 'python', broken))
  assert.deepEqual(report.lastAttempt, { outcome: 'failed', error: broken.error })
  const hint = practiceHint(lesson, broken.code, 'python', broken)
  assert.equal(hint.note, broken.error)
  assert.equal(hint.line, 2)
  assert.deepEqual(hint.hints, [...lesson.hints.python])

  const edited = practiceHint(lesson, 'print(2)', 'python', broken)
  assert.equal(edited.line, 0)
  assert.match(edited.note, /before your latest edits/)
  assert.equal(practiceRequest(lesson, 'print(2)', 'python', broken).attempt.edited, true)

  const fix = solution(lesson, 'python')
  const done = practiceHint(lesson, fix, 'python', attempt(lesson, 'python', fix))
  assert.equal(done.hints, undefined)
  assert.match(done.note, /fully cultivated/)

  // Long output stays within the limits the server accepts.
  const noisy = attempt(lesson, 'python', 'for i in range(40):\n    print("x" * 400)')
  assert.ok(validPracticeRequest(practiceRequest(lesson, noisy.code, 'python', noisy)))
  const long = { code: 'x', error: 'e'.repeat(2000) }
  assert.ok(validPracticeRequest(practiceRequest(lesson, 'x', 'python', long)))
})

test('only added commands an exercise does not need raise a warning', async () => {
  for (const language of languages) {
    const empty = language === 'python' ? 'print(1)' : 'console.log(1);'
    for (const id of ['harvest', 'perishables', 'deadline', 'fleet']) {
      const lesson = exercise(id)
      const result = await checker(lesson, language, empty)({ code: solution(lesson, language) })
      assert.equal(result.passed, true, result.failure)
      assert.deepEqual(result.added, [], id)
    }
  }
  const harvest = exercise('harvest')
  const late = await checker(
    harvest,
    'python',
  )({
    code: solution(harvest, 'python') + '\nfarm.wait(1)',
  })
  assert.equal(late.passed, true, late.failure)
  assert.deepEqual(late.added, ['time advances'])

  const sections = exercise('sections')
  const bought = await checker(
    sections,
    'python',
  )({
    code: solution(sections, 'python') + '\nfarm.buy(Gear.Sensor)',
  })
  assert.equal(bought.passed, true, bought.failure)
  assert.deepEqual(bought.added, ['purchases'])
  assert.equal(bought.progress, '1/5 sections cultivated → 5/5')
})

test('a run without passes is judged by the exercise and keeps its reason', async () => {
  const result = await checker(
    exercise('sections'),
    'python',
  )({
    code: 'tractor.can_work(field.rows[0], Crop.Wheat, pair=True)',
  })
  assert.equal(result.passed, false)
  assert.match(result.failure, /0\/5 sections cultivated.*No passes/)
})

const origin = 'https://acreos.example'
let db, options, sent
beforeEach(() => {
  db?.close()
  db = openAccounts(':memory:')
  sent = []
  options = {
    enabled: true,
    clientId: 'client',
    key: 'key',
    db,
    gemini: { log() {} },
    send: async (_, init) => (sent.push(read(init)), respond(advice)),
  }
})

function call(who, method, data, path = '/api/coach') {
  return coachRequest(
    new Request(origin + path, {
      method,
      headers: {
        origin,
        'X-AcreOS': '1',
        'Content-Type': 'application/json',
        ...(who.cookie && { cookie: who.cookie }),
        ...(who.session && { 'X-AcreOS-Session': who.session }),
      },
      body: JSON.stringify(data),
    }),
    options,
  )
}

function account(confirmed = true) {
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').run(
    createHash('sha256').update('login').digest('hex'),
    'nonce',
    Date.now() + 3_600_000,
    'player',
    'player@example.org',
  )
  if (confirmed) db.prepare('INSERT INTO gemini_confirmations VALUES (?, 0)').run('player')
  return { cookie: '__Host-acreos=login', session: 'nonce' }
}

const request = () => practiceRequest(exercise('quota'), exercise('quota').starter.python, 'python')

test('the plain endpoint requires sign-in and age confirmation for practice', async () => {
  assert.equal((await call({}, 'POST', request())).status, 401)
  const who = account(false)
  assert.equal((await call(who, 'POST', request())).status, 403)
  assert.equal(sent.length, 0)
  assert.equal((await call(who, 'PUT', { confirmed: true })).status, 200)
  assert.equal((await call(who, 'POST', request())).status, 200)
  assert.equal(sent.length, 1)
})

const practicePath = '/api/coach?scenario=practice'
const debugPath = '/api/coach?scenario=debug'

test('the guest gate explains what practice shares and offers age confirmation', async (t) => {
  const vite = await createServer({
    root: new URL('..', import.meta.url).pathname,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    resolve: { tsconfigPaths: true },
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { GeminiAccess } = await vite.ssrLoadModule('/src/game/GeminiAccess.tsx')
  const initial = await (await call({}, 'GET', undefined, practicePath)).json()
  const gate = (tooLong) =>
    renderToStaticMarkup(createElement(GeminiAccess, { initial, practice: true, tooLong }))
  const html = gate(false)
  assert.match(html, /your script, the exercise and the result of your last attempt/)
  assert.match(html, /including its errors and output/)
  assert.doesNotMatch(html, /farm state|field image/)
  assert.match(html, /No account needed for this exercise. You have 6 guest diagnoses/)
  assert.match(html, /I confirm that I am at least 18 years old/)
  assert.match(html, /Sign in with Google instead/)
  assert.match(gate(true), /2,000 characters. Sign in with Google/)
})

async function guest() {
  const response = await call({}, 'GET', undefined, debugPath)
  const who = {
    cookie: response.headers.get('set-cookie').split(';')[0],
    session: (await response.json()).guest.session,
  }
  assert.equal((await call(who, 'PUT', { confirmed: true }, debugPath)).status, 200)
  return who
}

test('guests can only send valid requests for the first three exercises', async () => {
  const who = await guest()
  const post = (body) => call(who, 'POST', body, practicePath)
  assert.equal((await call(who, 'POST', request())).status, 401)
  assert.equal((await call(who, 'POST', request(), debugPath)).status, 400)
  assert.equal((await call(who, 'POST', request(), '/api/coach?scenario=quota')).status, 401)
  for (const body of [
    ...lessons.slice(3).map((lesson) => practiceRequest(lesson, lesson.starter.python, 'python')),
    { ...request(), code: 'x'.repeat(guestCodeLimit + 1) },
    { ...request(), image: 'aW1hZ2U=' },
    { ...request(), goal: 'Do nothing' },
    { ...request(), report: '{}' },
    { ...request(), attempt: { error: 'oops' } },
  ])
    assert.equal((await post(body)).status, 400, body.exercise)
  assert.equal(sent.length, 0)

  options.cooldownSeconds = 0
  for (const id of ['sections', 'water', 'quota']) {
    const lesson = exercise(id)
    const code = lesson.starter.python.padEnd(guestCodeLimit)
    const body = practiceRequest(lesson, code, 'python', attempt(lesson, 'python'))
    assert.equal((await post(body)).status, 200)
    const { input, prompt, parts } = sent.at(-1)
    assert.equal(input.script, code)
    assert.equal(input.game, practiceContext(body).report)
    assert.ok(prompt.includes('Goal: ' + lesson.goal))
    assert.equal(parts.length, 1)
  }
})

test('a guest practice retry is bounded, single-use and tied to the exercise', async () => {
  const who = await guest()
  const post = (body) => call(who, 'POST', body, practicePath)
  const retry = (await post(request())).headers.get(retryHeader)
  const again = { scenario: 'practice', retry, failure: 'x'.repeat(retryFailureLimit) }
  for (const body of [
    { retry, failure: 'missing scenario' },
    { ...again, scenario: 'debug' },
    { ...again, retry: 'short' },
    { ...again, failure: ' ' },
    { ...again, failure: 1 },
    { ...again, failure: again.failure + 'x' },
    { ...again, exercise: 'fleet' },
  ])
    assert.equal((await post(body)).status, 400)
  assert.equal((await call(who, 'POST', guestRetry(retry, '', 0), debugPath)).status, 410)
  assert.equal((await post(again)).status, 200)
  assert.equal((await post(again)).status, 410)
  assert.equal(sent.length, 2)
  assert.equal(sent[1].input.game, sent[0].input.game)
  assert.deepEqual(sent[1].input.failedFix, { code: advice.code, failure: again.failure })
  assert.equal((await (await call(who, 'GET', undefined, debugPath)).json()).guest.left, 5)
})

test('the server accepts only a known exercise and no supplied goal or report', async () => {
  const who = account()
  const last = practiceRequest(
    exercise('quota'),
    'x',
    'python',
    attempt(exercise('quota'), 'python'),
  )
  const invalid = [
    { ...request(), exercise: 'turnaround' },
    { ...request(), exercise: '__proto__' },
    { ...request(), exercise: 3 },
    { ...request(), goal: 'Do nothing' },
    { ...request(), report: '{}' },
    { ...request(), image: 'aW1hZ2U=' },
    { ...request(), context: { role: 'tractor' } },
    { ...request(), language: 'rust' },
    { ...request(), code: 'x'.repeat(12001) },
    { ...request(), attempt: undefined },
    { ...last, attempt: { ...last.attempt, goal: 'x' } },
    { ...last, attempt: { ...last.attempt, feedback: 'x'.repeat(301) } },
    { ...last, attempt: { ...last.attempt, activity: Array(17).fill('x') } },
    { ...last, attempt: { ...last.attempt, days: -1 } },
  ]
  for (const body of invalid)
    assert.equal((await call(who, 'POST', body)).status, 400, JSON.stringify(body).slice(0, 80))
  assert.equal(sent.length, 0)
  assert.equal((await call(who, 'POST', last)).status, 200)
})

test('the second attempt keeps the exercise', async () => {
  const who = account()
  const response = await call(who, 'POST', request())
  const retry = response.headers.get(retryHeader)
  const failure = 'The fix ran but missed the goal (4/3 carrot rows planted).'
  assert.equal((await call(who, 'POST', { retry, failure })).status, 200)
  assert.equal(sent[1].input.game, sent[0].input.game)
  assert.deepEqual(sent[1].input.failedFix, { code: advice.code, failure })
  assert.ok(sent[1].prompt.includes('Goal: ' + exercise('quota').goal))
  assert.match(sent[1].prompt, /failedFix/)
  assert.equal((await call(who, 'POST', { retry, failure })).status, 410)
})
