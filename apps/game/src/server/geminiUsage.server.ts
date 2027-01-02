import type { DatabaseSync } from 'node:sqlite'
import type { CoachFailure } from '../game/coachErrors.ts'
import { getAdvice, type Context } from '../game/gemini.server.ts'
import { defaultModel, GeminiError, type GeminiOptions } from '../game/geminiTransport.server.ts'
import { guestDailyLimit } from '../game/guestCoach.ts'
import { reply } from './accounts.server.ts'

export type UsageOptions = {
  model?: string
  thinking?: string
  // Calls per UTC day. Blank or invalid values keep the defaults.
  siteLimit?: number | string
  accountLimit?: number | string
  send?: typeof fetch
  gemini?: GeminiOptions
}

const cooldown = 20000

function limit(value: number | string | undefined, fallback: number) {
  const text = String(value ?? '').trim()
  const parsed = /^\d+$/.test(text) ? Number(text) : NaN
  return Number.isSafeInteger(parsed) ? parsed : fallback
}

export const dailyLimits = ({ siteLimit, accountLimit }: UsageOptions) => ({
  site: limit(siteLimit, 300),
  account: limit(accountLimit, 15),
})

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
  const siteCalls = '(SELECT COALESCE(SUM(calls), 0) FROM gemini_usage WHERE day = ?)'
  const { changes } = db
    .prepare(
      `
    INSERT INTO gemini_usage(subject, day, calls, last_call)
    SELECT ?, ?, 1, ?
    WHERE ${siteCalls} < ? AND ? > 0
    ON CONFLICT(subject) DO UPDATE SET
      day = excluded.day, last_call = excluded.last_call,
      calls = CASE WHEN day = excluded.day THEN calls + 1 ELSE 1 END
    WHERE (day <> excluded.day OR calls < ?) AND last_call <= excluded.last_call - ${cooldown}
  `,
    )
    .run(subject, day, now, day, site, account, account)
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
export const guestSiteLimit = 60
const guestCalls = `(SELECT COALESCE(SUM(calls), 0) FROM gemini_usage
  WHERE day = ? AND substr(subject, 1, ${guestPrefix.length}) = '${guestPrefix}')`

function guestLimits(options: UsageOptions) {
  const { site, account } = dailyLimits(options)
  return { ...options, siteLimit: site, accountLimit: Math.min(account, guestDailyLimit) }
}

// Diagnoses this guest may still request today, ignoring the overall site limit.
export function guestAllowance(
  db: DatabaseSync,
  digest: string | undefined,
  options: UsageOptions,
) {
  const day = new Date().toISOString().slice(0, 10)
  const own = digest
    ? db
        .prepare('SELECT calls FROM gemini_usage WHERE subject = ? AND day = ?')
        .get(guestPrefix + digest, day)
    : undefined
  const total = db.prepare(`SELECT ${guestCalls} AS calls`).get(day)
  return Math.max(
    0,
    Math.min(
      guestLimits(options).accountLimit - Number(own?.calls ?? 0),
      guestSiteLimit - Number(total?.calls ?? 0),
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
    ).run(day, now - cooldown)
    const total = Number(db.prepare(`SELECT ${guestCalls} AS calls`).get(day)?.calls)
    const own = db
      .prepare('SELECT calls FROM gemini_usage WHERE subject = ? AND day = ?')
      .get(subject, day)
    const spent = Number(own?.calls ?? 0) >= limits.accountLimit
    const refused: CoachFailure | undefined =
      !spent && total >= guestSiteLimit ? { error: 'site_limit' } : reserve(db, subject, limits)
    db.exec('COMMIT')
    return refused
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

const writeLog = (entry: object) => console.log(JSON.stringify(entry))

export async function dispatch(data: Context, key: string, options: UsageOptions) {
  const { model, send, thinking, gemini } = options
  try {
    return reply(
      await getAdvice(data, key, model || defaultModel, send, {
        thinking,
        log: writeLog,
        ...gemini,
      }),
    )
  } catch (error) {
    const reason = error instanceof GeminiError ? error.reason : 'internal'
    if (!(error instanceof GeminiError))
      writeLog({ event: 'gemini_call', outcome: 'error', reason })
    if (reason === 'timeout') return reply({ error: 'timeout' } satisfies CoachFailure, 504)
    const busy = reason === 'rate_limited' || reason === 'overloaded'
    return reply({ error: busy ? 'busy' : 'failed' } satisfies CoachFailure, 503)
  }
}
