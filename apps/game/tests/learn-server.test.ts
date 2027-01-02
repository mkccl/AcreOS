import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { coachDemoProgress, starters } from '../src/game/coachDemo.ts'
import { retryHeader } from '../src/game/coachRetry.ts'
import { guestDailyLimit, guestRequest } from '../src/game/guestCoach.ts'
import { confirmAge, LearnError, learnService, loadAccess } from '../src/game/learn/client.ts'
import { buildExercise, generateSpecs, introSpec } from '../src/game/learn/templates.ts'
import {
  limits,
  type AdaptRequest,
  type Help,
  type HelpRequest,
  type Proposal,
} from '../src/game/learn/types.ts'
import { accountRequest, openAccounts } from '../src/server/accounts.server.ts'
import { coachRequest } from '../src/server/coach.server.ts'
import { learnDailyLimits, retryWindow } from '../src/server/geminiUsage.server.ts'
import { learnRequest, type LearnServerOptions } from '../src/server/learn.server.ts'

const origin = 'https://acreos.example'
const clientId = 'test-client'
const folder = mkdtempSync(join(tmpdir(), 'acreos-learn-'))
process.env.ACREOS_DB_PATH = join(folder, 'farms.sqlite')
const db = openAccounts(process.env.ACREOS_DB_PATH)
after(() => {
  db.close()
  rmSync(folder, { recursive: true, force: true })
})

const condSpec = introSpec('conditions')
const nextSpec = generateSpecs('conditions', 1, 'learn-test', 1)[0]
const helpPayload: HelpRequest = {
  kind: 'help',
  spec: condSpec,
  language: 'python',
  code: 'for row in field.rows:\n    pass',
  summary: 'Dry rows were skipped.',
  attempts: [],
}
const adaptPayload: AdaptRequest = {
  kind: 'adapt',
  spec: condSpec,
  language: 'python',
  outcome: 'shortcut',
  help: 0,
  runs: 1,
  code: 'for row in field.rows:\n    if row.index in [0, 2, 3]:\n        pass',
  attempts: [],
  evidence: 'Hard-coded rows failed on hidden fields.',
  intent: 'repair',
  allowed: ['conditions'],
  history: [],
}
const helpReply: Help = {
  question: 'What property marks a dry row regardless of position?',
  hint: 'Check row.needs_water inside the loop.',
  line: 2,
  rows: [1, 3, 4],
  solution: buildExercise(condSpec).solution.python,
}
const adaptReply: Proposal = {
  gap: 'Hard-coded row numbers',
  candidates: [
    {
      spec: nextSpec,
      reason: 'Moves dry rows and adds another crop.',
      solution: buildExercise(nextSpec).solution.python,
    },
  ],
}

const geminiJson = (body: object) =>
  Response.json({
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(body) }] } }],
  })

type Visitor = { cookie: string; session: string }
let sent: any[]
let logged: unknown[]
let options: LearnServerOptions
let upstream: (body: any) => Response

beforeEach(() => {
  db.exec(
    'DELETE FROM sessions; DELETE FROM gemini_guests; DELETE FROM gemini_confirmations; DELETE FROM gemini_usage',
  )
  sent = []
  logged = []
  upstream = (body) =>
    geminiJson(
      body.generationConfig?.responseSchema?.properties?.candidates ? adaptReply : helpReply,
    )
  options = {
    enabled: true,
    origin,
    key: 'secret-key',
    db,
    gemini: { retryDelay: 1, log: (entry) => logged.push(entry) },
    send: async (_url, init) => {
      const parsed = JSON.parse(String(init?.body))
      sent.push(parsed)
      return upstream(parsed)
    },
  }
})

function makeRequest(
  path: string,
  method: string,
  visitor?: Partial<Visitor>,
  data?: unknown,
  extra: Record<string, string> = {},
) {
  return new Request(origin + path, {
    method,
    headers: {
      origin,
      'X-AcreOS': '1',
      ...(data !== undefined && { 'Content-Type': 'application/json' }),
      ...(visitor?.cookie && { cookie: visitor.cookie }),
      ...(visitor?.session && { 'X-AcreOS-Session': visitor.session }),
      ...extra,
    },
    ...(data !== undefined && { body: JSON.stringify(data) }),
  })
}

const call = (
  method: string,
  visitor?: Partial<Visitor>,
  data?: unknown,
  extra?: Record<string, string>,
) => learnRequest(makeRequest('/api/learn', method, visitor, data, extra), options)

