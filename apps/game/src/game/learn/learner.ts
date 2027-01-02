import { MAX_CODE } from '../farm.ts'
import { isLanguage } from '../language.ts'
import { readSpec } from './engine/specs.ts'
import { concepts, limits } from './types.ts'
import type { Concept, Intent, LearningRecord, Mastery } from './types.ts'
export type NextStep = { intent: Intent; allowed: Concept[] }
export type CourseSummary = {
  mastered: number
  total: number
  exercises: number
  /** Solved with no help. */
  independent: number
  /** Follow-ups (intent repair) solved with no help. */
  recovered: number
  /** Follow-ups finished. */
  followUps: number
  shortcuts: number
  helpUsed: [number, number, number, number]
  seconds: number
}

const independent = (record: LearningRecord) => record.outcome === 'solved' && record.help === 0

export function masteryOf(records: readonly LearningRecord[], concept: Concept): Mastery {
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i]
    if (record.spec.concept === concept) return independent(record) ? 'mastered' : 'learning'
  }
  return 'new'
}

export function nextStep(records: readonly LearningRecord[]): NextStep | undefined {
  const last = records.at(-1)
  if (!last) return { intent: 'advance', allowed: [...concepts] }
  const current = last.spec.concept
  // After three unsuccessful repairs take a break from this concept. Circle
  // back once the other topics are mastered. A break never awards mastery.
  const breakDue =
    records.length >= 3 &&
    records
      .slice(-3)
      .every(
        (record) =>
          record.intent === 'repair' && record.spec.concept === current && !independent(record),
      )
  const next = concepts.indexOf(current) + 1
  const allowed = [...concepts.slice(next), ...concepts.slice(0, next - 1)].filter(
    (concept) => masteryOf(records, concept) !== 'mastered',
  )
  if (!independent(last) && (!breakDue || !allowed.length))
    return { intent: 'repair', allowed: [current] }
  if (allowed.length) return { intent: 'advance', allowed }
}

export function summarize(records: readonly LearningRecord[]): CourseSummary {
  const helpUsed: CourseSummary['helpUsed'] = [0, 0, 0, 0]
  for (const record of records) helpUsed[record.help]++
  const followUps = records.filter((record) => record.intent === 'repair')
  return {
    mastered: concepts.filter((c) => masteryOf(records, c) === 'mastered').length,
    total: concepts.length,
    exercises: records.length,
    independent: records.filter(independent).length,
    recovered: followUps.filter(independent).length,
    followUps: followUps.length,
    shortcuts: records.filter((record) => record.outcome === 'shortcut').length,
    helpUsed,
    seconds: records.reduce((total, record) => total + record.seconds, 0),
  }
}

const key = 'acreos:learn:v1'
const capacity = 100
const count = (n: number) => Number.isSafeInteger(n) && n >= 0

function readRecord(value: unknown): LearningRecord | undefined {
  if (!value || typeof value !== 'object') return
  const {
    spec: raw,
    language,
    outcome,
    help,
    runs,
    code,
    attempts,
    evidence,
    gap,
    intent,
    source,
    seconds,
    at,
  } = value as LearningRecord
  const spec = readSpec(raw)
  if (
    !spec ||
    !isLanguage(language) ||
    !['solved', 'shortcut', 'skipped'].includes(outcome) ||
    ![0, 1, 2, 3].includes(help) ||
    !count(runs) ||
    typeof code !== 'string' ||
    code.length > MAX_CODE ||
    !Array.isArray(attempts) ||
    typeof evidence !== 'string' ||
    typeof gap !== 'string' ||
    !['start', 'advance', 'repair'].includes(intent) ||
    !['gemini', 'builtin'].includes(source) ||
    !count(seconds) ||
    !count(at)
  )
    return
  const notes = attempts.slice(-limits.attempts)
  if (notes.some((note) => typeof note?.code !== 'string' || typeof note?.summary !== 'string'))
    return
  return {
    spec,
    language,
    outcome,
    help,
    runs,
    code,
    attempts: notes.map((note) => ({
      code: note.code.slice(0, limits.code),
      summary: note.summary.slice(0, limits.summary),
    })),
    evidence: evidence.slice(0, limits.failure),
    gap: gap.slice(0, limits.gap),
    intent,
    source,
    seconds,
    at,
  }
}

// Keep the latest result for every concept, even after a long run on just one.
function recent(records: readonly LearningRecord[]) {
  if (records.length <= capacity) return records
  const latest = new Map(records.map((record, i) => [record.spec.concept, i]))
  let drop = records.length - capacity
  return records.filter((record, i) => {
    if (!drop || latest.get(record.spec.concept) === i) return true
    drop--
    return false
  })
}

export function loadRecords(): LearningRecord[] {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return [...recent(parsed.map(readRecord).filter((record) => record !== undefined))]
  } catch {
    return []
  }
}

export function saveRecords(records: readonly LearningRecord[]): boolean {
  try {
    const saved = recent(records).map(readRecord)
    if (saved.includes(undefined)) return false
    globalThis.localStorage.setItem(key, JSON.stringify(saved))
    return true
  } catch {
    return false
  }
}

export function exportReport(records: readonly LearningRecord[]): string {
  // Free-form notes, timestamps and simulator errors can identify the author.
  return JSON.stringify(
    {
      summary: summarize(records),
      records: records.map(({ spec, language, outcome, help, runs, intent, source, seconds }) => ({
        concept: spec.concept,
        variant: spec.variant,
        language,
        outcome,
        help,
        runs,
        intent,
        source,
        seconds,
      })),
    },
    null,
    2,
  )
}
