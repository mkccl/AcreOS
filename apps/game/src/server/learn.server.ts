import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { CoachFailure } from '../game/coachErrors.ts'
import { retryHeader } from '../game/coachRetry.ts'
import { defaultModel, GeminiError } from '../game/geminiTransport.server.ts'
import {
  learnBodyLimit,
  readConfirmBody,
  readLearnRequest,
  readLearnRetry,
  wantsLearnRetry,
} from '../game/learn/protocol.ts'
import * as templates from '../game/learn/templates.ts'
import {
  tutorAdapt,
  tutorHelp,
  type TutorEngine,
  type TutorOptions,
} from '../game/learn/tutor.server.ts'
import type {
  AdaptRequest,
  Candidate,
  Help,
  HelpRequest,
  LearnAccess,
  LearnRequest,
  Proposal,
} from '../game/learn/types.ts'
import { anonymousSession, readSession, reply, type AccountOptions } from './accounts.server.ts'
import {
  learnAccountAllowance,
  learnGuestAllowance,
  reserveLearnAccount,
  reserveLearnGuest,
  reserveLearnRetry,
  retryWindow,
  type LearnUsageOptions,
} from './geminiUsage.server.ts'
import { guestsEnabled } from './guestCoach.server.ts'

export type LearnServerOptions = AccountOptions &
  LearnUsageOptions & {
    enabled?: boolean
    key?: string
    guests?: boolean | string
    engine?: TutorEngine
    retryWindow?: number
  }

const guestSeconds = 24 * 60 * 60
const writeLog = (entry: object) => console.log(JSON.stringify(entry))

type Asker = { db: DatabaseSync; session: string; guest: boolean }
type Pending =
  | { kind: 'help'; token: string; expires: number; request: HelpRequest; solution: string }
  | {
      kind: 'adapt'
      token: string
      expires: number
      request: AdaptRequest
      candidates: Candidate[]
    }

// Kept in memory only. A few per session, because the sample comparison asks twice at once.
const pending = new WeakMap<DatabaseSync, Map<string, Pending>>()
const offersPerSession = 4
const askerKey = ({ session, guest }: Asker) =>
  (guest ? 'learn:guest:' : 'learn:account:') + session + ':'

function offerRetry(
  asker: Asker,
  request: LearnRequest,
  result: Help | Proposal,
  windowMs = retryWindow,
) {
  let offers = pending.get(asker.db)
  if (!offers) pending.set(asker.db, (offers = new Map()))
  const prefix = askerKey(asker)
  const token = randomBytes(32).toString('base64url')
  const key = prefix + token
  const own = [...offers.keys()].filter((id) => id.startsWith(prefix))
  for (const id of own.slice(0, Math.max(0, own.length - offersPerSession + 1))) offers.delete(id)
  const entry: Pending =
    request.kind === 'help'
      ? {
          kind: 'help',
          token,
          expires: Date.now() + windowMs,
          request,
          solution: (result as Help).solution,
        }
      : {
          kind: 'adapt',
          token,
          expires: Date.now() + windowMs,
          request,
          candidates: (result as Proposal).candidates,
        }
  offers.set(key, entry)
  setTimeout(() => offers.delete(key), windowMs).unref()
  return token
}

function errorResponse(error: unknown) {
  const reason = error instanceof GeminiError ? error.reason : 'internal'
  if (!(error instanceof GeminiError)) writeLog({ event: 'gemini_call', outcome: 'error', reason })
  if (reason === 'timeout') return reply({ error: 'timeout' } satisfies CoachFailure, 504)
  const busy = reason === 'rate_limited' || reason === 'overloaded'
  return reply({ error: busy ? 'busy' : 'failed' } satisfies CoachFailure, 503)
}

async function dispatchLearn(
  request: LearnRequest,
  key: string,
  options: LearnServerOptions,
  turn: { asker: Asker } | { retry: { pending: Pending; failure: string } },
) {
  const model = options.model || defaultModel
  const send = options.send ?? fetch
  const tutorOptions: TutorOptions = {
    thinking: options.thinking,
    log: writeLog,
    engine: options.engine ?? templates,
    ...options.gemini,
  }
  try {
    let result: Help | Proposal
    if ('retry' in turn) {
      const { pending: offer, failure } = turn.retry
      result =
        offer.kind === 'help'
          ? await tutorHelp(offer.request, key, model, send, tutorOptions, {
              solution: offer.solution,
              failure,
            })
          : await tutorAdapt(offer.request, key, model, send, tutorOptions, {
              candidates: offer.candidates,
              failure,
            })
    } else {
      result =
        request.kind === 'help'
          ? await tutorHelp(request, key, model, send, tutorOptions)
          : await tutorAdapt(request, key, model, send, tutorOptions)
    }
    const response = reply(result)
    if ('asker' in turn) {
      response.headers.set(
        retryHeader,
        offerRetry(turn.asker, request, result, options.retryWindow ?? retryWindow),
      )
    }
    return response
  } catch (error) {
    return errorResponse(error)
  }
}

