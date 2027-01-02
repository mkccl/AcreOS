import { cashStatement } from './cashFlow.ts'
import { bareRow } from './growing.ts'
import type { FixGoal } from './fixCheck.ts'
import type { Lesson } from './lesson.ts'
import type { Language } from './language.ts'
import { initial, type Farm, type Field } from './farm.ts'
import type { Progress } from '../lib/saves.ts'

// Standalone teaching scenario: six ripe wheat rows in North Field with the
// harvester ready in the garage. Both starter scripts deliberately skip every
// other row so fixing a single line harvests the remaining rows in place.
const python = `# Harvest six rows of wheat.
tractor.drive_to_field()

for row in field.rows[::2]:
    if row.state == RowState.Ripe:
        tractor.move(row)
        for step in tractor.route:
            tractor.move(step)
            tractor.work(row)`

const typescript = `// Harvest six rows of wheat.
tractor.driveToField();

for (const row of field.rows) {
  if (row.index % 2 === 1) continue;
  if (row.state !== RowState.Ripe) continue;
  tractor.move(row);
  for (const step of tractor.route) {
    tractor.move(step);
    tractor.work(row);
  }
}`

export const starters = { python, typescript }

const sectionsStarters: Record<Language, string> = {
  python: `# Harvest six rows of wheat.
tractor.drive_to_field()

for row in field.rows:
    if row.state == RowState.Ripe:
        tractor.move(row)
        for step in tractor.route[:4]:
            tractor.move(step)
            tractor.work(row)`,
  typescript: `// Harvest six rows of wheat.
tractor.driveToField();

for (const row of field.rows) {
  if (row.state !== RowState.Ripe) continue;
  tractor.move(row);
  for (const step of tractor.route.slice(0, 4)) {
    tractor.move(step);
    tractor.work(row);
  }
}`,
}

const unmovedStarters: Record<Language, string> = {
  python: `# Harvest six rows of wheat.
tractor.drive_to_field()

for row in field.rows:
    if row.state == RowState.Ripe:
        if tractor.can_work():
            for step in tractor.route:
                tractor.move(step)
                tractor.work()`,
  typescript: `// Harvest six rows of wheat.
tractor.driveToField();

for (const row of field.rows) {
  if (row.state !== RowState.Ripe) continue;
  if (tractor.canWork()) {
    for (const step of tractor.route) {
      tractor.move(step);
      tractor.work();
    }
  }
}`,
}

export type DebugPresetId = 'skipped' | 'sections' | 'unmoved'

export type DebugPreset = {
  id: DebugPresetId
  label: string
  summary: string
  starters: Record<Language, string>
}

export const debugPresets: DebugPreset[] = [
  {
    id: 'skipped',
    label: 'Skipped rows',
    summary: 'The loop skips every other row, leaving three rows ripe.',
    starters,
  },
  {
    id: 'sections',
    label: 'Short rows',
    summary: 'Each pass stops after four steps, leaving every row partly harvested.',
    starters: sectionsStarters,
  },
  {
    id: 'unmoved',
    label: 'Stuck on row 1',
    summary: 'The loop forgets to move between rows, so only row 1 gets harvested.',
    starters: unmovedStarters,
  },
]

// Saved responses from Gemini Hydrogen for the two unmodified starters. The
// Python request also included a frame of the half-harvested field.
const examples: Record<Language, Lesson> = {
  python: {
    note: 'Rows 2, 4, and 6 are still ripe while only the odd-numbered rows were harvested.',
    rows: [2, 4, 6],
    line: 4,
    quiz: {
      question: 'Which rows does field.rows[::2] visit?',
      choices: ['Every second row (1, 3, and 5)', 'All six rows in order'],
      correct: 0,
      explanation:
        'Slicing with [::2] steps by two, so only rows 1, 3, and 5 were harvested while rows 2, 4, and 6 stayed ripe. Remove [::2] to loop over field.rows.',
    },
    code: python.replace('[::2]', ''),
  },
  typescript: {
    note: 'Only half the ripe wheat rows were harvested; rows 2, 4, and 6 are still standing.',
    rows: [2, 4, 6],
    line: 5,
    quiz: {
      question: 'Which rows does line 5 skip when `row.index % 2 === 1`?',
      choices: ['Rows 2, 4, and 6 (odd indices)', 'Rows 1, 3, and 5 (even indices)'],
      correct: 0,
      explanation:
        'Row indices start at 0, so rows 2, 4, and 6 have odd indices (1, 3, 5) and were skipped by line 5. Delete `if (row.index % 2 === 1) continue;` so every ripe row is harvested.',
    },
    code: typescript.replace('  if (row.index % 2 === 1) continue;\n', ''),
  },
}

export function harvestExample(farm: Farm, language: Language, code: string) {
  const rows = farm.fields[0].rows
  if (
    code !== starters[language] ||
    farm.day !== 2 ||
    farm.stock.wheat !== 3 ||
    rows.length !== 6 ||
    !rows.every(
      (row, i) =>
        !row.progress &&
        (i % 2 === 0 ? row.state === 'soil' : row.state === 'ripe' && row.crop === 'wheat'),
    )
  )
    return
  return examples[language]
}

// The fix continues on the same field, like the player's next run.
export const harvestGoal: FixGoal = {
  check: (farm) => ({
    done: farm.stock.wheat >= 6,
    progress: `${farm.stock.wheat} of 6 crates`,
    feedback: 'The harvest needs six crates of wheat in storage.',
  }),
}

export function coachDemoProgress(presetId: DebugPresetId = 'skipped'): Progress {
  const preset = debugPresets.find((item) => item.id === presetId) ?? debugPresets[0]
  const farm = initial()
  const north: Field = {
    ...farm.fields[0],
    tool: 'harvester',
    last: -1,
    lastPair: false,
    distance: 0,
    minutes: 0,
    stubble: [],
    rows: Array.from({ length: 6 }, (_, index) => ({
      ...bareRow(0, index),
      state: 'ripe',
      crop: 'wheat',
      readyDay: 2,
      moisture: 35,
    })),
  }
  const day = 2
  const balance = 1100
  const cashFlow = [{ day: 1, orders: 0, sales: 0, seed: 150, purchases: 0, operations: 0 }]
  return {
    farm: {
      ...farm,
      day,
      balance,
      cashFlow,
      net: cashStatement({ ...farm, day, balance, cashFlow })
        .days.slice(0, -1)
        .map((d) => d.net),
      fields: [north],
    },
    fieldId: 0,
    speed: 2,
    follow: true,
    language: 'python',
    code: preset.starters.python,
    otherDrafts: { typescript: { code: preset.starters.typescript } },
    programs: [],
  }
}
