import { geminiTimeout } from './coachErrors.ts'

export const defaultModel = 'gemini-4-hydrogen'

// Thinking tokens count toward this cap. 32,768 is the most that every current
// model accepts in one non-streaming REST call; Gemini Carbon rejects more.
const maxOutputTokens = 32768
const defaultThinking = 'medium'
const levels = ['minimal', 'low', 'medium', 'high', 'xhigh'] as const
type Level = (typeof levels)[number]

const standard: Level[] = ['low', 'medium', 'high']
const withMinimal: Level[] = ['minimal', ...standard]
const withXhigh: Level[] = [...standard, 'xhigh']

// From https://ai.google.dev/gemini-api/docs/thinking. Models missing here get
// no thinking setting, because Gemini 2.5 and non-thinking models reject one.
const supported = new Map<string, readonly Level[]>([
  ['gemini-4-hydrogen', withXhigh],
  ['gemini-4-neon', withXhigh],
  ['gemini-4-carbon', standard],
  ['gemini-4-argon', standard],
  ['gemini-helium', levels],
  ['gemini-3.8-flash', standard],
  ['gemini-3.6-flash', withMinimal],
  ['gemini-3.5-flash-lite', withMinimal],
  ['gemini-3.1-pro-preview', standard],
  ['gemini-3.1-flash-lite', withMinimal],
  ['gemini-3-flash-preview', withMinimal],
  ['gemini-3-pro-preview', ['low', 'high']],
])

const isLevel = (value: string): value is Level => (levels as readonly string[]).includes(value)

// An unsupported override moves to the nearest level the model accepts.
export function thinkingLevel(model: string, requested?: string): Level | undefined {
  const accepted = supported.get(model)
  if (!accepted) return
  const wanted = requested?.trim().toLowerCase() ?? ''
  if (!isLevel(wanted)) return accepted.includes(defaultThinking) ? defaultThinking : undefined
  const distance = (level: Level) => Math.abs(levels.indexOf(level) - levels.indexOf(wanted))
  return accepted.reduce((best, level) => (distance(level) < distance(best) ? level : best))
}

export function thinkingSettings(model: string, requested?: string) {
  const level = thinkingLevel(model, requested)
  return {
    maxOutputTokens,
    ...(level && { thinkingConfig: { thinkingLevel: level.toUpperCase() } }),
  }
}

export type FailureReason =
  | 'timeout'
  | 'network'
  | 'rate_limited'
  | 'overloaded'
  | 'http_error'
  | 'prompt_blocked'
  | 'response_blocked'
  | 'no_candidates'
  | 'truncated'
  | 'incomplete'
  | 'empty_response'
  | 'invalid_json'
  | 'invalid_lesson'
  | 'internal'

export class GeminiError extends Error {
  readonly reason: FailureReason
  constructor(reason: FailureReason, message = 'Gemini request failed: ' + reason) {
    super(message)
    this.reason = reason
  }
}

export type CallLog = {
  event: 'gemini_call'
  outcome: 'ok' | 'error'
  reason: FailureReason | null
  status: number | null
  providerStatus?: string
  finishReason: string | null
  blockReason?: string
  latencyMs: number
  model: string
  thinkingLevel: Level | null
  attempts: number
  tokens: {
    input: number | null
    cached: number | null
    thinking: number | null
    output: number | null
    total: number | null
  } | null
}

export type GeminiOptions = {
  thinking?: string
  timeout?: number
  retryDelay?: number
  log?: (entry: CallLog) => void
}

type Json = Record<string, any> | null | undefined

// Only enum-like codes and numbers from the provider reach the log.
const code = (value: unknown) =>
  typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(value) ? value : null
const count = (value: unknown) => (Number.isSafeInteger(value) ? (value as number) : null)

const blocked = new Set([
  'SAFETY',
  'RECITATION',
  'LANGUAGE',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'SPII',
  'IMAGE_SAFETY',
  'IMAGE_PROHIBITED_CONTENT',
  'IMAGE_RECITATION',
  'ESCALATION',
  'PUP_LIMITED_DISABLED',
])
const transient = new Set([429, 500, 502, 503])
const maxRetryWait = 5000

function httpFailure(status: number): FailureReason {
  if (status === 429) return 'rate_limited'
  if (status === 408 || status === 504) return 'timeout'
  if (status >= 500 && status !== 501) return 'overloaded'
  return 'http_error'
}

// Google states how long to wait in a RetryInfo detail such as "34s".
function requestedWait(response: Response, body: Json) {
  const details: Json[] = Array.isArray(body?.error?.details) ? body.error.details : []
  const info = details.find((d) => String(d?.['@type']).endsWith('google.rpc.RetryInfo'))
  const delay = /^(\d+(?:\.\d+)?)s$/.exec(String(info?.retryDelay ?? ''))
  if (delay) return Number(delay[1]) * 1000
  const header = response.headers.get('retry-after')
  if (!header) return 0
  const seconds = Number(header)
  const wait = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now()
  return wait > 0 ? wait : 0
}

