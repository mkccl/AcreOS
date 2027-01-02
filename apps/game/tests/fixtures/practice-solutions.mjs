// The smallest edit that solves each exercise, taken from the practice tests.
const both = (edit) => ({ python: edit, typescript: edit })

export const practiceSolutions = {
  sections: {
    python: (code) => code.replace('range(1)', 'range(field.sections)'),
    typescript: (code) => code.replace('i < 1', 'i < field.sections'),
  },
  water: both((code) => code.replace(/ and row.index == 0| && row.index === 0/, '')),
  quota: {
    python: (code) => code + '\n        planted += 1',
    typescript: (code) =>
      code.replace(
        'tractor.plant(row, Crop.Carrot);\n    }',
        'tractor.plant(row, Crop.Carrot);\n    }\n    planted++;',
      ),
  },
  helper: {
    python: (code) =>
      code
        .replace('def work_row(row):', 'def work_row(row, crop=Crop.Wheat):')
        .replace('tractor.work(row)', 'tractor.work(row, crop)') +
      '\nfor row in field.rows:\n    if row.state == RowState.Tilled:\n        work_row(row, Crop.Carrot)',
    typescript: (code) =>
      code
        .replace('function workRow(row)', 'function workRow(row, crop = Crop.Wheat)')
        .replace('tractor.work(row)', 'tractor.work(row, crop)') +
      '\nfor (const row of field.rows) {\n  if (row.state === RowState.Tilled) {\n    workRow(row, Crop.Carrot);\n  }\n}',
  },
  filter: {
    python: (code) =>
      code.replace(
        'row.state == RowState.Tilled',
        'row.state == RowState.Tilled and row.soil == "loam"',
      ),
    typescript: (code) =>
      code.replace(
        'row.state === RowState.Tilled',
        'row.state === RowState.Tilled && row.soil === "loam"',
      ),
  },
  priority: {
    python: (code) =>
      code.replace(
        'for row in ripe:',
        'ripe.sort(key=lambda row: row.crates, reverse=True)\nfor row in ripe:',
      ),
    typescript: (code) =>
      code.replace(
        'for (const row of ripe)',
        'ripe.sort((a, b) => b.crates - a.crates);\nfor (const row of ripe)',
      ),
  },
  limits: {
    python: (code) => code.replace('120', 'tractor.pass_minutes + tractor.travel_minutes'),
    typescript: (code) => code.replace('120', 'tractor.passMinutes + tractor.travelMinutes'),
  },
  harvest: {
    python: (code) =>
      code
        .replace('can_work(row)', 'can_work(row, pair=True)')
        .replace('tractor.work(row)', 'tractor.work_pair(row)'),
    typescript: (code) =>
      code
        .replace('canWork(row)', 'canWork(row, Crop.Wheat, true)')
        .replace('tractor.work(row)', 'tractor.workPair(row)'),
  },
  perishables: {
    python: (code) =>
      code.replace(
        'for row in field.rows:',
        'for row in sorted(field.rows, key=lambda r: r.pick_by or 99):',
      ),
    typescript: (code) =>
      code.replace(
        'of field.rows)',
        'of [...field.rows].sort((a, b) => (a.pickBy ?? 99) - (b.pickBy ?? 99)))',
      ),
  },
  deadline: {
    python: (code) =>
      code +
      `
switch_tool(Attachment.Cultivator)
work_all(RowState.Soil)
switch_tool(Attachment.Seeder)
work_all(RowState.Tilled, Crop.Carrot)
farm.wait(2)
switch_tool(Attachment.Harvester)
work_all(RowState.Ripe)
farm.deliver()`,
    typescript: (code) =>
      code +
      `
switchTool(Attachment.Cultivator);
workAll(RowState.Soil);
switchTool(Attachment.Seeder);
workAll(RowState.Tilled, Crop.Carrot);
farm.wait(2);
switchTool(Attachment.Harvester);
workAll(RowState.Ripe);
farm.deliver();`,
  },
  care: {
    python: (code) =>
      code.replace('if row.needs_water:', 'if row.needs_water and not weather.rain_expected:'),
    typescript: (code) =>
      code.replace('if (row.needsWater)', 'if (row.needsWater && !weather.rainExpected)'),
  },
  fleet: both((code) => code.replace('farm.need(crop)', 'farm.shortage(crop)')),
}
