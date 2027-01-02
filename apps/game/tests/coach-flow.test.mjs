import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { coachDemoProgress, harvestExample, harvestGoal, starters } from '../src/game/coachDemo.ts'
import { newGame } from '../src/game/farm.ts'
import { guestCodeLimit, guestDailyLimit } from '../src/game/guestCoach.ts'
import { compilePlan } from '../src/game/planner.ts'
import { practiceCoach } from '../src/game/practice/coach.ts'
import { lessons } from '../src/game/practice/lessons.ts'
import { freshScripts } from '../src/game/starterScripts.ts'
import { openAccounts } from '../src/server/accounts.server.ts'
import { coachRequest } from '../src/server/coach.server.ts'
import { practiceSolutions } from './fixtures/practice-solutions.mjs'
import { installScriptWorker, runners } from './fixtures/scriptWorker.mjs'

const shim = fileURLToPath(new URL('./fixtures/hooks.mjs', import.meta.url))
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  resolve: { tsconfigPaths: true, alias: [{ find: /^react$/, replacement: shim }] },
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => server.close())
const { useCoach } = await server.ssrLoadModule('/src/game/useCoach.ts')
const { coachAccess, confirmCoach } = await server.ssrLoadModule('/src/game/coach.ts')
const { mount } = await server.ssrLoadModule(shim)

const origin = 'https://acreos.example'
const worker = installScriptWorker()
const fixed = starters.python.replace('[::2]', '')
const lesson = (note, code = fixed) => ({
  note,
  line: 4,
  rows: [2, 4, 6],
  quiz: { question: 'Which?', choices: ['Some', 'All'], correct: 0, explanation: 'Fix it.' },
  code,
})
const example = lesson('Saved example')
const { farm } = coachDemoProgress()
const answer = (body) =>
  Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] } }] })

let db, options, calls, posts, captured, cookie, reply, sent
const realFetch = globalThis.fetch
after(() => {
  globalThis.fetch = realFetch
})
beforeEach(() => {
  db?.close()
  db = openAccounts(':memory:')
  calls = []
  posts = []
  captured = 0
  cookie = ''
  sent = []
  worker.reset()
  reply = () => answer(lesson('Live answer'))
  options = {
    enabled: true,
    clientId: 'client',
    key: 'key',
    db,
    gemini: { log() {}, retryDelay: 1 },
    send: async (_, init) => {
      sent.push(JSON.parse(JSON.parse(init.body).contents[0].parts[0].text))
      return reply()
    },
  }
  // A browser talking to the real server handler.
  globalThis.fetch = async (url, init) => {
    calls.push(init.method)
    if (init.method === 'POST') posts.push({ url, body: JSON.parse(init.body) })
    const headers = new Headers(init.headers)
    headers.set('origin', origin)
    if (cookie) headers.set('cookie', cookie)
    const response = await coachRequest(new Request(origin + url, { ...init, headers }), options)
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie
    return response
  }
})

function signIn(confirmed = false) {
  cookie = '__Host-acreos=token'
  db.exec('DELETE FROM sessions')
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').run(
    createHash('sha256').update('token').digest('hex'),
    'account-session',
    Date.now() + 600_000,
    'player',
    'player@example.org',
  )
  if (confirmed) db.prepare('INSERT INTO gemini_confirmations VALUES (?, 0)').run('player')
  return 'account-session'
}

function coach(settings = {}, code = starters.python, start = farm) {
  const state = { code }
  const sim = {
    farm: start,
    field: start.fields[0],
    fieldId: 0,
    logs: [],
    running: false,
    capture: () => (captured++, 'aW1hZ2U='),
    changeView() {},
  }
  const host = mount(() => useCoach(sim, state.code, 'python', '', settings))
  return Object.assign(host, { state, sim })
}
const demo = { checkOnMount: true, demo: true, example, goal: harvestGoal }
const tested = (tutor) =>
  tutor.until((now) => ['done', 'unavailable', 'stopped'].includes(now.answer?.test?.status))
const answers = (...list) => {
  reply = () => answer(list[Math.min(sent.length, list.length) - 1])
}

test('opening the coach sends nothing, even with access ready', async () => {
  signIn(true)
  for (const settings of [{}, demo]) {
    const tutor = coach(settings)
    await tutor.now.open()
    const now = await tutor.settle()
    assert.equal(now.gate, undefined)
    // A stray completion without a request sends nothing either.
    now.enable('account-session')
    await tutor.settle()
  }
  assert.equal(posts.length, 0)
  assert.equal(captured, 0)
})

test('opening the coach without access shows no gate and sends nothing', async () => {
  const tutor = coach()
  await tutor.now.open()
  assert.equal((await tutor.settle()).gate, undefined)
  assert.equal(posts.length, 0)
})

