import { isLanguage, type Language } from '../language.ts'
import { compareScores, metrics, type Challenge, type Metric, type Score } from './score.ts'

export type Best = { score: Score; code: string }
export type Records = Record<string, Partial<Record<Language, Best>>>

// Separate from every farm save. Medals are derived from the score on display,
// so a later change to a limit never leaves a stale medal behind.
const KEY = 'acreos:challenges:v1'

function validBest(value: unknown): value is Best {
  const { score, code } = (value ?? {}) as Partial<Best>
  return (
    typeof code === 'string' &&
    !!score &&
    (Object.keys(metrics) as Metric[]).every(
      (key) => Number.isFinite(score[key]) && score[key] >= 0,
    )
  )
}

export function parseRecords(raw: string | null): Records {
  let data: unknown
  try {
    data = JSON.parse(raw ?? '{}')
  } catch {
    return {}
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
  const records: Records = {}
  for (const [id, entries] of Object.entries(data)) {
    const valid = Object.entries(entries ?? {}).filter(
      ([language, best]) => isLanguage(language) && validBest(best),
    )
    if (valid.length) records[id] = Object.fromEntries(valid)
  }
  return records
}

export const readRecords = () => parseRecords(localStorage.getItem(KEY))
export const writeRecords = (records: Records) => localStorage.setItem(KEY, JSON.stringify(records))

export function recordRun(records: Records, challenge: Challenge, language: Language, run: Best) {
  const previous = records[challenge.id]?.[language]
  const improved = !previous || compareScores(challenge, language, run.score, previous.score) < 0
  return {
    previous,
    improved,
    records: improved
      ? { ...records, [challenge.id]: { ...records[challenge.id], [language]: run } }
      : records,
  }
}

// Another tab may have saved a better run, and a blocked write may have left
// this session's best in memory only. Keep the better of the two everywhere.
export function mergeRecords(
  stored: Records,
  session: Records,
  find: (id: string) => Challenge | undefined,
) {
  let records = stored
  for (const [id, entries] of Object.entries(session)) {
    const challenge = find(id)
    if (!challenge) continue
    for (const [language, best] of Object.entries(entries))
      records = recordRun(records, challenge, language as Language, best).records
  }
  return records
}
