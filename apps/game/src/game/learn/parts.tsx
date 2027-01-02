import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Check, Wrench, X } from 'lucide-react'
import { PixelButton } from '@/components/ui/pixel-button'
import { Star } from '../CoachPanel'
import { languages, type Language } from '../language'
import type { Exercise, HelpLevel, Mastery, Outcome, Proof, RunOutcome, Source } from './types'
import '../simulation.css'
import '../coach.css'
import './learn.css'

export const masteryLabels: Record<Mastery, string> = {
  new: 'Not started',
  learning: 'Learning',
  mastered: 'Mastered',
}

export const helpLabels: Record<HelpLevel, string> = {
  0: 'No help',
  1: 'Nudge',
  2: 'Hint',
  3: 'Solution shown',
}

export const outcomeLabels: Record<Outcome, string> = {
  solved: 'Solved',
  shortcut: 'Shortcut',
  skipped: 'Skipped',
}

export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

export function timeSpent(seconds: number) {
  if (seconds < 60) return `${Math.round(seconds)} s`
  const minutes = Math.round(seconds / 60)
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

/** Plain text with `code` in backticks. */
export function Inline({ children }: { children: string }) {
  return children
    .split(/(`[^`\n]+`)/)
    .map((part, i) => (i % 2 ? <code key={i}>{part.slice(1, -1)}</code> : part))
}

export function SourceTag({ source, what = 'exercise' }: { source: Source; what?: string }) {
  return (
    <span className="sourceTag" data-source={source}>
      {source === 'gemini' ? <Star /> : <Wrench size={15} aria-hidden="true" />}
      {source === 'gemini'
        ? what === 'exercise'
          ? 'Designed by Gemini'
          : 'Written by Gemini'
        : `Built-in ${what}`}
    </span>
  )
}

const tones: [RegExp, string][] = [
  [/wet/i, 'wet'],
  [/dry/i, 'dry'],
  [/growing/i, 'growing'],
  [/tilled/i, 'tilled'],
  [/crate/i, 'ripe'],
  [/loam/i, 'loam'],
  [/sand/i, 'sand'],
  [/clay/i, 'clay'],
]

const toneOf = (label: string) => tones.find(([pattern]) => pattern.test(label))?.[1]

/**
 * The rows of one field, in order. `reveal` also marks the rows the solution works,
 * so use it only after the learner ran a script.
 */
export function FieldStrip({
  exercise,
  reveal = false,
  compact = false,
}: {
  exercise: Exercise
  reveal?: boolean
  compact?: boolean
}) {
  const { facts } = exercise
  const marked = reveal && facts.some((fact) => fact.wanted)
  const [first] = facts
  // Nothing to compare when every row is alike and gets the same treatment.
  if (facts.every((f) => f.label === first.label && (!marked || f.wanted === first.wanted)))
    return (
      <p className="fieldStrip" data-compact={compact || undefined}>
        <span data-tone={toneOf(first.label)}>
          {facts.length} rows, all {first.label.toLowerCase()}
        </span>
      </p>
    )
  return (
    <ol className="fieldStrip" data-compact={compact || undefined} aria-label="Rows in this field">
      {facts.map(({ index, label, wanted }) => (
        <li
          key={index}
          data-tone={toneOf(label)}
          data-wanted={(marked && !!wanted) || undefined}
          title={`Row ${index + 1}: ${label}`}
        >
          <b>{index + 1}</b>
          <span>{label}</span>
          {marked && wanted && <span className="sr-only">, to be worked</span>}
        </li>
      ))}
    </ol>
  )
}

export function Verdict({ good, children }: { good: boolean; children: ReactNode }) {
  return (
    <div className="verdict" data-good={good}>
      {good ? <Check size={18} aria-hidden="true" /> : <X size={18} aria-hidden="true" />}
      <div>{children}</div>
    </div>
  )
}

export const outcomeText = (run: RunOutcome) => run.error ?? `${run.progress}. ${run.feedback}`

/** What the simulator showed about a new exercise. `owner` is "Your" or "This learner’s". */
export function ProofList({ proof, owner }: { proof: Proof; owner: string }) {
  const { solution, hiddenPassed, hiddenTotal, previous, previousMustFail, rejected } = proof
  return (
    <ul className="proof">
      <li>
        <Verdict good={solution.passed}>
          <b>The reference solution passes</b>
          <p>{solution.progress}</p>
        </Verdict>
      </li>
      <li>
        <Verdict good={hiddenPassed === hiddenTotal}>
          <b>
            It also passes {hiddenPassed} of {hiddenTotal} hidden fields
          </b>
          <p>Same goal, different rows.</p>
        </Verdict>
      </li>
      <li>
        {previous.passed ? (
          <Verdict good={!previousMustFail}>
            <b>{owner} last script passes here too</b>
            <p>No field of this kind could tell the two scripts apart.</p>
          </Verdict>
        ) : (
          <Verdict good>
            <b>{owner} last script fails here</b>
            <p>
              <Inline>{outcomeText(previous)}</Inline>
            </p>
          </Verdict>
        )}
      </li>
      {rejected > 0 && (
        <li className="proofNote">
          The simulator rejected {plural(rejected, 'earlier design')} before this one.
        </li>
      )}
    </ul>
  )
}

/** A small modal question. Escape and a click outside answer with no. */
export function Ask({
  title,
  yes,
  no,
  danger = false,
  onYes,
  onNo,
  children,
}: {
  title: string
  yes: string
  no: string
  danger?: boolean
  onYes: () => void
  onNo: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const modal = dialog.current!
    const opener = document.activeElement
    modal.showModal()
    return () => {
      modal.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      className="coachDialog learnAsk"
      ref={dialog}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault()
        onNo()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onNo()
      }}
    >
      <div className="game-panel coachSheet">
        <header className="coachHeader">
          <h2 id={id}>{title}</h2>
        </header>
        <section className="coachBody">{children}</section>
        <footer>
          <PixelButton onClick={onNo} autoFocus>
            {no}
          </PixelButton>
          <PixelButton tone={danger ? 'danger' : 'primary'} onClick={onYes}>
            {yes}
          </PixelButton>
        </footer>
      </div>
    </dialog>
  )
}

export function LanguageChoice({
  language,
  choose,
  disabled = false,
}: {
  language: Language
  choose: (language: Language) => void
  disabled?: boolean
}) {
  return (
    <fieldset className="languageChoice" disabled={disabled}>
      <legend>Language</legend>
      {(Object.keys(languages) as Language[]).map((id) => (
        <label key={id}>
          <input
            type="radio"
            name="course-language"
            checked={language === id}
            onChange={() => choose(id)}
          />
          <span>{languages[id].name}</span>
        </label>
      ))}
    </fieldset>
  )
}
