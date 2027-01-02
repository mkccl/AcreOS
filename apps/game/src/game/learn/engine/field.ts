import { farmWith } from '../../challenges/registry.ts'
import { soils } from '../../crops.ts'
import {
  plan,
  sectionResult,
  SHIFT_MINUTES,
  tractors,
  type Farm,
  type Step,
  type Tool,
} from '../../farm.ts'
import { bareRow, rowYield, sown, type Row } from '../../growing.ts'
import type { Check, Concept, ExerciseSpec, RowFact } from '../types.ts'

const tools: Record<Concept, Tool> = {
  loops: 'cultivator',
  conditions: 'sprayer',
  counters: 'seeder',
  filters: 'seeder',
  sorting: 'harvester',
  while: 'cultivator',
}

function rowFor({ concept, layout, crop }: ExerciseSpec, index: number): Partial<Row> {
  const value = layout[index]
  const other = crop === 'wheat' ? 'corn' : 'wheat'
  switch (concept) {
    case 'loops':
      return {}
    case 'conditions':
      return {
        ...sown(bareRow(0, index), value === 2 ? other : crop, 1, false),
        moisture: value ? 10 : 60,
      }
    case 'counters':
      return value ? { state: 'tilled' } : sown(bareRow(0, index), other, 1, false)
    case 'filters': {
      const row = { ...bareRow(0, index), soil: soils[value % 3] }
      return value >= 3 ? sown(row, other, 1, false) : { ...row, state: 'tilled' }
    }
    // Potatoes yield three crates, +/- one for fertility, -1 for weeds and +1 for sand.
    case 'sorting':
      return {
        state: 'ripe',
        crop,
        readyDay: 1,
        moisture: 35,
        soil: value === 5 ? 'sand' : 'loam',
        fertility: value < 3 ? 20 : value > 3 ? 90 : 60,
        weeds: value === 1,
      }
    case 'while':
      return { state: value ? 'tilled' : 'soil' }
  }
}

export function startFarm(spec: ExerciseSpec): Farm {
  const { concept, target } = spec
  const { pass, travel } = tractors.a84
  // Across a visible/hidden set, test both boundaries. One field leaves 12 spare
  // minutes, so `>` or a small safety margin still works. Another is one minute
  // too short for an extra pass, so forgetting the trip home fails.
  const reserve = target === 2 ? travel + 12 : target === 3 ? pass + 4 : pass + travel - 1
  const remaining =
    concept === 'while'
      ? target * pass + reserve
      : concept === 'sorting'
        ? target * pass + travel
        : SHIFT_MINUTES - travel
  const farm = farmWith(
    {
      wide: false,
      tool: tools[concept],
      sensor: concept === 'conditions',
      minutes: SHIFT_MINUTES - remaining - travel,
    },
    spec.layout.length,
    (i) => rowFor(spec, i),
  )
  return plan(farm, 'drive', '', 0).state
}

export function rowFacts(
  { concept, layout, variant, target }: ExerciseSpec,
  before: Farm,
): RowFact[] {
  const field = before.fields[0]
  return field.rows.map((row, index) => {
    const value = layout[index]
    switch (concept) {
      case 'loops':
        return { index, label: 'Soil', wanted: !variant || index % 2 === 0 }
      case 'conditions':
        return {
          index,
          label: (value ? 'Dry' : 'Wet') + (variant ? ' ' + row.crop : ''),
          wanted: value === 1,
        }
      case 'counters':
        return {
          index,
          label: value ? 'Tilled' : 'Growing',
          wanted: !value
            ? false
            : variant
              ? layout.slice(index).filter(Boolean).length <= target
              : null,
        }
      case 'filters':
        return { index, label: row.soil + (row.crop ? ' · growing' : ''), wanted: value === target }
      case 'sorting': {
        const crates = rowYield(row, field)
        return {
          index,
          label: crates + (crates === 1 ? ' crate' : ' crates'),
          wanted: layout.filter((n) => (variant ? n < value : n > value)).length < target,
        }
      }
      case 'while':
        return { index, label: value ? 'Tilled' : 'Soil', wanted: value ? false : null }
    }
  })
}

const same = (a: Row, b: Row) =>
  !a.progress &&
  a.state === b.state &&
  a.crop === b.crop &&
  a.readyDay === b.readyDay &&
  a.moisture === b.moisture &&
  a.soil === b.soil &&
  a.fertility === b.fertility &&
  a.weeds === b.weeds &&
  a.previous === b.previous

