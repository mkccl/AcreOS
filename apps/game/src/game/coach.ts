import { isLanguage } from './language'
import { reportLimit } from './coachReport'
import { createServerFn } from '@tanstack/react-start'
import { getAdvice, type Context } from './gemini.server'

export const coach = createServerFn({ method: 'POST' })
  .validator((v: Context) => {
    if (
      (v.language !== undefined && !isLanguage(v.language)) ||
      ![v.code, v.question, v.image, v.report].every((x) => typeof x === 'string') ||
      v.code.length > 12000 ||
      v.question.length > 600 ||
      v.image.length > 1600000 ||
      v.report.length > reportLimit
    )
      throw Error('Request too large')
    return v
  })
  .handler(async ({ data }) => {
    const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
    if (!key) return null
    const model = process.env.GEMINI_MODEL || 'gemini-4-hydrogen'
    return getAdvice(data, key, model)
  })
