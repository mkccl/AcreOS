import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { coach, coachAccess, CoachError } from '../src/game/coach.ts'
import { coachTimeout, geminiTimeout } from '../src/game/coachErrors.ts'
import { getAdvice } from '../src/game/gemini.server.ts'
import {
  GeminiError,
  thinkingLevel,
  type CallLog,
  type GeminiOptions,
} from '../src/game/geminiTransport.server.ts'
import { openAccounts } from '../src/server/accounts.server.ts'
import { coachRequest } from '../src/server/coach.server.ts'
import { dailyLimits, type UsageOptions } from '../src/server/geminiUsage.server.ts'

const input = {
  language: 'python',
  code: 'secret_script()',
  image: 'c2VjcmV0LWltYWdl',
  report: JSON.stringify({ rows: [], error: 'secret-report' }),
} as const
const advice = {
  note: 'secret-note',
  line: 1,
  rows: [],
  quiz: {
    question: 'Where can you start working?',
    choices: ['The field', 'The garage'],
    correct: 0,
    explanation: 'Drive to the field first.',
  },
  code: 'tractor.drive_to_field()',
}
const text = JSON.stringify(advice)
const usageMetadata = {
  promptTokenCount: 900,
  cachedContentTokenCount: 100,
  thoughtsTokenCount: 400,
  candidatesTokenCount: 150,
  totalTokenCount: 1450,
}
const candidate = (finishReason: string, parts?: object[]) => ({
  candidates: [{ finishReason, content: parts ? { parts } : { role: 'model' } }],
  usageMetadata,
})
const success = () => Response.json(candidate('STOP', [{ text }]))
const status = (code: number, error: object = {}, headers = {}) =>
  Response.json(
    { error: { code, message: 'secret-provider-text', ...error } },
    { status: code, headers },
  )
const hang: typeof fetch = (_, init) =>
  new Promise((_, reject) =>
    init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)),
  )

let logs: CallLog[]
let sent: { url: string; config: any }[]
const quiet: GeminiOptions = { retryDelay: 1, log: (entry) => logs.push(entry) }
beforeEach(() => {
  logs = []
  sent = []
})

function provider(...replies: (() => Response)[]): typeof fetch {
  return async (url, init) => {
    sent.push({ url: String(url), config: JSON.parse(String(init?.body)).generationConfig })
    return replies[Math.min(sent.length, replies.length) - 1]()
  }
}
const ask = (send: typeof fetch, options: GeminiOptions = {}, model = 'gemini-4-hydrogen') =>
  getAdvice(input, 'secret-key', model, send, { ...quiet, ...options })
const fails = (reason: string) => (error: unknown) =>
  error instanceof GeminiError && error.reason === reason

test('requests leave room for thinking and only send levels the model accepts', async () => {
  await ask(provider(success))
  assert.ok(sent[0].config.maxOutputTokens >= 32768)
  assert.deepEqual(sent[0].config.thinkingConfig, { thinkingLevel: 'MEDIUM' })
  await ask(provider(success), { thinking: ' LOW ' })
  assert.deepEqual(sent[1].config.thinkingConfig, { thinkingLevel: 'LOW' })
  await ask(provider(success), { thinking: 'high' }, 'gemini-2.5-pro')
  assert.equal(sent[2].config.thinkingConfig, undefined)

  assert.equal(thinkingLevel('gemini-4-hydrogen', 'minimal'), 'low')
  assert.equal(thinkingLevel('gemini-4-hydrogen', 'xhigh'), 'xhigh')
  assert.equal(thinkingLevel('gemini-4-hydrogen', 'nonsense'), 'medium')
  assert.equal(thinkingLevel('gemini-4-carbon', 'xhigh'), 'high')
  assert.equal(thinkingLevel('gemini-3.6-flash', 'minimal'), 'minimal')
  assert.equal(thinkingLevel('gemini-3-pro-preview'), undefined)
  for (const model of ['gemini-2.5-flash', 'gemini-9-unknown', 'constructor'])
    assert.equal(thinkingLevel(model, 'medium'), undefined)
})

test('an answer split across parts is joined without thoughts or signatures', async () => {
  const parts = [
    { thought: true, text: 'thinking aloud' },
    { text: text.slice(0, 30) },
    { text: text.slice(30) },
    { text: '', thoughtSignature: 'c2ln' },
    { thoughtSignature: 'c2ln' },
  ]
  assert.deepEqual(await ask(provider(() => Response.json(candidate('STOP', parts)))), advice)
})

