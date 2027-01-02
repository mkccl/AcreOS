// Shared by the browser and the server so both agree on deadlines and failures.

// Total time the server spends on one diagnosis, including its single retry.
export const geminiTimeout = 45_000
// The browser waits longer so the server's own explanation arrives first.
export const coachTimeout = geminiTimeout + 10_000

export type CoachFailure = {
  error: 'cooldown' | 'daily_limit' | 'site_limit' | 'timeout' | 'busy' | 'failed' | 'retry_expired'
  // Seconds until the cooldown ends.
  retryAfter?: number
}

export const timeoutMessage = 'Gemini took too long to answer. Try again in a minute.'
const busyMessage = 'Gemini is busy right now. Try again in a minute.'
const failedMessage = 'Gemini couldn’t diagnose this run. Try again later.'

function cooldownMessage(seconds: unknown) {
  if (typeof seconds !== 'number' || !Number.isInteger(seconds) || seconds < 1 || seconds > 3600)
    return 'Wait a few seconds before asking Gemini again.'
  return `Wait ${seconds} ${seconds === 1 ? 'second' : 'seconds'} before asking Gemini again.`
}

// Daily limits reset at midnight UTC. Show that in the player's own time.
function resetTime(now = new Date()) {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  return reset.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

// Returns undefined for failures that keep the generic message.
export function failureMessage(method: string, status: number, body: unknown) {
  const { error, retryAfter } = (body ?? {}) as Partial<CoachFailure>
  if (status === 429) {
    if (error === 'cooldown') return cooldownMessage(retryAfter)
    if (error === 'daily_limit')
      return `You’ve reached your daily limit for Gemini diagnoses. Try again after ${resetTime()}.`
    if (error === 'site_limit')
      return `AcreOS has reached its daily limit for Gemini diagnoses. Try again after ${resetTime()}.`
    return 'Gemini request limit reached. Try again later.'
  }
  if (method !== 'POST') return
  if (error === 'timeout' || status === 504 || status === 408) return timeoutMessage
  if (error === 'busy') return busyMessage
  if (error === 'failed') return failedMessage
  if (error === 'retry_expired') return 'This diagnosis can no longer get a second attempt.'
}
