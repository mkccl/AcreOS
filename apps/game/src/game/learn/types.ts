// Shared contract of the adaptive course at /learn. Browser and server both import it.
import type { Farm, Step } from '../farm.ts'
import type { Language } from '../language.ts'
import type { PlanRequest } from '../planRequest.ts'
import type { Planned } from '../playback.ts'

/** In teaching order. */
export const concepts = ['loops', 'conditions', 'counters', 'filters', 'sorting', 'while'] as const
export type Concept = (typeof concepts)[number]

export const courseCrops = ['wheat', 'carrot', 'corn', 'soybean', 'oats', 'potato'] as const
export type CourseCrop = (typeof courseCrops)[number]

/**
 * Everything that defines one exercise. Flat, so Gemini can fill it in.
 * The meaning of each field per concept is given by `templateGuide` in templates.ts.
 * Fields a concept ignores must still be present.
 */
export type ExerciseSpec = {
  concept: Concept
  /** 0 is the basic task. 1 is a twist that a solution to variant 0 does not pass. */
  variant: 0 | 1
  crop: CourseCrop
  /** One small integer per row. */
  layout: number[]
  target: number
}

export type Check = { done: boolean; progress: string; feedback: string }

/** One row as the learner may see it before running. */
export type RowFact = {
  /** Zero-based. */
  index: number
  /** Short label such as "Dry", "Loam" or "4 crates". */
  label: string
  /** Whether the solution works this row. Null when any of several rows will do. */
  wanted: boolean | null
}

export type Exercise = {
  spec: ExerciseSpec
  /** Stable key derived from the spec. */
  id: string
  concept: Concept
  title: string
  goal: string
  /** What the learner should know about the setup, such as the attached tool. */
  note: string
  /** The programming idea, in plain words for this language. */
  idea: Record<Language, string>
  facts: RowFact[]
  start: () => Farm
  check: (farm: Farm, steps?: readonly Step[]) => Check
  /** A light scaffold that shows how to work one row. It never passes. */
  starter: Record<Language, string>
  /** Built-in solution. Passes this field and every hidden field. */
  solution: Record<Language, string>
  /** Built-in help: an open question, then a concrete hint. */
  hints: Record<Language, readonly [question: string, hint: string]>
  /**
   * Other fields with the same goal text. A general solution passes them all.
   * Hard-coded rows or counts fail at least one.
   */
  hidden: ExerciseSpec[]
}

export type Planner = (request: PlanRequest) => Promise<Planned>

export type RunOutcome = {
  passed: boolean
  progress: string
  feedback: string
  /** Set when the script stopped with an error. */
  error?: string
}

/** Result of running one script on the visible field and the hidden ones. */
export type Grade = {
  visible: RunOutcome
  hidden: (RunOutcome & { spec: ExerciseSpec })[]
  /** solved: all pass. shortcut: visible passes, a hidden one fails. failed: visible fails. */
  verdict: 'solved' | 'shortcut' | 'failed'
}

/** 0 none, 1 question, 2 hint, 3 full solution. */
export type HelpLevel = 0 | 1 | 2 | 3
export type Outcome = 'solved' | 'shortcut' | 'skipped'
export type Source = 'gemini' | 'builtin'

export type AttemptNote = {
  code: string
  /** Progress and feedback, or the error. */
  summary: string
}

/** One finished exercise in the learner's history. */
export type LearningRecord = {
  spec: ExerciseSpec
  language: Language
  outcome: Outcome
  help: HelpLevel
  /** Number of runs. */
  runs: number
  /** The final script. */
  code: string
  /** Up to `limits.attempts` earlier failed attempts, oldest first. */
  attempts: AttemptNote[]
  /** What the hidden fields showed for a shortcut, otherwise ''. */
  evidence: string
  /** Why this exercise was given. Empty for the first one. */
  gap: string
  intent: Intent | 'start'
  source: Source
  seconds: number
  at: number
}

/** repair: same concept again. advance: move on to another concept. */
export type Intent = 'repair' | 'advance'

export type Mastery = 'new' | 'learning' | 'mastered'

export const limits = {
  code: 3000,
  attempts: 3,
  summary: 300,
  history: 8,
  gap: 160,
  reason: 320,
  question: 240,
  hint: 320,
  failure: 500,
  candidates: 2,
}

// ---- Wire format of POST /api/learn ----

export type HistoryNote = {
  concept: Concept
  variant: 0 | 1
  outcome: Outcome
  help: HelpLevel
  runs: number
  gap: string
}

export type HelpRequest = {
  kind: 'help'
  spec: ExerciseSpec
  language: Language
  code: string
  /** The latest attempt's summary, or ''. */
  summary: string
  attempts: AttemptNote[]
}

export type Help = {
  /** An open question that points at the problem without answering it. */
  question: string
  /** A concrete pointer to what to change. */
  hint: string
  /** One-based line in `code`, or 0. */
  line: number
  /** One-based rows to highlight. */
  rows: number[]
  /** Complete working script. The browser tests it before offering it. */
  solution: string
}

export type AdaptRequest = {
  kind: 'adapt'
  spec: ExerciseSpec
  language: Language
  outcome: Outcome
  help: HelpLevel
  runs: number
  code: string
  attempts: AttemptNote[]
  evidence: string
  intent: Intent
  /** Concepts the next exercise may use, preferred first. Never empty. */
  allowed: Concept[]
  /** Earlier records, oldest first, without the current one. */
  history: HistoryNote[]
}

export type Candidate = {
  spec: ExerciseSpec
  /** One sentence on why this field addresses the gap. */
  reason: string
  /** Reference solution written for this spec. */
  solution: string
}

export type Proposal = {
  /** The misunderstanding in a few words, or what the learner showed they can do. */
  gap: string
  /** One or two candidates, preferred first. */
  candidates: Candidate[]
}

export type LearnRequest = HelpRequest | AdaptRequest
/** Sent once after every candidate or the solution failed in the simulator. */
export type LearnRetry = { retry: string; failure: string }

/** GET /api/learn. `null` means live Gemini is off. */
export type LearnAccess = {
  session: string
  confirmed: boolean
  guest: boolean
  /** Calls left today. */
  left: number
}

// ---- Results for the UI ----

export type Proof = {
  /** The reference solution on the new field. */
  solution: RunOutcome
  hiddenPassed: number
  hiddenTotal: number
  /** The learner's previous script on the new field. */
  previous: RunOutcome
  /** True when the previous script had to fail. False only when no such field exists. */
  previousMustFail: boolean
  /** Candidates rejected before this one. */
  rejected: number
  /** Whether Gemini was asked a second time. */
  retried: boolean
}

export type Assignment = {
  spec: ExerciseSpec
  intent: Intent | 'start'
  source: Source
  gap: string
  reason: string
  /** Verified solution for this exercise in `language`. */
  solution: string
  language: Language
  proof: Proof | null
  /** Why the built-in designer was used although Gemini was asked, or ''. */
  fallback: string
}

export type VerifiedHelp = Help & {
  source: Source
  /** Who wrote `solution`. Differs from `source` when Gemini's solution failed. */
  solutionSource: Source
  fallback: string
}

/** What the adaptation logic needs from the network. Implemented in client.ts. */
export type LearnService = {
  /** Rejects with an Error whose message can be shown to the learner. */
  ask<T extends Help | Proposal>(
    request: LearnRequest,
    signal?: AbortSignal,
  ): Promise<{ answer: T; retry?: (failure: string) => Promise<T> }>
}
