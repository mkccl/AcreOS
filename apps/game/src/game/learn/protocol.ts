import { isRetryToken, wantsRetry } from '../coachRetry.ts'
import { isLanguage } from '../language.ts'
import * as templates from './templates.ts'
import {
  concepts,
  limits,
  type AdaptRequest,
  type AttemptNote,
  type Candidate,
  type Concept,
  type ExerciseSpec,
  type Help,
  type HelpLevel,
  type HelpRequest,
  type HistoryNote,
  type Intent,
  type LearnAccess,
  type LearnRequest,
  type LearnRetry,
  type Outcome,
  type Proposal,
} from './types.ts'

// Room for the longest request even when every character is JSON-escaped.
export const learnBodyLimit = 64_000
export const wantsLearnRetry = wantsRetry

export type SpecReader = (value: unknown) => ExerciseSpec | undefined

const outcomes: readonly Outcome[] = ['solved', 'shortcut', 'skipped']
const intents: readonly Intent[] = ['repair', 'advance']
const helpLevels: readonly HelpLevel[] = [0, 1, 2, 3]
const maxRuns = 10_000
const maxSession = 128
const maxRows = 16

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const hasExactKeys = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  isObject(value) &&
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key))

const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max

const isNonEmptyText = (value: unknown, max: number): value is string =>
  isText(value, max) && value.trim().length > 0

const isConcept = (value: unknown): value is Concept =>
  typeof value === 'string' && (concepts as readonly string[]).includes(value)

const isOutcome = (value: unknown): value is Outcome =>
  typeof value === 'string' && (outcomes as readonly string[]).includes(value)

const isIntent = (value: unknown): value is Intent =>
  typeof value === 'string' && (intents as readonly string[]).includes(value)

const isHelpLevel = (value: unknown): value is HelpLevel =>
  typeof value === 'number' && (helpLevels as readonly number[]).includes(value)

function readAttemptNote(value: unknown): AttemptNote | undefined {
  if (!hasExactKeys(value, ['code', 'summary'])) return
  if (!isText(value.code, limits.code) || !isText(value.summary, limits.summary)) return
  return { code: value.code, summary: value.summary }
}

function readAttempts(value: unknown): AttemptNote[] | undefined {
  if (!Array.isArray(value) || value.length > limits.attempts) return
  const out: AttemptNote[] = []
  for (const item of value) {
    const note = readAttemptNote(item)
    if (!note) return
    out.push(note)
  }
  return out
}

function readHistoryNote(value: unknown): HistoryNote | undefined {
  if (!hasExactKeys(value, ['concept', 'variant', 'outcome', 'help', 'runs', 'gap'])) return
  if (
    !isConcept(value.concept) ||
    (value.variant !== 0 && value.variant !== 1) ||
    !isOutcome(value.outcome) ||
    !isHelpLevel(value.help) ||
    !isInt(value.runs, 0, maxRuns) ||
    !isText(value.gap, limits.gap)
  )
    return
  return {
    concept: value.concept,
    variant: value.variant,
    outcome: value.outcome,
    help: value.help,
    runs: value.runs,
    gap: value.gap,
  }
}

function readHistory(value: unknown): HistoryNote[] | undefined {
  if (!Array.isArray(value) || value.length > limits.history) return
  const out: HistoryNote[] = []
  for (const item of value) {
    const note = readHistoryNote(item)
    if (!note) return
    out.push(note)
  }
  return out
}

function readAllowed(value: unknown): Concept[] | undefined {
  if (!Array.isArray(value) || value.length < 1 || value.length > concepts.length) return
  const out: Concept[] = []
  const seen = new Set<Concept>()
  for (const item of value) {
    if (!isConcept(item) || seen.has(item)) return
    seen.add(item)
    out.push(item)
  }
  return out
}

export function readConfirmBody(value: unknown): boolean {
  return hasExactKeys(value, ['confirmed']) && value.confirmed === true
}

export function readLearnRetry(value: unknown): LearnRetry | undefined {
  if (!hasExactKeys(value, ['retry', 'failure'])) return
  if (!isRetryToken(value.retry) || !isNonEmptyText(value.failure, limits.failure)) return
  return { retry: value.retry, failure: value.failure }
}

