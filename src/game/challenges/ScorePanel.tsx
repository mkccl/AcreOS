import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { languages, type Language } from '../language'
import type { Best } from './records'
import {
  measures,
  medalFor,
  medalName,
  medals,
  metrics,
  scoreChanges,
  type Challenge,
  type Score,
} from './score'

export type Finished = { score: Score; previous?: Best; improved: boolean; saved: boolean }

export function ScorePanel({
  challenge,
  language,
  best,
  finished,
  children,
}: {
  challenge: Challenge
  language: Language
  best?: Best
  finished?: Finished
  children?: ReactNode
}) {
  const medal = finished && medalFor(challenge, language, finished.score)
  const changes =
    finished?.previous && scoreChanges(challenge, language, finished.score, finished.previous.score)
  return (
    <div className="scorePanel">
      {finished && (
        <div role="status">
          <p className="scoreTitle">
            <i className="medal" data-medal={medal} aria-hidden="true" />
            <b>{medal ? medalName(medal) : 'Finished, no medal yet'}</b>
            {finished.improved && (
              <span className="newBest">{finished.previous ? 'New best' : 'First result'}</span>
            )}
          </p>
          {changes && (
            <p>
              {changes.length ? (
                <>
                  Against your {finished.improved ? 'previous ' : ''}best:{' '}
                  {changes.map(({ text, better }) => (
                    <span key={text} className={better ? 'better' : 'worse'}>
                      {text}{' '}
                    </span>
                  ))}
                </>
              ) : (
                'Same score as your best.'
              )}
            </p>
          )}
          {!finished.saved && (
            <p className="worse">
              Browser storage is unavailable. This result is lost when you leave the page.
            </p>
          )}
        </div>
      )}
      <table>
        <caption className="sr-only">{languages[language].name} score and medal limits</caption>
        <thead>
          <tr>
            <th scope="col">{languages[language].name}</th>
            {finished && <th scope="col">Run</th>}
            <th scope="col">Best</th>
            {medals.map((name) => (
              <th scope="col" key={name}>
                <i className="medal" data-medal={name} aria-hidden="true" />
                {name[0].toUpperCase() + name.slice(1)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {measures(challenge, language).map(({ metric, limits }) => (
            <tr key={metric}>
              <th scope="row">
                {metrics[metric].label} <small>{metrics[metric].unit}</small>
              </th>
              {finished && <td className="current">{finished.score[metric]}</td>}
              <td>{best ? best.score[metric] : '–'}</td>
              {medals.map((name) => (
                <td
                  key={name}
                  className={cn(finished && finished.score[metric] <= limits[name] && 'met')}
                >
                  ≤ {limits[name]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        A medal needs every limit in its column. Code size counts each word, number and symbol,
        including text in quotes. Comments and spacing are free.
      </p>
      {children}
    </div>
  )
}
