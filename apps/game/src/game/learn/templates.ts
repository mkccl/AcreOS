import { cropInfo, soils } from '../crops.ts'
import type { Language } from '../language.ts'
import {
  courseCrops,
  type Concept,
  type CourseCrop,
  type Exercise,
  type ExerciseSpec,
} from './types.ts'
import { checker, rowFacts, startFarm } from './engine/field.ts'
import { choice, pass, scripts } from './engine/scripts.ts'
import { generateSpecs, hiddenSpecs, specId } from './engine/specs.ts'
export { generateSpecs, introSpec, readSpec, specId } from './engine/specs.ts'

export type ConceptInfo = { id: Concept; name: string; summary: string }
export const conceptInfo: Record<Concept, ConceptInfo> = {
  loops: { id: 'loops', name: 'Loops', summary: 'Repeat a job for each row in a field.' },
  conditions: { id: 'conditions', name: 'Conditions', summary: 'Decide which rows need water.' },
  counters: { id: 'counters', name: 'Counters', summary: 'Track how many rows you have planted.' },
  filters: { id: 'filters', name: 'Filters', summary: 'Select rows that match a set of rules.' },
  sorting: { id: 'sorting', name: 'Sorting', summary: 'Rank rows by the size of their harvest.' },
  while: {
    id: 'while',
    name: 'While loops',
    summary: 'Repeat a job while there is time to finish.',
  },
}

function lesson({ concept, variant, crop, target }: ExerciseSpec, language: Language) {
  const py = language === 'python'
  const name = cropInfo[crop].name.toLowerCase()
  const soil = soils[target]
  switch (concept) {
    case 'loops':
      return {
        title: variant ? 'Alternate rows' : 'Cover the field',
        goal: variant
          ? 'Cultivate every other row, starting with row 1. Leave the rows between them untouched.'
          : 'Cultivate every row in the field today.',
        note: 'The cultivator is attached. Row 1 has index 0. The inner loop works one row, section by section.',
        idea: py
          ? 'A `for` loop runs its indented lines once for each item in a list.'
          : 'A `for...of` loop runs the code between its braces once for each item in a list.',
        question: variant
          ? 'What do the indexes of rows 1, 3 and 5 have in common?'
          : 'Which lines need to run again when the tractor moves to a new row?',
        hint:
          'Loop over the rows with ' +
          (py ? '`for row in field.rows:`' : '`for (const row of field.rows)`') +
          (variant
            ? ' and work only rows where `row.index % 2` is zero.'
            : ' and put the move and the whole route loop inside it.'),
      }
    case 'conditions':
      return {
        title: variant ? 'Check crop and moisture' : 'Water dry rows',
        goal: variant
          ? `Water only dry ${crop} rows. Leave wet rows and other crops alone.`
          : 'Water every dry row. Leave wet rows untouched.',
        note: 'The sprayer is attached. The sensor reports whether each row needs water.',
        idea:
          'An `if` statement runs a block only when its test is true. Read ' +
          (py ? '`row.needs_water`' : '`row.needsWater`') +
          ' to check moisture.',
        question: variant
          ? 'Can a dry row still be one you should skip?'
          : 'When dry patches move, what stays reliable about a row that needs water?',
        hint:
          'Replace the index test with `' +
          (py ? 'row.needs_water' : 'row.needsWater') +
          (variant ? (py ? ' and row.crop == ' : ' && row.crop === ') + choice(crop) : '') +
          '`.',
      }
    case 'counters':
      return {
        title: variant ? 'Count from the end' : 'Meet a planting quota',
        goal: `Plant ${name} on ${variant ? 'the last' : 'exactly'} ${target} tilled rows. Leave all other rows untouched.`,
        note: 'The seeder is attached. A row is complete after the whole route loop finishes.',
        idea: 'A counter stores a running total. Increase it each time a whole job finishes.',
        question: 'When should the count change, once per section or once per completed row?',
        hint:
          'Add ' +
          (py ? '`planted += 1`' : '`planted++`') +
          ' after the route loop, still inside the condition.' +
          (variant ? ' Count from the last row back.' : ''),
      }
    case 'filters':
      return {
        title: variant ? 'Find open ground' : 'Match the soil',
        goal: `Plant ${name} on every ${variant ? 'tilled ' : ''}${soil} row. Leave all other rows untouched.`,
        note: 'The seeder is attached. Each row has a soil type and a growing state.',
        idea: py
          ? 'A list comprehension keeps only items that pass its `if` test.'
          : 'The `filter` method makes a new array from the items that pass its test.',
        question: variant
          ? 'What distinguishes an open row from an occupied one on the same soil?'
          : 'Which property tells you whether a row has the right soil?',
        hint:
          'Check `row.soil` against `"' +
          soil +
          '"` inside the filter.' +
          (variant ? ' Keep the `RowState.Tilled` check too.' : ''),
      }
    case 'sorting':
      return {
        title: variant ? 'Pick the smallest yields' : 'Pick the largest yields',
        goal: `Harvest the ${target} rows with the ${variant ? 'fewest' : 'most'} crates each. Keep the harvest in storage.`,
        note: `The harvester is attached. Only ${target} passes fit before 18:00.`,
        idea: py
          ? 'Sort a list by a key, then take the first few items with a slice.'
          : 'Sort a copy with a comparison function, then take the first few items with slice.',
        question: 'How can you decide which rows to visit before spending time on the first pass?',
        hint:
          'Sort by `row.crates` ' +
          `from ${variant ? 'low to high' : 'high to low'} using ${py ? 'a key function' : 'a numeric comparator'}. Take the first ${target} rows.`,
      }
    case 'while':
      return {
        title: variant ? 'Skip finished rows' : 'Park before dark',
        goal:
          'Cultivate as many rows as time allows and park by 18:00.' +
          (variant ? ' Skip rows that are already tilled.' : ''),
        note: 'The cultivator is attached. A full pass takes 36 minutes and parking takes 8.',
        idea:
          'A `while` loop checks its condition before each repeat. Read ' +
          (py ? '`farm.minutes_left`' : '`farm.minutesLeft`') +
          ' to see how much time remains.',
        question: 'How much time must be left when you start the last pass?',
        hint:
          'Check for another row and enough time for a pass plus the trip home.' +
          (variant ? ' Increase the index even when you skip a tilled row.' : ''),
      }
  }
}

