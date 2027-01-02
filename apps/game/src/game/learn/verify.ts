import type { Language } from '../language.ts'
import { planRequest } from '../planRequest.ts'
import { buildExercise } from './templates.ts'
import type { Exercise, Grade, Planner, RunOutcome } from './types.ts'

export async function runOnce(
  exercise: Exercise,
  code: string,
  language: Language,
  plan: Planner,
): Promise<RunOutcome> {
  const farm = exercise.start()
  const result = await plan(
    planRequest({ code, language, farm, fieldId: 0, programs: [], practice: true }),
  )
  const error = result.error ?? result.steps?.find((step) => step.error)?.message
  if (error !== undefined) {
    return {
      passed: false,
      progress: 'Script stopped',
      feedback: 'The script stopped before the check.',
      error: error || 'The script failed.',
    }
  }
  // One tractor, one field. Playback commits the last planned state directly.
  const steps = result.steps ?? []
  const { done, progress, feedback } = exercise.check(steps.at(-1)?.state ?? farm, steps)
  return { passed: done, progress, feedback }
}

export async function grade(
  exercise: Exercise,
  code: string,
  language: Language,
  plan: Planner,
  visible?: RunOutcome,
): Promise<Grade> {
  visible ??= await runOnce(exercise, code, language, plan)
  const hidden: Grade['hidden'] = []
  if (!visible.passed) return { visible, hidden, verdict: 'failed' }
  // A planner owns a single worker. Never start overlapping runs.
  for (const spec of exercise.hidden) {
    hidden.push({ ...(await runOnce(buildExercise(spec), code, language, plan)), spec })
  }
  return { visible, hidden, verdict: hidden.every((run) => run.passed) ? 'solved' : 'shortcut' }
}

export function evidenceOf(grade: Grade): string {
  const miss = grade.hidden.find((run) => !run.passed)
  if (grade.verdict !== 'shortcut' || !miss) return ''
  const change =
    miss.spec.concept === 'while'
      ? 'a different shift length'
      : `a different layout of ${miss.spec.layout.length} rows`
  return `The script passed here but ${miss.error ? 'stopped' : 'missed the goal (' + miss.progress + ')'} on ${change}.`
}
