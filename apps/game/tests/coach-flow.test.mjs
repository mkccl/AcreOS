import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { coachDemoProgress, starters } from '../src/game/coachDemo.ts'
import { openAccounts } from '../src/server/accounts.server.ts'
import { coachRequest } from '../src/server/coach.server.ts'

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
const { confirmCoach } = await server.ssrLoadModule('/src/game/coach.ts')
const { mount } = await server.ssrLoadModule(shim)

const origin = 'https://acreos.example'
const lesson = (note) => ({
  note,
  line: 4,
  rows: [2, 4, 6],
  quiz: { question: 'Which?', choices: ['Some', 'All'], correct: 0, explanation: 'Fix it.' },
  code: 'tractor.drive_to_field()',
})
const example = lesson('Saved example')
const { farm } = coachDemoProgress()

let db, options, calls, posts, captured, cookie, reply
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
  reply = () =>
    Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(lesson('Live answer')) }] } }],
    })
  options = {
    enabled: true,
    clientId: 'client',
    key: 'key',
    db,
    gemini: { log() {}, retryDelay: 1 },
    send: async () => reply(),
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

function coach(settings = {}, code = starters.python) {
  const state = { code }
  const sim = {
    farm,
    field: farm.fields[0],
    fieldId: 0,
    logs: [],
    running: false,
    capture: () => (captured++, 'aW1hZ2U='),
    changeView() {},
  }
  const host = mount(() => useCoach(sim, state.code, 'python', '', settings))
  return Object.assign(host, { state })
}
const demo = { checkOnMount: true, demo: true, example }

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
  assert.deepEqual([guest.confirmed, guest.left], [false, 3])
  await confirmCoach(guest.session, true)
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
  db.exec('UPDATE gemini_usage SET calls = 3')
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
  await confirmCoach(session, true)
  tutor.now.enable(session)
  await tutor.settle()
  const forward = globalThis.fetch
  globalThis.fetch = (url, init) => {
    if (init.method === 'POST') db.exec('UPDATE gemini_usage SET calls = 3')
    return forward(url, init)
  }
  await tutor.now.open(true, example)
  assert.equal(tutor.now.gate.guest.left, 0)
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
