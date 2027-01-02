import { conceptInfo, generateSpecs, specId } from '../templates.ts'
import type { AdaptRequest, Concept, Exercise } from '../types.ts'
import { hiddenSpecs, readSpec } from './specs.ts'

// Describe the result we observed. A hidden failure alone cannot establish
// which programming construct the learner used.
const skills: Record<Concept, string> = {
  loops: 'repeating a pass across the field',
  conditions: 'choosing dry rows',
  counters: 'counting completed plantings',
  filters: 'selecting rows by soil',
  sorting: 'ranking harvests by yield',
  while: 'reserving time to park',
}

const transfer: Record<Concept, string> = {
  loops: 'The field can change size. Let its length determine when to stop.',
  conditions: 'Dry patches can move. Check the sensor at each row.',
  counters: 'Open rows can move. Count the rows you finish planting.',
  filters: 'Soil types can move. Select rows by their properties.',
  sorting: 'Yields can change. Rank this harvest before choosing rows.',
  while: 'The shift can start later. Check how much time remains before each pass.',
}

const twist: Record<Concept, string> = {
  loops: 'Now the loop needs to distinguish neighbouring rows as it moves down the field.',
  conditions:
    'Two crops need water. You’ll need to decide which dry rows belong to the requested crop.',
  counters: 'This time, where you start counting matters as much as the total.',
  filters: 'Some of the right soil is already occupied. Your selection needs one more check.',
  sorting: 'Reversing the goal tests whether you can change the order of the harvest.',
  while: 'Some rows are already tilled. Skipping those rows leaves more time for new work.',
}

export function explain(request: AdaptRequest, exercise: Exercise) {
  const { outcome, help, attempts, runs, intent, spec } = request
  const skill = skills[spec.concept]
  const support = ['', 'a question', 'a hint', 'the full solution'][help]
  let gap: string
  if (outcome === 'shortcut') {
    gap = `Your script passed the first field but missed a hidden one when ${skill}.`
  } else if (outcome === 'skipped') {
    gap = `You moved on before finishing the task on ${skill}.`
  } else if (help) {
    const tries =
      attempts.length === 1
        ? 'one unsuccessful attempt'
        : `${attempts.length} unsuccessful attempts`
    gap = `You used ${support} for ${skill}${attempts.length ? ' after ' + tries : ''}.`
  } else {
    gap = `You passed every field without help in ${runs} ${runs === 1 ? 'run' : 'runs'} by ${skill}.`
  }
  if (intent === 'advance') {
    const reason =
      outcome === 'solved' && !help
        ? `Your script worked across layouts. Next, try ${conceptInfo[exercise.concept].name.toLowerCase()}.`
        : 'After three follow-ups, take a break and come back to this topic later.'
    return { gap, reason: reason + ' ' + exercise.goal }
  }
  const reason =
    outcome !== 'shortcut' && exercise.spec.variant === 1 && spec.variant === 0
      ? twist[spec.concept]
      : transfer[spec.concept]
  return { gap, reason: reason + ' ' + exercise.goal }
}

export function* designs(request: AdaptRequest, seed: string) {
  const { spec, allowed, intent, outcome } = request
  const preferred =
    intent === 'advance' ? 0 : outcome === 'solved' ? (spec.variant === 0 ? 1 : 0) : spec.variant
  const seen = new Set([specId(spec)])
  for (const concept of allowed) {
    for (const variant of [preferred, preferred === 0 ? 1 : 0] as const) {
      const designs = generateSpecs(concept, variant, seed, 7)
      if (concept === spec.concept) {
        // First isolate the change in layout or rule from a change of crop.
        // For a shortcut the original hidden checks also include a known miss.
        const sameCrop = { ...designs[0], crop: spec.crop }
        const sameGoal = readSpec({ ...sameCrop, target: spec.target })
        if (concept !== 'while') designs.unshift(sameGoal ?? sameCrop)
        if (variant === spec.variant) designs.push(...hiddenSpecs(spec))
      }
      for (const candidate of designs) {
        const id = specId(candidate)
        if (seen.has(id)) continue
        seen.add(id)
        yield candidate
      }
    }
  }
}
