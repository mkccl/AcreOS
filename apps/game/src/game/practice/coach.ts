import { rowNeedsWater, SHIFT_MINUTES, type Farm, type Step } from '../farm.ts'
import type { FixGoal } from '../fixCheck.ts'
import { isLanguage, type Language } from '../language.ts'
import type { Lesson as Advice } from '../lesson.ts'
import { runSummary } from '../runHistory.ts'
import { coachNotes } from './coachNotes.ts'
import { lessons, type Lesson, type Result } from './lessons.ts'

export const guestPracticeExercises = ['sections', 'water', 'quota'] as const
export const allowsGuestPractice = (id: string) =>
  guestPracticeExercises.some((exercise) => exercise === id)

// The latest attempt at an exercise, as the practice screen saw it.
export type Attempt = { code: string } & (
  | { result: Result; before: Farm; after: Farm; steps: Step[]; error?: undefined }
  | { error: string; result?: undefined }
)

export const attemptLimits = {
  progress: 80,
  feedback: 300,
  error: 500,
  lines: 16,
  line: 200,
  days: 100_000,
}

// What the browser reports about that attempt. A failed run has no result.
export type AttemptReport = {
  outcome: 'finished' | 'failed'
  // The player edited the script after this attempt.
  edited: boolean
  solved: boolean
  progress: string
  feedback: string
  error: string
  days: number
  minutesLeft: number
  // Work done, events, errors and printed output.
  activity: string[]
  // The rows as the attempt left them.
  end: string[]
}

// The browser names the exercise. The server looks up everything else.
export type PracticeRequest = {
  exercise: string
  language: Language
  code: string
  attempt: AttemptReport | null
}

export const findExercise = (id: unknown) => lessons.find((lesson) => lesson.id === id)

const lines = (items: string[]) =>
  items.slice(0, attemptLimits.lines).map((text) => text.slice(0, attemptLimits.line))

function endState(farm: Farm) {
  const [own, ...others] = farm.fields
  const stock = Object.entries(farm.stock)
    .filter(([, n]) => n > 0)
    .map(([crop, n]) => `${n} ${crop}`)
  return [
    `Tractor ${own.last === -1 ? 'parked in the garage' : 'in the field'} with ${own.tool}. ` +
      `Storage: ${stock.join(', ') || 'empty'}.`,
    ...own.rows.slice(0, 12).map((row, i) => {
      const parts: (string | null | false)[] = [
        row.state,
        row.crop,
        !!row.progress && `${row.progress.sections.length} sections done`,
        rowNeedsWater(row, farm) && 'needs water',
        row.weeds && 'weeds',
        !!row.crop && `fertility ${row.fertility}`,
      ]
      return `Row ${i + 1}: ${parts.filter(Boolean).join(', ')}`
    }),
    ...others.map((field) => {
      const count = (state: string) => field.rows.filter((r) => r.state === state).length
      return `${field.name}: ${count('growing')} growing, ${count('ripe')} ripe`
    }),
  ]
}

function report(attempt: Attempt, code: string): AttemptReport {
  const edited = attempt.code !== code
  if (!attempt.result)
    return {
      outcome: 'failed',
      edited,
      solved: false,
      progress: '',
      feedback: '',
      error: attempt.error.slice(0, attemptLimits.error),
      days: 0,
      minutesLeft: 0,
      activity: [],
      end: [],
    }
  const { result, before, after, steps } = attempt
  const run = runSummary(
    { code: attempt.code, fieldId: 0, scheduled: false, outcome: 'finished', before, after, steps },
    code,
  )
  const work = (run.work ?? []).map(
    (w) =>
      `${w.script ? w.script + ' on ' : ''}${w.field ?? run.field}: ${w.did.join('; ')}` +
      (w.rows ? ` (rows ${w.rows})` : ''),
  )
  return {
    outcome: 'finished',
    edited,
    solved: result.done,
    progress: result.progress.slice(0, attemptLimits.progress),
    feedback: result.feedback.slice(0, attemptLimits.feedback),
    error: '',
    days: Math.min(attemptLimits.days, Math.max(0, after.day - before.day)),
    minutesLeft: Math.round(
      Math.min(SHIFT_MINUTES, Math.max(0, SHIFT_MINUTES - after.fields[0].minutes)),
    ),
    activity: lines([
      ...(run.errors ?? []).map((text) => 'Error: ' + text),
      ...work,
      ...(run.events ?? []),
      ...(run.prints ?? []).slice(-4).map((text) => 'Printed: ' + text),
    ]),
    end: lines(endState(after)),
  }
}

