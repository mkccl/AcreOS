import { tomorrow, type Farm } from './farm.ts'
import type { Language } from './language.ts'
import { mission, samplesFor, type Mission } from './scripts.ts'
import { seasonNumber } from './seasons.ts'

// Teach one night before the first delivery, then combine sleep and harvest.
export type DayLesson = 'nextDay' | 'wait'
export type Guidance = Mission & { lesson?: DayLesson }

export function dayLesson(farm: Farm): DayLesson | undefined {
  if (seasonNumber(farm) > 1) return undefined
  if (!farm.served.length) return 'nextDay'
  if (farm.served.length === 1) return 'wait'
}

const waits = (goal: Mission, language: Language) => goal.code === samplesFor(language).Grow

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
  if (!lesson) return goal
  const ahead =
    lesson === 'wait' && goal.title === 'Grow the crops' && harvestAhead(farm, fieldId, language)
  if (!ahead)
    return {
      ...goal,
      lesson,
      description: goal.description + ' Run farm.sleep() in your global script or press Next day.',
    }
  const call = ahead.nights === 1 ? 'farm.sleep()' : `farm.sleep(${ahead.nights})`
  return {
    ...goal,
    lesson,
    title: 'Sleep and harvest',
    description: `${call} skips ${ahead.nights === 1 ? 'one night' : ahead.nights + ' nights'}. The script then harvests your crops in the same run.`,
    code: call + (language === 'typescript' ? ';' : '') + '\n\n' + ahead.harvest,
  }
}
