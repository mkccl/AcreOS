import { accountChannel } from '../lib/account.ts'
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
  const response = await fetch('/api/coach', {
    method,
    headers: {
      'X-AcreOS': '1',
      ...(session && { 'X-AcreOS-Session': session }),
      ...(data !== undefined && { 'Content-Type': 'application/json' }),
    },
    body: JSON.stringify(data),
    cache: 'no-store',
    signal: AbortSignal.timeout(method === 'POST' ? 30000 : 15000),
  })
  if (response.status === 401)
    throw new CoachError(
      response.status,
      'Your sign-in changed. Select “Diagnose with Gemini” to sign in again.',
    )
  if (response.status === 403)
    throw new CoachError(response.status, 'Select “Diagnose with Gemini” to confirm access.')
  if (response.status === 429)
    throw new CoachError(response.status, 'Gemini request limit reached. Try again later.')
  if (!response.ok) throw new CoachError(response.status, 'Gemini is unavailable.')
  return response.json()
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
