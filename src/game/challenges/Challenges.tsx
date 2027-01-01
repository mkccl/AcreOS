import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { type Language, languages } from '../language'
import { ChallengeField } from './ChallengeField'
import { mergeRecords, readRecords, recordRun, writeRecords, type Best, type Records } from './records'
import { challenges } from './registry'
import { medalFor, medalName, type Challenge } from './score'
import './challenges.css'

type Drafts = Record<string, Record<Language, string>>

export function Challenges({ id }: { id?: string }) {
  const [records, setRecords] = useState<Records>({})
  // Drafts survive switching challenges, but not leaving the area. The best
  // script of each challenge is stored with its score.
  const [drafts, setDrafts] = useState<Drafts>({})
  const [language, setLanguage] = useState<Language>('python')
  const [speed, setSpeed] = useState(10)

  useEffect(() => {
    function refresh() {
      try {
        const stored = readRecords()
        setRecords((session) => mergeRecords(stored, session, challenges))
      } catch {
        // Browser storage is blocked. Keep this session's results in memory.
      }
    }
    refresh()
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])

  function save(challenge: Challenge, language: Language, run: Best) {
    let saved = true
    let current = records
    try {
      current = mergeRecords(readRecords(), records, challenges)
    } catch {
      saved = false
    }
    const result = recordRun(current, challenge, language, run)
    setRecords(result.records)
    try {
      if (saved) writeRecords(result.records)
    } catch {
      saved = false
    }
    return { previous: result.previous, improved: result.improved, saved }
  }

  const index = challenges.findIndex((challenge) => challenge.id === id)
  const challenge = challenges[index]
  if (!challenge) return <ChallengeList records={records} />

  const draft = drafts[challenge.id] ?? challenge.starter
  return (
    <ChallengeField
      key={challenge.id}
      challenge={challenge}
      index={index}
      language={language}
      setLanguage={setLanguage}
      speed={speed}
      setSpeed={setSpeed}
      code={draft[language]}
      change={(code) =>
        setDrafts((all) => ({
          ...all,
          [challenge.id]: { ...(all[challenge.id] ?? challenge.starter), [language]: code },
        }))
      }
      best={records[challenge.id]?.[language]}
      save={(run) => save(challenge, language, run)}
    />
  )
}

function ChallengeList({ records }: { records: Records }) {
  return (
    <main className="title-screen challengeList">
      <section className="game-panel" aria-labelledby="challenges-title">
        <h1 id="challenges-title">Challenges</h1>
        <p>
          Finish the job, then write a better script. Save time, fuel and code to earn bronze, silver
          and gold. Challenges never touch your farms.
        </p>
        <ol>
          {challenges.map((challenge, i) => (
            <li key={challenge.id}>
              <Link to="/challenges" search={{ id: challenge.id }}>
                <span className="challengeNumber">{i + 1}</span>
                <span className="challengeInfo">
                  <b>{challenge.title}</b>
                  <span>{challenge.goal}</span>
                </span>
                <span className="challengeMedals">
                  {(Object.keys(languages) as Language[]).map((language) => {
                    const best = records[challenge.id]?.[language]
                    const medal = best && medalFor(challenge, language, best.score)
                    return (
                      <span key={language}>
                        {languages[language].name}
                        <i className="medal" data-medal={medal} aria-hidden="true" />
                        <span className="sr-only">
                          {best && !medal ? 'Finished without a medal' : medalName(medal)}
                        </span>
                      </span>
                    )
                  })}
                </span>
              </Link>
            </li>
          ))}
        </ol>
        <Link className="pixel-button" to="/">
          Back to menu
        </Link>
      </section>
    </main>
  )
}
