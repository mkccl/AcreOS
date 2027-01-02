import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Download, Trash2 } from 'lucide-react'
import { PixelButton } from '@/components/ui/pixel-button'
import { languages } from '../language'
import { exportReport, masteryOf, summarize } from './learner'
import {
  Ask,
  helpLabels,
  Inline,
  masteryLabels,
  outcomeLabels,
  plural,
  SourceTag,
  timeSpent,
} from './parts'
import { buildExercise, conceptInfo } from './templates'
import { concepts, type LearningRecord } from './types'

const intents = { start: 'First exercise', repair: 'Follow-up', advance: 'New concept' }

/** What the learner did alone after a follow-up. This is what the course can show for itself. */
function Evidence({ records }: { records: readonly LearningRecord[] }) {
  const {
    mastered,
    total,
    exercises,
    independent,
    recovered,
    followUps,
    shortcuts,
    helpUsed,
    seconds,
  } = summarize(records)
  const rows: [string, string][] = [
    followUps ? ['Concepts mastered', `${mastered} of ${total}`] : ['Follow-ups', 'None yet'],
    ['Exercises finished', String(exercises)],
    ['Solved without help', String(independent)],
    ['Shortcuts found', String(shortcuts)],
    [
      'Highest help used',
      ([1, 2, 3] as const)
        .filter((level) => helpUsed[level])
        .map((level) => `${helpLabels[level]} ${helpUsed[level]}×`)
        .join(', ') || 'None',
    ],
    ['Time on exercises', timeSpent(seconds)],
  ]
  return (
    <section className="evidence" aria-label="Summary">
      <div className="evidenceLead">
        <strong>
          {followUps ? recovered : mastered} of {followUps || total}
        </strong>
        <p>
          {followUps
            ? 'follow-ups solved without help. Each one targeted a gap from the exercise before it.'
            : 'concepts mastered. You get a follow-up when you use help, skip, or find a shortcut.'}
        </p>
      </div>
      <dl>
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function download(records: readonly LearningRecord[]) {
  const url = URL.createObjectURL(new Blob([exportReport(records)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'acreos-learning-report.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Report({ records }: { records: readonly LearningRecord[] }) {
  return (
    <div className="reportAction">
      <PixelButton onClick={() => download(records)}>
        <Download size={18} aria-hidden="true" /> Download report
      </PixelButton>
      <p>An anonymous summary as JSON. It doesn’t contain your code.</p>
    </div>
  )
}

export function Progress({
  records,
  reset,
}: {
  records: readonly LearningRecord[]
  reset: () => void
}) {
  const [asking, setAsking] = useState(false)
  return (
    <div className="progressPage">
      <h1>Your progress</h1>
      <Evidence records={records} />
      {concepts.map((concept) => {
        const own = records.filter((record) => record.spec.concept === concept)
        const mastery = masteryOf(records, concept)
        return (
          <section key={concept} className="conceptHistory">
            <h2>
              {conceptInfo[concept].name}
              <span className="masteryTag" data-mastery={mastery}>
                {masteryLabels[mastery]}
              </span>
            </h2>
            {own.length > 0 && (
              <ol>
                {own.map((record, i) => (
                  <li key={i}>
                    <details>
                      <summary>
                        <span className="historyOutcome" data-outcome={record.outcome}>
                          {outcomeLabels[record.outcome]}
                        </span>
                        <span className="historyTitle">{buildExercise(record.spec).title}</span>
                        <span className="historyMeta">
                          {[
                            helpLabels[record.help],
                            plural(record.runs, 'run'),
                            timeSpent(record.seconds),
                          ].join(' · ')}
                        </span>
                      </summary>
                      <div className="historyBody">
                        <p className="historyMeta">
                          {intents[record.intent]} · {languages[record.language].name}{' '}
                          {record.intent !== 'start' && <SourceTag source={record.source} />}
                        </p>
                        {record.gap && (
                          <p>
                            <b>Why you got it:</b> <Inline>{record.gap}</Inline>
                          </p>
                        )}
                        {record.evidence && (
                          <p>
                            <b>Hidden fields:</b> <Inline>{record.evidence}</Inline>
                          </p>
                        )}
                        <pre tabIndex={0} aria-label="Your final script">
                          {record.code}
                        </pre>
                      </div>
                    </details>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )
      })}
      {records.length > 0 && (
        <footer className="progressFooter">
          <Report records={records} />
          <button className="textLink danger" onClick={() => setAsking(true)}>
            <Trash2 size={15} /> Reset progress
          </button>
        </footer>
      )}
      {asking && (
        <Ask
          title="Reset your progress?"
          yes="Reset progress"
          no="Keep it"
          danger
          onNo={() => setAsking(false)}
          onYes={() => {
            setAsking(false)
            reset()
          }}
        >
          <p>
            This deletes {plural(records.length, 'finished exercise')} and any script in progress
            from this browser. You can’t undo it. Download the report first if you want to keep it.
          </p>
        </Ask>
      )}
    </div>
  )
}

export function Complete({
  records,
  onProgress,
}: {
  records: readonly LearningRecord[]
  onProgress: () => void
}) {
  return (
    <div className="progressPage complete">
      <h1>You mastered all six concepts</h1>
      <p className="lead">
        For each one, you wrote a script without help that worked on fields you had never seen.
        Loops, conditions, counters, filters, sorting and while loops are in every codebase you’ll
        work on.
      </p>
      <Evidence records={records} />
      <div className="completeNext">
        <h2>Keep building</h2>
        <Link to="/practice">
          <b>Coding practice</b> Twelve longer exercises <ArrowRight size={16} />
        </Link>
        <Link to="/challenges">
          <b>Challenges</b> Save time, fuel and code for medals <ArrowRight size={16} />
        </Link>
        <Link to="/">
          <b>Start a farm</b> Use your scripts to run a whole business <ArrowRight size={16} />
        </Link>
      </div>
      <footer className="progressFooter">
        <Report records={records} />
        <button className="textLink" onClick={onProgress}>
          See every exercise
        </button>
      </footer>
    </div>
  )
}
