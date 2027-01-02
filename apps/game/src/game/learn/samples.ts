import type { Language } from '../language.ts'
import { buildExercise, introSpec } from './templates.ts'
import type { ExerciseSpec, LearningRecord } from './types.ts'

export type SampleLearner = {
  id: string
  name: string
  blurb: string
  record: (language: Language) => LearningRecord
}

export const sampleSpec: ExerciseSpec = introSpec('conditions')

function sample(language: Language, shortcut: boolean): LearningRecord {
  const spec = introSpec('conditions')
  const { solution, starter } = buildExercise(spec)
  const py = language === 'python'
  const test = py ? 'row.needs_water' : 'row.needsWater'
  const condition = (check: string) => solution[language].replace(test, check)
  return {
    spec,
    language,
    outcome: shortcut ? 'shortcut' : 'solved',
    help: shortcut ? 0 : 3,
    runs: shortcut ? 1 : 3,
    code: shortcut
      ? condition(py ? 'row.index in [0, 2, 3]' : '[0, 2, 3].includes(row.index)')
      : solution[language],
    attempts: shortcut
      ? []
      : [
          { code: starter[language], summary: 'Only the first dry row got water.' },
          {
            code: condition(py ? 'not row.needs_water' : '!row.needsWater'),
            summary: 'Wet rows got water and dry rows were skipped.',
          },
        ],
    evidence: shortcut
      ? 'Rows 1, 3 and 4 were dry here. The same row numbers included wet rows on every hidden field.'
      : '',
    intent: 'start',
    source: 'builtin',
    gap: '',
    seconds: shortcut ? 48 : 136,
    at: 0,
  }
}

export const sampleLearners: readonly [SampleLearner, SampleLearner] = [
  {
    id: 'shortcut',
    name: 'Learner A',
    blurb: 'Picked the dry rows by number. The same numbers failed on every hidden field.',
    record: (language) => sample(language, true),
  },
  {
    id: 'solution',
    name: 'Learner B',
    blurb: 'Watered one row, then the wet rows. Needed the full solution to pass.',
    record: (language) => sample(language, false),
  },
]