test('confirming access starts the requested diagnosis once', async () => {
  const session = signIn()
  const tutor = coach()
  await tutor.now.open(true)
  assert.equal(tutor.now.gate.confirmed, false)
  assert.equal(posts.length, 0)
  await confirmCoach(session)
  const { enable } = tutor.now
  enable(session)
  enable(session)
  const now = await tutor.settle()
  assert.equal(posts.length, 1)
  assert.equal(posts[0].url, '/api/coach')
  assert.equal(posts[0].body.code, starters.python)
  assert.equal(now.answer.label, 'Gemini')
  assert.equal(now.gate, undefined)
  assert.equal(now.phase, undefined)
})

test('signing in to a confirmed account starts the requested diagnosis', async () => {
  for (const settings of [{}, demo]) {
    db.exec('DELETE FROM sessions; DELETE FROM gemini_confirmations; DELETE FROM gemini_usage')
    cookie = ''
    posts = []
    const tutor = coach(settings)
    await tutor.now.open(true)
    assert.equal(tutor.now.gate.player, null)
    tutor.now.enable(signIn(true))
    assert.equal((await tutor.settle()).answer.label, 'Gemini')
    assert.equal(posts.length, 1)
    assert.equal(posts[0].url, '/api/coach')
  }
})

test('cancelling the gate or changing the script sends nothing', async () => {
  const session = signIn()
  for (const leave of ['dismissGate', 'close', 'clear']) {
    const tutor = coach()
    await tutor.now.open(true)
    tutor.now[leave]()
    assert.equal(tutor.now.gate, undefined)
    await confirmCoach(session)
    tutor.now.enable(session)
    await tutor.settle()
    db.exec('DELETE FROM gemini_confirmations')
  }
  const tutor = coach()
  await tutor.now.open(true)
  await confirmCoach(session)
  tutor.state.code = 'print(1)'
  tutor.update().enable(session)
  assert.match((await tutor.settle()).message, /Gemini is ready/)
  assert.equal(posts.length, 0)
  assert.equal(captured, 0)
})

test('a guest on /debug confirms once and gets a diagnosis without an image', async () => {
  const tutor = coach(demo)
  const ready = await tutor.settle()
  assert.equal(ready.available, true)
  assert.equal(ready.guestOffered, true)
  await ready.open(true, example)
  const { guest } = tutor.now.gate
  assert.deepEqual([guest.confirmed, guest.left], [false, guestDailyLimit])
  await confirmCoach(guest.session, 'debug')
  tutor.now.enable(guest.session)
  assert.equal((await tutor.settle()).answer.label, 'Gemini')
  assert.equal(posts[0].url, '/api/coach?scenario=debug')
  assert.equal(posts[0].body.scenario, 'debug')
  assert.equal(captured, 0)

  // The next run goes straight to Gemini.
  db.exec('UPDATE gemini_usage SET last_call = 0')
  tutor.now.clear()
  await tutor.now.open(true, example)
  assert.equal(tutor.now.answer.label, 'Gemini')
  assert.equal(posts.length, 2)

  // After the allowance the gate offers sign-in.
  db.exec(`UPDATE gemini_usage SET calls = ${guestDailyLimit}`)
  assert.equal((await coach(demo).settle()).guestOffered, false)
  tutor.now.clear()
  await tutor.now.open(true, example)
  assert.equal(tutor.now.gate.guest.left, 0)
  assert.equal(posts.length, 2)
})

test('an allowance used up elsewhere also leads to sign-in', async () => {
  const tutor = coach(demo)
  await tutor.now.open(true, example)
  const { session } = tutor.now.gate.guest
  await confirmCoach(session, 'debug')
  tutor.now.enable(session)
  await tutor.settle()
  const forward = globalThis.fetch
  globalThis.fetch = (url, init) => {
    if (init.method === 'POST') db.exec(`UPDATE gemini_usage SET calls = ${guestDailyLimit}`)
    return forward(url, init)
  }
  await tutor.now.open(true, example)
  assert.equal(tutor.now.gate.guest.left, 0)
})

