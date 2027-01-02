import { MAX_CODE } from '../farm.ts'
import { isLanguage, type Language } from '../language.ts'
import { readSpec } from './templates.ts'
import {
  limits,
  type Assignment,
  type AttemptNote,
  type Exercise,
  type HelpLevel,
  type LearningRecord,
  type Outcome,
  type VerifiedHelp,
} from './types.ts'

const workKey = 'acreos:learn:v1:current'
const settingsKey = 'acreos:learn:v1:settings'

/** One exercise in progress. Survives a reload. */
export type Work = {
  /** A new value for every attempt at an exercise. */
  key: number
  assignment: Assignment
  language: Language
  drafts: Record<Language, string>
  help: HelpLevel
  /** The help on screen and the script it is about. */
  advice?: VerifiedHelp & { about: string; shown: HelpLevel }
  attempts: AttemptNote[]
  runs: number
  seconds: number
}

export type Settings = {
  language: Language
  /** Whether the learner decided about Gemini. */
  gemini?: 'on' | 'off'
}

function read(key: string): any {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === undefined) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function startWork(assignment: Assignment, exercise: Exercise): Work {
  return {
    key: Date.now(),
    assignment,
    language: assignment.language,
    drafts: { ...exercise.starter },
    help: 0,
    attempts: [],
    runs: 0,
    seconds: 0,
  }
}

const count = (value: unknown) => (Number.isFinite(value) ? Math.max(0, Number(value)) : 0)
const text = (value: unknown) => (typeof value === 'string' ? value : '')

/** The saved exercise, or undefined when there is none or it no longer fits the course. */
export function loadWork(): Work | undefined {
  const saved = read(workKey)
  const spec = readSpec(saved?.assignment?.spec)
  const { language, drafts, assignment, advice } = saved ?? {}
  if (
    !spec ||
    !isLanguage(language) ||
    !isLanguage(assignment.language) ||
    typeof assignment.solution !== 'string' ||
    typeof drafts?.python !== 'string' ||
    typeof drafts.typescript !== 'string'
  )
    return
  const attempts: AttemptNote[] = Array.isArray(saved.attempts) ? saved.attempts : []
  return {
    key: count(saved.key) || Date.now(),
    assignment: {
      spec,
      intent: ['repair', 'advance'].includes(assignment.intent) ? assignment.intent : 'start',
      source: assignment.source === 'gemini' ? 'gemini' : 'builtin',
      gap: text(assignment.gap),
      reason: text(assignment.reason),
      solution: assignment.solution,
      language: assignment.language,
      // The card with the proof is not shown again.
      proof: null,
      fallback: text(assignment.fallback),
    },
    language,
    drafts: { python: drafts.python, typescript: drafts.typescript },
    help: [1, 2, 3].includes(saved.help) ? saved.help : 0,
    advice:
      typeof advice?.question === 'string' &&
      typeof advice.hint === 'string' &&
      typeof advice.solution === 'string' &&
      typeof advice.about === 'string' &&
      [1, 2, 3].includes(advice.shown) &&
      Array.isArray(advice.rows)
        ? advice
        : undefined,
    attempts: attempts
      .filter((a) => typeof a?.code === 'string' && typeof a.summary === 'string')
      .slice(-limits.attempts),
    runs: count(saved.runs),
    seconds: count(saved.seconds),
  }
}

export const saveWork = (work: Work | undefined) => write(workKey, work)

export function loadSettings(): Settings {
  const saved = read(settingsKey)
  return {
    language: isLanguage(saved?.language) ? saved.language : 'python',
    gemini: saved?.gemini === 'on' || saved?.gemini === 'off' ? saved.gemini : undefined,
  }
}

export const saveSettings = (settings: Settings) => write(settingsKey, settings)

export function finishedRecord(work: Work, outcome: Outcome, evidence = ''): LearningRecord {
  const { assignment, language, drafts, help, runs, attempts, seconds } = work
  return {
    spec: assignment.spec,
    language,
    outcome,
    help,
    runs,
    code: drafts[language].slice(0, MAX_CODE),
    attempts,
    evidence,
    gap: assignment.gap,
    intent: assignment.intent,
    source: assignment.source,
    seconds: Math.round(seconds),
    at: Date.now(),
  }
}

export const note = (code: string, summary: string): AttemptNote => ({
  code: code.slice(0, limits.code),
  summary: summary.slice(0, limits.summary),
})
