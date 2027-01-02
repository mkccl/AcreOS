import { accountChannel } from '../../lib/account.ts'
import { coachTimeout, timeoutMessage, type CoachFailure } from '../coachErrors.ts'
import { isRetryToken, retryHeader } from '../coachRetry.ts'
import { readHelp, readLearnAccess, readProposal, type SpecReader } from './protocol.ts'
import {
  limits,
  type Help,
  type LearnAccess,
  type LearnRequest,
  type LearnRetry,
  type LearnService,
  type Proposal,
} from './types.ts'

export class LearnError extends Error {
  readonly status: number
  readonly reason?: CoachFailure['error']
  readonly retryAfter?: number
  constructor(
    status: number,
    message: string,
    reason?: CoachFailure['error'],
    retryAfter?: number,
  ) {
    super(message)
    this.status = status
    this.reason = reason
    this.retryAfter = retryAfter
  }
}

export type ClientOptions = {
  send?: typeof fetch
  /** Waits out a short cooldown. */
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>
  readSpec?: SpecReader
}

function resetTime(now = new Date()) {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  return reset.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function cooldownMessage(seconds: unknown) {
  if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < 1 || seconds > 60)
    return 'Wait a few seconds before asking Gemini again.'
  return `Wait ${seconds} ${seconds === 1 ? 'second' : 'seconds'} before asking Gemini again.`
}

function learnFailureMessage(method: string, status: number, body: unknown) {
  if (status === 401) return 'Your session expired. Reload the page to reconnect to Gemini.'
  if (status === 403) return 'Confirm you are 18 or older to use live Gemini.'
  const { error, retryAfter } = (body ?? {}) as Partial<CoachFailure>
  if (status === 429) {
    if (error === 'cooldown') return cooldownMessage(retryAfter)
    if (error === 'daily_limit')
      return `You reached your daily Gemini limit for the course. Try again after ${resetTime()}.`
    if (error === 'site_limit')
      return `AcreOS reached its daily Gemini limit. Try again after ${resetTime()}.`
    return 'Gemini request limit reached. Try again later.'
  }
  if (method !== 'POST') return 'Gemini is unavailable right now.'
  if (error === 'timeout' || status === 504 || status === 408) return timeoutMessage
  if (error === 'busy') return 'Gemini is busy right now. Try again in a minute.'
  if (error === 'failed') return 'Gemini could not answer this request. Try again later.'
  if (error === 'retry_expired') return 'This response can no longer be retried.'
  return 'Gemini is unavailable right now.'
}

function combinedSignal(timeoutMs: number, caller?: AbortSignal) {
  const timeout = AbortSignal.timeout(timeoutMs)
  const signal = caller ? AbortSignal.any([caller, timeout]) : timeout
  return { signal, timeout }
}

async function learnApi(
  method: 'GET' | 'PUT' | 'POST',
  session?: string,
  data?: unknown,
  caller?: AbortSignal,
  send: typeof fetch = fetch,
) {
  const { signal, timeout } = combinedSignal(method === 'POST' ? coachTimeout : 15_000, caller)
  const handleAbort: (error: unknown) => never = (error) => {
    if (caller?.aborted) throw caller.reason ?? error
    if (timeout.aborted) throw new LearnError(504, timeoutMessage, 'timeout')
    throw new LearnError(0, 'Gemini is unavailable right now.')
  }

  let response: Response
  try {
    response = await send('/api/learn', {
      method,
      headers: {
        'X-AcreOS': '1',
        ...(session && { 'X-AcreOS-Session': session }),
        ...(data !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(data !== undefined && { body: JSON.stringify(data) }),
      cache: 'no-store',
      signal,
    })
  } catch (error) {
    handleAbort(error)
  }

  if (!response.ok) {
    const body = await response.json().catch(() => null)
    if (caller?.aborted) throw caller.reason ?? new DOMException('Aborted', 'AbortError')
    const { error, retryAfter } = (body ?? {}) as Partial<CoachFailure>
    throw new LearnError(
      response.status,
      learnFailureMessage(method, response.status, body),
      error,
      retryAfter,
    )
  }

  let json: unknown
  try {
    json = await response.json()
  } catch (error) {
    handleAbort(error)
  }
  return { json, retryToken: response.headers.get(retryHeader) }
}

/** Null when live Gemini is off or unreachable. */
export async function loadAccess(
  signal?: AbortSignal,
  options?: ClientOptions,
): Promise<LearnAccess | null> {
  const read = async () => {
    try {
      const { json } = await learnApi('GET', undefined, undefined, signal, options?.send)
      if (json === null) return null
      return readLearnAccess(json) ?? null
    } catch {
      return null
    }
  }
  return typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request(accountChannel, read)
    : read()
}

/** Records the 18+ confirmation. Rejects with a showable message. */
export async function confirmAge(
  access: LearnAccess,
  options?: ClientOptions,
): Promise<LearnAccess> {
  const put = (session: string) =>
    learnApi('PUT', session, { confirmed: true }, undefined, options?.send)
  const { json } = await put(access.session).catch(async (error) => {
    // An unconfirmed guest session lasts 30 minutes. Open a new one and confirm that.
    if (!(error instanceof LearnError) || error.status !== 401 || !access.guest) throw error
    const fresh = await loadAccess(undefined, options)
    if (!fresh?.guest) throw error
    return put(fresh.session)
  })
  const confirmed = readLearnAccess(json)
  if (!confirmed) throw new LearnError(502, 'Could not confirm access. Try again.')
  return confirmed
}

function validateAnswer(
  request: LearnRequest,
  body: unknown,
  specReader?: SpecReader,
): Help | Proposal {
  const validated =
    request.kind === 'help'
      ? readHelp(body, { code: request.code, rows: request.spec.layout.length })
      : readProposal(body, request.allowed, specReader)
  if (!validated) throw new LearnError(502, 'Gemini returned an unusable response.', 'failed')
  return validated
}

function pause(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted()
    const stop = () => {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal?.addEventListener('abort', stop, { once: true })
  })
}

export function learnService(access: LearnAccess, options?: ClientOptions): LearnService {
  const send = options?.send ?? fetch
  const wait = options?.wait ?? pause
  // The cooldown lasts a few seconds, so waiting beats giving up on Gemini.
  async function post(request: LearnRequest, signal?: AbortSignal) {
    for (let tries = 0; ; tries++) {
      try {
        return await learnApi('POST', access.session, request, signal, send)
      } catch (error) {
        if (!(error instanceof LearnError) || error.reason !== 'cooldown' || tries >= 2) throw error
        const seconds = Math.min(5, Math.max(1, Number(error.retryAfter) || 3))
        await wait(seconds * 1000, signal)
      }
    }
  }
  const specReader = options?.readSpec

  return {
    async ask<T extends Help | Proposal>(
      request: LearnRequest,
      signal?: AbortSignal,
    ): Promise<{ answer: T; retry?: (failure: string) => Promise<T> }> {
      const { json, retryToken } = await post(request, signal)
      const answer = validateAnswer(request, json, specReader) as T
      if (!isRetryToken(retryToken)) return { answer }

      let used = false
      const retry = async (failure: string): Promise<T> => {
        if (used)
          throw new LearnError(410, 'This response can no longer be retried.', 'retry_expired')
        used = true
        const trimmed = failure.trim().slice(0, limits.failure) || 'Simulator verification failed.'
        const payload: LearnRetry = { retry: retryToken, failure: trimmed }
        const next = await learnApi('POST', access.session, payload, signal, send)
        return validateAnswer(request, next.json, specReader) as T
      }
      return { answer, retry }
    },
  }
}
