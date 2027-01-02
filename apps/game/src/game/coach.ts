import { accountChannel } from '../lib/account.ts'
import { coachTimeout, failureMessage, timeoutMessage } from './coachErrors.ts'
import type { Lesson } from './lesson.ts'
import type { Context } from './gemini.server.ts'

export type CoachAccess =
  | { player: null; google: { clientId: string; nonce: string } }
  | { player: { email: string; session: string }; confirmed: boolean }

export class CoachError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function coachApi(method: string, session?: string, data?: unknown) {
  const signal = AbortSignal.timeout(method === 'POST' ? coachTimeout : 15000)
  const lost = (error: unknown) => {
    if (method === 'POST' && signal.aborted) throw new CoachError(504, timeoutMessage)
    throw error
  }
  const response = await fetch('/api/coach', {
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
    )
  }
  return response.json().catch(lost)
}

// Share the main menu's lock when requesting a Google login challenge.
export function coachAccess(session?: string): Promise<CoachAccess | null> {
  const read = () => coachApi('GET', session)
  return navigator.locks ? navigator.locks.request(accountChannel, read) : read()
}

export const confirmCoach = (session: string): Promise<null> =>
  coachApi('PUT', session, { confirmed: true })

export const coach = (session: string, data: Context): Promise<Lesson> =>
  coachApi('POST', session, data)
