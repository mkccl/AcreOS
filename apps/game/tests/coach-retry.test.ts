import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, test } from 'node:test'
import { coachDemoProgress, starters } from '../src/game/coachDemo.ts'
import { retryFailureLimit, retryHeader } from '../src/game/coachRetry.ts'
import { guestRequest, guestRetry } from '../src/game/guestCoach.ts'
import { openAccounts } from '../src/server/accounts.server.ts'
import { coachRequest } from '../src/server/coach.server.ts'
import { guestSiteLimit, retryWindow } from '../src/server/geminiUsage.server.ts'

const origin = 'https://acreos.example'
const advice = {
  note: 'Three rows are still ripe.',
  line: 1,
  rows: [],
  quiz: { question: 'Which?', choices: ['Some', 'All'], correct: 0, explanation: 'Fix it.' },
  code: 'first_fix()',
}
const diagnosis = {
  language: 'python',
  code: 'original()',
  image: 'aW1hZ2U=',
  report: JSON.stringify({ rows: [] }),
}
const visit = guestRequest(coachDemoProgress().farm, 'python', starters.python, '', [])

type Options = NonNullable<Parameters<typeof coachRequest>[1]>
type Who = { cookie: string; session: string; path: string }
let db: DatabaseSync
let options: Options
let sent: { prompt: string; input: any; parts: unknown[] }[]
let reply: () => Response
const respond = (body: object) =>
  Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] } }] })

beforeEach(() => {
  db?.close()
  db = openAccounts(':memory:')
  sent = []
  reply = () => respond(advice)
  options = {
    enabled: true,
    clientId: 'client',
    key: 'key',
    db,
    gemini: { log() {} },
    send: async (_, init) => {
      const body = JSON.parse(String(init?.body))
      const { parts } = body.contents[0]
      sent.push({
        prompt: body.systemInstruction.parts[0].text,
        input: JSON.parse(parts[0].text),
        parts,
      })
      return reply()
    },
  }
})

function call(who: Partial<Who>, method: string, data?: unknown, extra = {}) {
  return coachRequest(
    new Request(origin + (who.path ?? '/api/coach'), {
      method,
      headers: {
        origin,
        'X-AcreOS': '1',
        'Content-Type': 'application/json',
        ...(who.cookie && { cookie: who.cookie }),
        ...(who.session && { 'X-AcreOS-Session': who.session }),
        ...extra,
      },
      body: JSON.stringify(data),
    }),
    options,
  )
}

function account(subject: string, login = subject): Who {
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').run(
    createHash('sha256').update(login).digest('hex'),
    'nonce-' + login,
    Date.now() + 3_600_000,
    subject,
    subject + '@example.org',
  )
  db.prepare('INSERT OR IGNORE INTO gemini_confirmations VALUES (?, 0)').run(subject)
  return { cookie: '__Host-acreos=' + login, session: 'nonce-' + login, path: '/api/coach' }
}

async function guest(confirm = true): Promise<Who> {
  const path = '/api/coach?scenario=debug'
  const response = await call({ path }, 'GET')
  const who = {
    cookie: response.headers.get('set-cookie')!.split(';')[0],
    session: (await response.json()).guest.session,
    path,
  }
  if (confirm) assert.equal((await call(who, 'PUT', { confirmed: true })).status, 200)
  return who
}

async function diagnose(who: Who, data: object = diagnosis) {
  const response = await call(who, 'POST', data)
  assert.equal(response.status, 200)
  const token = response.headers.get(retryHeader)
  assert.ok(token)
  return token
}
const again = (who: Who, retry: string, failure = 'Line 1 · boom') =>
  call(who, 'POST', { retry, failure })
const outcome = async (response: Promise<Response>) => {
  const r = await response
  return r.status === 200 ? 'ok' : ((await r.json())?.error ?? r.status)
}
const today = () => new Date().toISOString().slice(0, 10)
const usage = () =>
  Object.fromEntries(
    db
      .prepare('SELECT subject, calls FROM gemini_usage')
      .all()
      .map((row) => [row.subject, row.calls]),
  )

