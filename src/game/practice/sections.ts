import { initial, plan, SECTIONS, type Farm, type Row } from '../farm.ts'
import { stored } from '../market.ts'

const INITIAL_ROWS = 6

const starter = {
  python: `# Move 8 m and cultivate one section at a time.
for step in range(1):
    tractor.move(Direction.Right)
    tractor.work()`,
  typescript: `// Move 8 m and cultivate one section at a time.
for (let i = 0; i < 1; i++) {
  tractor.move(Direction.Right);
  tractor.work();
}`,
}

const hints: { python: [string, string]; typescript: [string, string] } = {
  python: [
    'The loop only runs once, so only the first 8 m section gets cultivated. Change the number in range(...) to cover the whole row.',
    'Replace range(1) with range(field.sections) (or range(5)) so move(Direction.Right) and work() run for all five sections.',
  ],
  typescript: [
    'The loop only runs once, so only the first 8 m section gets cultivated. Raise the stop limit in the for header to cover the whole row.',
    'Replace i < 1 with i < field.sections (or i < 5) so move(Direction.Right) and work() run for all five sections.',
  ],
}

function isUntouchedSoil(row: Row, index: number, stubble: number[]) {
  return (
    row.state === 'soil' &&
    row.crop === null &&
    row.readyDay === 0 &&
    row.moisture === 0 &&
    !row.progress &&
    !stubble.includes(index)
  )
}

function isCleanTilled(row: Row, stubble: number[]) {
  return (
    row.state === 'tilled' &&
    row.crop === null &&
    row.readyDay === 0 &&
    row.moisture === 0 &&
    !row.progress &&
    !stubble.includes(0)
  )
}

function cultivatedCount(row: Row, stubble: number[]) {
  if (isCleanTilled(row, stubble)) return SECTIONS
  if (
    row.state === 'soil' &&
    row.crop === null &&
    row.readyDay === 0 &&
    row.moisture === 0 &&
    !row.progress?.seed &&
    !stubble.includes(0)
  ) {
    const sections = new Set(
      (row.progress?.sections ?? []).filter((n) => Number.isInteger(n) && n >= 0 && n < SECTIONS),
    )
    return Math.min(SECTIONS - 1, sections.size)
  }
  return 0
}

function check(farm: Farm) {
  const field = farm.fields[0]
  if (!field || farm.fields.length !== 1 || field.rows.length !== INITIAL_ROWS) {
    return {
      done: false,
      progress: 'Field layout changed',
      feedback: 'Keep the starter 6-row field and only cultivate all 5 sections of row 1.',
    }
  }
  if (farm.day !== 1) {
    return {
      done: false,
      progress: 'Wrong day · stay on day 1',
      feedback: 'Complete row 1 in a single run on day 1 without calling farm.wait().',
    }
  }
  const row1 = field.rows[0]
  const row1Tilled = isCleanTilled(row1, field.stubble)
  const cultivated = cultivatedCount(row1, field.stubble)
  const disturbed = field.rows
    .slice(1)
    .reduce<number[]>(
      (list, row, i) => (isUntouchedSoil(row, i + 1, field.stubble) ? list : [...list, i + 2]),
      [],
    )
  if (disturbed.length > 0) {
    const label = (disturbed.length === 1 ? 'row ' : 'rows ') + disturbed.join(', ')
    const verb = disturbed.length === 1 ? 'was' : 'were'
    return {
      done: false,
      progress: row1Tilled
        ? 'Other rows disturbed'
        : `Row 1: ${cultivated}/${SECTIONS} · extra rows`,
      feedback: row1Tilled
        ? `Row 1 is tilled, but ${label} ${verb} disturbed. Leave rows 2–6 untouched.`
        : 'Leave rows 2–6 untouched and cultivate all 5 sections of row 1.',
    }
  }
  const cropAction =
    row1.state === 'growing' ||
    row1.state === 'ripe' ||
    row1.crop !== null ||
    Boolean(row1.progress?.seed) ||
    field.stubble.includes(0) ||
    farm.harvests > 0 ||
    farm.deliveries > 0 ||
    stored(farm) > 0
  if (cropAction) {
    return {
      done: false,
      progress: row1.progress?.seed ? 'Row 1 has seed planted' : 'Unrelated crop action',
      feedback: 'Only cultivate row 1. Leave it tilled without planting or harvesting.',
    }
  }
  if (row1Tilled) {
    return {
      done: true,
      progress: `${SECTIONS}/${SECTIONS} sections cultivated`,
      feedback: 'Row 1 is fully cultivated and rows 2–6 are untouched.',
    }
  }
  return {
    done: false,
    progress: `${cultivated}/${SECTIONS} sections cultivated`,
    feedback:
      cultivated === 0
        ? 'No sections of row 1 are cultivated yet. Move right and call work() 5 times in a loop.'
        : cultivated === 1
          ? '1 of 5 sections cultivated on row 1. Raise the loop count to cover all 5 sections.'
          : `${cultivated} of ${SECTIONS} sections cultivated on row 1. Keep going until all ${SECTIONS} sections are tilled.`,
  }
}

export const sections = {
  id: 'sections' as const,
  title: 'Complete row 1',
  goal: 'Cultivate all five 8 m sections of row 1 in one run without disturbing the other rows.',
  start: (): Farm => plan(initial(), 'drive', '', 0).state,
  starter,
  hints,
  check,
}
