import type { DatabaseSync } from 'node:sqlite'
import { reportLimit } from '../game/coachReport.ts'
import { getAdvice, type Context } from '../game/gemini.server.ts'
import { isLanguage } from '../game/language.ts'
import { loginChallenge, readSession, reply, type AccountOptions } from './accounts.server.ts'

type Options = AccountOptions & {
  enabled?: boolean
  key?: string
  model?: string
  send?: typeof fetch
}

function validContext(data: unknown): data is Context {
  if (!data || typeof data !== 'object') return false
  const value = data as Partial<Context>
  return (
    Object.keys(data).every((key) => ['language', 'code', 'image', 'report'].includes(key)) &&
    isLanguage(value.language) &&
    typeof value.code === 'string' &&
    value.code.length <= 12000 &&
    typeof value.image === 'string' &&
    value.image.length <= 1600000 &&
    typeof value.report === 'string' &&
    value.report.length <= reportLimit
  )
}

// Reserve a dispatch in one statement, including when two tabs ask at once.
// Count provider failures too, since a timed-out request may still be billed.
function reserve(db: DatabaseSync, subject: string) {
  const now = Date.now()
  const day = new Date(now).toISOString().slice(0, 10)
  return (
    db
      .prepare(
        `
    INSERT INTO gemini_usage(subject, day, calls, last_call)
    SELECT ?, ?, 1, ?
    WHERE (SELECT COALESCE(SUM(calls), 0) FROM gemini_usage WHERE day = ?) < 150
    ON CONFLICT(subject) DO UPDATE SET
      day = excluded.day, last_call = excluded.last_call,
      calls = CASE WHEN day = excluded.day THEN calls + 1 ELSE 1 END
    WHERE (day <> excluded.day OR calls < 10) AND last_call <= excluded.last_call - 20000
  `,
      )
      .run(subject, day, now, day).changes > 0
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
  },
): Promise<Response> {
  const { method, headers } = request
  const { clientId, key } = options
  if (options.enabled !== true || !clientId || !key)
    return reply(null, method === 'GET' ? 200 : 503)
  const context = await readSession(request, options, method === 'POST' ? 1_750_000 : 128)
  if (context instanceof Response) return context
  const { db, session, cookie, body } = context
  if (!session?.subject) {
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
  if (!validContext(body)) return reply(null, 400)
  if (!reserve(db, subject)) return reply(null, 429)
  try {
    return reply(await getAdvice(body, key, options.model || 'gemini-4-hydrogen', options.send))
  } catch {
    return reply(null, 503)
  }
}
