import { languages, type Language } from '../language.ts'
import { buildScriptShareUrl } from '../scriptShare.ts'
import { dailyDate, dateLabel } from './daily.ts'
import { measures, medalFor, medalName, metrics, type Challenge, type Score } from './score.ts'

export function challengeShareBaseUrl(origin: string, challengeId: string): string {
  const url = new URL('/challenges', origin)
  url.searchParams.set('id', challengeId)
  return url.href
}

export function buildChallengeShareUrl(
  origin: string,
  challengeId: string,
  input: { code: string; language: Language; name?: string },
  options?: { compress?: boolean },
): Promise<string> {
  return buildScriptShareUrl(challengeShareBaseUrl(origin, challengeId), input, options)
}

export function formatChallengeResultText(
  challenge: Challenge,
  language: Language,
  score: Score,
): string {
  const medal = medalFor(challenge, language, score)
  const rank = medal ? medalName(medal) : 'Completed'
  const date = dailyDate(challenge.id)
  const title = date ? `Daily ${dateLabel(date)} · ${challenge.title}` : challenge.title
  const parts = measures(challenge, language).map(({ metric }) => {
    const value = score[metric]
    const { unit } = metrics[metric]
    const label = value === 1 ? unit.replace(/s$/, '') : unit
    return metric === 'fuel' ? `${value} ${label} fuel` : `${value} ${label}`
  })
  return `AcreOS · ${title} (${languages[language].name}) — ${rank} · ${parts.join(' · ')}`
}
