import type { Lesson } from './lesson.ts'
import type { CoachContext } from './coachContext.ts'
import { coachInput, coachPrompt, fileKey, mainFile } from './coachPrompt.ts'
import type { FailedFix } from './coachRetry.ts'
import type { Language } from './language.ts'
import { practiceGuide } from './practice/coachGuide.ts'
import { generate, thinkingSettings, type GeminiOptions } from './geminiTransport.server.ts'

export type Context = {
  language?: Language
  code: string
  image: string
  report: string
  // Absent on /debug and in tabs opened before roles were sent.
  context?: CoachContext
  // The practice exercise. Only the server sets this, after checking the request.
  exercise?: string
}

const text = { type: 'STRING' }
const properties = {
  note: text,
  rows: { type: 'ARRAY', items: { type: 'INTEGER' }, maxItems: 12 },
  line: { type: 'INTEGER' },
  quiz: {
    type: 'OBJECT',
    properties: {
      question: text,
      choices: { type: 'ARRAY', items: text, minItems: 2, maxItems: 2 },
      correct: { type: 'INTEGER', minimum: 0, maximum: 1 },
      explanation: text,
    },
    required: ['question', 'choices', 'correct', 'explanation'],
  },
  code: text,
}

function schemaFor(data: Context) {
  const files = data.context?.files
  if (!files?.length) return properties
  const file = { type: 'STRING', enum: [mainFile, ...files.map((_, i) => fileKey(i))] }
  return { file, ...properties }
}

function short(value: unknown, limit: number): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= limit
}

// A model response can select positions in the submitted snapshot, never arbitrary UI.
function readLesson(result: Lesson, data: Context): Lesson {
  const { note, rows, line, quiz, code, file } = result
  const report = JSON.parse(data.report)
  const files = data.context?.files ?? []
  const called = files.find((_, i) => fileKey(i) === file)
  if (files.length && !called && file !== mainFile) throw Error('Invalid response')
  const source = called?.code ?? data.code
  const rowCount = Array.isArray(report?.rows) ? Math.min(12, report.rows.length) : 0
  if (
    !short(note, 500) ||
    !short(code, 12000) ||
    !Array.isArray(rows) ||
    rows.length > rowCount ||
    rows.some((n) => !Number.isInteger(n) || n < 1 || n > rowCount) ||
    new Set(rows).size !== rows.length ||
    !Number.isInteger(line) ||
    line < 0 ||
    line > source.split('\n').length ||
    !quiz ||
    !short(quiz.question, 240) ||
    !short(quiz.explanation, 600) ||
    !Array.isArray(quiz.choices) ||
    quiz.choices.length !== 2 ||
    !quiz.choices.every((choice) => short(choice, 100)) ||
    quiz.choices[0].trim() === quiz.choices[1].trim() ||
    (quiz.correct !== 0 && quiz.correct !== 1)
  )
    throw Error('Invalid response')
  const { question, choices, correct, explanation } = quiz
  return {
    note,
    rows: rows.sort((a, b) => a - b),
    line,
    quiz: { question, choices, correct, explanation },
    code,
    ...(called && { file: called.name }),
  }
}

export async function getAdvice(
  data: Context,
  key: string,
  model: string,
  send = fetch,
  options?: GeminiOptions,
  failed?: FailedFix,
) {
  const language = data.language ?? 'python'
  const guide = data.exercise === undefined ? undefined : practiceGuide(data.exercise, language)
  const prompt = coachPrompt(language, data.report, data.context, guide, !!failed)
  const schema = schemaFor(data)
  const parts: object[] = [
    { text: JSON.stringify(coachInput(data.code, data.report, data.context, failed)) },
  ]
  if (data.image) parts.push({ inlineData: { mimeType: 'image/jpeg', data: data.image } })
  const body = {
    systemInstruction: { parts: [{ text: prompt }] },
    contents: [{ role: 'user', parts }],
    generationConfig: {
      ...thinkingSettings(model, options?.thinking),
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: schema,
        required: Object.keys(schema),
      },
    },
  }
  return generate({ key, model, body, send }, (result) => readLesson(result, data), options)
}