const readCookie = (response: Response) => response.headers.get('set-cookie')!.split(';')[0]
const skipCooldown = () => db.exec('UPDATE gemini_usage SET last_call = 0')
const today = () => new Date().toISOString().slice(0, 10)
const outcome = async (response: Promise<Response>) => {
  const res = await response
  const body = await res.json()
  return res.status === 200 ? 'ok' : (body?.error ?? res.status)
}

async function guestVisit(): Promise<Visitor> {
  const response = await call('GET')
  const access = await response.json()
  return { cookie: readCookie(response), session: access.session }
}

async function confirmedGuest(): Promise<Visitor> {
  const visitor = await guestVisit()
  assert.equal((await call('PUT', visitor, { confirmed: true })).status, 200)
  return visitor
}

function signedInAccount(subject: string, confirm = true, login = subject): Visitor {
  const digest = createHash('sha256').update(login).digest('hex')
  db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').run(
    digest,
    'nonce-' + login,
    Date.now() + 3_600_000,
    subject,
    subject + '@example.org',
  )
  db.prepare('DELETE FROM gemini_confirmations WHERE subject = ?').run(subject)
  if (confirm) db.prepare('INSERT INTO gemini_confirmations VALUES (?, 0)').run(subject)
  return { cookie: '__Host-acreos=' + login, session: 'nonce-' + login }
}

test('GET returns null when off or guests disabled while signed out', async () => {
  options.enabled = false
  assert.equal(await (await call('GET')).json(), null)
  assert.equal((await call('PUT', undefined, { confirmed: true })).status, 503)
  assert.equal((await call('POST', undefined, helpPayload)).status, 503)

  options.enabled = true
  options.guests = 'false'
  assert.equal(await (await call('GET')).json(), null)
  assert.equal((await call('POST', undefined, helpPayload)).status, 401)

  // Signed-in accounts still work when guest access is off.
  const player = signedInAccount('player', false)
  assert.deepEqual(await (await call('GET', { cookie: player.cookie })).json(), {
    session: player.session,
    confirmed: false,
    guest: false,
    left: 40,
  })
})

test('guest and account 18+ confirmations reuse existing tables and stay isolated', async () => {
  const guest = await guestVisit()
  assert.deepEqual(await (await call('GET', { cookie: guest.cookie })).json(), {
    session: guest.session,
    confirmed: false,
    guest: true,
    left: 20,
  })
  assert.equal((await call('POST', guest, helpPayload)).status, 403)
  assert.equal((await call('PUT', guest, { confirmed: false })).status, 400)
  assert.equal((await call('PUT', guest, { confirmed: true, extra: 1 })).status, 400)

  const put = await call('PUT', guest, { confirmed: true })
  assert.equal(put.status, 200)
  assert.ok(put.headers.get('set-cookie')!.includes('Max-Age=86400'))
  assert.deepEqual(await put.json(), {
    session: guest.session,
    confirmed: true,
    guest: true,
    left: 20,
  })
  // Repeating PUT does not extend again.
  const repeat = await call('PUT', guest, { confirmed: true })
  assert.equal(repeat.status, 200)
  assert.equal(repeat.headers.get('set-cookie'), null)

  // Guest confirmation does not carry over after signing in with Google.
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const keys = createLocalJWKSet({ keys: [await exportJWK(publicKey)] })
  const now = Math.floor(Date.now() / 1000)
  const credential = await new SignJWT({
    sub: 'learner-1',
    nonce: guest.session,
    email: 'learner@example.org',
    email_verified: true,
    iss: 'https://accounts.google.com',
    aud: clientId,
    iat: now,
    exp: now + 3600,
  })
    .setProtectedHeader({ alg: 'RS256' })
    .sign(privateKey)
  const login = await accountRequest(
    makeRequest('/api/account', 'POST', { cookie: guest.cookie }, { credential }),
    { clientId, origin, db, keys },
  )
  assert.equal(login.status, 200)
  const { player } = await login.json()
  const account = { cookie: readCookie(login), session: player.session }
  assert.equal((await (await call('GET', { cookie: account.cookie })).json()).confirmed, false)
  assert.equal((await call('POST', account, helpPayload)).status, 403)
  assert.equal((await call('PUT', account, { confirmed: true })).status, 200)
  assert.ok(db.prepare('SELECT 1 FROM gemini_confirmations WHERE subject = ?').get('learner-1'))
})