export function readLearnRequest(
  value: unknown,
  specReader: SpecReader = templates.readSpec,
): LearnRequest | undefined {
  if (!isObject(value)) return
  if (value.kind === 'help') {
    if (!hasExactKeys(value, ['kind', 'spec', 'language', 'code', 'summary', 'attempts'])) return
    const spec = specReader(value.spec)
    const attempts = readAttempts(value.attempts)
    if (
      !spec ||
      !isLanguage(value.language) ||
      !isText(value.code, limits.code) ||
      !isText(value.summary, limits.summary) ||
      !attempts
    )
      return
    return {
      kind: 'help',
      spec,
      language: value.language,
      code: value.code,
      summary: value.summary,
      attempts,
    } satisfies HelpRequest
  }
  if (value.kind === 'adapt') {
    if (
      !hasExactKeys(value, [
        'kind',
        'spec',
        'language',
        'outcome',
        'help',
        'runs',
        'code',
        'attempts',
        'evidence',
        'intent',
        'allowed',
        'history',
      ])
    )
      return
    const spec = specReader(value.spec)
    const attempts = readAttempts(value.attempts)
    const allowed = readAllowed(value.allowed)
    const history = readHistory(value.history)
    if (
      !spec ||
      !isLanguage(value.language) ||
      !isOutcome(value.outcome) ||
      !isHelpLevel(value.help) ||
      !isInt(value.runs, 0, maxRuns) ||
      !isText(value.code, limits.code) ||
      !attempts ||
      !isText(value.evidence, limits.failure) ||
      !isIntent(value.intent) ||
      !allowed ||
      !history
    )
      return
    return {
      kind: 'adapt',
      spec,
      language: value.language,
      outcome: value.outcome,
      help: value.help,
      runs: value.runs,
      code: value.code,
      attempts,
      evidence: value.evidence,
      intent: value.intent,
      allowed,
      history,
    } satisfies AdaptRequest
  }
}

export function readLearnAccess(value: unknown): LearnAccess | undefined {
  if (!hasExactKeys(value, ['session', 'confirmed', 'guest', 'left'])) return
  if (
    !isNonEmptyText(value.session, maxSession) ||
    typeof value.confirmed !== 'boolean' ||
    typeof value.guest !== 'boolean' ||
    !isInt(value.left, 0, 1_000_000)
  )
    return
  return {
    session: value.session,
    confirmed: value.confirmed,
    guest: value.guest,
    left: value.left,
  }
}

export function readHelp(
  value: unknown,
  context?: { code: string; rows: number },
): Help | undefined {
  if (!hasExactKeys(value, ['question', 'hint', 'line', 'rows', 'solution'])) return
  const maxLine = context ? context.code.split('\n').length : 1000
  const rowLimit = context ? context.rows : maxRows
  if (
    !isNonEmptyText(value.question, limits.question) ||
    !isNonEmptyText(value.hint, limits.hint) ||
    !isInt(value.line, 0, maxLine) ||
    !Array.isArray(value.rows) ||
    value.rows.length > rowLimit ||
    !isNonEmptyText(value.solution, limits.code)
  )
    return
  const rows: number[] = []
  const seen = new Set<number>()
  for (const row of value.rows) {
    if (!isInt(row, 1, rowLimit) || seen.has(row)) return
    seen.add(row)
    rows.push(row)
  }
  rows.sort((a, b) => a - b)
  return {
    question: value.question,
    hint: value.hint,
    line: value.line,
    rows,
    solution: value.solution,
  }
}

function readCandidate(
  value: unknown,
  allowed: readonly Concept[] | undefined,
  specReader: SpecReader,
): Candidate | undefined {
  if (!hasExactKeys(value, ['spec', 'reason', 'solution'])) return
  const spec = specReader(value.spec)
  if (
    !spec ||
    (allowed && !allowed.includes(spec.concept)) ||
    !isNonEmptyText(value.reason, limits.reason) ||
    !isNonEmptyText(value.solution, limits.code)
  )
    return
  return { spec, reason: value.reason, solution: value.solution }
}

export function readProposal(
  value: unknown,
  allowed?: readonly Concept[],
  specReader: SpecReader = templates.readSpec,
): Proposal | undefined {
  if (!hasExactKeys(value, ['gap', 'candidates'])) return
  if (
    !isNonEmptyText(value.gap, limits.gap) ||
    !Array.isArray(value.candidates) ||
    value.candidates.length < 1 ||
    value.candidates.length > limits.candidates
  )
    return
  const candidates: Candidate[] = []
  for (const item of value.candidates) {
    const candidate = readCandidate(item, allowed, specReader)
    if (!candidate) return
    candidates.push(candidate)
  }
  return { gap: value.gap, candidates }
}
