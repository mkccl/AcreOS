import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Copy, Link2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { copySnippet } from '../apiSearch'
import { languages, type Language } from '../language'
import { ManualCopyUrlDialog } from '../SharedScriptDialog'
import { buildChallengeShareUrl, formatChallengeResultText } from './challengeShare'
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

export type Finished = {
  score: Score
  code: string
  previous?: Best
  improved: boolean
  saved: boolean
}

type ManualCopyState = {
  text: string
  title: string
  description: string
  label: string
}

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
  const [copied, setCopied] = useState<'result' | 'link' | null>(null)
  const [shareError, setShareError] = useState('')
  const [manualCopy, setManualCopy] = useState<ManualCopyState | null>(null)
  const copyTimer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(copyTimer.current), [])
  useEffect(() => {
    setCopied(null)
    setShareError('')
    setManualCopy(null)
  }, [challenge.id, language, finished, best])

  const medal = finished && medalFor(challenge, language, finished.score)
  const changes =
    finished?.previous && scoreChanges(challenge, language, finished.score, finished.previous.score)
  const shareTarget = finished
    ? { label: 'this run', score: finished.score, code: finished.code }
    : best
      ? { label: 'your best', score: best.score, code: best.code }
      : null

  function markCopied(kind: 'result' | 'link') {
    setCopied(kind)
    window.clearTimeout(copyTimer.current)
    copyTimer.current = window.setTimeout(() => setCopied(null), 2000)
  }

  async function copyResultText() {
    if (!shareTarget) return
    setShareError('')
    const text = formatChallengeResultText(challenge, language, shareTarget.score)
    const method = await copySnippet(text)
    if (method === 'manual') {
      setManualCopy({
        text,
        title: 'Copy challenge result',
        description: 'Clipboard access is unavailable. Copy this result summary manually.',
        label: 'Challenge result text',
      })
    } else {
      markCopied('result')
    }
  }

  async function copyChallengeLink() {
    if (!shareTarget) return
    setShareError('')
    try {
      const url = await buildChallengeShareUrl(window.location.origin, challenge.id, {
        code: shareTarget.code,
        language,
        name: challenge.title,
      })
      const method = await copySnippet(url)
      if (method === 'manual') {
        setManualCopy({
          text: url,
          title: 'Copy challenge link',
          description:
            'Clipboard access is unavailable. Copy this link manually — the script stays after # and the result is recomputed when run.',
          label: 'Shareable challenge link',
        })
      } else {
        markCopied('link')
      }
    } catch (error) {
      setShareError((error as Error).message)
    }
  }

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
      {shareTarget && (
        <div className="scoreShare">
          <span className="scoreShareLabel">Share {shareTarget.label}</span>
          <button
            type="button"
            className="smallButton"
            aria-label={`Copy result text for ${challenge.title} (${shareTarget.label})`}
            onClick={() => void copyResultText()}
          >
            {copied === 'result' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copied === 'result' ? 'Result copied' : 'Copy result'}
          </button>
          <button
            type="button"
            className="smallButton"
            aria-label={`Copy challenge link for ${challenge.title} (${shareTarget.label})`}
            onClick={() => void copyChallengeLink()}
          >
            {copied === 'link' ? <Check aria-hidden="true" /> : <Link2 aria-hidden="true" />}
            {copied === 'link' ? 'Link copied' : 'Copy link'}
          </button>
        </div>
      )}
      {shareError && (
        <p className="worse" role="alert">
          {shareError}
        </p>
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
      <ManualCopyUrlDialog
        url={manualCopy?.text ?? null}
        title={manualCopy?.title}
        description={manualCopy?.description}
        label={manualCopy?.label}
        onClose={() => setManualCopy(null)}
      />
    </div>
  )
}
