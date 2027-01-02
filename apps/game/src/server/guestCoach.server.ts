import { validRetry, wantsRetry } from '../game/coachRetry.ts'
import {
  guestCodeLimit,
  guestContext,
  guestFailure,
  guestPracticeScenario,
  guestScenario,
  type GuestScenario,
} from '../game/guestCoach.ts'
import { allowsGuestPractice, validPracticeRequest } from '../game/practice/coach.ts'
import { practiceContext } from '../game/practice/coachGuide.ts'
import { loginChallenge, reply, type readSession } from './accounts.server.ts'
import {
  dispatch,
  guestAllowance,
  reserveGuest,
  retry,
  type UsageOptions,
} from './geminiUsage.server.ts'

type SessionContext = Exclude<Awaited<ReturnType<typeof readSession>>, Response>

const guestSeconds = 24 * 60 * 60

// On unless configured otherwise. An unrecognized value turns guest access off.
export function guestsEnabled(value: boolean | string | undefined) {
  if (typeof value === 'boolean') return value
  return ['', 'true', '1', 'on'].includes((value ?? '').trim().toLowerCase())
}

export function wantsGuestAccess(request: Request) {
  const scenario = new URL(request.url).searchParams.get('scenario')
  if (scenario === guestScenario || scenario === guestPracticeScenario) return scenario
}

function guestPracticeContext(body: unknown) {
  if (
    validPracticeRequest(body) &&
    allowsGuestPractice(body.exercise) &&
    body.code.length <= guestCodeLimit
  )
    return practiceContext(body)
}

function practiceFailure(body: unknown) {
  if (!body || typeof body !== 'object' || !('scenario' in body)) return
  const { scenario, ...attempt } = body
  if (scenario === guestPracticeScenario && validRetry(attempt)) return attempt
}

// Handles an anonymous session that already passed the origin and CSRF checks.
export async function guestCoachRequest(
  request: Request,
  scenario: GuestScenario,
  { db, session, tokenHash, body, cookie, extend }: SessionContext,
  clientId: string,
  key: string,
  options: UsageOptions,
) {
  const { method, headers } = request
  const bound = headers.get('X-AcreOS-Session')
  if ((method !== 'GET' || bound !== null) && (!session || bound !== session.nonce))
    return reply(null, 401)

  // A stale cookie may still match old rows, but it starts a new session.
  const confirmed =
    !!session &&
    !!db
      .prepare('SELECT 1 FROM gemini_guests WHERE digest = ? AND expires > ?')
      .get(tokenHash, Date.now())

  if (method === 'GET') {
    const challenge = loginChallenge(db, session, clientId, cookie)
    const access = await challenge.json()
    const guest = {
      session: access.google.nonce,
      confirmed,
      left: guestAllowance(db, session && tokenHash, options),
    }
    return reply({ ...access, guest }, 200, challenge.headers.get('set-cookie') ?? undefined)
  }

  if (method === 'PUT') {
    if (body?.confirmed !== true) return reply(null, 400)
    // Repeating the confirmation never lengthens the session again.
    if (confirmed) return reply(null)
    const now = Date.now()
    db.prepare('DELETE FROM gemini_guests WHERE expires <= ?').run(now)
    const renewed = extend(guestSeconds)
    if (!renewed) return reply(null, 401)
    db.prepare(
      'INSERT OR REPLACE INTO gemini_guests(digest, confirmed_at, expires) VALUES (?, ?, ?)',
    ).run(tokenHash, now, renewed.expires)
    return reply(null, 200, renewed.cookie)
  }

  if (method !== 'POST') return reply(null, 405)
  if (!confirmed) return reply(null, 403)
  const practice = scenario === guestPracticeScenario
  // Keep retry tokens tied to their scenario. Usage always uses the same cookie digest.
  const asker = { db, session: scenario + ':' + tokenHash, guest: true }
  if (wantsRetry(body)) {
    const again = practice ? practiceFailure(body) : guestFailure(body)
    return again ? retry(asker, again, key, options) : reply(null, 400)
  }
  const context = practice ? guestPracticeContext(body) : guestContext(body)
  if (!context) return reply(null, 400)
  const refused = reserveGuest(db, tokenHash, options)
  if (refused) return reply(refused, 429)
  return dispatch(context, key, options, { asker })
}
