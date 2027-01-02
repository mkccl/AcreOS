import { tomorrow, type Farm } from './farm.ts'
import type { Language } from './language.ts'
import { farmSamples, mission, samplesFor, type Mission } from './scripts.ts'
import { seasonNumber } from './seasons.ts'

/**
 * Players advance the day with the Next day button until their first delivery.
 * During the following order, the suggestions teach farm.wait(). The command
 * itself works from day one.
 */
export type DayLesson = 'nextDay' | 'wait'
export type Guidance = Mission & { lesson?: DayLesson }

export function dayLesson(farm: Farm): DayLesson | undefined {
  if (seasonNumber(farm) > 1) return undefined
  if (!farm.served.length) return 'nextDay'
  if (farm.served.length === 1) return 'wait'
}

const waits = (goal: Mission, language: Language) => goal.code === samplesFor(language).Grow

function nextDayReason(goal: Mission) {
  if (goal.title === 'Grow the crops' && goal.description.startsWith('Advance'))
    return 'Crops grow overnight. Choose Next day (the sunrise button) to let them grow.'
  return goal.description + ' Choose Next day to continue.'
}

// A draft for a language opened for the first time while the crops grow.
function morningDraft(farm: Farm, fieldId: number, language: Language) {
  let ahead = farm
  for (let night = 0; night < 3; night++) {
    ahead = tomorrow(ahead)
    const goal = mission(ahead, fieldId, language)
    if (!waits(goal, language)) return goal.code
  }
  return farmSamples(farm, language, fieldId)['Whole field']
}

// Follow the usual suggestions ahead until the first crops can be harvested.
function harvestAhead(farm: Farm, fieldId: number, language: Language) {
  let ahead = farm
  for (let nights = 1; nights <= 3; nights++) {
    if (ahead.contract && ahead.contract.due <= ahead.day) return
    ahead = tomorrow(ahead)
    const goal = mission(ahead, fieldId, language)
    if (goal.code.startsWith('farm.harvest(')) return { nights, harvest: goal.code }
    if (!waits(goal, language)) return
  }
}

function waitScript(nights: number, language: Language, harvest?: string) {
  const ts = language === 'typescript'
  const note = ts ? '// ' : '# '
  const lines = [
    note + 'Same as the Next day button',
    note + `Skip ${nights} ${nights === 1 ? 'day' : 'days'}`,
    `farm.wait(${nights})` + (ts ? ';' : ''),
  ]
  if (harvest) lines.push('', note + 'Then harvest in the same run', harvest)
  return lines.join('\n')
}

/**
 * The suggestion shown to the player. `teach` is false in the demo and when
 * scheduled work could change the field during a combined wait and harvest.
 */
export function guidance(
  farm: Farm,
  fieldId = 0,
  language: Language = 'python',
  teach = true,
): Guidance {
  const goal = mission(farm, fieldId, language)
  const lesson = teach && waits(goal, language) ? dayLesson(farm) : undefined
  if (lesson === 'nextDay')
    return {
      ...goal,
      lesson,
      description: nextDayReason(goal),
      code: morningDraft(farm, fieldId, language),
    }
  if (lesson !== 'wait') return goal
  const ahead = goal.title === 'Grow the crops' && harvestAhead(farm, fieldId, language)
  if (ahead)
    return {
      ...goal,
      lesson,
      title: 'Wait and harvest',
      description: `New: farm.wait(${ahead.nights}) skips ${ahead.nights === 1 ? 'a day' : ahead.nights + ' days'} from code, just like Next day. This script waits for your crops and then harvests them in one run.`,
      code: waitScript(ahead.nights, language, ahead.harvest),
    }
  return {
    ...goal,
    lesson,
    description:
      goal.description + ' farm.wait(1) starts the next day from code, just like Next day.',
    code: waitScript(1, language),
  }
}
