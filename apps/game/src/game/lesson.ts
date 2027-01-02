import { guidance } from './dayLesson.ts'
import type { Farm } from './farm.ts'
import type { Harvester } from './harvesters.ts'
import type { Language } from './language.ts'
import type { FleetRole } from './machineExamples.ts'
import { advise, skipsRows } from './scripts.ts'

export type Question = {
  question: string
  choices: [string, string]
  correct: 0 | 1
  explanation: string
}

export type Lesson = {
  note: string
  code: string
  // The editor and field both count from one. Zero means no source line.
  line: number
  rows: number[]
  quiz?: Question
  // The advice is to press Next day, so there is no script to review.
  nextDay?: boolean
  // The player writes this script, so the finished one is only a fallback.
  solution?: boolean
  // Advice only. No ready-made script fits this kind of file.
  noFix?: boolean
  // An exercise's own hints, gentlest first.
  hints?: string[]
  // The called file that line and code refer to. Absent for the open script.
  file?: string
}

export function localLesson(
  farm: Farm,
  fieldId: number,
  language: Language,
  code: string,
  error: string,
  teach = false,
  role?: FleetRole,
  machine?: Harvester,
): Lesson {
  const hint = advise(farm, code, error, fieldId, language, role, machine)
  const errorLine = Number(error.match(/^Line (\d+)/)?.[1]) || 0
  const line = errorLine <= code.split('\n').length ? errorLine : 0
  if (role && role !== 'global' && role !== 'tractor') return { ...hint, line }
  const goal = teach ? guidance(farm, fieldId, language) : undefined
  if (role === 'tractor' && goal?.lesson && goal.lesson !== 'nextDay') return { ...hint, line }
  if (goal?.lesson)
    return {
      note: (error ? error + ' ' : '') + goal.description,
      code: goal.code,
      line,
      rows: [],
      nextDay: goal.lesson === 'nextDay',
    }
  if (error || hint.noFix || !hint.rows.length || !skipsRows(code, language)) {
    return { ...hint, line }
  }
  const python = language === 'python'
  const lines = code.split('\n')
  const skip = python
    ? /^\s*for row in field\.rows\[::2\]:/
    : /^\s*if \(row\.index % 2 === 1\) continue;?\s*$/
  const index = lines.findIndex((text) => skip.test(text))
  if (index < 0) return { ...hint, line: 0 }
  if (python) lines[index] = lines[index].replace('[::2]', '')
  else lines.splice(index, 1)
  return {
    rows: hint.rows,
    line: index + 1,
    code: lines.join('\n'),
    note: 'Look at the spacing between the unfinished rows.',
    quiz: python
      ? {
          question: 'What does the 2 in [::2] control?',
          choices: ['The first row', 'The step between rows'],
          correct: 1,
          explanation:
            'A step of two visits every other row. Loop over field.rows directly and keep the state check so you skip finished work.',
        }
      : {
          question: 'Which indexes does this continue skip?',
          choices: ['Odd indexes', 'Even indexes'],
          correct: 0,
          explanation:
            'Indexes start at zero. Skipping odd indexes leaves rows 2, 4, 6 and so on. Remove that continue and keep the state check.',
        },
  }
}

// Show the smallest contiguous replacement, including unchanged context between
// edits. The full proposed script stays available for inspection.
export function scriptChange(source: string, proposal: string) {
  if (source === proposal) return
  const before = source.split('\n')
  const after = proposal.split('\n')
  let first = 0
  let end = before.length
  let to = after.length
  while (first < end && first < to && before[first] === after[first]) first++
  while (end > first && to > first && before[end - 1] === after[to - 1]) {
    end--
    to--
  }
  return { line: first + 1, removed: before.slice(first, end), added: after.slice(first, to) }
}