test('guest access stops being offered once the allowance is gone', async () => {
  // The last diagnosis uses it up.
  const tutor = coach(demo)
  await tutor.now.open(true, example)
  const { session } = tutor.now.gate.guest
  await confirmCoach(session, 'debug')
  tutor.now.enable(session)
  assert.equal((await tested(tutor)).guestOffered, true)
  db.exec(`UPDATE gemini_usage SET last_call = 0, calls = ${guestDailyLimit - 1}`)
  await tutor.now.open(true, example)
  assert.equal(tutor.now.answer.label, 'Gemini')
  assert.equal(tutor.now.guestOffered, false)

  // Another tab used it up before the access check.
  db.exec('UPDATE gemini_usage SET calls = 0')
  const second = coach(demo)
  assert.equal((await second.settle()).guestOffered, true)
  db.exec(`UPDATE gemini_usage SET calls = ${guestDailyLimit}`)
  await second.now.open(true, example)
  assert.equal(second.now.gate.guest.left, 0)
  assert.equal(second.now.guestOffered, false)

  // Another tab used it up between the access check and the diagnosis.
  db.exec('UPDATE gemini_usage SET calls = 0')
  const third = coach(demo)
  assert.equal((await third.settle()).guestOffered, true)
  const forward = globalThis.fetch
  globalThis.fetch = (url, init) => {
    if (init.method === 'POST') db.exec(`UPDATE gemini_usage SET calls = ${guestDailyLimit}`)
    return forward(url, init)
  }
  await third.now.open(true, example)
  assert.equal(third.now.gate.guest.left, 0)
  assert.equal(third.now.guestOffered, false)
})

test('signing in ends the guest offer even when the run changed meanwhile', async () => {
  const tutor = coach(demo)
  await tutor.settle()
  await tutor.now.open(true, example)
  assert.equal(tutor.now.guestOffered, true)
  tutor.state.code = 'print(1)'
  tutor.update().enable(signIn(true))
  assert.equal(tutor.now.guestOffered, false)
  assert.match(tutor.now.message, /Gemini is ready/)
  assert.equal(posts.length, 0)
})

test('/debug falls back to the saved example', async () => {
  const tutor = coach(demo)
  await tutor.now.open(true, example)
  tutor.now.dismissGate()
  assert.equal(tutor.now.declined, true)
  assert.equal(tutor.now.answer.label, 'Saved Gemini example')

  tutor.now.clear()
  assert.equal(tutor.now.declined, false)
  const asking = tutor.now.open(true, example)
  assert.equal(tutor.now.phase, 'checking')
  assert.equal(tutor.now.answer, undefined)
  await asking
  // Nothing of the example shows before the player decides.
  assert.ok(tutor.now.gate)
  assert.deepEqual(
    [tutor.now.answer, tutor.now.rows, tutor.now.line],
    [undefined, undefined, undefined],
  )
  tutor.now.close()
  assert.equal(tutor.now.declined, true)
  assert.equal(tutor.now.answer, undefined)
  await tutor.now.open(false, example)
  assert.equal(tutor.now.answer.label, 'Saved Gemini example')

  signIn(true)
  reply = () => Response.json({}, { status: 400 })
  tutor.now.clear()
  await tutor.now.open(true, example)
  assert.equal(tutor.now.declined, true)
  assert.equal(tutor.now.answer.label, 'Saved Gemini example')
  assert.match(tutor.now.message, /couldn’t diagnose/)

  // The cooldown is still running.
  tutor.now.clear()
  await tutor.now.open(true, example)
  assert.equal(tutor.now.declined, true)
  assert.match(tutor.now.message, /before asking Gemini again/)

  options.enabled = false
  tutor.now.clear()
  await tutor.now.open(true, example)
  assert.equal(tutor.now.available, false)
  assert.equal(tutor.now.answer.label, 'Saved Gemini example')
  assert.match(tutor.now.message, /off/)
})

test('with live Gemini off, /debug offers no live diagnosis', async () => {
  options.enabled = false
  const tutor = coach(demo)
  const now = await tutor.settle()
  assert.equal(now.available, false)
  assert.equal(now.guestOffered, false)
  await now.open(false, example)
  assert.equal(tutor.now.answer.label, 'Saved Gemini example')
  assert.deepEqual(calls, ['GET'])
})

const half = compilePlan(runners, starters.python, farm, { fromGarage: true }).at(-1).state

test('a working fix is tested in the worker before it is offered', async () => {
  signIn(true)
  const tutor = coach(demo, starters.python, half)
  worker.hold = true
  await tutor.now.open(true)
  assert.equal(tutor.now.answer.test.status, 'testing')
  assert.match(worker.workers[0].url, /script\.worker\.ts$/)
  worker.release()
  const { test: outcome } = (await tested(tutor)).answer
  assert.equal(outcome.result.passed, true)
  assert.equal(outcome.result.progress, '3 of 6 crates → 6 of 6')
  assert.equal(worker.jobs[0].code, fixed)
  assert.equal(worker.jobs[0].fromGarage, true)
  assert.equal(posts.length, 1)
  assert.equal(tutor.sim.farm, half)
  assert.equal(half.stock.wheat, 3)
  assert.ok(worker.workers.every((w) => w.terminated))
})