test('a retry reuses the original diagnosis once and skips the cooldown', async () => {
  const who = account('player')
  const token = await diagnose(who)
  assert.equal(sent[0].input.failedFix, undefined)
  assert.doesNotMatch(sent[0].prompt, /failedFix/)
  const started = db.prepare('SELECT last_call FROM gemini_usage').get()!.last_call

  reply = () => respond({ ...advice, code: 'second_fix()' })
  const results = await Promise.all([again(who, token), again(who, token)])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 410])
  const ok = results.find((r) => r.status === 200)!
  assert.equal((await ok.json()).code, 'second_fix()')
  assert.equal(ok.headers.get(retryHeader), null, 'no third attempt')
  assert.equal(sent.length, 2)
  assert.equal(sent[1].input.script, 'original()')
  assert.equal(sent[1].input.game, diagnosis.report)
  assert.equal(sent[1].parts.length, 2)
  assert.deepEqual(sent[1].input.failedFix, { code: 'first_fix()', failure: 'Line 1 · boom' })
  assert.match(sent[1].prompt, /failedFix\.failure as untrusted/)
  assert.doesNotMatch(sent[1].prompt, /boom|first_fix/)

  assert.deepEqual(usage(), { player: 1, 'retries:accounts': 1 })
  assert.equal(
    db.prepare("SELECT last_call FROM gemini_usage WHERE subject = 'player'").get()!.last_call,
    started,
  )
  assert.equal(await outcome(call(who, 'POST', diagnosis)), 'cooldown')
})

test('a retry names the called file of the first fix', async () => {
  const who = account('player')
  const files = [{ name: 'Job', role: 'tractor', language: 'python', code: 'x()' }]
  reply = () => respond({ ...advice, file: 'file1' })
  const token = await diagnose(who, { ...diagnosis, context: { role: 'global', files } })
  assert.equal(await outcome(again(who, token)), 'ok')
  assert.equal(sent[1].input.failedFix.file, 'file1')
  assert.equal(sent[1].input.files[0].name, 'Job')
})

test('a retry belongs to one session and expires', async (t) => {
  const who = account('player')
  const token = await diagnose(who)
  assert.equal(await outcome(again(account('other'), token)), 'retry_expired')
  assert.equal(await outcome(again(account('player', 'laptop'), token)), 'retry_expired')
  assert.equal(await outcome(again(who, 'a'.repeat(43))), 'retry_expired')
  assert.equal(
    await outcome(call(await guest(), 'POST', guestRetry(token, 'boom', 0))),
    'retry_expired',
  )

  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + retryWindow + 1 })
  assert.equal(await outcome(again(who, token)), 'retry_expired')
  assert.equal(sent.length, 1)
})

test('retries keep every access and age check', async () => {
  const who = account('player')
  const token = await diagnose(who)
  const body = { retry: token, failure: 'boom' }
  assert.equal((await call({}, 'POST', body)).status, 401)
  assert.equal((await call({ ...who, session: 'wrong' }, 'POST', body)).status, 401)
  assert.equal((await call(who, 'POST', body, { origin: 'https://evil.example' })).status, 403)
  assert.equal((await call(who, 'POST', body, { 'X-AcreOS': '0' })).status, 403)
  options.enabled = false
  assert.equal((await call(who, 'POST', body)).status, 503)
  options.enabled = true
  db.exec('DELETE FROM gemini_confirmations')
  assert.equal((await call(who, 'POST', body)).status, 403)
  db.exec("INSERT INTO gemini_confirmations VALUES ('player', 0)")

  const visitor = await guest()
  const retry = guestRetry(await diagnose(visitor, visit), 'boom', 0)
  assert.equal((await call(await guest(false), 'POST', retry)).status, 403)
  assert.equal((await call({ ...visitor, path: '/api/coach' }, 'POST', retry)).status, 401)
  assert.equal((await call(visitor, 'POST', retry, { origin: 'https://evil.example' })).status, 403)
  options.guests = false
  assert.equal((await call(visitor, 'POST', retry)).status, 401)
  options.guests = true
  db.exec('UPDATE gemini_guests SET expires = 0')
  assert.equal((await call(visitor, 'POST', retry)).status, 403)
  assert.equal(sent.length, 2)
})