async function handlePost(
  asker: Asker,
  subject: string | null,
  body: unknown,
  key: string,
  options: LearnServerOptions,
) {
  const engine = options.engine ?? templates
  if (wantsLearnRetry(body)) {
    const parsed = readLearnRetry(body)
    if (!parsed) return reply(null, 400)
    const offers = pending.get(asker.db)
    const id = askerKey(asker) + parsed.retry
    const offer = offers?.get(id)
    if (!offer || offer.expires <= Date.now())
      return reply({ error: 'retry_expired' } satisfies CoachFailure, 410)
    offers!.delete(id)
    const refused = reserveLearnRetry(asker.db, asker.guest, options)
    if (refused) return reply(refused, 429)
    return dispatchLearn(offer.request, key, options, {
      retry: { pending: offer, failure: parsed.failure },
    })
  }

  const parsed = readLearnRequest(body, engine.readSpec)
  if (!parsed) return reply(null, 400)
  const refused = asker.guest
    ? reserveLearnGuest(asker.db, asker.session, options)
    : reserveLearnAccount(asker.db, subject!, options)
  if (refused) return reply(refused, 429)
  return dispatchLearn(parsed, key, options, { asker })
}

export async function learnRequest(
  request: Request,
  options: LearnServerOptions = {
    enabled: process.env.ACREOS_GEMINI_ENABLED === 'true',
    origin: process.env.ACREOS_ORIGIN,
    key: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
    model: process.env.GEMINI_MODEL,
    thinking: process.env.GEMINI_THINKING_LEVEL,
    siteLimit: process.env.ACREOS_GEMINI_SITE_DAILY_LIMIT,
    learnGuestLimit: process.env.ACREOS_LEARN_GUEST_DAILY_LIMIT,
    learnGuestsLimit: process.env.ACREOS_LEARN_GUESTS_DAILY_LIMIT,
    learnAccountLimit: process.env.ACREOS_LEARN_ACCOUNT_DAILY_LIMIT,
    guests: process.env.ACREOS_GEMINI_GUESTS_ENABLED,
  },
): Promise<Response> {
  const { method, headers } = request
  const { key } = options
  if (options.enabled !== true || !key) return reply(null, method === 'GET' ? 200 : 503)

  const context = await readSession(request, options, method === 'POST' ? learnBodyLimit : 128)
  if (context instanceof Response) return context
  const { db, session, tokenHash, body, cookie, extend } = context
  const bound = headers.get('X-AcreOS-Session')

  if (session?.subject) {
    if ((method !== 'GET' || bound !== null) && bound !== session.nonce) return reply(null, 401)
    const { subject } = session

    if (method === 'PUT') {
      if (!readConfirmBody(body)) return reply(null, 400)
      db.prepare(
        'INSERT OR IGNORE INTO gemini_confirmations(subject, confirmed_at) VALUES (?, ?)',
      ).run(subject, Date.now())
      return reply({
        session: session.nonce,
        confirmed: true,
        guest: false,
        left: learnAccountAllowance(db, subject, options),
      } satisfies LearnAccess)
    }

    const confirmed = !!db
      .prepare('SELECT 1 FROM gemini_confirmations WHERE subject = ?')
      .get(subject)
    if (method === 'GET') {
      return reply({
        session: session.nonce,
        confirmed,
        guest: false,
        left: learnAccountAllowance(db, subject, options),
      } satisfies LearnAccess)
    }
    if (method !== 'POST') return reply(null, 405)
    if (!confirmed) return reply(null, 403)
    return handlePost({ db, session: tokenHash, guest: false }, subject, body, key, options)
  }

  // Signed-out visitor: allowed when guest access is enabled.
  if (!guestsEnabled(options.guests)) {
    return method === 'GET' && bound === null ? reply(null, 200) : reply(null, 401)
  }
  if ((method !== 'GET' || bound !== null) && (!session || bound !== session.nonce))
    return reply(null, 401)

  const confirmed =
    !!session &&
    !!db
      .prepare('SELECT 1 FROM gemini_guests WHERE digest = ? AND expires > ?')
      .get(tokenHash, Date.now())

  if (method === 'GET') {
    const anon = anonymousSession(db, session, cookie)
    return reply(
      {
        session: anon.nonce,
        confirmed,
        guest: true,
        left: learnGuestAllowance(db, session && tokenHash, options),
      } satisfies LearnAccess,
      200,
      anon.cookie,
    )
  }

  if (method === 'PUT') {
    if (!readConfirmBody(body)) return reply(null, 400)
    if (confirmed) {
      return reply({
        session: session!.nonce,
        confirmed: true,
        guest: true,
        left: learnGuestAllowance(db, tokenHash, options),
      } satisfies LearnAccess)
    }
    const now = Date.now()
    db.prepare('DELETE FROM gemini_guests WHERE expires <= ?').run(now)
    const renewed = extend(guestSeconds)
    if (!renewed) return reply(null, 401)
    db.prepare(
      'INSERT OR REPLACE INTO gemini_guests(digest, confirmed_at, expires) VALUES (?, ?, ?)',
    ).run(tokenHash, now, renewed.expires)
    return reply(
      {
        session: session!.nonce,
        confirmed: true,
        guest: true,
        left: learnGuestAllowance(db, tokenHash, options),
      } satisfies LearnAccess,
      200,
      renewed.cookie,
    )
  }

  if (method !== 'POST') return reply(null, 405)
  if (!confirmed) return reply(null, 403)
  return handlePost({ db, session: tokenHash, guest: true }, null, body, key, options)
}