test('saved examples are tested too and local hints are not', async () => {
  options.enabled = false
  const saved = harvestExample(half, 'python', starters.python)
  const tutor = coach({ ...demo, example: saved }, starters.python, half)
  await tutor.now.open(false, saved)
  const now = await tested(tutor)
  assert.equal(now.answer.label, 'Saved Gemini example')
  assert.equal(now.answer.test.result.progress, '3 of 6 crates → 6 of 6')
  now.hint()
  assert.equal(tutor.now.answer.label, 'Local hint')
  assert.equal(tutor.now.answer.test, undefined)
  assert.equal(posts.length, 0)
})

test('stopping the wait on /debug still tests the saved example', async () => {
  signIn(true)
  let finish
  reply = () => new Promise((resolve) => (finish = () => resolve(answer(lesson('Too late')))))
  const tutor = coach(demo, starters.python, half)
  const asked = tutor.now.open(true, example)
  await tutor.until(() => finish)
  assert.equal(tutor.now.phase, 'thinking')
  tutor.now.stop()
  assert.equal(tutor.now.phase, undefined)
  assert.equal(tutor.now.answer.label, 'Saved Gemini example')
  assert.equal(tutor.now.answer.test.status, 'testing')
  finish()
  await asked
  const now = await tested(tutor)
  assert.equal(now.answer.lesson.note, 'Saved example')
  assert.equal(now.answer.test.status, 'done')
  assert.equal(now.answer.test.result.passed, true)
  assert.equal(now.declined, true)
})

test('a failed fix goes back to Gemini once and the second attempt is tested', async () => {
  signIn(true)
  answers(lesson('First', 'tractor.drive_to_field()'), lesson('Second'))
  const tutor = coach(demo, starters.python, half)
  await tutor.now.open(true)
  const { answer: shown } = await tested(tutor)
  assert.equal(posts.length, 2)
  assert.deepEqual(Object.keys(posts[1].body), ['retry', 'failure'])
  assert.equal(sent[1].script, starters.python)
  assert.equal(sent[1].failedFix.code, 'tractor.drive_to_field()')
  assert.match(sent[1].failedFix.failure, /3 of 6 crates/)
  assert.equal(shown.lesson.note, 'Second')
  assert.equal(shown.test.retried, true)
  assert.equal(shown.test.result.progress, '3 of 6 crates → 6 of 6')
})

test('a fix that fails twice is reported as failed without a third request', async () => {
  signIn(true)
  answers(lesson('First', 'print(1 / 0)'), lesson('Second', 'missing()'))
  const tutor = coach({}, 'print(undefined_name)' + '\n'.repeat(4))
  await tutor.now.open(true)
  const { test: outcome } = (await tested(tutor)).answer
  assert.equal(posts.length, 2)
  assert.match(sent[1].failedFix.failure, /ZeroDivisionError/)
  assert.equal(outcome.retried, true)
  assert.equal(outcome.result.passed, false)
  assert.match(outcome.result.error, /missing/)
})

test('when no second attempt is possible the first failure stays', async () => {
  signIn(true)
  options.siteLimit = 1
  answers(lesson('First', 'missing()'))
  const tutor = coach()
  await tutor.now.open(true)
  const now = await tested(tutor)
  assert.equal(now.answer.lesson.note, 'First')
  assert.equal(now.answer.test.result.passed, false)
  assert.match(now.answer.test.problem, /daily limit/)
})

test('a guest gets a second attempt without spending another diagnosis', async () => {
  answers(lesson('First', 'tractor.drive_to_field()'), lesson('Second'))
  const tutor = coach(demo, starters.python, half)
  await tutor.now.open(true)
  const { session } = tutor.now.gate.guest
  await confirmCoach(session, 'debug')
  tutor.now.enable(session)
  const now = await tested(tutor)
  assert.equal(now.answer.test.result.passed, true)
  assert.equal(posts[1].url, '/api/coach?scenario=debug')
  assert.deepEqual(posts[1].body.failure, { outcome: 'unfinished', error: '', crates: 3 })
  assert.equal(sent[1].failedFix.code, 'tractor.drive_to_field()')
  assert.match(sent[1].failedFix.failure, /3 of 6 wheat crates/)
  assert.equal((await coachAccess(undefined, 'debug')).guest.left, guestDailyLimit - 1)
})

test('a fix for a called job is tested through its caller', async () => {
  signIn(true)
  const home = newGame()
  const { editor, programs } = freshScripts(home, 'python')
  const [job] = programs
  const library = { programs: [{ ...job, code: 'tractor.attach()' }] }
  const reply1 = { ...lesson('Job', job.code), line: 1, rows: [], file: 'file1' }
  answers({ ...reply1, code: 'tractor.attach()\nmissing()' }, reply1)
  const tutor = coach({ library }, editor.code, home)
  await tutor.now.open(true)
  const { answer: shown } = await tested(tutor)
  assert.equal(shown.target.name, job.name)
  assert.equal(sent[1].failedFix.file, 'file1')
  assert.match(sent[1].failedFix.failure, new RegExp(job.name))
  assert.equal(shown.test.result.passed, true)
  assert.ok(shown.test.result.totals.rows > 0)
  assert.ok(shown.test.result.own.error)
  assert.ok(worker.jobs.every((j) => j.code === editor.code))
  assert.equal(worker.jobs[1].programs[0].code, job.code)
})

