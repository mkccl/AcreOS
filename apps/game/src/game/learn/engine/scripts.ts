import { soils } from '../../crops.ts'
import type { CourseCrop, Exercise, ExerciseSpec } from '../types.ts'

export const choice = (crop: CourseCrop) => 'Crop.' + crop[0].toUpperCase() + crop.slice(1)

export function pass(action: string, depth = 0) {
  function indent(code: string, size: number) {
    return code
      .split('\n')
      .map((line) => ' '.repeat(size * depth) + line)
      .join('\n')
  }
  return {
    python: indent(
      `tractor.move(row)
for direction in tractor.route:
    tractor.move(direction)
    tractor.${action}`,
      4,
    ),
    typescript: indent(
      `tractor.move(row);
for (const direction of tractor.route) {
  tractor.move(direction);
  tractor.${action};
}`,
      2,
    ),
  }
}

export function scripts(
  { concept, variant, crop, target }: ExerciseSpec,
  starter: boolean,
): Exercise['solution'] {
  const seed = choice(crop)
  const action = {
    loops: 'cultivate(row)',
    conditions: 'water(row)',
    counters: `plant(row, ${seed})`,
    filters: `plant(row, ${seed})`,
    sorting: 'harvest(row)',
    while: 'cultivate(row)',
  }[concept]
  const one = pass(action, 0)
  const loop = pass(action, 1)
  const nested = pass(action, 2)
  switch (concept) {
    case 'loops':
      if (starter)
        return {
          python: `row = field.rows[0]
${one.python}`,
          typescript: `const row = field.rows[0];
${one.typescript}`,
        }
      return {
        python: `for row in field.rows:
${variant ? '    if row.index % 2 == 0:\n' + nested.python : loop.python}`,
        typescript: `for (const row of field.rows) {
${variant ? '  if (row.index % 2 === 0) {\n' + nested.typescript + '\n  }' : loop.typescript}
}`,
      }
    case 'conditions':
      return {
        python: `for row in field.rows:
    if ${starter ? 'row.index == 0' : 'row.needs_water' + (variant ? ' and row.crop == ' + seed : '')}:
${nested.python}`,
        typescript: `for (const row of field.rows) {
  if (${starter ? 'row.index === 0' : 'row.needsWater' + (variant ? ' && row.crop === ' + seed : '')}) {
${nested.typescript}
  }
}`,
      }
    case 'counters':
      return {
        python: `target = ${target}
planted = 0

for row in ${variant ? 'reversed(field.rows)' : 'field.rows'}:
    if row.state == RowState.Tilled and planted < target:
${nested.python}${starter ? '' : '\n        planted += 1'}`,
        typescript: `const target = ${target};
let planted = 0;

for (const row of ${variant ? '[...field.rows].reverse()' : 'field.rows'}) {
  if (row.state === RowState.Tilled && planted < target) {
${nested.typescript}${starter ? '' : '\n    planted++;'}
  }
}`,
      }
    case 'filters': {
      const soil = '"' + soils[target] + '"'
      return {
        python: `rows = [row for row in field.rows if ${starter ? 'row.state == RowState.Tilled' : 'row.soil == ' + soil + (variant ? ' and row.state == RowState.Tilled' : '')}]

for row in rows:
${loop.python}`,
        typescript: `const rows = field.rows.filter(row => ${starter ? 'row.state === RowState.Tilled' : 'row.soil === ' + soil + (variant ? ' && row.state === RowState.Tilled' : '')});

for (const row of rows) {
${loop.typescript}
}`,
      }
    }
    case 'sorting':
      return {
        python: `rows = list(field.rows)
${starter ? '' : 'rows.sort(key=lambda row: row.crates' + (variant ? '' : ', reverse=True') + ')\n'}
for row in rows[:${starter ? 1 : target}]:
${loop.python}`,
        typescript: `const rows = [...field.rows];
${starter ? '' : 'rows.sort((a, b) => ' + (variant ? 'a.crates - b.crates' : 'b.crates - a.crates') + ');\n'}
for (const row of rows.slice(0, ${starter ? 1 : target})) {
${loop.typescript}
}`,
      }
    case 'while':
      return {
        python: `index = 0
while index < ${starter ? '1' : 'len(field.rows) and farm.minutes_left >= tractor.pass_minutes + tractor.travel_minutes'}:
    row = field.rows[index]
${variant && !starter ? '    if row.state == RowState.Soil:\n' + nested.python : loop.python}
    index += 1

tractor.park()`,
        typescript: `let index = 0;
while (index < ${starter ? '1' : 'field.rows.length && farm.minutesLeft >= tractor.passMinutes + tractor.travelMinutes'}) {
  const row = field.rows[index];
${variant && !starter ? '  if (row.state === RowState.Soil) {\n' + nested.typescript + '\n  }' : loop.typescript}
  index++;
}

tractor.park();`,
      }
  }
}