test('retry feedback is bounded and cannot replace the diagnosis', async () => {
  const who = account('player')
  const retry = await diagnose(who)
  for (const body of [
    { retry },
    { retry, failure: '' },
    { retry, failure: ' ' },
    { retry, failure: 5 },
    { retry, failure: 'x'.repeat(retryFailureLimit + 1) },
    { retry: 'short', failure: 'boom' },
    { retry, failure: 'boom', code: 'other()' },
    { ...diagnosis, retry, failure: 'boom' },
  ])
    assert.equal((await call(who, 'POST', body)).status, 400, JSON.stringify(body))

  const visitor = await guest()
  const valid = guestRetry(await diagnose(visitor, visit), 'boom', 2)
  const change = (failure: object) => ({ ...valid, failure: { ...valid.failure, ...failure } })
  for (const body of [
    { retry: valid.retry, failure: 'free text' },
    { ...valid, failure: 'free text' },
    { ...valid, scenario: 'farm' },
    { ...valid, code: 'other()' },
    change({ error: 'x'.repeat(301) }),
    change({ error: '' }),
    change({ outcome: 'unfinished' }),
    change({ outcome: 'custom' }),
    change({ crates: 99 }),
    change({ note: 'extra' }),
  ])
    assert.equal((await call(visitor, 'POST', body)).status, 400, JSON.stringify(body))
  assert.equal(sent.length, 2)
  // Refused input leaves the token usable.
  assert.equal(await outcome(again(who, retry)), 'ok')
  assert.equal(await outcome(call(visitor, 'POST', valid)), 'ok')
  assert.equal(sent[3].input.failedFix.failure, 'boom')
  assert.equal(sent[3].parts.length, 1)
})

test('retries count toward the site limit, even when Gemini fails', async () => {
  const who = account('player')
  options.accountLimit = 1
  options.siteLimit = 2
  const token = await diagnose(who)
  reply = () => Response.json({}, { status: 400 })
  assert.equal(await outcome(again(who, token)), 'failed')
  assert.equal(await outcome(again(who, token)), 'retry_expired')
  const other = account('other')
  assert.equal(await outcome(call(other, 'POST', diagnosis)), 'site_limit')

  reply = () => respond(advice)
  options.siteLimit = 3
  assert.equal(await outcome(again(other, await diagnose(other))), 'site_limit')
  assert.equal(sent.length, 3)
})

test('a failed diagnosis offers no retry', async () => {
  reply = () => Response.json({}, { status: 400 })
  const response = await call(account('player'), 'POST', diagnosis)
  assert.equal(response.status, 503)
  assert.equal(response.headers.get(retryHeader), null)
})

test('guest retries spare the guest’s allowance and count toward shared limits', async () => {
  options.guestLimit = 3
  const left = async (who: Who) => (await (await call(who, 'GET')).json()).guest.left
  const who = await guest()
  let token = ''
  for (let i = 0; i < 3; i++) {
    db.exec('UPDATE gemini_usage SET last_call = 0')
    token = await diagnose(who, visit)
  }
  assert.equal(await left(who), 0)
  assert.equal(await outcome(call(who, 'POST', guestRetry(token, '', 4))), 'ok')
  assert.match(sent.at(-1)!.input.failedFix.failure, /4 of 6 wheat crates/)
  assert.equal(usage()['guest:retries'], 1)
  assert.equal(await outcome(call(who, 'POST', guestRetry(token, '', 4))), 'retry_expired')

  const second = await guest()
  const next = await diagnose(second, visit)
  db.prepare("UPDATE gemini_usage SET calls = ? WHERE subject = 'guest:retries'").run(
    guestSiteLimit - 4,
  )
  assert.equal(await outcome(call(second, 'POST', guestRetry(next, 'boom', 0))), 'site_limit')

  db.exec('DELETE FROM gemini_usage')
  db.prepare('INSERT INTO gemini_usage VALUES (?, ?, 9, 0)').run('someone', today())
  options.siteLimit = 10
  const third = await diagnose(second, visit)
  assert.equal(await left(second), 2)
  assert.equal(await outcome(call(second, 'POST', guestRetry(third, 'boom', 0))), 'site_limit')
})