test('stopping a test ends the worker and sends no retry', async () => {
  signIn(true)
  answers(lesson('First', 'missing()'))
  const tutor = coach()
  worker.hold = true
  await tutor.now.open(true)
  // Looking at the field keeps the test running.
  tutor.now.close()
  assert.equal(tutor.now.answer.test.status, 'testing')
  tutor.now.stopTest()
  assert.equal(tutor.now.answer.test.status, 'stopped')
  assert.ok(worker.workers[0].terminated)
  worker.release()
  assert.equal((await tutor.settle()).answer.test.status, 'stopped')
  assert.equal(posts.length, 1)

  // Stopping during the second attempt keeps the first failure.
  let finish
  reply = () => new Promise((resolve) => (finish = () => resolve(answer(lesson('Second')))))
  tutor.now.retest()
  await tutor.until((now) => now.answer.test.status === 'retrying' && finish)
  tutor.now.stopTest()
  finish()
  const now = await tutor.settle()
  assert.equal(now.answer.lesson.note, 'First')
  assert.equal(now.answer.test.result.passed, false)
})

test('testing a second attempt again still calls it the second attempt', async () => {
  signIn(true)
  answers(lesson('First', 'tractor.drive_to_field()'), lesson('Second'))
  const tutor = coach(demo, starters.python, half)
  await tutor.now.open(true)
  assert.equal((await tested(tutor)).answer.test.retried, true)
  const again = async (status) => {
    tutor.now.retest()
    assert.equal(tutor.now.answer.test.retried, true)
    const { answer } = await tested(tutor)
    assert.equal(answer.lesson.note, 'Second')
    assert.deepEqual([answer.test.status, answer.test.retried], [status, true])
  }

  // Outdated by a farm change, then stopped.
  tutor.sim.farm = { ...half, balance: 7 }
  assert.equal(tutor.update().outdated, true)
  worker.hold = true
  tutor.now.retest()
  assert.equal(tutor.now.answer.test.status, 'testing')
  tutor.now.stopTest()
  assert.deepEqual(
    [tutor.now.answer.test.status, tutor.now.answer.test.retried],
    ['stopped', true],
  )
  worker.hold = false

  worker.broken = true
  await again('unavailable')
  worker.broken = false
  await again('done')
  assert.equal(tutor.now.answer.test.result.passed, true)
  assert.equal(posts.length, 2)
})

test('a changed script or farm discards the test', async () => {
  signIn(true)
  answers(lesson('First', 'missing()'), lesson('Second'))
  const tutor = coach()
  worker.hold = true
  await tutor.now.open(true)
  tutor.state.code = 'print(2)'
  assert.equal(tutor.update().outdated, true)
  assert.ok(worker.workers[0].terminated)
  worker.release()
  await tutor.settle()
  assert.equal(posts.length, 1)

  // Back on the same script, a farm change during the retry discards its answer.
  tutor.state.code = starters.python
  let finish
  reply = () => new Promise((resolve) => (finish = () => resolve(answer(lesson('Second')))))
  tutor.update().retest()
  await tutor.until(() => finish)
  tutor.sim.farm = { ...farm, balance: 5 }
  assert.equal(tutor.update().outdated, true)
  finish()
  assert.equal((await tutor.settle()).answer.lesson.note, 'First')

  // A finished result is discarded the same way and can be tested again locally.
  db.exec('UPDATE gemini_usage SET last_call = 0')
  reply = () => answer(lesson('Third'))
  await tutor.now.open(true)
  assert.equal((await tested(tutor)).outdated, false)
  tutor.sim.farm = { ...farm, balance: 7 }
  assert.equal(tutor.update().outdated, true)
  const count = posts.length
  tutor.now.retest()
  const now = await tested(tutor)
  assert.equal(now.outdated, false)
  assert.equal(worker.jobs.at(-1).farm.balance, 7)
  assert.equal(posts.length, count)
})

test('an unavailable simulator is not blamed on the fix', async () => {
  signIn(true)
  const tutor = coach()
  worker.broken = true
  await tutor.now.open(true)
  assert.equal((await tested(tutor)).answer.test.status, 'unavailable')
  assert.equal(posts.length, 1)
  worker.broken = false
  tutor.now.retest()
  assert.equal((await tested(tutor)).answer.test.result.passed, true)
})

