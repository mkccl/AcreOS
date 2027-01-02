import { Check, LoaderCircle, Wrench, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Star } from '../CoachPanel'
import { plural } from './parts'
import type { Adaptation, TrailStep } from './useAdaptation'

function Step({
  state,
  icon,
  title,
  children,
}: {
  state: 'busy' | 'good' | 'bad'
  icon?: ReactNode
  title: string
  children?: ReactNode
}) {
  return (
    <li data-state={state}>
      <span className="trailMark" aria-hidden="true">
        {state === 'busy' ? (
          <LoaderCircle className="spin" size={16} />
        ) : state === 'bad' ? (
          <X size={16} />
        ) : (
          (icon ?? <Check size={16} />)
        )}
      </span>
      <div>
        <b>{title}</b>
        {children}
      </div>
    </li>
  )
}

function view(step: TrailStep, i: number, active: boolean, owner: string) {
  const state = active ? 'busy' : 'good'
  if (step.kind === 'design') {
    const gemini = step.source === 'gemini'
    return (
      <Step
        key={i}
        state={state}
        icon={gemini ? <Star /> : <Wrench size={16} />}
        title={
          gemini
            ? step.again
              ? 'Gemini gets the test result and tries once more'
              : 'Gemini names the gap and designs a field'
            : step.again
              ? 'The built-in designer takes over'
              : 'The built-in designer picks a field for this gap'
        }
      />
    )
  }
  const { rejected, solution, previous, candidate } = step
  return (
    <Step
      key={i}
      state={rejected === undefined ? state : 'bad'}
      title={
        candidate ? `The simulator tests design ${candidate}` : 'The simulator tests the field'
      }
    >
      {(solution > 0 || previous > 0) && (
        <p>
          {[
            solution > 0 && `Reference solution: ${plural(solution, 'run')}`,
            previous > 0 && `${owner} last script: ${plural(previous, 'run')}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {rejected !== undefined && <p className="trailWhy">Rejected. {rejected}</p>}
    </Step>
  )
}

/** Everything that happened between two exercises, as it happens. */
export function Trail({ job, owner, first }: { job: Adaptation; owner: string; first?: string }) {
  const working = job.status === 'working'
  return (
    <ol className="trail" aria-live="polite" aria-busy={working}>
      {first && <Step state="good" title={first} />}
      {job.trail.map((step, i) => view(step, i, working && i === job.trail.length - 1, owner))}
      {job.status === 'done' && job.assignment && (
        <Step state="good" title="The next exercise is verified" />
      )}
      {job.status === 'failed' && <Step state="bad" title="The simulator stopped" />}
    </ol>
  )
}
