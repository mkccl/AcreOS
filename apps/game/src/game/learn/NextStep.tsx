import { useEffect, useMemo, useRef } from 'react'
import { ArrowRight } from 'lucide-react'
import { PixelButton } from '@/components/ui/pixel-button'
import { GeminiConsent } from './GeminiConsent'
import { FieldStrip, helpLabels, Inline, plural, ProofList, SourceTag } from './parts'
import { buildExercise, conceptInfo } from './templates'
import { Trail } from './Trail'
import type { Assignment, LearningRecord } from './types'
import { useAdaptation } from './useAdaptation'
import type { Gemini } from './useGemini'

export function AssignmentCard({
  assignment,
  owner,
  told,
  action,
  onStart,
}: {
  assignment: Assignment
  owner: string
  /** Replaces the heading when somebody else is addressed. */
  told?: string
  action: string
  onStart: () => void
}) {
  const exercise = useMemo(() => buildExercise(assignment.spec), [assignment])
  const { intent, source, gap, reason, proof, fallback } = assignment
  // The built-in reason repeats the goal, which is shown with the field.
  const why = reason.endsWith(exercise.goal) ? reason.slice(0, -exercise.goal.length) : reason
  return (
    <article className="assignmentCard">
      <header>
        <span className="cardKind">
          {told ?? (intent === 'repair' ? 'The gap' : 'What you showed')}
        </span>
        <SourceTag source={source} />
      </header>
      <h2>
        <Inline>{gap}</Inline>
      </h2>
      <p>
        <Inline>{why.trim()}</Inline>
      </p>
      <div className="cardField">
        <h3>
          {conceptInfo[exercise.concept].name}: {exercise.title}
        </h3>
        <p>{exercise.goal}</p>
        <FieldStrip exercise={exercise} />
      </div>
      {proof && (
        <>
          <h3 className="proofTitle">Checked in the simulator</h3>
          <ProofList proof={proof} owner={owner} />
        </>
      )}
      {fallback && (
        <p className="fallbackNote">
          Gemini was asked, but the built-in designer stepped in. {fallback}
        </p>
      )}
      <PixelButton tone="primary" onClick={onStart}>
        {action} <ArrowRight size={18} aria-hidden="true" />
      </PixelButton>
    </article>
  )
}

function summary({ outcome, help, runs, spec }: LearningRecord) {
  const name = conceptInfo[spec.concept].name
  const how = outcome === 'solved' ? (help ? helpLabels[help].toLowerCase() : 'no help') : ''
  return `${name}: ${outcome}${how && ', ' + how}, ${plural(runs, 'run')}`
}

/** From a finished exercise to the next one. */
export function NextStep({
  records,
  gemini,
  onStart,
  onComplete,
}: {
  records: readonly LearningRecord[]
  gemini: Gemini
  onStart: (assignment: Assignment) => void
  onComplete: () => void
}) {
  const job = useAdaptation()
  const { start, status, assignment } = job
  const asked = gemini.undecided
  const loading = gemini.access === undefined
  const started = useRef(false)
  const card = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Wait until it is known whether Gemini can help, and whether it may.
    if (loading || asked || started.current) return
    // Strict mode mounts twice. Only the second mount may ask Gemini.
    const timer = setTimeout(() => {
      started.current = true
      void start(records, gemini.service)
    })
    return () => clearTimeout(timer)
  }, [loading, asked, gemini.service, start, records])
  useEffect(() => {
    if (status !== 'done') return
    if (!assignment) return onComplete()
    if (gemini.service) gemini.refresh()
    card.current?.focus({ preventScroll: true })
    card.current?.scrollIntoView({ block: 'nearest', behavior: 'auto' })
  }, [status])

  return (
    <div className="nextStep" data-ready={!!assignment || undefined}>
      <section className="nextTrail" aria-labelledby="next-title">
        <h1 id="next-title">
          {assignment
            ? 'Your next exercise is ready'
            : asked
              ? 'Your next exercise'
              : 'Building your next exercise'}
        </h1>
        <p>
          Nothing reaches you untested. The simulator has to solve every new field first, and your
          last script has to fail on it if there’s something left to learn.
        </p>
        {asked && !started.current ? (
          <GeminiConsent gemini={gemini} />
        ) : (
          <Trail job={job} owner="Your" first={summary(records.at(-1)!)} />
        )}
        {job.waiting && status === 'working' && (
          <p className="waitChoice" role="status">
            Gemini can take up to a minute.{' '}
            <button className="textLink" onClick={() => void start(records)}>
              Use the built-in designer now
            </button>
          </p>
        )}
        {status === 'failed' && (
          <div role="alert" className="learnError">
            <p>{job.error} Your result is saved.</p>
            <PixelButton onClick={() => void start(records, gemini.service)}>Try again</PixelButton>
          </div>
        )}
      </section>
      {assignment && (
        <div ref={card} tabIndex={-1} className="cardFocus">
          <AssignmentCard
            assignment={assignment}
            owner="Your"
            action="Start this exercise"
            onStart={() => onStart(assignment)}
          />
        </div>
      )}
    </div>
  )
}