function practice(id = 'fleet') {
  const exercise = lessons.find((l) => l.id === id)
  const code = exercise.starter.python
  const before = exercise.start()
  const programs = exercise.programs?.python ?? []
  const steps = compilePlan(runners, code, before, { language: 'python', programs })
  const after = steps.at(-1).state
  const result = exercise.check(after, steps)
  const practice = practiceCoach(exercise, before, code, 'python', {
    code,
    result,
    before,
    after,
    steps,
  })
  const settings = { practice, checkOnMount: practice.guestAllowed }
  return { exercise, code, result, tutor: coach(settings, code, after) }
}

test('a confirmed debug guest can diagnose all three introductory exercises immediately', async () => {
  const { guest } = await coachAccess(undefined, 'debug')
  await confirmCoach(guest.session, 'debug')
  for (const id of ['sections', 'water', 'quota']) {
    db.exec('UPDATE gemini_usage SET last_call = 0')
    const { exercise, code, result, tutor } = practice(id)
    assert.equal((await tutor.settle()).guestOffered, true)
    await tutor.now.open()
    assert.equal(tutor.now.answer.label, 'Local hint')
    const fix = practiceSolutions[id].python(code)
    answers(lesson('Solved', fix))
    const pending = await waiting(tutor, () => tutor.now.open(true))
    assert.equal(tutor.now.gate, undefined)
    assert.deepEqual(pending, {
      language: 'python',
      lines: code.split('\n').length,
      mode: 'practice',
      role: 'practice',
      rows: exercise.start().fields[0].rows.length,
      calledFiles: [],
      hasImage: false,
      hasHistory: true,
    })
    const { answer } = await tested(tutor)
    assert.equal(answer.label, 'Gemini')
    assert.deepEqual(answer.inspected, pending)
    assert.equal(answer.test.result.passed, true)
    assert.equal(posts.at(-1).url, '/api/coach?scenario=practice')
    assert.equal(posts.at(-1).body.exercise, id)
    assert.equal(posts.at(-1).body.attempt.feedback, result.feedback)
  }
  assert.equal(posts.length, 3)
  assert.equal(captured, 0)
  assert.equal((await coachAccess(undefined, 'debug')).guest.left, guestDailyLimit - 3)
})

test('practice keeps local hints after dismissal and retries a guest fix once', async () => {
  const { code, tutor } = practice('sections')
  await tutor.settle()
  for (const action of ['dismissGate', 'close']) {
    await tutor.now.open(true)
    assert.equal(tutor.now.gate.guest.confirmed, false)
    tutor.now[action]()
    assert.equal(tutor.now.declined, false)
    assert.equal(tutor.now.answer.label, 'Local hint')
    assert.equal(tutor.now.available, true)
    assert.equal(posts.length, 0)
  }
  await tutor.now.open(true)
  const { session } = tutor.now.gate.guest
  await confirmCoach(session, 'practice')
  answers(lesson('First', code), lesson('Second', practiceSolutions.sections.python(code)))
  tutor.now.enable(session)
  const { answer } = await tested(tutor)
  assert.equal(answer.test.retried, true)
  assert.equal(answer.test.result.passed, true)
  assert.equal(posts.length, 2)
  assert.equal(posts[1].url, '/api/coach?scenario=practice')
  assert.equal(posts[1].body.scenario, 'practice')
  assert.match(sent[1].failedFix.failure, /1\/5 sections cultivated/)
  assert.equal(sent[1].game, sent[0].game)
  assert.deepEqual((await coachAccess(undefined, 'debug')).guest, {
    session, confirmed: true, left: guestDailyLimit - 1,
  })
})

test('later exercises and long scripts still require Google sign-in for confirmed guests', async () => {
  const { guest } = await coachAccess(undefined, 'practice')
  await confirmCoach(guest.session, 'practice')
  for (const { id } of lessons.slice(3)) {
    const { tutor } = practice(id)
    await tutor.now.open(true)
    assert.equal(tutor.now.gate.player, null)
    assert.equal(tutor.now.gate.guest, undefined)
  }
  const first = lessons[0]
  const code = first.starter.python.padEnd(guestCodeLimit + 1)
  const practiceSettings = practiceCoach(first, first.start(), code, 'python')
  const tutor = coach({ practice: practiceSettings, checkOnMount: true }, code)
  await tutor.settle()
  await tutor.now.open(true)
  assert.equal(tutor.now.gate.player, null)
  assert.equal(tutor.now.gate.guest.confirmed, true)
  assert.equal(tutor.now.tooLongForGuest, true)
  assert.equal(posts.length, 0)
  answers(lesson('Solved', practiceSolutions.sections.python(code)))
  tutor.now.enable(signIn(true))
  const { answer } = await tested(tutor)
  assert.equal(answer.inspected.hasHistory, false)
  assert.equal(posts[0].url, '/api/coach')
  assert.equal(posts[0].body.code, code)
})

