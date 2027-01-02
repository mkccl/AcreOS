import { accountChannel } from '../lib/account.ts'
import { coachTimeout, failureMessage, timeoutMessage, type CoachFailure } from './coachErrors.ts'
import { retryHeader, type RetryRequest } from './coachRetry.ts'
import type { GuestRequest, GuestRetry } from './guestCoach.ts'
import type { Lesson } from './lesson.ts'
import type { PracticeRequest } from './practice/coach.ts'
import type { Context } from './gemini.server.ts'

// Only offered on /debug. `left` counts the guest diagnoses remaining today.
export type GuestAccess = { session: string; confirmed: boolean; left: number }

export type CoachAccess =
  | { player: null; google: { clientId: string; nonce: string }; guest?: GuestAccess }
  | { player: { email: string; session: string }; confirmed: boolean }

export class CoachError extends Error {
  readonly status: number
  readonly reason?: CoachFailure['error']
  constructor(status: number, message: string, reason?: CoachFailure['error']) {
    super(message)
    this.status = status
    this.reason = reason
  }
}

async function coachApi(
  method: string,
  session?: string,
  data?: unknown,
  guest = false,
  offered?: (retry: string) => void,
) {
  const signal = AbortSignal.timeout(method === 'POST' ? coachTimeout : 15000)
  const lost = (error: unknown) => {
    if (method === 'POST' && signal.aborted) throw new CoachError(504, timeoutMessage)
    throw error
  }
  const response = await fetch(guest ? '/api/coach?scenario=debug' : '/api/coach', {
    method,
    headers: {
      'X-AcreOS': '1',
      ...(session && { 'X-AcreOS-Session': session }),
      ...(data !== undefined && { 'Content-Type': 'application/json' }),
    },
    body: JSON.stringify(data),
    cache: 'no-store',
    signal,
  }).catch(lost)
  if (response.status === 401)
    throw new CoachError(
      response.status,
      'Your sign-in changed. Select “Diagnose with Gemini” to sign in again.',
    )
  if (response.status === 403)
    throw new CoachError(response.status, 'Select “Diagnose with Gemini” to confirm access.')
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new CoachError(
      response.status,
      failureMessage(method, response.status, body) ?? 'Gemini is unavailable.',
      body?.error,
    )
  }
  const retry = offered && response.headers.get(retryHeader)
  if (retry) offered(retry)
  return response.json().catch(lost)
}

// Share the main menu's lock when requesting a Google login challenge.
export function coachAccess(session?: string, guest = false): Promise<CoachAccess | null> {
  const read = () => coachApi('GET', session, undefined, guest)
  return navigator.locks ? navigator.locks.request(accountChannel, read) : read()
}

export const confirmCoach = (session: string, guest = false): Promise<null> =>
  coachApi('PUT', session, { confirmed: true }, guest)

// `offered` receives the token for one second attempt.
export const coach = (
  session: string,
  data: Context | PracticeRequest,
  offered?: (retry: string) => void,
): Promise<Lesson> => coachApi('POST', session, data, false, offered)

export const guestCoach = (
  session: string,
  data: GuestRequest,
  offered?: (retry: string) => void,
): Promise<Lesson> => coachApi('POST', session, data, true, offered)

export const retryCoach = (session: string, data: RetryRequest): Promise<Lesson> =>
  coachApi('POST', session, data)

export const retryGuestCoach = (session: string, data: GuestRetry): Promise<Lesson> =>
  coachApi('POST', session, data, true)
