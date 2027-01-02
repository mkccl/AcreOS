import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Check } from 'lucide-react'
import { PixelButton } from '@/components/ui/pixel-button'
import type { Language } from '../language'
import { GeminiConsent, GeminiStatus } from './GeminiConsent'
import { masteryOf, nextStep } from './learner'
import { Ask, LanguageChoice, masteryLabels } from './parts'
import type { Work } from './session'
import { conceptInfo } from './templates'
import { concepts, type Concept, type LearningRecord } from './types'
import type { Gemini } from './useGemini'

export function Home({
  records,
  work,
  language,
  setLanguage,
  gemini,
  resetGemini,
  storageWarning,
  onContinue,
  onConcept,
}: {
  records: readonly LearningRecord[]
  work?: Work
  language: Language
  setLanguage: (language: Language) => void
  gemini: Gemini
  resetGemini: () => void
  storageWarning: boolean
  onContinue: () => void
  onConcept: (concept: Concept) => void
}) {
  const [leaving, setLeaving] = useState<Concept>()
  const fresh = !records.length && !work
  const complete = records.length > 0 && !work && !nextStep(records)
  const open = work?.assignment.spec.concept
  const mastered = concepts.filter((concept) => masteryOf(records, concept) === 'mastered').length

  function pick(concept: Concept) {
    // Leaving a started exercise drops its script, so ask first.
    if (work && (work.runs || work.help)) setLeaving(concept)
    else onConcept(concept)
  }

  return (
    <div className="learnHome">
      <section className="learnHero">
        <h1>Your next exercise comes from your last mistake</h1>
        <p className="lead">
          A programming course for adults changing careers into software. Write real Python or
          TypeScript, watch a tractor run it, and get a follow-up built around what went wrong.
        </p>
        <div className="heroActions">
          <PixelButton tone="primary" className="heroStart" onClick={onContinue}>
            {complete ? 'See your results' : fresh ? 'Start with loops' : 'Continue'}
            <ArrowRight size={20} aria-hidden="true" />
          </PixelButton>
          <LanguageChoice language={language} choose={setLanguage} />
        </div>
        {work && (
          <p className="learnQuiet">
            You’re in the middle of a {conceptInfo[work.assignment.spec.concept].name.toLowerCase()}{' '}
            exercise.
          </p>
        )}
        {storageWarning && (
          <p className="learnError">
            Browser storage is blocked or full. Your progress lasts until you leave this page.
          </p>
        )}
        <Link className="sampleLink" to="/learn" search={{ demo: 'compare' }}>
          <span>
            <b>Watch two sample learners</b>
            <span>Same exercise, different mistakes, different next steps</span>
          </span>
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
        {gemini.undecided ? (
          <GeminiConsent gemini={gemini} />
        ) : (
          <GeminiStatus gemini={gemini} onChange={resetGemini} />
        )}
      </section>
      <section className="conceptPanel" aria-labelledby="concepts-title">
        <header>
          <h2 id="concepts-title">Six concepts</h2>
          <span>{mastered} of 6 mastered</span>
        </header>
        <ol>
          {concepts.map((concept, i) => {
            const mastery = masteryOf(records, concept)
            const { name, summary } = conceptInfo[concept]
            return (
              <li key={concept}>
                <button
                  onClick={() => (open === concept ? onContinue() : pick(concept))}
                  data-mastery={mastery}
                  aria-current={open === concept ? 'step' : undefined}
                >
                  <span className="conceptMark" aria-hidden="true">
                    {mastery === 'mastered' ? <Check size={18} /> : i + 1}
                  </span>
                  <span className="conceptText">
                    <b>{name}</b>
                    <span>{summary}</span>
                  </span>
                  <span className="masteryTag" data-mastery={mastery}>
                    {open === concept ? 'In progress' : masteryLabels[mastery]}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
        <p className="learnQuiet">
          Solve an exercise without help and it counts as mastered. Start anywhere if you already
          know the basics.
        </p>
      </section>
      {leaving && (
        <Ask
          title={`Switch to ${conceptInfo[leaving].name.toLowerCase()}?`}
          yes="Switch"
          no="Stay"
          onNo={() => setLeaving(undefined)}
          onYes={() => onConcept(leaving)}
        >
          <p>
            Your script for the {open && conceptInfo[open].name.toLowerCase()} exercise isn’t saved.
            Finished exercises stay in your progress.
          </p>
        </Ask>
      )}
    </div>
  )
}