export function buildExercise(spec: ExerciseSpec): Exercise {
  const { concept } = spec
  const py = lesson(spec, 'python')
  const ts = lesson(spec, 'typescript')
  const start = () => startFarm(spec)
  const before = start()
  const facts = rowFacts(spec, before)
  return {
    spec,
    concept,
    id: specId(spec),
    title: py.title,
    goal: py.goal,
    note: py.note,
    idea: { python: py.idea, typescript: ts.idea },
    facts,
    start,
    check: checker(spec, before, facts),
    starter: scripts(spec, true),
    solution: scripts(spec, false),
    hints: { python: [py.question, py.hint], typescript: [ts.question, ts.hint] },
    hidden: hiddenSpecs(spec),
  }
}

export function templateGuide(concept: Concept, language: Language): string {
  const crops = 'crop is one of ' + courseCrops.join(', ') + '.'
  const guide = {
    loops:
      'Cultivate every row (0) or alternate rows from index 0 (1). All layout values 0. target 0, crop wheat.',
    conditions:
      'Water dry rows (0) or only dry rows of crop (1). target 0. 0 wet, 1 dry. Include at least one 0 and two 1s. Only variant 1 also uses and requires 2 (another dry crop). ' +
      crops,
    counters:
      'Plant any target tilled rows (0) or the last target tilled rows (1). target 2..4. Use only 0 (occupied) and 1 (tilled). At least one 0 and strictly more 1s than target. ' +
      crops,
    filters:
      'Plant matching soil (0) or matching tilled soil (1). target = soil code 0 loam, 1 sand, 2 clay. Layout uses those codes for tilled rows. At least two target rows and one other tilled soil. Only variant 1 also allows occupied codes 3..5 (soil + 3) and requires at least one target + 3. ' +
      crops,
    sorting:
      'Harvest the highest (0) or lowest (1) yields. crop potato, target 2 or 3. Layout of 4 or 5 distinct crate counts in 1..5.',
    while:
      'Cultivate as many rows as fit then park. crop wheat. target 2..4 sets passes available, varies on hidden fields. Require strictly more 0s (soil) than target. Variant 0 all zeros. Variant 1 uses only 0 and 1 (tilled), with at least one 1 among the first target entries.',
  }[concept]
  return [
    `${concept} (${language}): use exactly these five fields. variant 0 or 1. target and layout entries are integers. 4..10 rows unless narrowed below. ${guide}`,
    ...([0, 1] as const).map((v) => JSON.stringify(generateSpecs(concept, v, 'guide', 1)[0])),
  ].join('\n')
}

export function describeExercise(spec: ExerciseSpec, language: Language): object {
  const { title, goal, note, facts, starter, solution } = buildExercise(spec)
  return {
    spec,
    title,
    goal,
    note,
    rows: facts,
    starter: starter[language],
    solution: solution[language],
  }
}

export function courseApi(language: Language, crops: readonly CourseCrop[] = courseCrops): string {
  const py = language === 'python'
  return [
    py ? 'MicroPython, no imports.' : 'TypeScript in QuickJS, no imports.',
    'Single shift. Tractor already at field with correct tool. No purchases, upgrades, selling, advancing the day with farm.sleep, changing tools or driving out. Leave other rows untouched. Hidden fields change layout and length. Use field.rows, never hard-code indexes.',
    'row.index starts at 0. row.state is RowState.Soil, RowState.Tilled, RowState.Growing or RowState.Ripe. row.soil is "loam", "sand" or "clay". row.crates is yield. Compare row.crop with ' +
      crops.map(choice).join(', ') +
      '.',
    py
      ? 'row.needs_water, farm.minutes_left, tractor.pass_minutes, tractor.travel_minutes'
      : 'row.needsWater, farm.minutesLeft, tractor.passMinutes, tractor.travelMinutes',
    'tractor.park() returns home. Work a whole row like this, substituting tractor.water(row), tractor.plant(row, Crop.Wheat) with the requested crop, or tractor.harvest(row) for other tools:',
    pass('cultivate(row)')[language],
  ].join('\n')
}
