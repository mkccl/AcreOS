// Shared by the browser and the server. After a diagnosis the server returns a
// single-use token in this header. The browser sends it back once when the
// suggested fix fails in the simulator.
export const retryHeader = 'X-AcreOS-Retry'
export const retryFailureLimit = 500

export type RetryRequest = { retry: string; failure: string }

export const isRetryToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{43}$/.test(value)

export const wantsRetry = (body: unknown) =>
  !!body && typeof body === 'object' && Object.hasOwn(body, 'retry')

export function validRetry(body: unknown): body is RetryRequest {
  if (!wantsRetry(body) || Array.isArray(body)) return false
  const { retry, failure } = body as Partial<RetryRequest>
  return (
    Object.keys(body as object).length === 2 &&
    isRetryToken(retry) &&
    typeof failure === 'string' &&
    !!failure.trim() &&
    failure.length <= retryFailureLimit
  )
}

// The first suggestion and why it failed. Both are untrusted.
export type FailedFix = { code: string; file?: string; failure: string }