export function practiceRequest(
  exercise: Lesson,
  code: string,
  language: Language,
  attempt?: Attempt,
): PracticeRequest {
  return {
    exercise: exercise.id,
    language,
    code,
    attempt: attempt ? report(attempt, code) : null,
  }
}

type Check = (value: unknown) => boolean
const text =
  (limit: number): Check =>
  (value) =>
    typeof value === 'string' && value.length <= limit
const int =
  (max: number): Check =>
  (value) =>
    Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max
const list: Check = (value) =>
  Array.isArray(value) &&
  value.length <= attemptLimits.lines &&
  value.every(text(attemptLimits.line))
const bool: Check = (value) => typeof value === 'boolean'

// Every field is required and no other field is allowed.
function shape<T>(fields: Record<keyof T, Check>) {
  const keys = Object.keys(fields) as (keyof T & string)[]
  return (value: unknown): value is T =>
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key) && fields[key]((value as any)[key]))
}

const validAttempt = shape<AttemptReport>({
  outcome: (value) => value === 'finished' || value === 'failed',
  edited: bool,
  solved: bool,
  progress: text(attemptLimits.progress),
  feedback: text(attemptLimits.feedback),
  error: text(attemptLimits.error),
  days: int(attemptLimits.days),
  minutesLeft: int(SHIFT_MINUTES),
  activity: list,
  end: list,
})

export const wantsPractice = (body: unknown) =>
  !!body && typeof body === 'object' && Object.hasOwn(body, 'exercise')

export const validPracticeRequest = shape<PracticeRequest>({
  exercise: (value) => !!findExercise(value),
  language: isLanguage,
  code: text(12000),
  attempt: (value) => value === null || validAttempt(value),
})

// Every test starts on the exercise's own field, whose rules keep farm.harvest() off.
export function practiceGoal(exercise: Lesson, language: Language): FixGoal {
  return {
    start: exercise.start,
    check: exercise.check,
    programs: exercise.programs?.[language] ?? [],
    needs: coachNotes[exercise.id]?.needs ?? [],
  }
}

// What the coach needs to work on one exercise.
export type PracticeCoach = {
  guestAllowed: boolean
  // The exercise's starting field. The visible field never affects a test.
  start: Farm
  goal: FixGoal
  hint: () => Advice
  request: () => PracticeRequest
}

export function practiceCoach(
  exercise: Lesson,
  start: Farm,
  code: string,
  language: Language,
  attempt?: Attempt,
): PracticeCoach {
  return {
    guestAllowed: allowsGuestPractice(exercise.id),
    start,
    goal: practiceGoal(exercise, language),
    hint: () => practiceHint(exercise, code, language, attempt),
    request: () => practiceRequest(exercise, code, language, attempt),
  }
}

// Advice without Gemini: the exercise's feedback and its own hints.
export function practiceHint(
  exercise: Lesson,
  code: string,
  language: Language,
  attempt?: Attempt,
): Advice {
  const base = { code, line: 0, rows: [], noFix: true }
  const hints = [...exercise.hints[language]]
  if (!attempt)
    return { ...base, note: `${exercise.goal} Run your script to see how close it gets.`, hints }
  const edited = attempt.code !== code
  const earlier = edited ? 'Your last attempt, before your latest edits: ' : ''
  if (!attempt.result) {
    const at = edited ? 0 : Number(attempt.error.match(/^Line (\d+)/)?.[1]) || 0
    return {
      ...base,
      note: earlier + attempt.error,
      line: at <= code.split('\n').length ? at : 0,
      hints,
    }
  }
  const { done, progress, feedback } = attempt.result
  return {
    ...base,
    note: `${earlier}${progress}. ${feedback}`,
    ...((!done || edited) && { hints }),
  }
}