test('unusable replies fail with a distinct reason and one log line', async () => {
  const cases: [string, () => Response][] = [
    ['truncated', () => Response.json(candidate('MAX_TOKENS'))],
    ['truncated', () => Response.json(candidate('MAX_TOKENS', [{ text: text.slice(0, 40) }]))],
    ['truncated', () => Response.json(candidate('CONTINUATION'))],
    ['prompt_blocked', () => Response.json({ promptFeedback: { blockReason: 'SAFETY' } })],
    ['response_blocked', () => Response.json(candidate('SAFETY'))],
    ['response_blocked', () => Response.json(candidate('RECITATION', [{ text }]))],
    ['incomplete', () => Response.json(candidate('MALFORMED_RESPONSE'))],
    ['no_candidates', () => Response.json({})],
    ['no_candidates', () => Response.json({ candidates: [] })],
    ['no_candidates', () => Response.json(null)],
    ['empty_response', () => Response.json(candidate('STOP'))],
    ['empty_response', () => Response.json(candidate('STOP', [{ thought: true, text }]))],
    ['invalid_json', () => new Response('<html>')],
    ['invalid_json', () => Response.json(candidate('STOP', [{ text: 'secret-note {' }]))],
    ['invalid_lesson', () => Response.json(candidate('STOP', [{ text: 'null' }]))],
    ['invalid_lesson', () => Response.json(candidate('STOP', [{ text: '{"note":"secret"}' }]))],
    ['http_error', () => status(400, { status: 'INVALID_ARGUMENT' })],
    ['http_error', () => status(403)],
    ['timeout', () => status(504)],
  ]
  for (const [reason, reply] of cases) {
    logs = []
    sent = []
    await assert.rejects(ask(provider(reply)), fails(reason))
    assert.equal(sent.length, 1, reason + ' is not retried')
    assert.equal(logs.length, 1)
    assert.equal(logs[0].outcome, 'error')
    assert.equal(logs[0].reason, reason)
    assert.doesNotMatch(JSON.stringify(logs), /secret/)
  }
  await assert.rejects(
    ask(async () => {
      throw TypeError('fetch failed')
    }),
    fails('network'),
  )
})

test('each call logs its outcome, timing and token usage without content', async () => {
  await ask(provider(success))
  await assert.rejects(ask(provider(() => Response.json(candidate('MAX_TOKENS')))))
  assert.equal(logs.length, 2)
  const tokens = { input: 900, cached: 100, thinking: 400, output: 150, total: 1450 }
  const [ok, cut] = logs
  assert.equal(typeof ok.latencyMs, 'number')
  assert.deepEqual(
    { ...ok, latencyMs: 0 },
    {
      event: 'gemini_call',
      outcome: 'ok',
      reason: null,
      status: 200,
      finishReason: 'STOP',
      latencyMs: 0,
      model: 'gemini-4-hydrogen',
      thinkingLevel: 'medium',
      attempts: 1,
      tokens,
    },
  )
  assert.equal(cut.reason, 'truncated')
  assert.equal(cut.finishReason, 'MAX_TOKENS')
  assert.deepEqual(cut.tokens, tokens)
  assert.doesNotMatch(JSON.stringify(logs), /secret|c2VjcmV0/)

  await assert.rejects(
    ask(
      provider(() =>
        Response.json({
          candidates: [{ finishReason: 'secret text' }],
          usageMetadata: { promptTokenCount: 'secret' },
        }),
      ),
    ),
  )
  assert.doesNotMatch(JSON.stringify(logs), /secret/)
})

test('transient provider errors get one retry inside the deadline', async () => {
  for (const code of [429, 500, 503]) {
    logs = []
    sent = []
    assert.deepEqual(await ask(provider(() => status(code), success)), advice)
    assert.equal(logs.length, 1)
    assert.equal(logs[0].attempts, 2)
    assert.equal(logs[0].status, 200)
  }
  sent = []
  await assert.rejects(
    ask(provider(() => status(503, { status: 'UNAVAILABLE' }))),
    fails('overloaded'),
  )
  assert.equal(sent.length, 2)
  assert.equal(logs.at(-1)!.providerStatus, 'UNAVAILABLE')
  await assert.rejects(ask(provider(() => status(429))), fails('rate_limited'))

  // Skip the retry when Google asks for a long wait or too little time is left.
  sent = []
  const details = [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '34s' }]
  await assert.rejects(ask(provider(() => status(429, { details }))), fails('rate_limited'))
  await assert.rejects(
    ask(provider(() => status(503, {}, { 'Retry-After': '60' }))),
    fails('overloaded'),
  )
  await assert.rejects(
    ask(
      provider(() => status(503)),
      { timeout: 100, retryDelay: 90 },
    ),
    fails('overloaded'),
  )
  assert.equal(sent.length, 3)
})

