import { guestContext, guestScenario } from '../game/guestCoach.ts'
import { loginChallenge, reply, type readSession } from './accounts.server.ts'
import { dispatch, guestAllowance, reserveGuest, type UsageOptions } from './geminiUsage.server.ts'

type SessionContext = Exclude<Awaited<ReturnType<typeof readSession>>, Response>

const guestSeconds = 24 * 60 * 60

// On unless configured otherwise. An unrecognized value turns guest access off.
export function guestsEnabled(value: boolean | string | undefined) {
  if (typeof value === 'boolean') return value
  return ['', 'true', '1', 'on'].includes((value ?? '').trim().toLowerCase())
}

// Only /debug asks for guest access. Every other request keeps requiring sign-in.
export const wantsGuestAccess = (request: Request) =>
  new URL(request.url).searchParams.get('scenario') === guestScenario

// Handles an anonymous session that already passed the origin and CSRF checks.
export async function guestCoachRequest(
  request: Request,
  { db, session, tokenHash, body, cookie, extend }: SessionContext,
  clientId: string,
  key: string,
  options: UsageOptions,
) {
  const { method, headers } = request
  const bound = headers.get('X-AcreOS-Session')
  if ((method !== 'GET' || bound !== null) && (!session || bound !== session.nonce))
    return reply(null, 401)

  const confirmed = !!db
    .prepare('SELECT 1 FROM gemini_guests WHERE digest = ? AND expires > ?')
    .get(tokenHash, Date.now())

  if (method === 'GET') {
    const challenge = loginChallenge(db, session, clientId, cookie)
    const access = await challenge.json()
    const guest = {
      session: access.google.nonce,
      confirmed,
      left: guestAllowance(db, tokenHash, options),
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
    db.prepare(
      'INSERT OR REPLACE INTO gemini_guests(digest, confirmed_at, expires) VALUES (?, ?, ?)',
    ).run(tokenHash, now, renewed.expires)
    return reply(null, 200, renewed.cookie)
  }

  if (method !== 'POST') return reply(null, 405)
  if (!confirmed) return reply(null, 403)
  const context = guestContext(body)
  if (!context) return reply(null, 400)
  const refused = reserveGuest(db, tokenHash, options)
  if (refused) return reply(refused, 429)
  return dispatch(context, key, options)
}