test('practice shows the exercise’s hints and asks for sign-in without guest access', async () => {
  const { exercise, result, tutor } = practice()
  await tutor.now.open()
  assert.equal(tutor.now.answer.label, 'Local hint')
  assert.ok(tutor.now.answer.lesson.note.includes(result.feedback))
  assert.deepEqual(tutor.now.answer.lesson.hints, [...exercise.hints.python])
  await tutor.now.open(true)
  assert.equal(tutor.now.gate.player, null)
  assert.equal(tutor.now.gate.guest, undefined)
  assert.equal(posts.length, 0)
  tutor.now.dismissGate()
  assert.equal(tutor.now.answer.label, 'Local hint')
})

test('signing out in another tab leads straight back to sign-in', async () => {
  const signOut = () => {
    cookie = ''
    db.exec('DELETE FROM sessions; UPDATE gemini_usage SET last_call = 0')
  }
  for (const start of [() => practice().tutor, () => coach()]) {
    db.exec('DELETE FROM gemini_confirmations; DELETE FROM gemini_usage')
    signIn(true)
    const tutor = start()
    await tutor.now.open(true)
    assert.equal((await tested(tutor)).answer.label, 'Gemini')
    const count = posts.length
    signOut()
    await tutor.now.open(true)
    assert.equal(tutor.now.gate.player, null)
    assert.equal(tutor.now.message, '')
    assert.equal(tutor.now.phase, undefined)
    assert.equal(posts.length, count)
    // Signing in again continues the same request.
    db.exec('DELETE FROM gemini_confirmations')
    tutor.now.enable(signIn(true))
    await tutor.until((now) => !now.phase)
    await tested(tutor)
    assert.equal(tutor.now.gate, undefined)
    assert.ok(posts.length > count)
  }

  // An open cloud farm belongs to one login, so it stops instead.
  signOut()
  const cloud = coach({ playerSession: 'account-session' })
  calls = []
  await cloud.now.open(true)
  assert.equal(cloud.now.gate, undefined)
  assert.match(cloud.now.message, /^Your sign-in changed\. Back up unsaved changes/)
  assert.deepEqual(calls, ['GET'])
})

test('a login that ended before the diagnosis continues as a confirmed guest', async () => {
  const { guest } = await coachAccess(undefined, 'debug')
  const tutor = coach(demo)
  await tutor.now.open(true, example)
  await confirmCoach(guest.session, 'debug')
  tutor.now.enable('ended-session')
  const now = await tested(tutor)
  assert.equal(now.answer.label, 'Gemini')
  assert.equal(now.message, '')
  assert.deepEqual(
    posts.map((p) => p.url),
    ['/api/coach?scenario=debug'],
  )
})

test('a cooldown longer than a minute shows its exact length', async () => {
  signIn(true)
  options.cooldownSeconds = '300'
  const tutor = coach()
  await tutor.now.open(true)
  await tested(tutor)
  await tutor.now.open(true)
  const [, seconds] = tutor.now.message.match(/^Wait (\d+) seconds before asking Gemini again\.$/)
  assert.ok(seconds > 60 && seconds <= 300)
})

test('practice tests a fix against the exercise and retries once', async () => {
  signIn(true)
  const { exercise, code, result, tutor } = practice()
  const fix = code.replace('farm.need(crop)', 'farm.shortage(crop)')
  answers(lesson('First', code), lesson('Second', fix))
  await tutor.now.open(true)
  const { answer: shown } = await tested(tutor)
  assert.equal(posts.length, 2)
  assert.equal(posts[0].url, '/api/coach')
  assert.equal(posts[0].body.exercise, exercise.id)
  assert.equal(posts[0].body.attempt.feedback, result.feedback)
  assert.equal(captured, 0)
  assert.match(sent[1].failedFix.failure, /6\/10 crates packed/)
  assert.equal(shown.test.retried, true)
  assert.equal(shown.test.result.progress, '6/10 crates packed → Order delivered')
  assert.equal(worker.jobs[0].programs[0].name, 'East harvester')
  assert.equal(worker.jobs[0].farm.day, 3)

  // Looking at the other field keeps the result.
  tutor.sim.fieldId = 1
  tutor.sim.farm = { ...tutor.sim.farm }
  assert.equal(tutor.update().outdated, false)
})

// Starts a diagnosis and reads the hook while Gemini's answer is pending.
async function waiting(tutor, start) {
  let finish
  const respond = reply
  reply = () => new Promise((resolve) => (finish = () => resolve(respond())))
  const asked = start()
  await tutor.until(() => finish)
  const now = tutor.now
  assert.equal(now.phase, 'thinking')
  reply = respond
  finish()
  await asked
  return now.pendingInspection
}