test('slow calls time out before the browser gives up', async () => {
  assert.ok(geminiTimeout < coachTimeout)
  await assert.rejects(ask(hang, { timeout: 20 }), fails('timeout'))
  await assert.rejects(
    ask(() => new Promise(() => {}), { timeout: 20 }),
    fails('timeout'),
  )
  const stalled = new Response(new ReadableStream({ start() {} }))
  await assert.rejects(
    ask(
      provider(() => stalled),
      { timeout: 20 },
    ),
    fails('timeout'),
  )
  assert.deepEqual(
    logs.map((entry) => [entry.reason, entry.status]),
    [
      ['timeout', null],
      ['timeout', null],
      ['timeout', 200],
    ],
  )
})

const origin = 'https://acreos.example'
const folder = mkdtempSync(join(tmpdir(), 'acreos-gemini-'))
process.env.ACREOS_DB_PATH = join(folder, 'farms.sqlite')
const db = openAccounts(process.env.ACREOS_DB_PATH)
after(() => {
  db.close()
  rmSync(folder, { recursive: true, force: true })
})
beforeEach(() => {
  db.exec('DELETE FROM gemini_usage')
})

function signIn(subject: string) {
  const digest = createHash('sha256').update(subject).digest('hex')
  db.prepare('INSERT OR REPLACE INTO sessions VALUES (?, ?, ?, ?, ?)').run(
    digest,
    'nonce-' + subject,
    Date.now() + 600_000,
    subject,
    subject + '@example.org',
  )
  db.prepare('INSERT OR REPLACE INTO gemini_confirmations VALUES (?, 0)').run(subject)
}
signIn('secret-player')
signIn('other')

function post(subject = 'secret-player', options?: UsageOptions) {
  const request = new Request(origin + '/api/coach', {
    method: 'POST',
    headers: {
      origin,
      cookie: '__Host-acreos=' + subject,
      'X-AcreOS': '1',
      'X-AcreOS-Session': 'nonce-' + subject,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  })
  if (!options) return coachRequest(request)
  return coachRequest(request, {
    enabled: true,
    clientId: 'client',
    key: 'secret-key',
    db,
    send: provider(success),
    gemini: quiet,
    ...options,
  })
}
const outcome = async (response: Promise<Response>) => {
  const { status, body } = await response.then(async (r) => ({
    status: r.status,
    body: await r.json(),
  }))
  return status === 200 ? 'ok' : body.error
}
const skipCooldown = () => db.exec('UPDATE gemini_usage SET last_call = 0')
const today = () => new Date().toISOString().slice(0, 10)

test('daily limits default to 300 per site and 15 per account', async () => {
  assert.deepEqual(dailyLimits({}), { site: 300, account: 15 })
  for (const bad of ['', ' ', 'many', '-1', '1.5', '1e3', '9'.repeat(20)])
    assert.deepEqual(dailyLimits({ siteLimit: bad, accountLimit: bad }), { site: 300, account: 15 })
  db.prepare('INSERT INTO gemini_usage VALUES (?, ?, 14, 0)').run('secret-player', today())
  assert.equal(await outcome(post('secret-player', {})), 'ok')
  // The daily limit wins over the cooldown that is also running.
  assert.equal(await outcome(post('secret-player', {})), 'daily_limit')
  db.exec('UPDATE gemini_usage SET calls = 299')
  assert.equal(await outcome(post('other', {})), 'ok')
  skipCooldown()
  assert.equal(await outcome(post('other', {})), 'site_limit')
})

test('configured limits apply and failed dispatches still count', async () => {
  const limits = { accountLimit: '2', siteLimit: 3 }
  const broken = { ...limits, send: provider(() => Response.json(candidate('MAX_TOKENS'))) }
  assert.equal(await outcome(post('secret-player', broken)), 'failed')
  const refused = await post('secret-player', limits)
  assert.equal(refused.status, 429)
  const { error, retryAfter } = await refused.json()
  assert.equal(error, 'cooldown')
  assert.ok(retryAfter > 0 && retryAfter <= 8)
  skipCooldown()
  assert.equal(await outcome(post('secret-player', limits)), 'ok')
  skipCooldown()
  assert.equal(await outcome(post('secret-player', limits)), 'daily_limit')
  assert.equal(await outcome(post('other', limits)), 'ok')
  skipCooldown()
  assert.equal(await outcome(post('other', limits)), 'site_limit')
  assert.equal(await outcome(post('other', { ...limits, accountLimit: 5, siteLimit: 4 })), 'ok')

  db.exec('DELETE FROM gemini_usage')
  assert.equal(await outcome(post('other', { accountLimit: '0' })), 'daily_limit')
  assert.equal(await outcome(post('other', { siteLimit: '0' })), 'site_limit')
  assert.doesNotMatch(JSON.stringify(logs), /secret|example\.org/)
})

test('cooldown defaults to eight seconds and accepts a custom wait or zero', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const ask = (cooldownSeconds?: number | string) => post('secret-player', { cooldownSeconds })
  assert.equal(await outcome(ask()), 'ok')
  for (const bad of [undefined, '', '-1', '1.5', 'many', '9'.repeat(20)])
    assert.deepEqual(await (await ask(bad)).json(), { error: 'cooldown', retryAfter: 8 })
  now += 7999
  assert.deepEqual(await (await ask()).json(), { error: 'cooldown', retryAfter: 1 })
  now++
  assert.equal(await outcome(ask()), 'ok')
  assert.deepEqual(await (await ask(' 12 ')).json(), { error: 'cooldown', retryAfter: 12 })
  assert.equal(await outcome(ask(0)), 'ok')
})