test('origin, CSRF, session binding, and strict validation are enforced', async () => {
  const first = await confirmedGuest()
  const second = await confirmedGuest()
  for (const [method, body] of [
    ['PUT', { confirmed: true }],
    ['POST', helpPayload],
  ] as const) {
    assert.equal((await call(method, undefined, body)).status, 401)
    assert.equal((await call(method, { cookie: first.cookie }, body)).status, 401)
    assert.equal((await call(method, { ...first, session: second.session }, body)).status, 401)
    assert.equal((await call(method, first, body, { origin: 'https://evil.example' })).status, 403)
    assert.equal((await call(method, first, body, { 'X-AcreOS': '0' })).status, 403)
    assert.equal((await call(method, first, body, { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  }
  assert.equal((await call('GET', { ...first, session: second.session })).status, 401)
  assert.equal((await call('DELETE', first)).status, 405)

  // Strict POST validation rejects extra keys, bad specs, and overlong strings.
  for (const bad of [
    null,
    { ...helpPayload, extra: true },
    { ...helpPayload, spec: { ...condSpec, layout: [0, 0] } },
    { ...adaptPayload, allowed: [] },
    { ...adaptPayload, code: 'x'.repeat(limits.code + 1) },
  ])
    assert.equal((await call('POST', first, bad)).status, 400)
  assert.equal(sent.length, 0)
})

test('learn has its own budget (20 guest / 40 account / 200 guests / 3s cooldown) isolated from /debug', async () => {
  assert.deepEqual(learnDailyLimits({}), { site: 300, guest: 20, guests: 200, account: 40 })

  const guest = await confirmedGuest()
  // Concurrent calls trigger the 3-second cooldown.
  const results = await Promise.all([1, 2].map(() => outcome(call('POST', guest, helpPayload))))
  assert.deepEqual(results.sort(), ['cooldown', 'ok'])
  const cool = await (await call('POST', guest, helpPayload)).json()
  assert.equal(cool.error, 'cooldown')
  assert.ok(cool.retryAfter >= 1 && cool.retryAfter <= 3)

  // Learn guest calls must NOT consume /debug guest allowance!
  const debugGet = await coachRequest(
    makeRequest('/api/coach?scenario=debug', 'GET', { cookie: guest.cookie }),
    { enabled: true, clientId, origin, key: 'secret-key', db },
  )
  const debugAccess = await debugGet.json()
  assert.equal(debugAccess.guest.left, guestDailyLimit)

  // Confirming on /learn already confirmed gemini_guests, and /debug still has full guestDailyLimit/day budget.
  const debugPayload = guestRequest(coachDemoProgress().farm, 'python', starters.python, '', [])
  const debugPost = await coachRequest(
    makeRequest('/api/coach?scenario=debug', 'POST', guest, debugPayload),
    {
      enabled: true,
      clientId,
      origin,
      key: 'secret-key',
      db,
      gemini: { log() {} },
      send: async () =>
        geminiJson({
          note: 'Three rows left.',
          line: 1,
          rows: [2],
          quiz: { question: 'Why?', choices: ['A', 'B'], correct: 0, explanation: 'Because.' },
          code: 'tractor.drive_to_field()',
        }),
    },
  )
  assert.equal(debugPost.status, 200)

  // Custom limits via options: per-guest, all-guests, per-account, and shared site limit.
  db.exec('DELETE FROM gemini_usage')
  options.learnGuestLimit = 2
  options.learnGuestsLimit = 3
  options.learnAccountLimit = 2
  options.siteLimit = 4

  assert.equal(await outcome(call('POST', guest, helpPayload)), 'ok')
  skipCooldown()
  assert.equal(await outcome(call('POST', guest, adaptPayload)), 'ok')
  skipCooldown()
  assert.equal(await outcome(call('POST', guest, helpPayload)), 'daily_limit')

  const guest2 = await confirmedGuest()
  assert.equal((await (await call('GET', { cookie: guest2.cookie })).json()).left, 1)
  assert.equal(await outcome(call('POST', guest2, helpPayload)), 'ok')
  const guest3 = await confirmedGuest()
  assert.equal((await (await call('GET', { cookie: guest3.cookie })).json()).left, 0)
  assert.equal(await outcome(call('POST', guest3, helpPayload)), 'site_limit')

  // Account shares the overall site limit (4 total, 3 used -> 1 left).
  const acc = signedInAccount('acct-1')
  assert.equal((await (await call('GET', { cookie: acc.cookie })).json()).left, 1)
  assert.equal(await outcome(call('POST', acc, helpPayload)), 'ok')
  skipCooldown()
  assert.equal(await outcome(call('POST', acc, helpPayload)), 'site_limit')
})

test('retries are single-use, session-bound, skip personal limits/cooldown, and count toward site limits only', async (t) => {
  options.learnGuestLimit = 1
  options.learnGuestsLimit = 5
  options.siteLimit = 5

  const guest = await confirmedGuest()
  const first = await call('POST', guest, adaptPayload)
  assert.equal(first.status, 200)
  const token = first.headers.get(retryHeader)
  assert.ok(token)

  // Guest now has 0 personal calls left and is on cooldown, yet retry still succeeds!
  assert.equal((await (await call('GET', { cookie: guest.cookie })).json()).left, 0)

  // Another session cannot use this token.
  const other = await confirmedGuest()
  assert.equal(
    await outcome(call('POST', other, { retry: token, failure: 'Hidden field failed.' })),
    'retry_expired',
  )

  // Concurrent duplicate retries: only one succeeds.
  const [r1, r2] = await Promise.all([
    call('POST', guest, { retry: token, failure: 'Previous script passed.' }),
    call('POST', guest, { retry: token, failure: 'Previous script passed.' }),
  ])
  assert.deepEqual([r1.status, r2.status].sort(), [200, 410])
  const ok = r1.status === 200 ? r1 : r2
  assert.equal(ok.headers.get(retryHeader), null, 'no second retry offered')
  assert.match(sent.at(-1).contents[0].parts[0].text, /Previous script passed/)

  // Retry counted in learn:guest:retries (site + guests pool), not personal allowance.
  const retriesRow = db
    .prepare("SELECT calls FROM gemini_usage WHERE subject = 'learn:guest:retries'")
    .get()
  assert.equal(retriesRow?.calls, 1)

  // Expired retry token returns 410.
  const acc = signedInAccount('acct-retry')
  const accFirst = await call('POST', acc, helpPayload)
  const accToken = accFirst.headers.get(retryHeader)!
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + retryWindow + 1 })
  assert.equal(
    await outcome(call('POST', acc, { retry: accToken, failure: 'Visible field failed.' })),
    'retry_expired',
  )
})

test('retries respect overall site limit and learn guest pool limit', async () => {
  options.learnGuestLimit = 5
  options.learnGuestsLimit = 2
  options.siteLimit = 10
  db.prepare('INSERT INTO gemini_usage VALUES (?, ?, 1, 0)').run('learn:guest:someone', today())

  const guest = await confirmedGuest()
  const res = await call('POST', guest, helpPayload)
  assert.equal(res.status, 200)
  const token = res.headers.get(retryHeader)!
  // Now 2 of 2 learn guest calls are used -> guest retry hits site_limit.
  assert.equal(await outcome(call('POST', guest, { retry: token, failure: 'Boom' })), 'site_limit')

  // Account retry respects overall site limit too.
  db.exec('DELETE FROM gemini_usage')
  options.siteLimit = 1
  const acc = signedInAccount('acct-site')
  const accRes = await call('POST', acc, helpPayload)
  assert.equal(accRes.status, 200)
  assert.equal(
    await outcome(call('POST', acc, { retry: accRes.headers.get(retryHeader)!, failure: 'Boom' })),
    'site_limit',
  )
})

test('server reads learn limits from environment variables', async (t) => {
  Object.assign(process.env, {
    ACREOS_GEMINI_ENABLED: 'true',
    ACREOS_ORIGIN: origin,
    GEMINI_API_KEY: 'secret-key',
    ACREOS_GEMINI_SITE_DAILY_LIMIT: '50',
    ACREOS_LEARN_GUEST_DAILY_LIMIT: '7',
    ACREOS_LEARN_GUESTS_DAILY_LIMIT: '12',
    ACREOS_LEARN_ACCOUNT_DAILY_LIMIT: '9',
    ACREOS_GEMINI_GUESTS_ENABLED: 'true',
  })
  t.mock.method(globalThis, 'fetch', () => geminiJson(helpReply))

  const res = await learnRequest(makeRequest('/api/learn', 'GET'))
  const access = await res.json()
  assert.equal(access.guest, true)
  assert.equal(access.left, 7)

  const acc = signedInAccount('env-player')
  const accRes = await learnRequest(makeRequest('/api/learn', 'GET', { cookie: acc.cookie }))
  assert.equal((await accRes.json()).left, 9)
})

test('client loadAccess, confirmAge, learnService validate responses, map errors and honor abort', async () => {
  let cookie = ''
  const send: typeof fetch = async (url, init) => {
    const headers = new Headers(init?.headers)
    headers.set('origin', origin)
    if (cookie) headers.set('cookie', cookie)
    const response = await learnRequest(
      new Request(origin + String(url), {
        method: init?.method,
        headers,
        body: init?.body,
      }),
      options,
    )
    const setCookie = response.headers.get('set-cookie')
    if (setCookie) cookie = setCookie.split(';')[0]
    return response
  }

  const access = await loadAccess(undefined, { send })
  assert.ok(access)
  assert.equal(access.confirmed, false)
  assert.equal(access.guest, true)

  const confirmed = await confirmAge(access, { send })
  assert.equal(confirmed.confirmed, true)

  const waits: number[] = []
  const service = learnService(confirmed, {
    send,
    wait: async (ms) => {
      waits.push(ms)
    },
  })
  const first = await service.ask<Proposal>(adaptPayload)
  assert.deepEqual(first.answer, adaptReply)
  assert.ok(first.retry)

  // Retry succeeds once, second call fails immediately with retry_expired.
  const second = await first.retry!('Previous script passed.')
  assert.deepEqual(second, adaptReply)
  await assert.rejects(
    first.retry!('Again'),
    (error) => error instanceof LearnError && error.reason === 'retry_expired',
  )

  // Friendly cooldown error message.
  await assert.rejects(
    service.ask<Help>(helpPayload),
    (error) => error instanceof LearnError && /Wait \d+ seconds?/.test(error.message),
  )
  assert.equal(waits.length, 2)

  // A request that waited out the cooldown goes through.
  const patient = learnService(confirmed, {
    send,
    wait: async () => {
      skipCooldown()
    },
  })
  const [a, b] = await Promise.all([patient.ask<Help>(helpPayload), patient.ask<Help>(helpPayload)])
  // Both answers keep their own retry.
  assert.ok(await a.retry!('Visible field failed.'))
  assert.ok(await b.retry!('Visible field failed.'))

  // Confirming after the guest session expired opens a new one.
  cookie = ''
  const renewed = await confirmAge(access, { send })
  assert.equal(renewed.confirmed, true)
  assert.notEqual(renewed.session, access.session)

  // Client rejects invalid server response payload.
  const badService = learnService(confirmed, {
    send: async () => Response.json({ wrong: true }),
  })
  await assert.rejects(
    badService.ask<Help>(helpPayload),
    (error) => error instanceof LearnError && /unusable response/.test(error.message),
  )

  // Friendly error messages for busy / timeout / daily_limit / site_limit.
  const errorService = (status: number, body: object) =>
    learnService(confirmed, { send: async () => Response.json(body, { status }) })
  await assert.rejects(
    errorService(504, { error: 'timeout' }).ask(helpPayload),
    (e) => e instanceof LearnError && /too long/.test(e.message),
  )
  await assert.rejects(
    errorService(503, { error: 'busy' }).ask(helpPayload),
    (e) => e instanceof LearnError && /busy/.test(e.message),
  )
  await assert.rejects(
    errorService(429, { error: 'daily_limit' }).ask(helpPayload),
    (e) => e instanceof LearnError && /daily Gemini limit/.test(e.message),
  )
  await assert.rejects(
    errorService(429, { error: 'site_limit' }).ask(helpPayload),
    (e) => e instanceof LearnError && /AcreOS reached/.test(e.message),
  )

  // loadAccess returns null when off or unreachable.
  assert.equal(await loadAccess(undefined, { send: async () => Response.json(null) }), null)
  assert.equal(
    await loadAccess(undefined, {
      send: async () => {
        throw TypeError('offline')
      },
    }),
    null,
  )

  // Caller AbortSignal propagates abort instead of turning into a timeout error.
  const controller = new AbortController()
  const hangService = learnService(confirmed, {
    send: (_url, init) =>
      new Promise((_resolve, reject) => {
        init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))
      }),
  })
  const pendingAsk = hangService.ask(helpPayload, controller.signal)
  controller.abort(new DOMException('Cancelled by learner', 'AbortError'))
  await assert.rejects(pendingAsk, (error) => !(error instanceof LearnError))
})