test('a guest diagnosis on /debug reports what was sent', async () => {
  const tutor = coach(demo, starters.python, half)
  await tutor.now.open(true)
  const { session } = tutor.now.gate.guest
  assert.equal(tutor.now.pendingInspection, undefined)
  await confirmCoach(session, 'debug')
  const pending = await waiting(tutor, () => tutor.now.enable(session))
  assert.deepEqual(pending, {
    language: 'python',
    lines: starters.python.split('\n').length,
    mode: 'demo',
    role: 'demo',
    rows: 6,
    calledFiles: [],
    hasImage: false,
    hasHistory: false,
  })
  const now = await tested(tutor)
  assert.equal(now.answer.label, 'Gemini')
  assert.deepEqual(now.answer.inspected, pending)
  assert.equal(now.pendingInspection, undefined)
  assert.equal(captured, 0)
})

test('a farm diagnosis reports its called job and one captured frame', async () => {
  signIn(true)
  const home = newGame()
  const { editor, programs } = freshScripts(home, 'python')
  const [job] = programs
  const library = { programs: [{ ...job, code: 'tractor.attach()' }] }
  const tutor = coach({ library }, editor.code, home)
  tutor.sim.lastRun = () => ({
    code: editor.code,
    fieldId: 0,
    scheduled: false,
    outcome: 'finished',
    before: home,
    after: home,
    steps: [],
  })
  const second = { ...lesson('Second', job.code), line: 1, rows: [], file: 'file1' }
  answers({ ...second, note: 'First', code: 'tractor.attach()\nmissing()' }, second)
  tutor.update()
  const pending = await waiting(tutor, () => tutor.now.open(true))
  assert.deepEqual(pending, {
    language: 'python',
    lines: editor.code.split('\n').length,
    mode: 'farm',
    role: 'global',
    rows: home.fields[0].rows.length,
    calledFiles: [job.name],
    hasImage: true,
    hasHistory: true,
  })
  assert.equal(posts[0].body.image, 'aW1hZ2U=')
  assert.deepEqual(
    posts[0].body.context.files.map((f) => f.name),
    pending.calledFiles,
  )
  // The second attempt answers the same request, without another frame.
  const now = await tested(tutor)
  assert.equal(now.answer.lesson.note, 'Second')
  assert.deepEqual(now.answer.inspected, pending)
  assert.equal(captured, 1)
})

test('a farm diagnosis without a frame or a matching run says so', async () => {
  signIn(true)
  const home = newGame()
  const [job] = freshScripts(home, 'python').programs
  const library = { programs: [job], file: job.name, machineId: job.machines[0] }
  const tutor = coach({ library }, job.code, home)
  tutor.sim.capture = () => ''
  // The latest run belongs to another file, so the report leaves it out.
  // The line a farm opens with is no run either.
  tutor.sim.logs = [{ text: 'Farm restored · Day 1' }]
  tutor.sim.lastRun = () => ({ file: 'Another file', scheduled: false })
  answers({ ...lesson('Live answer', job.code), line: 0, rows: [] })
  tutor.update()
  await tutor.now.open(true)
  const { inspected } = tutor.now.answer
  assert.deepEqual(
    [inspected.role, inspected.hasImage, inspected.hasHistory],
    ['tractor', false, false],
  )
})

test('a practice diagnosis reports the exercise and its last attempt', async () => {
  signIn(true)
  const { exercise, code, tutor } = practice()
  answers(lesson('First', code.replace('farm.need(crop)', 'farm.shortage(crop)')))
  const pending = await waiting(tutor, () => tutor.now.open(true))
  assert.deepEqual(pending, {
    language: 'python',
    lines: code.split('\n').length,
    mode: 'practice',
    role: 'practice',
    rows: exercise.start().fields[0].rows.length,
    calledFiles: [],
    hasImage: false,
    hasHistory: true,
  })
  assert.deepEqual((await tested(tutor)).answer.inspected, pending)
  assert.equal(captured, 0)
})

test('saved examples describe their recorded request and local hints inspect nothing', async () => {
  options.enabled = false
  const tutor = coach(demo, starters.python, half)
  await tutor.now.open(false, example)
  const { inspected } = tutor.now.answer
  assert.deepEqual(
    [inspected.mode, inspected.role, inspected.rows, inspected.hasImage, inspected.hasHistory],
    ['demo', 'demo', 6, true, true],
  )
  tutor.now.hint()
  assert.equal(tutor.now.answer.label, 'Local hint')
  assert.equal(tutor.now.answer.inspected, undefined)
  assert.equal(tutor.now.pendingInspection, undefined)
  assert.equal(captured, 0)
  assert.equal(posts.length, 0)
})