test('the server reads limits and the thinking level from the environment', async (t) => {
  const env = {
    ACREOS_GEMINI_ENABLED: 'true',
    GOOGLE_CLIENT_ID: 'client',
    ACREOS_ORIGIN: origin,
    GEMINI_API_KEY: 'secret-key',
    GEMINI_MODEL: 'gemini-4-neon',
    GEMINI_THINKING_LEVEL: 'low',
    ACREOS_GEMINI_SITE_DAILY_LIMIT: '2',
    ACREOS_GEMINI_ACCOUNT_DAILY_LIMIT: '1',
    ACREOS_GEMINI_COOLDOWN_SECONDS: '0',
  }
  Object.assign(process.env, env)
  t.mock.method(globalThis, 'fetch', provider(success))
  const lines: string[] = []
  t.mock.method(console, 'log', (line: string) => lines.push(line))
  assert.equal(await outcome(post()), 'ok')
  assert.match(sent[0].url, /gemini-4-neon:generateContent$/)
  assert.deepEqual(sent[0].config.thinkingConfig, { thinkingLevel: 'LOW' })
  assert.equal(await outcome(post()), 'daily_limit')
  assert.equal(await outcome(post('other')), 'ok')
  process.env.ACREOS_GEMINI_ACCOUNT_DAILY_LIMIT = '5'
  assert.equal(await outcome(post('other')), 'site_limit')
  process.env.ACREOS_GEMINI_SITE_DAILY_LIMIT = '3'
  assert.equal(await outcome(post('other')), 'ok')
  assert.equal(lines.length, 3)
  assert.doesNotMatch(lines.join(), /secret|example\.org/)
})

test('players see different messages for limits, timeouts, overload and other failures', async (t) => {
  let respond: () => Promise<Response>
  t.mock.method(globalThis, 'fetch', () => respond())
  const message = async (next: () => Promise<Response>) => {
    respond = next
    const error = await coach('session', input).catch((e) => e)
    assert.ok(error instanceof CoachError)
    return error.message
  }
  const via = (options: UsageOptions) => () => post('secret-player', options)

  assert.match(await message(via({ send: hang, gemini: { ...quiet, timeout: 20 } })), /too long/)
  assert.match(await message(via({})), /Wait \d+ seconds/)
  skipCooldown()
  assert.match(await message(via({ send: provider(() => status(503)) })), /busy/)
  skipCooldown()
  assert.match(await message(via({ send: provider(() => status(400)) })), /couldn’t diagnose/)
  assert.match(await message(via({ accountLimit: 3 })), /your daily limit/)
  assert.match(await message(via({ siteLimit: 3 })), /AcreOS has reached its daily limit/)

  assert.match(await message(async () => new Response('<html>', { status: 504 })), /too long/)
  assert.match(await message(async () => Response.json(null, { status: 429 })), /limit reached/)
  assert.equal(
    await message(async () => Response.json(null, { status: 503 })),
    'Gemini is unavailable.',
  )

  // The browser's own deadline.
  const deadlines: number[] = []
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    deadlines.push(ms)
    return AbortSignal.abort(new DOMException('timed out', 'TimeoutError'))
  })
  const aborted = async () => {
    throw new DOMException('timed out', 'TimeoutError')
  }
  assert.match(await message(aborted), /too long/)
  assert.deepEqual(deadlines, [coachTimeout])
  await assert.rejects(coachAccess('session'), { name: 'TimeoutError' })
})
