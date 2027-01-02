import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import type { Language } from '../language'
import { firstAssignment } from './adapt'
import { Compare } from './Compare'
import { LearnExercise } from './Exercise'
import { Home } from './Home'
import { loadRecords, nextStep, saveRecords } from './learner'
import { NextStep } from './NextStep'
import { Page } from './Page'
import { Complete, Progress } from './Progress'
import {
  loadSettings,
  loadWork,
  saveSettings,
  saveWork,
  startWork,
  type Settings,
  type Work,
} from './session'
import { buildExercise } from './templates'
import type { Assignment, Concept, LearningRecord } from './types'
import { useGemini } from './useGemini'

type View = 'home' | 'exercise' | 'next' | 'progress' | 'complete'

export function Learn({ demo }: { demo?: 'compare' }) {
  const [view, setView] = useState<View>('home')
  const [records, setRecords] = useState<LearningRecord[]>([])
  const [work, setWork] = useState<Work>()
  const [settings, setSettings] = useState<Settings>({ language: 'python' })
  const [loaded, setLoaded] = useState(false)
  const [storageWarning, setStorageWarning] = useState(false)

  useEffect(() => {
    setRecords(loadRecords())
    setWork(loadWork())
    setSettings(loadSettings())
    setLoaded(true)
  }, [])

  const change = useCallback((patch: Partial<Settings>) => {
    setSettings((old) => {
      const next = { ...old, ...patch }
      saveSettings(next)
      return next
    })
  }, [])
  const gemini = useGemini(
    settings.gemini,
    useCallback((choice) => change({ gemini: choice }), [change]),
  )
  const resetGemini = () => change({ gemini: undefined })

  // The open exercise as of its last change. Storage may be unavailable.
  const latest = useRef<Work>(undefined)
  // Skipping saves a result and moves on in the same event.
  const history = useRef(records)
  history.current = records

  const keep = (saved: boolean) => setStorageWarning(!saved)

  function begin(assignment: Assignment) {
    const next = startWork(assignment, buildExercise(assignment.spec))
    keep(saveWork(next))
    latest.current = next
    setWork(next)
    setView('exercise')
  }

  function resume() {
    if (work) {
      latest.current = work
      setView('exercise')
    } else if (!records.length) begin(firstAssignment('loops', settings.language))
    else setView(nextStep(records) ? 'next' : 'complete')
  }

  if (demo) return <Compare gemini={gemini} resetGemini={resetGemini} />

  if (view === 'exercise' && work)
    return (
      <LearnExercise
        key={work.key}
        work={work}
        number={records.length + 1}
        gemini={gemini}
        storageWarning={storageWarning}
        persist={(next) => {
          latest.current = next
          // The exercise saves its elapsed time as it closes.
          setWork((shown) => (shown?.key === next.key ? next : shown))
          keep(saveWork(next))
        }}
        record={(record) => {
          const next = [...records, record]
          history.current = next
          setRecords(next)
          keep(saveRecords(next))
          // A reload after this point goes on with the next exercise.
          saveWork(undefined)
          latest.current = undefined
        }}
        onContinue={() => {
          setWork(undefined)
          setView(nextStep(history.current) ? 'next' : 'complete')
        }}
        onLanguage={(language) => change({ language })}
        back={() => {
          setWork(latest.current)
          setView('home')
        }}
        backLabel="Course"
      />
    )

  const course = (
    <button className="menuReturn" onClick={() => setView('home')}>
      <ArrowLeft size={18} /> Course
    </button>
  )
  return (
    <Page
      view={view}
      loaded={loaded}
      header={
        view === 'home' ? (
          <>
            <Link className="menuReturn" to="/">
              <ArrowLeft size={18} /> Main menu
            </Link>
            {records.length > 0 && (
              <button className="menuReturn" onClick={() => setView('progress')}>
                Progress
              </button>
            )}
          </>
        ) : (
          course
        )
      }
    >
      {view === 'next' && records.length > 0 ? (
        <NextStep
          records={records}
          gemini={gemini}
          onStart={begin}
          onComplete={() => setView('complete')}
        />
      ) : view === 'progress' ? (
        <Progress
          records={records}
          reset={() => {
            saveWork(undefined)
            setWork(undefined)
            setRecords([])
            keep(saveRecords([]))
          }}
        />
      ) : view === 'complete' ? (
        <Complete records={records} onProgress={() => setView('progress')} />
      ) : (
        <Home
          records={records}
          work={work}
          language={work?.language ?? settings.language}
          setLanguage={(language: Language) => {
            change({ language })
            if (!work) return
            const next = { ...work, language, advice: undefined, attempts: [] }
            setWork(next)
            keep(saveWork(next))
          }}
          gemini={gemini}
          resetGemini={resetGemini}
          storageWarning={storageWarning}
          onContinue={resume}
          onConcept={(concept: Concept) => begin(firstAssignment(concept, settings.language))}
        />
      )}
    </Page>
  )
}