export function checker(spec: ExerciseSpec, before: Farm, facts: RowFact[]) {
  const { concept, crop, variant, target } = spec
  const initial = before.fields[0]
  const expected = initial.rows.map((row) =>
    sectionResult(row, crop, before.day, false, initial.tool),
  )
  const total =
    concept === 'counters' || concept === 'while' ? target : facts.filter((f) => f.wanted).length
  const verb = {
    loops: 'cultivated',
    conditions: 'watered',
    counters: 'planted',
    filters: 'planted',
    sorting: 'harvested',
    while: 'cultivated',
  }[concept]
  return (farm: Farm, steps: readonly Step[] = []): Check => {
    const field = farm.fields[0]
    const failure = (progress: string, feedback: string) => ({ done: false, progress, feedback })
    if (farm.day !== before.day || steps.some((s) => s.kind === 'wait'))
      return failure('Day changed', 'Finish in one shift. Waiting changes the field overnight.')
    if (
      !field ||
      farm.fields.length !== 1 ||
      field.rows.length !== facts.length ||
      field.tractor !== initial.tractor ||
      field.wide ||
      field.turbo ||
      field.drill ||
      field.greenhouse ||
      field.irrigation ||
      field.sensor !== initial.sensor ||
      farm.workspace !== before.workspace ||
      farm.cashFlow?.some((d) => d.purchases) ||
      steps.some((s) => ['buy', 'buy_harvester', 'build'].includes(s.kind))
    )
      return failure(
        'Farm changed',
        'Keep the starting field and equipment. Purchases and upgrades change the task.',
      )
    if (
      Object.values(farm.sold).some(Boolean) ||
      farm.cashFlow?.some((d) => d.sales) ||
      steps.some((s) => s.kind === 'sell')
    )
      return failure('Crops sold', 'Keep all harvested crops in storage for this exercise.')
    const worked = new Set(steps.flatMap((s) => s.worked ?? []))
    let complete = 0
    let issue = ''
    for (const { index, wanted, label } of facts) {
      const row = field.rows[index]
      const name = 'Row ' + (index + 1)
      if (!row) return failure('Field changed', 'Keep all the original rows.')
      if (wanted === false) {
        if (worked.has(index) || !same(row, initial.rows[index]))
          issue ||= `${name} (${label}) was worked but should have been skipped.`
      } else if (same(row, expected[index])) complete++
      else if (row.progress)
        issue ||= `${name} is only partly ${verb}. Finish every section of a row before moving on.`
      else if (!same(row, initial.rows[index]))
        issue ||=
          initial.tool === 'seeder'
            ? `${name} needs ${crop}, but its crop or soil changed.`
            : `${name} changed in an unexpected way. Use the attached ${initial.tool}.`
    }
    const progress = `${complete}/${total} rows ${verb}`
    if (issue) return failure(progress, issue)
    if (complete > total)
      return failure(
        progress,
        concept === 'while'
          ? 'The last pass left too little time to park.'
          : 'Too many rows were planted. Count only complete rows and stop at the target.',
      )
    if (complete < total)
      return failure(
        progress,
        {
          loops: variant
            ? 'Some alternating rows are still bare. Start with row 1 and skip its neighbour.'
            : 'Some rows are still bare. Repeat the whole pass for every row.',
          conditions: variant
            ? `Some dry ${crop} still needs water. Check both the crop and the sensor.`
            : 'Some rows are still dry. Check the sensor on every row.',
          counters: variant
            ? 'Some of the last tilled rows are still open. Count from the far end of the field.'
            : 'The planting count is short. Count only tilled rows you finish planting.',
          filters: 'Some matching rows are still open. Check the soil on every tilled row.',
          sorting: `Some of the ${variant ? 'lowest' : 'highest'} yields are still in the field. Rank all rows before harvesting.`,
          while: 'Another full pass would have fit before parking. Check the time after each pass.',
        }[concept],
      )
    if (concept === 'while' && field.last !== -1)
      return failure(
        progress,
        'The tractor is still in the field. Reserve enough time to park after the last pass.',
      )
    return {
      done: true,
      progress,
      feedback:
        concept === 'while'
          ? 'You used every available pass and parked on time.'
          : 'All required rows are complete. No other rows changed.',
    }
  }
}
