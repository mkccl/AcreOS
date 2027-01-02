import type { Language } from '../language.ts'
import { designs, explain } from './engine/designer.ts'
import { nextStep } from './learner.ts'
import { buildExercise, generateSpecs, introSpec, readSpec, specId } from './templates.ts'
import { grade, runOnce } from './verify.ts'
import {
  limits,
  type AdaptRequest,
  type Assignment,
  type AttemptNote,
  type Candidate,
  type Concept,
  type Exercise,
  type Grade,
  type Help,
  type HelpRequest,
  type LearningRecord,
  type LearnRequest,
  type LearnService,
  type Planner,
  type Proposal,
  type RunOutcome,
  type VerifiedHelp,
} from './types.ts'

export type AdaptEvent =
  | { stage: 'asking' }
  | { stage: 'retrying' }
  | { stage: 'testing'; candidate: number }
  | { stage: 'rejected'; candidate: number; why: string }
export type Deps = {
  plan: Planner
  service?: LearnService
  signal?: AbortSignal
  onEvent?: (event: AdaptEvent) => void
}

export function firstAssignment(concept: Concept, language: Language): Assignment {
  const spec = introSpec(concept)
  return {
    spec,
    language,
    solution: buildExercise(spec).solution[language],
    intent: 'start',
    source: 'builtin',
    gap: '',
    reason: '',
    proof: null,
    fallback: '',
  }
}

const notes = (attempts: AttemptNote[]) =>
  attempts.slice(-limits.attempts).map(({ code, summary }) => ({
    code: code.slice(0, limits.code),
    summary: summary.slice(0, limits.summary),
  }))

export function adaptRequest(records: readonly LearningRecord[]): AdaptRequest | undefined {
  const last = records.at(-1)
  const step = nextStep(records)
  if (!last || !step) return
  const { spec, language, outcome, help, runs, code, attempts, evidence } = last
  return {
    kind: 'adapt',
    intent: step.intent,
    // Keep the teaching order. Two choices leave room when one concept has no fitting field.
    allowed: step.allowed.slice(0, 2),
    spec,
    language,
    outcome,
    help,
    runs: Math.min(runs, 10_000),
    code: code.slice(0, limits.code),
    attempts: notes(attempts),
    evidence: evidence.slice(0, limits.failure),
    history: records.slice(-limits.history - 1, -1).map(({ spec, outcome, help, runs, gap }) => ({
      concept: spec.concept,
      variant: spec.variant,
      outcome,
      help,
      runs: Math.min(runs, 10_000),
      gap: gap.slice(0, limits.gap),
    })),
  }
}

function planner({ signal, plan }: Deps): Planner {
  return async (request) => {
    signal?.throwIfAborted()
    const result = await plan(request)
    signal?.throwIfAborted()
    return result
  }
}

// Only service errors trigger offline mode. Simulator failures must reach the
// caller, since neither source can supply a verified result without it.
async function ask<T extends Proposal | Help, R>(
  deps: Deps,
  request: LearnRequest,
  verify: (answer: T, retried: boolean) => Promise<R | string>,
): Promise<{ result: R } | { fallback: string; retried?: boolean }> {
  const { signal, service, onEvent } = deps
  signal?.throwIfAborted()
  if (!service) return { fallback: '' }
  onEvent?.({ stage: 'asking' })
  let response
  try {
    response = await service.ask<T>(request, signal)
  } catch (error) {
    signal?.throwIfAborted()
    return { fallback: message(error) }
  }
  signal?.throwIfAborted()
  let result = await verify(response.answer, false)
  if (typeof result === 'string' && response.retry) {
    signal?.throwIfAborted()
    onEvent?.({ stage: 'retrying' })
    let answer
    try {
      answer = await response.retry(result.slice(0, limits.failure))
    } catch (error) {
      signal?.throwIfAborted()
      return { fallback: message(error), retried: true }
    }
    signal?.throwIfAborted()
    result = await verify(answer, true)
  }
  signal?.throwIfAborted()
  return typeof result === 'string'
    ? {
        fallback:
          request.kind === 'adapt'
            ? 'Gemini’s proposals did not pass the simulator checks.'
            : 'Gemini’s solution did not pass the simulator checks.',
      }
    : { result }
}

const message = (error: unknown) =>
  error instanceof Error && error.message
    ? error.message.slice(0, limits.failure)
    : 'The course service is unavailable.'

const hasText = (value: unknown) => typeof value === 'string' && value.trim().length > 0

function failure(grade: Grade, detail = false) {
  const hidden = grade.visible.passed ? grade.hidden.find((run) => !run.passed) : undefined
  const miss = hidden ?? grade.visible
  return (
    (hidden ? 'Hidden field failed. ' : 'Visible field failed. ') +
    (miss.error || miss.progress + '. ' + miss.feedback) +
    (detail && hidden
      ? ` [layout ${JSON.stringify(hidden.spec.layout)}, target ${hidden.spec.target}]`
      : '')
  )
}
const readable = (text: string) => text.replace(/ \[layout [^\]]*\], target \d+\]/, '')

