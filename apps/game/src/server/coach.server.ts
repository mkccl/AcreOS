import { reportLimit } from '../game/coachReport.ts'
import { validRetry, wantsRetry } from '../game/coachRetry.ts'
import type { Context } from '../game/gemini.server.ts'
import { guestBodyLimit } from '../game/guestCoach.ts'
import { isLanguage } from '../game/language.ts'
import { validCoachContext } from '../game/coachContext.ts'
import { validPracticeRequest, wantsPractice } from '../game/practice/coach.ts'
import { practiceContext } from '../game/practice/coachGuide.ts'
import { loginChallenge, readSession, reply, type AccountOptions } from './accounts.server.ts'
import { dispatch, reserve, retry, type UsageOptions } from './geminiUsage.server.ts'
import { guestCoachRequest, guestsEnabled, wantsGuestAccess } from './guestCoach.server.ts'

type Options = AccountOptions &
  UsageOptions & {
    enabled?: boolean
    key?: string
    guests?: boolean | string
  }

function validReport(report: string) {
  try {
    const parsed = JSON.parse(report)
    return (
      parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      (parsed.rows === undefined || Array.isArray(parsed.rows))
    )
  } catch {
    return false
  }
}

function validContext(data: unknown): data is Context {
  if (!data || typeof data !== 'object') return false
  const value = data as Partial<Context>
  return (
    Object.keys(data).every((key) => ['language', 'code', 'image', 'report', 'context'].includes(key)) &&
    isLanguage(value.language) &&
    typeof value.code === 'string' &&
    value.code.length <= 12000 &&
    typeof value.image === 'string' &&
    value.image.length <= 1600000 &&
    (value.image === '' ||
      (value.image.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value.image))) &&
    typeof value.report === 'string' &&
    value.report.length <= reportLimit &&
    validReport(value.report) &&
    (value.context === undefined || validCoachContext(value.context))
  )
}

export async function coachRequest(
  request: Request,
  options: Options = {
    enabled: process.env.ACREOS_GEMINI_ENABLED === 'true',
    clientId: process.env.GOOGLE_CLIENT_ID,
    origin: process.env.ACREOS_ORIGIN,
    key: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
    model: process.env.GEMINI_MODEL,
    thinking: process.env.GEMINI_THINKING_LEVEL,
    siteLimit: process.env.ACREOS_GEMINI_SITE_DAILY_LIMIT,
    accountLimit: process.env.ACREOS_GEMINI_ACCOUNT_DAILY_LIMIT,
    guestSiteLimit: process.env.ACREOS_GEMINI_GUEST_SITE_DAILY_LIMIT,
    guestLimit: process.env.ACREOS_GEMINI_GUEST_DAILY_LIMIT,
    cooldownSeconds: process.env.ACREOS_GEMINI_COOLDOWN_SECONDS,
    guests: process.env.ACREOS_GEMINI_GUESTS_ENABLED,
  },
): Promise<Response> {
  const { method, headers } = request
  const { clientId, key } = options
  if (options.enabled !== true || !clientId || !key)
    return reply(null, method === 'GET' ? 200 : 503)
  const scenario = guestsEnabled(options.guests) && wantsGuestAccess(request)
  // The game marks only guest diagnoses and access checks this way.
  const limit = scenario ? guestBodyLimit : 1_750_000
  const context = await readSession(request, options, method === 'POST' ? limit : 128)
  if (context instanceof Response) return context
  const { db, session, tokenHash, cookie, body } = context
  if (!session?.subject) {
    if (scenario) return guestCoachRequest(request, scenario, context, clientId, key, options)
    return method === 'GET' && !headers.has('X-AcreOS-Session')
      ? loginChallenge(db, session, clientId, cookie)
      : reply(null, 401)
  }
  // An open cloud farm must never submit a script on a different login.
  if (
    (method !== 'GET' || headers.has('X-AcreOS-Session')) &&
    headers.get('X-AcreOS-Session') !== session.nonce
  )
    return reply(null, 401)

  const { subject } = session
  if (method === 'PUT') {
    if (body?.confirmed !== true) return reply(null, 400)
    db.prepare(
      'INSERT OR IGNORE INTO gemini_confirmations(subject, confirmed_at) VALUES (?, ?)',
    ).run(subject, Date.now())
    return reply(null)
  }

  const confirmed = !!db
    .prepare('SELECT 1 FROM gemini_confirmations WHERE subject = ?')
    .get(subject)
  if (method === 'GET') {
    return reply({ player: { email: session.email, session: session.nonce }, confirmed })
  }
  if (method !== 'POST') return reply(null, 405)
  if (!confirmed) return reply(null, 403)
  const asker = { db, session: tokenHash }
  if (wantsRetry(body)) return validRetry(body) ? retry(asker, body, key, options) : reply(null, 400)
  const diagnosis = wantsPractice(body)
    ? validPracticeRequest(body) && practiceContext(body)
    : validContext(body) && body
  if (!diagnosis) return reply(null, 400)
  const refused = reserve(db, subject, options)
  if (refused) return reply(refused, 429)
  return dispatch(diagnosis, key, options, { asker })
}
