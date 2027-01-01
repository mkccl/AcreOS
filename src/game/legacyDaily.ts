import type { Program } from './farm.ts'
import { programLanguage } from './programLibrary.ts'
import { samplesFor } from './scripts.ts'

// Verbatim Daily routine samples from c3ca8c8, before scripted movement (#16).
export const legacyDaily = {
  python: `# Save and assign this to a tractor
crop = Crop.Wheat

def tend(tool, state):
    for row in field.rows:
        if row.state != state:
            continue
        if tool == Attachment.Sprayer:
            if not row.needs_water:
                continue
        changing = tractor.tool != tool
        travel = tractor.travel_minutes if changing or tractor.in_garage else 0
        cost = travel + (tractor.change_minutes if changing else 0)
        if farm.minutes_left < cost + tractor.pass_minutes:
            return
        if changing:
            tractor.park()
            tractor.attach(tool)
        if tractor.in_garage:
            tractor.drive_to_field()
        if field.wide and tractor.can_work(
            row, crop, pair=True
        ):
            tractor.work_pair(row, crop)
        elif tractor.can_work(row, crop):
            tractor.work(row, crop)

tend(Attachment.Harvester, RowState.Ripe)
if farm.can_deliver:
    farm.deliver()
tend(Attachment.Sprayer, RowState.Growing)
tend(Attachment.Cultivator, RowState.Soil)
tend(Attachment.Seeder, RowState.Tilled)`,
  typescript: `// Save and assign this to a tractor
const crop: string = Crop.Wheat;

function tend(tool: string, state: string) {
  for (const row of field.rows) {
    if (row.state !== state) continue;
    if (tool === Attachment.Sprayer && !row.needsWater) continue;
    const changing = tractor.tool !== tool;
    const travel = changing || tractor.inGarage ? tractor.travelMinutes : 0;
    const cost = travel + (changing ? tractor.changeMinutes : 0);
    if (farm.minutesLeft < cost + tractor.passMinutes) return;
    if (changing) {
      tractor.park();
      tractor.attach(tool);
    }
    if (tractor.inGarage) tractor.driveToField();
    if (field.wide && tractor.canWork(row, crop, true)) {
      tractor.workPair(row, crop);
    } else if (tractor.canWork(row, crop)) {
      tractor.work(row, crop);
    }
  }
}

tend(Attachment.Harvester, RowState.Ripe);
if (farm.canDeliver) farm.deliver();
tend(Attachment.Sprayer, RowState.Growing);
tend(Attachment.Cultivator, RowState.Soil);
tend(Attachment.Seeder, RowState.Tilled);`,
}

export function dailyReplacement(program: Program): Program | undefined {
  const language = programLanguage(program)
  for (const crop of ['Wheat', 'Carrot', 'Corn']) {
    const choice = 'Crop.' + crop
    if (program.code === legacyDaily[language].replace('Crop.Wheat', choice)) {
      return {
        ...program,
        code: samplesFor(language)['Daily routine'].replace('Crop.Wheat', choice),
      }
    }
  }
}