function parse(text: string) {
  try {
    return JSON.parse(text)
  } catch {
    throw new GeminiError('invalid_json')
  }
}

function readAnswer(json: Json, entry: CallLog) {
  const usage = json?.usageMetadata
  if (usage && typeof usage === 'object')
    entry.tokens = {
      input: count(usage.promptTokenCount),
      cached: count(usage.cachedContentTokenCount),
      thinking: count(usage.thoughtsTokenCount),
      output: count(usage.candidatesTokenCount),
      total: count(usage.totalTokenCount),
    }
  const block = json?.promptFeedback?.blockReason
  if (block && block !== 'BLOCK_REASON_UNSPECIFIED') {
    entry.blockReason = code(block) ?? 'UNKNOWN'
    throw new GeminiError('prompt_blocked')
  }
  const candidate: Json = Array.isArray(json?.candidates) ? json.candidates[0] : undefined
  if (!candidate || typeof candidate !== 'object') throw new GeminiError('no_candidates')

  const finish = candidate.finishReason
  if (finish && finish !== 'FINISH_REASON_UNSPECIFIED') {
    entry.finishReason = code(finish) ?? 'UNKNOWN'
    if (finish === 'MAX_TOKENS' || finish === 'CONTINUATION') throw new GeminiError('truncated')
    if (blocked.has(finish)) throw new GeminiError('response_blocked')
    if (finish !== 'STOP') throw new GeminiError('incomplete')
  }

  // One answer can span several parts, and a trailing part may hold only a signature.
  const parts: Json[] = Array.isArray(candidate.content?.parts) ? candidate.content.parts : []
  const text = parts
    .filter((part) => !part?.thought && typeof part?.text === 'string')
    .map((part) => part!.text)
    .join('')
  if (!text.trim()) throw new GeminiError('empty_response')
  return parse(text)
}

// Sends one generateContent request under a single deadline and reports its outcome.
export async function generate<T>(
  { key, model, body, send }: { key: string; model: string; body: object; send: typeof fetch },
  read: (answer: any) => T,
  { thinking, timeout = geminiTimeout, retryDelay = 1000, log }: GeminiOptions = {},
): Promise<T> {
  const started = Date.now()
  const entry: CallLog = {
    event: 'gemini_call',
    outcome: 'error',
    reason: null,
    status: null,
    finishReason: null,
    latencyMs: 0,
    model,
    thinkingLevel: thinkingLevel(model, thinking) ?? null,
    attempts: 0,
    tokens: null,
  }
  const url =
    'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(model) +
    ':generateContent'
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new GeminiError('timeout')
      reject(error)
      controller.abort(error)
    }, timeout)
  })
  // The race also covers a transport that ignores the abort signal.
  const within = <V>(work: Promise<V>) => Promise.race([work, expired])

  const lost = () => new GeminiError(controller.signal.aborted ? 'timeout' : 'network')

  async function attempt(payload: string) {
    entry.attempts++
    entry.status = null
    delete entry.providerStatus
    const response = await within(
      send(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        signal: controller.signal,
        body: payload,
      }),
    ).catch(() => {
      throw lost()
    })
    entry.status = response.status
    const text = await within(response.text()).catch(() => {
      // Keep the HTTP status as the cause when only an error body is lost.
      if (response.ok || controller.signal.aborted) throw lost()
      return ''
    })
    return { response, text }
  }

  try {
    const payload = JSON.stringify(body)
    for (;;) {
      const { response, text } = await attempt(payload)
      const { status } = response
      if (response.ok) {
        const answer = readAnswer(parse(text), entry)
        let result: T
        try {
          result = read(answer)
        } catch {
          throw new GeminiError('invalid_lesson', 'Invalid response')
        }
        entry.outcome = 'ok'
        return result
      }
      let failure: Json
      try {
        failure = JSON.parse(text)
      } catch {}
      const providerStatus = code(failure?.error?.status)
      if (providerStatus) entry.providerStatus = providerStatus
      const wait = Math.max(retryDelay * (1 + Math.random()), requestedWait(response, failure))
      const left = timeout - (Date.now() - started) - wait
      if (entry.attempts > 1 || !transient.has(status) || wait > maxRetryWait || left < timeout / 3)
        throw new GeminiError(httpFailure(status))
      await within(new Promise((resolve) => setTimeout(resolve, wait)))
    }
  } catch (error) {
    const known = error instanceof GeminiError ? error : new GeminiError('internal')
    entry.reason = known.reason
    throw known
  } finally {
    clearTimeout(timer)
    entry.latencyMs = Date.now() - started
    log?.(entry)
  }
}
