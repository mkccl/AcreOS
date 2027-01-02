import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { CoachFailure } from '../game/coachErrors.ts'
import { retryHeader, type FailedFix, type RetryRequest } from '../game/coachRetry.ts'
import { getAdvice, type Context } from '../game/gemini.server.ts'
import { defaultModel, GeminiError, type GeminiOptions } from '../game/geminiTransport.server.ts'
import { guestDailyLimit } from '../game/guestCoach.ts'
import type { Lesson } from '../game/lesson.ts'
import { reply } from './accounts.server.ts'

export type UsageOptions = {
  model?: string
  thinking?: string
  // Calls per UTC day. Blank or invalid values keep the defaults.
  siteLimit?: number | string
  accountLimit?: number | string
  guestSiteLimit?: number | string
  guestLimit?: number | string
  cooldownSeconds?: number | string
  send?: typeof fetch
  gemini?: GeminiOptions
}

export const defaultCooldownSeconds = 8

function limit(value: number | string | undefined, fallback: number) {
  const text = String(value ?? '').trim()
  const parsed = /^\d+$/.test(text) ? Number(text) : NaN
  return Number.isSafeInteger(parsed) ? parsed : fallback
}

export const dailyLimits = ({ siteLimit, accountLimit }: UsageOptions) => ({
  site: limit(siteLimit, 300),
  account: limit(accountLimit, 15),
})

const cooldownMs = ({ cooldownSeconds }: UsageOptions) =>
  limit(cooldownSeconds, defaultCooldownSeconds) * 1000

const siteCalls = '(SELECT COALESCE(SUM(calls), 0) FROM gemini_usage WHERE day = ?)'

// Reserve a dispatch in one statement, including when two tabs ask at once.
// Count provider failures too, since a timed-out request may still be billed.
// Returns the reason when the request is refused.
export function reserve(
  db: DatabaseSync,
  subject: string,
  options: UsageOptions,
): CoachFailure | undefined {
  const now = Date.now()
  const day = new Date(now).toISOString().slice(0, 10)
  const { site, account } = dailyLimits(options)
  const cooldown = cooldownMs(options)
  const { changes } = db
    .prepare(
      `
    INSERT INTO gemini_usage(subject, day, calls, last_call)
    SELECT ?, ?, 1, ?
    WHERE ${siteCalls} < ? AND ? > 0
    ON CONFLICT(subject) DO UPDATE SET
      day = excluded.day, last_call = excluded.last_call,
      calls = CASE WHEN day = excluded.day THEN calls + 1 ELSE 1 END
    WHERE (day <> excluded.day OR calls < ?) AND last_call <= excluded.last_call - ?
  `,
    )
    .run(subject, day, now, day, site, account, account, cooldown)
  if (changes > 0) return

  // A daily limit outlasts the cooldown, so report it first.
  const own = db
    .prepare('SELECT day, calls, last_call FROM gemini_usage WHERE subject = ?')
    .get(subject)
  if ((own?.day === day ? Number(own.calls) : 0) >= account) return { error: 'daily_limit' }
  const total = db.prepare(`SELECT ${siteCalls} AS calls`).get(day)
  if (Number(total?.calls) >= site) return { error: 'site_limit' }
  const wait = Number(own?.last_call ?? now) + cooldown - now
  return { error: 'cooldown', retryAfter: Math.max(1, Math.ceil(wait / 1000)) }
}

// Guest rows share the table, so they also count toward the site limit.
const guestPrefix = 'guest:'
export const guestSiteLimit = 200
const guestCalls = `(SELECT COALESCE(SUM(calls), 0) FROM gemini_usage
  WHERE day = ? AND substr(subject, 1, ${guestPrefix.length}) = '${guestPrefix}')`

function guestLimits(options: UsageOptions) {
  const { site, account } = dailyLimits(options)
  return {
    ...options,
    siteLimit: site,
    accountLimit: Math.min(account, limit(options.guestLimit, guestDailyLimit)),
    guestSiteLimit: limit(options.guestSiteLimit, guestSiteLimit),
  }
}

