import type { Program } from './farm.ts'

export const stressRoutine = [
  'if not tractor.in_garage:',
  '    tractor.park()',
  'tractor.attach(Attachment.Harvester)',
  'tractor.drive_to_field()',
  'for row in field.rows:',
  '    if row.state == RowState.Ripe and farm.local_left >= row.crates:',
  '        tractor.move(row)',
  '        for direction in tractor.route:',
  '            tractor.move(direction)',
  '            tractor.work(row)',
].join('\n')

// Tractors on a farm with parking yards cannot harvest, so they drive the rows.
export const yardStressRoutine = [
  'farm.harvest(Crop.Wheat)',
  'tractor.drive_to_field()',
  'for row in field.rows:',
  '    tractor.move(row)',
  '    for direction in tractor.route:',
  '        tractor.move(direction)',
  'tractor.park()',
].join('\n')

export function findStressRoutine(programs: Program[]) {
  return programs.find(
    (p) =>
      !p.role &&
      (p.code === stressRoutine || p.code === yardStressRoutine) &&
      p.language === 'python' &&
      !p.helper,
  )
}
