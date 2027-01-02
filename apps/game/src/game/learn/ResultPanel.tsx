import { Check, LoaderCircle, X } from 'lucide-react'
import { PixelButton } from '@/components/ui/pixel-button'
import { FieldStrip, plural } from './parts'
import { buildExercise } from './templates'
import type { Exercise, Grade } from './types'

export type Checking = {
  /** Hidden fields the simulator has started. */
  started: number
  grade?: Grade
  error: string
}

/** Shows the same script running on fields the learner has not seen. */
export function ResultPanel({
  exercise,
  checking,
  help,
  demo,
  onContinue,
  onImprove,
  onRetry,
}: {
  exercise: Exercise
  checking: Checking
  help: number
  demo: boolean
  onContinue: () => void
  onImprove: () => void
  onRetry: () => void
}) {
  const { grade, started, error } = checking
  const total = exercise.hidden.length
  const verdict = grade?.verdict
  return (
    <div className="resultPanel" data-verdict={verdict}>
      <div role="status">
        <h3>
          {error
            ? 'The hidden fields weren’t checked'
            : verdict === 'solved'
              ? help === 0
                ? 'Solved on your own'
                : 'Solved with help'
              : verdict === 'shortcut'
                ? 'It works here, but not everywhere yet'
                : 'Your field is done. Now the hidden ones.'}
        </h3>
        <p>
          {error
            ? error
            : verdict === 'solved'
              ? `Your script also works on ${plural(total, 'field')} you hadn’t seen.`
              : verdict === 'shortcut'
                ? 'Your script fits this field’s exact rows. That’s a common first step. A program should read each row and decide, so it still works when the rows change.'
                : `The same script runs on ${plural(total, 'field')} with the same goal and different rows.`}
        </p>
      </div>
      {!error && (
        <ol className="hiddenFields">
          {exercise.hidden.map((spec, i) => {
            const run = grade?.hidden[i]
            const state = run
              ? run.passed
                ? 'passed'
                : 'failed'
              : i < started
                ? 'running'
                : 'waiting'
            return (
              <li key={i} data-state={state}>
                <span className="hiddenHead">
                  {state === 'passed' ? (
                    <Check size={16} aria-hidden="true" />
                  ) : state === 'failed' ? (
                    <X size={16} aria-hidden="true" />
                  ) : (
                    <LoaderCircle
                      className={state === 'running' ? 'spin' : undefined}
                      size={16}
                      aria-hidden="true"
                    />
                  )}
                  <b>Hidden field {i + 1}</b>
                  <span>
                    {run ? run.progress : state === 'running' ? 'Running your script…' : 'Waiting'}
                  </span>
                </span>
                {run && <FieldStrip exercise={buildExercise(spec)} reveal compact />}
                {run && !run.passed && <p>{run.error ?? run.feedback}</p>}
              </li>
            )
          })}
        </ol>
      )}
      {(grade || error) && (
        <div className="resultActions">
          {error ? (
            <PixelButton className="smallPixel" tone="primary" onClick={onRetry}>
              Check again
            </PixelButton>
          ) : (
            <PixelButton className="smallPixel" tone="primary" onClick={onContinue}>
              {demo
                ? 'Back to both learners'
                : verdict === 'shortcut'
                  ? 'Practice this on a new field'
                  : 'Next exercise'}
            </PixelButton>
          )}
          {verdict === 'shortcut' && (
            <button className="textLink" onClick={onImprove}>
              Improve this script
            </button>
          )}
        </div>
      )}
    </div>
  )
}