// Diagnoses this guest may still request today across all three daily limits.
export function guestAllowance(
  db: DatabaseSync,
  digest: string | undefined,
  options: UsageOptions,
) {
  const limits = guestLimits(options)
  if (limits.accountLimit <= 0 || limits.siteLimit <= 0 || limits.guestSiteLimit <= 0) return 0
  const day = new Date(Date.now()).toISOString().slice(0, 10)
  const own = digest
    ? db
        .prepare('SELECT calls FROM gemini_usage WHERE subject = ? AND day = ?')
        .get(guestPrefix + digest, day)
    : undefined
  const total = db.prepare(`SELECT ${guestCalls} AS guests, ${siteCalls} AS site`).get(day, day)
  return Math.max(
    0,
    Math.min(
      limits.accountLimit - Number(own?.calls ?? 0),
      limits.guestSiteLimit - Number(total?.guests ?? 0),
      limits.siteLimit - Number(total?.site ?? 0),
    ),
  )
}

export function reserveGuest(
  db: DatabaseSync,
  digest: string,
  options: UsageOptions,
): CoachFailure | undefined {
  const now = Date.now()
  const day = new Date(now).toISOString().slice(0, 10)
  const subject = guestPrefix + digest
  const limits = guestLimits(options)
  // One transaction keeps the guest total and the reservation together.
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare(
      `DELETE FROM gemini_usage WHERE substr(subject, 1, ${guestPrefix.length}) = '${guestPrefix}'
       AND day <> ? AND last_call <= ?`,
    ).run(day, now - cooldownMs(options))
    const total = Number(db.prepare(`SELECT ${guestCalls} AS calls`).get(day)?.calls)
    const own = db
      .prepare('SELECT calls FROM gemini_usage WHERE subject = ? AND day = ?')
      .get(subject, day)
    const spent = Number(own?.calls ?? 0) >= limits.accountLimit
    const refused: CoachFailure | undefined =
      !spent && total >= limits.guestSiteLimit ? { error: 'site_limit' } : reserve(db, subject, limits)
    db.exec('COMMIT')
    return refused
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

// Second attempts share one row per audience. They count toward the site and
// guest limits, leave the player's own allowance and cooldown alone, and
// neither Google subjects nor guest digests can take these names.
function reserveRetry(
  db: DatabaseSync,
  guest: boolean,
  options: UsageOptions,
): CoachFailure | undefined {
  const now = Date.now()
  const day = new Date(now).toISOString().slice(0, 10)
  const limits = guestLimits(options)
  const { site, account } = dailyLimits(guest ? limits : options)
  if (account <= 0) return { error: 'daily_limit' }
  const { changes } = db
    .prepare(
      `
    INSERT INTO gemini_usage(subject, day, calls, last_call)
    SELECT ?, ?, 1, ?
    WHERE ${siteCalls} < ? AND (? OR ${guestCalls} < ?)
    ON CONFLICT(subject) DO UPDATE SET
      day = excluded.day, last_call = excluded.last_call,
      calls = CASE WHEN day = excluded.day THEN calls + 1 ELSE 1 END
  `,
    )
    .run(
      guest ? guestPrefix + 'retries' : 'retries:accounts',
      day,
      now,
      day,
      site,
      guest ? 0 : 1,
      day,
      limits.guestSiteLimit,
    )
  if (changes === 0) return { error: 'site_limit' }
}

// The browser tests a fix right away, so a second attempt is only offered briefly.
export const retryWindow = 120_000
export const maxPendingRetries = 64

// Who may ask again. `session` is the digest of the browser's session cookie.
export type Asker = { db: DatabaseSync; session: string; guest?: boolean }
type Pending = {
  token: string
  expires: number
  timer: NodeJS.Timeout
  data: Context
  fix: Omit<FailedFix, 'failure'>
}

// Kept in memory only, at most one per session and scenario.
const pending = new WeakMap<DatabaseSync, Map<string, Pending>>()
const askerKey = ({ session, guest }: Asker) => (guest ? guestPrefix : 'account:') + session

function removeOffer(offers: Map<string, Pending>, key: string) {
  clearTimeout(offers.get(key)?.timer)
  offers.delete(key)
}

export function clearPendingRetries(db: DatabaseSync, tokenHash: string) {
  const offers = pending.get(db)
  if (!offers) return
  for (const prefix of ['account:', 'guest:', 'guest:debug:', 'guest:practice:'])
    removeOffer(offers, prefix + tokenHash)
}

function offerRetry(asker: Asker, data: Context, { code, file }: Lesson) {
  let offers = pending.get(asker.db)
  if (!offers) pending.set(asker.db, (offers = new Map()))
  const key = askerKey(asker)
  const now = Date.now()
  removeOffer(offers, key)
  for (const [id, offer] of offers) {
    if (offer.expires <= now) removeOffer(offers, id)
  }
  if (offers.size >= maxPendingRetries) removeOffer(offers, offers.keys().next().value!)
  const token = randomBytes(32).toString('base64url')
  offers.set(key, {
    token,
    expires: now + retryWindow,
    timer: setTimeout(() => offers.delete(key), retryWindow).unref(),
    data,
    fix: { code, ...(file !== undefined && { file }) },
  })
  return token
}

const writeLog = (entry: object) => console.log(JSON.stringify(entry))

export async function dispatch(
  data: Context,
  key: string,
  options: UsageOptions,
  turn?: { asker: Asker } | { failed: FailedFix },
) {
  const { model, send, thinking, gemini } = options
  try {
    const lesson = await getAdvice(
      data,
      key,
      model || defaultModel,
      send,
      { thinking, log: writeLog, ...gemini },
      turn && 'failed' in turn ? turn.failed : undefined,
    )
    const response = reply(lesson)
    if (turn && 'asker' in turn)
      response.headers.set(retryHeader, offerRetry(turn.asker, data, lesson))
    return response
  } catch (error) {
    const reason = error instanceof GeminiError ? error.reason : 'internal'
    if (!(error instanceof GeminiError))
      writeLog({ event: 'gemini_call', outcome: 'error', reason })
    if (reason === 'timeout') return reply({ error: 'timeout' } satisfies CoachFailure, 504)
    const busy = reason === 'rate_limited' || reason === 'overloaded'
    return reply({ error: busy ? 'busy' : 'failed' } satisfies CoachFailure, 503)
  }
}

// Call only after the access and age checks. The original diagnosis and the
// failed fix come from the server. The browser adds only the failure text.
export async function retry(
  asker: Asker,
  { retry: token, failure }: RetryRequest,
  key: string,
  options: UsageOptions,
) {
  const offers = pending.get(asker.db)
  const id = askerKey(asker)
  const offer = offers?.get(id)
  if (!offer || offer.token !== token || offer.expires <= Date.now())
    return reply({ error: 'retry_expired' } satisfies CoachFailure, 410)
  removeOffer(offers!, id)
  const refused = reserveRetry(asker.db, !!asker.guest, options)
  if (refused) return reply(refused, 429)
  return dispatch(offer.data, key, options, { failed: { ...offer.fix, failure } })
}

// Separate course budget for /learn. Shares the overall site limit in
// gemini_usage while staying completely separate from /debug guest rows.
export type LearnUsageOptions = UsageOptions & {
  learnGuestLimit?: number | string
  learnGuestsLimit?: number | string
  learnAccountLimit?: number | string
}

export const learnCooldown = 3000
const learnAccountPrefix = 'learn:account:'
const learnGuestPrefix = 'learn:guest:'
const learnGuestCalls = `(SELECT COALESCE(SUM(calls), 0) FROM gemini_usage
  WHERE day = ? AND substr(subject, 1, ${learnGuestPrefix.length}) = '${learnGuestPrefix}')`

export const learnDailyLimits = (options: LearnUsageOptions) => ({
  site: dailyLimits(options).site,
  guest: limit(options.learnGuestLimit, 20),
  guests: limit(options.learnGuestsLimit, 200),
  account: limit(options.learnAccountLimit, 40),
})

function reserveBudget(
  db: DatabaseSync,
  subject: string,
  site: number,
  ownLimit: number,
  waitMs: number,
  now = Date.now(),
  day = new Date(now).toISOString().slice(0, 10),
): CoachFailure | undefined {
  const { changes } = db
    .prepare(
      `
    INSERT INTO gemini_usage(subject, day, calls, last_call)
    SELECT ?, ?, 1, ?
    WHERE ${siteCalls} < ? AND ? > 0
    ON CONFLICT(subject) DO UPDATE SET
      day = excluded.day, last_call = excluded.last_call,
      calls = CASE WHEN day = excluded.day THEN calls + 1 ELSE 1 END
    WHERE (day <> excluded.day OR calls < ?) AND last_call <= excluded.last_call - ${waitMs}
  `,
    )
    .run(subject, day, now, day, site, ownLimit, ownLimit)
  if (changes > 0) return

  const own = db
    .prepare('SELECT day, calls, last_call FROM gemini_usage WHERE subject = ?')
    .get(subject)
  if ((own?.day === day ? Number(own.calls) : 0) >= ownLimit) return { error: 'daily_limit' }
  const total = db.prepare(`SELECT ${siteCalls} AS calls`).get(day)
  if (Number(total?.calls) >= site) return { error: 'site_limit' }
  const wait = Number(own?.last_call ?? now) + waitMs - now
  return { error: 'cooldown', retryAfter: Math.max(1, Math.ceil(wait / 1000)) }
}

export function learnAccountAllowance(
  db: DatabaseSync,
  subject: string,
  options: LearnUsageOptions,
) {
  const day = new Date().toISOString().slice(0, 10)
  const { site, account } = learnDailyLimits(options)
  const own = db
    .prepare('SELECT calls FROM gemini_usage WHERE subject = ? AND day = ?')
    .get(learnAccountPrefix + subject, day)
  const total = db.prepare(`SELECT ${siteCalls} AS calls`).get(day)
  return Math.max(0, Math.min(account - Number(own?.calls ?? 0), site - Number(total?.calls ?? 0)))
}

export function learnGuestAllowance(
  db: DatabaseSync,
  digest: string | undefined,
  options: LearnUsageOptions,
) {
  const day = new Date().toISOString().slice(0, 10)
  const { site, guest, guests } = learnDailyLimits(options)
  const own = digest
    ? db
        .prepare('SELECT calls FROM gemini_usage WHERE subject = ? AND day = ?')
        .get(learnGuestPrefix + digest, day)
    : undefined
  const guestTotal = db.prepare(`SELECT ${learnGuestCalls} AS calls`).get(day)
  const total = db.prepare(`SELECT ${siteCalls} AS calls`).get(day)
  return Math.max(
    0,
    Math.min(
      guest - Number(own?.calls ?? 0),
      guests - Number(guestTotal?.calls ?? 0),
      site - Number(total?.calls ?? 0),
    ),
  )
}

export function reserveLearnAccount(
  db: DatabaseSync,
  subject: string,
  options: LearnUsageOptions,
): CoachFailure | undefined {
  const { site, account } = learnDailyLimits(options)
  return reserveBudget(db, learnAccountPrefix + subject, site, account, learnCooldown)
}

export function reserveLearnGuest(
  db: DatabaseSync,
  digest: string,
  options: LearnUsageOptions,
): CoachFailure | undefined {
  const now = Date.now()
  const day = new Date(now).toISOString().slice(0, 10)
  const subject = learnGuestPrefix + digest
  const { site, guest, guests } = learnDailyLimits(options)
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare(
      `DELETE FROM gemini_usage WHERE substr(subject, 1, ${learnGuestPrefix.length}) = '${learnGuestPrefix}'
       AND day <> ? AND last_call <= ?`,
    ).run(day, now - learnCooldown)
    const total = Number(db.prepare(`SELECT ${learnGuestCalls} AS calls`).get(day)?.calls)
    const own = db
      .prepare('SELECT calls FROM gemini_usage WHERE subject = ? AND day = ?')
      .get(subject, day)
    const spent = Number(own?.calls ?? 0) >= guest
    const refused: CoachFailure | undefined =
      !spent && total >= guests
        ? { error: 'site_limit' }
        : reserveBudget(db, subject, site, guest, learnCooldown, now, day)
    db.exec('COMMIT')
    return refused
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

// Course retries count toward site limits only, sparing the learner's allowance and cooldown.
export function reserveLearnRetry(
  db: DatabaseSync,
  guest: boolean,
  options: LearnUsageOptions,
): CoachFailure | undefined {
  const now = Date.now()
  const day = new Date(now).toISOString().slice(0, 10)
  const { site, guests } = learnDailyLimits(options)
  const { changes } = db
    .prepare(
      `
    INSERT INTO gemini_usage(subject, day, calls, last_call)
    SELECT ?, ?, 1, ?
    WHERE ${siteCalls} < ? AND (? OR ${learnGuestCalls} < ?)
    ON CONFLICT(subject) DO UPDATE SET
      day = excluded.day, last_call = excluded.last_call,
      calls = CASE WHEN day = excluded.day THEN calls + 1 ELSE 1 END
  `,
    )
    .run(
      guest ? learnGuestPrefix + 'retries' : 'learn:retries:accounts',
      day,
      now,
      day,
      site,
      guest ? 0 : 1,
      day,
      guests,
    )
  if (changes === 0) return { error: 'site_limit' }
}
