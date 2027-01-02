import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Circle,
  Copy,
  Eye,
  EyeOff,
  Lightbulb,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import { PixelButton } from '@/components/ui/pixel-button'
import type { CalledTarget } from './coachFiles'
import { cashChange } from './farm'
import type { RunTotals } from './fixCheck'
import { GeminiAccess } from './GeminiAccess'
import { scriptChange } from './lesson'
import type { CoachInspection, FixTest, useCoach } from './useCoach'
import './coach.css'

type Tutor = ReturnType<typeof useCoach>

type Props = {
  tutor: Tutor
  apply: (script: string) => void
  applyToFile?: (script: string, target: CalledTarget) => void
  localFarm?: boolean
  children?: ReactNode
}

export function Star() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
      <path
        fill="#96c7ff"
        d="M12 0C13.7 7.7 16 10.1 24 12c-8 1.8-10.4 4.3-12 12C10.3 16.3 8 13.8 0 12 8 10.1 10.3 7.7 12 0Z"
      />
    </svg>
  )
}

export function CoachTools({
  tutor,
  disabled,
  onOpen,
  compact = false,
}: {
  tutor: Tutor
  disabled: boolean
  onOpen: () => void
  // Lets a narrow toolbar hide "Gemini" and keep "Coach".
  compact?: boolean
}) {
  const toggle = tutor.hidden ? 'Show highlighted rows' : 'Hide highlighted rows'
  return (
    <>
      {compact ? (
        <button
          className="coachTab"
          aria-haspopup="dialog"
          aria-label="Gemini coach"
          disabled={disabled}
          onClick={onOpen}
        >
          <Star />
          <span>
            <span className="coachBrand">Gemini </span>
            <span className="coachWord">coach</span>
          </span>
        </button>
      ) : (
        <button aria-haspopup="dialog" disabled={disabled} onClick={onOpen}>
          <Star /> Gemini coach
        </button>
      )}
      {!disabled && !tutor.stale && !!tutor.answer?.lesson.rows.length && (
        <button className="icon" aria-label={toggle} title={toggle} onClick={tutor.toggleRows}>
          {tutor.hidden ? <EyeOff /> : <Eye />}
        </button>
      )}
    </>
  )
}

// Keep the lesson mounted between visits. Closing the native dialog restores
// focus to its opener and lets the player inspect the highlighted field.
export function CoachPanel({ tutor, apply, applyToFile, localFarm = false, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const { visible, gate, answer, phase } = tutor
  useLayoutEffect(() => {
    if (!visible) return
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [visible])

  return (
    <dialog
      className="coachDialog"
      ref={dialog}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault()
        tutor.close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) tutor.close()
      }}
    >
      <div className="game-panel coachSheet">
        <header className="coachHeader">
          <h2 id={title}>
            <Star />
            Gemini coach
          </h2>
          {answer && answer.label !== 'Saved Gemini example' && !gate && !phase && (
            <button aria-label="Clear response" title="Clear response" onClick={tutor.clear}>
              <Trash2 size={17} />
            </button>
          )}
          <button
            aria-label="Close coach"
            title="Close coach (Esc)"
            onClick={tutor.close}
            autoFocus
          >
            <X size={21} />
          </button>
        </header>
        {answer || (visible && (gate || phase)) ? (
          <LessonPanel
            key={answer?.id}
            tutor={tutor}
            apply={apply}
            applyToFile={applyToFile}
            localFarm={localFarm}
          />
        ) : (
          visible && (
            <>
              <section className="coachBody">{children}</section>
              <footer>
                <PixelButton tone="primary" onClick={tutor.close}>
                  Back to field
                </PixelButton>
              </footer>
            </>
          )
        )}
      </div>
    </dialog>
  )
}

function Review({ source, proposal }: { source: string; proposal: string }) {
  const change = scriptChange(source, proposal)
  if (!change) return <p>Your script already matches the suggestion.</p>
  const { line, removed, added } = change
  if (removed.length + added.length > 10) return <pre>{proposal}</pre>
  return (
    <>
      <h3>Suggested change at line {line}</h3>
      <pre className="codeChange">
        {removed.map((text, i) => (
          <del key={i}>
            − {text}
            {'\n'}
          </del>
        ))}
        {added.map((text, i) => (
          <ins key={i}>
            + {text}
            {'\n'}
          </ins>
        ))}
      </pre>
      <details>
        <summary>Full suggested script</summary>
        <pre>{proposal}</pre>
      </details>
    </>
  )
}

