import { useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { PixelButton } from '@/components/ui/pixel-button'
import type { Language } from '../language'
import { LearnExercise } from './Exercise'
import { GeminiConsent, GeminiStatus } from './GeminiConsent'
import { AssignmentCard } from './NextStep'
import { Page } from './Page'
import { FieldStrip, helpLabels, LanguageChoice, plural } from './parts'
import { sampleLearners, sampleSpec, type SampleLearner } from './samples'
import { startWork, type Work } from './session'
import { buildExercise } from './templates'
import { Trail } from './Trail'
import type { LearningRecord } from './types'
import { useAdaptation } from './useAdaptation'
import type { Gemini } from './useGemini'

const result = ({ outcome, help, runs }: LearningRecord) =>
  outcome === 'shortcut'
    ? `Shortcut in ${plural(runs, 'run')}, no help`
    : `Solved after ${plural(runs, 'run')}, ${helpLabels[help].toLowerCase()}`

function Learner({
  sample,
  record,
  job,
  onTry,
}: {
  sample: SampleLearner
  record: LearningRecord
  job: ReturnType<typeof useAdaptation>
  onTry: () => void
}) {
  // After the full solution, the last failed attempt shows the actual mistake.
  const mistake = record.help === 3 ? record.attempts.at(-1) : undefined
  return (
    <section className="sampleLearner" aria-labelledby={'sample-' + sample.id}>
      <h2 id={'sample-' + sample.id}>{sample.name}</h2>
      <p className="sampleResult">{result(record)}</p>
      <p>
        {sample.blurb}
        {mistake && ' Below is their last attempt before seeing it.'}
      </p>
      <pre tabIndex={0} aria-label={`Script by ${sample.name}`}>
        {mistake?.code ?? record.code}
      </pre>
      {/* Both columns always have the same number of parts, which keeps them aligned. */}
      <div>
        {job.status !== 'idle' && <Trail job={job} owner="Their" />}
        {job.status === 'failed' && (
          <p role="alert" className="learnError">
            {job.error}
          </p>
        )}
      </div>
      {job.assignment && (
        <AssignmentCard
          assignment={job.assignment}
          owner="Their"
          told={`What ${sample.name} is told`}
          action="Try this exercise"
          onStart={onTry}
        />
      )}
    </section>
  )
}

/** Two learners, one exercise, two different follow-ups. Nothing here is saved. */
export function Compare({ gemini, resetGemini }: { gemini: Gemini; resetGemini: () => void }) {
  const [language, setLanguage] = useState<Language>('python')
  const first = useAdaptation()
  const second = useAdaptation()
  const jobs = [first, second]
  const [trying, setTrying] = useState<Work>()
  const exercise = useMemo(() => buildExercise(sampleSpec), [])
  const records = useMemo(() => sampleLearners.map((s) => s.record(language)), [language])
  const busy = jobs.some((job) => job.status === 'working')
  const settled = jobs.every((job) => job.status === 'done')
  const failed = jobs.some((job) => job.status === 'failed')

  const { refresh } = gemini
  useEffect(() => {
    if (settled) refresh()
  }, [settled, refresh])

  if (trying)
    return (
      <LearnExercise
        key={trying.key}
        work={trying}
        gemini={gemini}
        storageWarning={false}
        persist={() => {}}
        record={() => {}}
        onContinue={() => setTrying(undefined)}
        onLanguage={() => {}}
        back={() => setTrying(undefined)}
        backLabel="Comparison"
      />
    )

  // The client waits out the short cooldown, so both can start together.
  function design() {
    jobs.forEach((job, i) => void job.start([records[i]], gemini.service))
  }

  function skipGemini() {
    jobs.forEach((job, i) => {
      if (job.status === 'working') void job.start([records[i]])
    })
  }

  return (
    <Page
      view="compare"
      header={
        <Link className="menuReturn" to="/learn">
          <ArrowLeft size={18} /> Course
        </Link>
      }
    >
      <div className="comparePage">
        <header className="compareIntro">
          <h1>Same exercise, different mistakes</h1>
          <p className="lead">
            Two sample learners finished the same exercise. One fitted the script to the field, the
            other needed the solution. Each gets a follow-up for their own gap.
          </p>
          <div className="compareTask">
            <h2>{exercise.title}</h2>
            <p>{exercise.goal}</p>
            <FieldStrip exercise={exercise} reveal />
          </div>
          {gemini.undecided && !busy && <GeminiConsent gemini={gemini} />}
          <div className="compareActions">
            <PixelButton
              tone={settled ? undefined : 'primary'}
              disabled={busy || gemini.access === undefined || gemini.undecided}
              onClick={() => void design()}
            >
              {busy
                ? 'Designing…'
                : settled || failed
                  ? 'Design them again'
                  : 'Design both follow-ups'}
            </PixelButton>
            <LanguageChoice
              language={language}
              disabled={busy}
              choose={(next) => {
                first.reset()
                second.reset()
                setLanguage(next)
              }}
            />
          </div>
          {busy && jobs.some((job) => job.waiting) && (
            <p className="waitChoice" role="status">
              Gemini can take up to a minute.{' '}
              <button className="textLink" onClick={skipGemini}>
                Use the built-in designer now
              </button>
            </p>
          )}
          {!gemini.undecided && <GeminiStatus gemini={gemini} onChange={resetGemini} />}
        </header>
        <div className="compareColumns">
          {sampleLearners.map((sample, i) => (
            <Learner
              key={sample.id}
              sample={sample}
              record={records[i]}
              job={jobs[i]}
              onTry={() => {
                const assignment = jobs[i].assignment
                if (assignment) setTrying(startWork(assignment, buildExercise(assignment.spec)))
              }}
            />
          ))}
        </div>
        <p className="learnQuiet">Sample data. Nothing on this page changes your progress.</p>
      </div>
    </Page>
  )
}