export async function adapt(
  records: readonly LearningRecord[],
  deps: Deps,
): Promise<Assignment | undefined> {
  const request = adaptRequest(records)
  if (!request) return
  const { language, intent, allowed, spec: current } = request
  // Test the actual script even if the network request was truncated.
  const code = records.at(-1)!.code
  const plan = planner(deps)
  let rejected = 0
  let retried = false
  function proof(grade: Grade, previous: RunOutcome) {
    return {
      solution: grade.visible,
      hiddenPassed: grade.hidden.filter((run) => run.passed).length,
      hiddenTotal: grade.hidden.length,
      previous,
      previousMustFail: !previous.passed,
      rejected,
      retried,
    }
  }
  // Some scripts already solve both variants, such as a careful while loop.
  let unbeatable: Promise<boolean> | undefined
  async function beatsEveryDesign() {
    const probes = allowed.flatMap((concept) =>
      ([0, 1] as const).flatMap((variant) => generateSpecs(concept, variant, 'probe', 3)),
    )
    for (const probe of probes)
      if (!(await runOnce(buildExercise(probe), code, language, plan)).passed) return false
    return true
  }
  async function test(candidate: Candidate, gap: string): Promise<Assignment | string> {
    const spec = readSpec(candidate?.spec)
    if (!spec) return 'Invalid field settings. Check the template ranges and required row types.'
    if (!allowed.includes(spec.concept))
      return 'Choose a permitted topic from ' + allowed.join(', ') + '.'
    if (specId(spec) === specId(current))
      return 'This is the current exercise. Change the field or the variant.'
    const { solution, reason } = candidate
    if (!hasText(solution) || solution.length > limits.code || !hasText(reason) || !hasText(gap))
      return 'Provide a complete solution, gap and reason.'
    const exercise = buildExercise(spec)
    const result = await grade(exercise, solution, language, plan)
    if (result.verdict !== 'solved') return failure(result, true)
    const previous = await runOnce(exercise, code, language, plan)
    if (previous.passed && !(await (unbeatable ??= beatsEveryDesign())))
      return 'The previous script still passes this field. Change the task so that script fails.'
    return {
      spec,
      language,
      intent,
      solution,
      gap: gap.slice(0, limits.gap),
      reason: reason.slice(0, limits.reason),
      source: 'gemini',
      proof: proof(result, previous),
      fallback: '',
    }
  }

  const response = await ask<Proposal, Assignment>(deps, request, async (proposal, retry) => {
    retried = retry
    if (!Array.isArray(proposal?.candidates) || !proposal.candidates.length)
      return 'Supply at least one candidate.'
    const failures: string[] = []
    for (const candidate of proposal.candidates.slice(0, limits.candidates)) {
      const number = rejected + 1
      deps.onEvent?.({ stage: 'testing', candidate: number })
      const result = await test(candidate, proposal.gap)
      if (typeof result !== 'string') return result
      rejected++
      failures.push(`Candidate ${number}. ${result}`)
      deps.onEvent?.({
        stage: 'rejected',
        candidate: number,
        why: readable(result).slice(0, limits.failure),
      })
    }
    return failures.join(' ')
  })
  if ('result' in response) return response.result

  let chosen: { exercise: Exercise; previous: RunOutcome } | undefined
  retried ||= !!response.retried
  let tried = 0
  for (const spec of designs(request, specId(current) + '/' + records.length)) {
    if (++tried > 40) break
    const exercise = buildExercise(spec)
    const previous = await runOnce(exercise, code, language, plan)
    chosen ??= { exercise, previous }
    if (!previous.passed) {
      chosen = { exercise, previous }
      break
    }
  }
  // A script may already handle both variants. Retain the best practice
  // field in that case and disclose the previous pass in the proof.
  if (!chosen) throw Error('No practice field available.')
  const { exercise, previous } = chosen
  const solution = exercise.solution[language]
  const result = await grade(exercise, solution, language, plan)
  if (result.verdict !== 'solved')
    throw Error('Could not verify the practice field. ' + failure(result))
  return {
    spec: exercise.spec,
    language,
    intent,
    solution,
    source: 'builtin',
    ...explain(request, exercise),
    proof: proof(result, previous),
    fallback: response.fallback,
  }
}

export async function getHelp(
  exercise: Exercise,
  assignment: Assignment,
  code: string,
  summary: string,
  attempts: AttemptNote[],
  deps: Deps,
): Promise<VerifiedHelp> {
  const { language } = assignment
  const request: HelpRequest = {
    kind: 'help',
    spec: exercise.spec,
    language,
    code: code.slice(0, limits.code),
    summary: summary.slice(0, limits.summary),
    attempts: notes(attempts),
  }
  const [question, hint] = exercise.hints[language]
  const plan = planner(deps)
  let help: VerifiedHelp = {
    question,
    hint,
    rows: [],
    line: 0,
    source: 'builtin',
    solutionSource: assignment.source,
    solution: assignment.solution,
    fallback: '',
  }
  const response = await ask<Help, VerifiedHelp>(deps, request, async (answer) => {
    if (!hasText(answer?.question) || !hasText(answer.hint)) return 'Provide a question and hint.'
    const { line, rows, solution } = answer
    help = {
      ...help,
      source: 'gemini',
      question: answer.question.slice(0, limits.question),
      hint: answer.hint.slice(0, limits.hint),
      line:
        Number.isInteger(line) && line > 0 && line <= request.code.split('\n').length ? line : 0,
      rows: Array.isArray(rows)
        ? [
            ...new Set(
              rows.filter(
                (row) => Number.isInteger(row) && row > 0 && row <= exercise.facts.length,
              ),
            ),
          ]
        : [],
    }
    if (!hasText(solution) || solution.length > limits.code)
      return 'Provide a complete solution within the code limit.'
    const result = await grade(exercise, solution, language, plan)
    if (result.verdict !== 'solved') return failure(result, true)
    return { ...help, solution, solutionSource: 'gemini' }
  })
  return 'result' in response ? response.result : { ...help, fallback: response.fallback }
}