// Gemini sometimes encloses snippets in backticks. Render only inline code,
// treating all other model text as plain text.
function inlineCode(text: string) {
  return text
    .split(/(`[^`\n]+`)/)
    .map((part, i) => (i % 2 ? <code key={i}>{part.slice(1, -1)}</code> : part))
}

const metrics: [string, (t: RunTotals) => number, (n: number) => string][] = [
  ['Rows worked', (t) => t.rows, String],
  ['Crates harvested', (t) => t.crates, String],
  ['Cash', (t) => t.cash, cashChange],
  ['Days passed', (t) => t.days, String],
  ['Errors', (t) => t.errors.length, String],
]

const listed = (items: string[]) =>
  items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items.at(-1) : items[0]

function FixOutcome({
  test,
  outdated,
  code,
  review,
  tutor,
}: {
  test: FixTest
  outdated: boolean
  code: string
  review: boolean
  tutor: Tutor
}) {
  const { status, result, retried, problem } = test
  const again = (
    <button className="coachLink" disabled={!!tutor.phase} onClick={tutor.retest}>
      Test again
    </button>
  )
  if (outdated)
    return (
      <div className="fixTest">
        <p>Your farm or saved scripts changed, so this fix needs another test.</p>
        {again}
      </div>
    )
  if (status === 'testing' || status === 'retrying')
    return (
      <div className="fixTest">
        <p>
          {status === 'retrying'
            ? 'Gemini’s fix didn’t work in the simulator. Asking Gemini for a second attempt…'
            : retried
              ? 'The first fix didn’t work. Testing Gemini’s second attempt…'
              : 'Testing the suggested fix in the simulator…'}
        </p>
        <button className="coachLink" onClick={tutor.stopTest}>
          Stop test
        </button>
      </div>
    )
  if (status !== 'done' || !result)
    return (
      <div className="fixTest">
        <p>
          {status === 'stopped'
            ? 'You stopped the test. The suggested fix stays hidden until it has been tested.'
            : (problem ?? 'The simulator couldn’t test the suggested fix.')}
        </p>
        {again}
      </div>
    )
  if (!result.passed)
    return (
      <div className="fixTest" data-passed="false">
        <p className="fixVerdict">
          <X aria-hidden="true" />
          <span>
            {retried
              ? 'Gemini tried twice, and neither fix works in the simulator.'
              : 'This fix doesn’t work in the simulator.'}
          </span>
        </p>
        <p className="fixError">{result.detail ?? result.failure}</p>
        {problem && <p>No second attempt. {problem}</p>}
        <details>
          <summary>Show the failed script</summary>
          <pre>{code}</pre>
        </details>
      </div>
    )
  const { progress, totals, own, note, added } = result
  const before = own && 'rows' in own ? own : undefined
  return (
    <div className="fixTest" data-passed="true">
      <p className="fixVerdict">
        <Check aria-hidden="true" />
        <span>Tested in the simulator: {progress ?? 'this fix runs'}</span>
      </p>
      {retried && <p>This is Gemini’s second attempt. The first fix didn’t work.</p>}
      {!progress && (
        <>
          {own && 'error' in own && <p>Your script stops with an error.</p>}
          <table>
            {before && (
              <thead>
                <tr>
                  <td />
                  <th scope="col">Your script</th>
                  <th scope="col">Fix</th>
                </tr>
              </thead>
            )}
            <tbody>
              {metrics
                .filter(
                  ([label, read]) =>
                    label !== 'Days passed' || read(totals) || (before && read(before)),
                )
                .map(([label, read, show]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {before && <td>{show(read(before))}</td>}
                    <td>{show(read(totals))}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          {totals.errors.slice(0, 3).map((error) => (
            <p key={error} className="fixError">
              {error}
            </p>
          ))}
          {note && <p>{note}</p>}
        </>
      )}
      {added.length > 0 && (
        <p className="fixWarning">
          <TriangleAlert aria-hidden="true" />
          <span>This fix adds {listed(added)} that your script didn’t have.</span>
        </p>
      )}
      {review && <p>The test ran on a copy. Nothing changes until you run the script.</p>}
    </div>
  )
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`
const languages = { python: 'Python', typescript: 'TypeScript' }
const roles: Record<CoachInspection['role'], string> = {
  global: 'global script',
  tractor: 'tractor job',
  harvester: 'harvester job',
  field: 'field plan',
  farm: 'farm plan',
  practice: 'coding exercise',
  demo: 'harvest demo',
}

// Shown while the request is on its way, so the first step is always done.
function Pipeline({ sent }: { sent: CoachInspection }) {
  const { language, lines, mode, rows, calledFiles, hasImage, hasHistory } = sent
  const facts = [
    `${count(lines, 'line')} of ${languages[language]}`,
    count(rows, 'field row'),
    hasHistory && (mode === 'practice' ? 'last attempt report' : 'last run report'),
    calledFiles.length > 0 && count(calledFiles.length, 'called script'),
    hasImage && '3D field snapshot',
  ]
  return (
    <div className="coachPipeline">
      <p>{facts.filter(Boolean).join(' · ')}</p>
      <ol>
        <li data-state="done">
          <Check aria-hidden="true" />
          <span>
            <span className="sr-only">Done: </span>Sent script and simulation state
          </span>
        </li>
        <li data-state="active" aria-current="step">
          <Star />
          <span>Diagnosing with Gemini</span>
        </li>
        <li data-state="next">
          <Circle aria-hidden="true" />
          <span>
            <span className="sr-only">Next: </span>Simulator test on a copy of the field
          </span>
        </li>
      </ol>
    </div>
  )
}

function simulatorCheck({ status, result, retried }: FixTest, outdated: boolean) {
  if (outdated) return 'Needs another test because your farm or saved scripts changed'
  if (status === 'retrying') return 'Retrying after simulator check…'
  if (status === 'testing')
    return retried
      ? 'Testing second attempt on a copy of your field…'
      : 'Testing fix on a copy of your field…'
  if (status === 'stopped') return 'Stopped before it finished'
  if (status === 'unavailable' || !result) return 'Could not run'
  if (!result.passed) return 'Fix did not pass simulator check'
  return retried ? 'Verified on second attempt' : 'Verified on first attempt'
}

function Inspected({ sent, check }: { sent: CoachInspection; check?: string }) {
  const { language, lines, mode, role, rows, calledFiles, hasImage, hasHistory } = sent
  const last = mode === 'practice' ? 'last attempt' : 'last run'
  return (
    <details className="coachInspected">
      <summary>What Gemini inspected</summary>
      <dl>
        <dt>Script</dt>
        <dd>
          {languages[language]} · {count(lines, 'line')} · {roles[role]}
        </dd>
        <dt>Simulation report</dt>
        <dd>
          {count(rows, 'field row')} · {hasHistory ? `${last} included` : `no ${last}`}
        </dd>
        {calledFiles.length > 0 && (
          <>
            <dt>Called scripts</dt>
            <dd>{calledFiles.join(', ')}</dd>
          </>
        )}
        <dt>Visual input</dt>
        <dd>
          {hasImage ? '3D field snapshot included' : 'Structured simulation report (no image)'}
        </dd>
        {check && (
          <>
            <dt>Simulator check</dt>
            <dd>{check}</dd>
          </>
        )}
      </dl>
    </details>
  )
}

function LessonPanel({ tutor, apply, applyToFile, localFarm = false }: Props) {
  const { answer, phase, stale, gate } = tutor
  const [picked, setPicked] = useState<number>()
  const [review, setReview] = useState(false)
  const body = useRef<HTMLElement>(null)
  const feedback = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    // When the previous step's button disappears, start at the new content.
    if (body.current?.closest('dialog[open]') && document.activeElement === document.body)
      body.current.focus({ preventScroll: true })
  }, [review, gate, phase])
  useLayoutEffect(() => {
    feedback.current?.scrollIntoView({ block: 'nearest' })
  }, [picked])
  // Keep the selected answer and review step while sign-in or a request is pending.
  if (gate)
    return (
      <GeminiAccess
        initial={gate}
        localFarm={localFarm}
        tooLong={tutor.tooLongForGuest}
        practice={tutor.practice}
        onReady={tutor.enable}
        onCancel={tutor.dismissGate}
      />
    )
  if (phase === 'thinking')
    return (
      <>
        <section className="coachBody">
          <p role="status">Gemini is checking your code and field…</p>
          {tutor.pendingInspection && <Pipeline sent={tutor.pendingInspection} />}
        </section>
        <footer>
          <PixelButton onClick={tutor.stop}>Stop waiting</PixelButton>
        </footer>
      </>
    )
  if (!answer)
    return (
      <p className="coachBody" role="status">
        Checking access…
      </p>
    )
  const { lesson, label, target, test, inspected } = answer
  const offered = !test || (!tutor.outdated && test.status === 'done' && !!test.result?.passed)
  const outcome = test && !stale && (
    <FixOutcome
      test={test}
      outdated={tutor.outdated}
      code={lesson.code}
      review={review}
      tutor={tutor}
    />
  )
  const source = target?.source ?? answer.source
  const { line, rows, quiz } = lesson
  const right = quiz && picked === quiz.correct

  return (
    <>
      <section
        ref={body}
        className="coachBody"
        key={String(review)}
        tabIndex={-1}
        aria-live="polite"
      >
        <div className="lessonSource">
          <span>{label === 'Gemini' ? 'Live Gemini' : label}</span>
          {!stale && !!rows.length && (
            <button onClick={tutor.viewRows}>
              <Eye size={16} /> View {rows.length === 1 ? 'row' : 'rows'} {rows.join(', ')}
            </button>
          )}
        </div>
        {stale && (
          <p className="lessonStatus">Your code changed. Run it again to test your edit.</p>
        )}
        {tutor.message && <p className="lessonStatus">{tutor.message}</p>}
        {target && (
          <p className="lessonStatus">
            In the called script <strong>{target.name}</strong>
          </p>
        )}
        {review ? (
          <>
            {outcome}
            <Review source={source} proposal={lesson.code} />
            {target && !stale && (
              <p className="lessonStatus">
                {`This saves the fix in ${target.name} and opens that file. Choose Restore previous script in the console to undo it.`}
              </p>
            )}
          </>
        ) : (
          <>
            <p>{inlineCode(lesson.note)}</p>
            {!stale && line > 0 && (
              <div className="coachLine">
                <span>Line {line}</span>
                <code>{source.split('\n')[line - 1]?.trim()}</code>
              </div>
            )}
            {quiz && (
              <>
                <h3>{inlineCode(quiz.question)}</h3>
                <div className="choices">
                  {quiz.choices.map((choice, i) => (
                    <button
                      key={i}
                      aria-pressed={picked === i}
                      data-right={picked === i ? right : undefined}
                      onClick={() => setPicked(i)}
                    >
                      <span aria-hidden="true">
                        {picked === i ? right ? <Check /> : <X /> : i ? 'B' : 'A'}
                      </span>
                      {choice}
                    </button>
                  ))}
                </div>
                {picked !== undefined && (
                  <p ref={feedback} className="explanation" role="status">
                    <strong>{right ? 'Exactly. ' : 'Look again. '}</strong>
                    {inlineCode(quiz.explanation)}
                  </p>
                )}
              </>
            )}
            {lesson.hints?.length ? (
              <>
                <p>{inlineCode(lesson.hints[0])}</p>
                {lesson.hints[1] && (
                  <details>
                    <summary>Show a second hint</summary>
                    <p>{inlineCode(lesson.hints[1])}</p>
                  </details>
                )}
              </>
            ) : null}
            {outcome}
            {inspected && (
              <Inspected
                sent={inspected}
                check={test && !stale ? simulatorCheck(test, tutor.outdated) : undefined}
              />
            )}
          </>
        )}
      </section>
      <footer>
        {review ? (
          <>
            <PixelButton onClick={() => setReview(false)}>
              <ArrowLeft /> Back to hint
            </PixelButton>
            <PixelButton
              tone="primary"
              disabled={
                !!stale ||
                !!phase ||
                !offered ||
                (!!target && !applyToFile) ||
                source === lesson.code
              }
              onClick={() => (target ? applyToFile?.(lesson.code, target) : apply(lesson.code))}
            >
              <Copy /> Use this script
            </PixelButton>
          </>
        ) : (
          <>
            {tutor.available && (
              <button
                className="coachLink"
                disabled={!!phase}
                onClick={() => void tutor.open(true)}
              >
                <Star />
                {phase
                  ? 'Checking access…'
                  : label === 'Gemini'
                    ? 'Ask again'
                    : 'Diagnose with Gemini'}
              </button>
            )}
            {(label === 'Gemini' || stale) && (
              <button className="coachLink" onClick={() => tutor.hint()}>
                <Lightbulb /> Local hint
              </button>
            )}
            {!stale && lesson.solution && (
              <button className="coachLink" onClick={() => setReview(true)}>
                Show a solution
              </button>
            )}
            <PixelButton onClick={tutor.close}>Back to field</PixelButton>
            {!stale && offered && !lesson.solution && !lesson.noFix && (
              <PixelButton tone="primary" onClick={() => setReview(true)}>
                Review fix <ArrowRight />
              </PixelButton>
            )}
          </>
        )}
      </footer>
    </>
  )
}
