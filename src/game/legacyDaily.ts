import type { Program } from './farm.ts'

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

// Rebuild the other released examples from fixed snippets, never from a
// player's source. The earlier ones predate garage trips (#12) or enums (#9).
const beforeGarage = {
  python: legacyDaily.python.replace(
    /        changing = [\s\S]*?(?=        if field\.wide)/,
    `        if tractor.tool != tool:
            if farm.minutes_left < tractor.attach_minutes:
                return
            tractor.attach(tool)
`,
  ),
  typescript: legacyDaily.typescript.replace(
    /    const changing = [\s\S]*?(?=    if \(field\.wide)/,
    `    if (tractor.tool !== tool) {
      if (farm.minutesLeft < tractor.attachMinutes) return;
      tractor.attach(tool);
    }
`,
  ),
}
const beforeEnums = beforeGarage.python.replace(
  /(?:Crop|RowState|Attachment)\.(\w+)/g,
  (_, id: string) => JSON.stringify(id.toLowerCase()),
)

export const previousDaily = {
  python: [
    legacyDaily.python,
    beforeGarage.python,
    beforeEnums,
    beforeEnums.replace('tractor.attach_minutes', '12'),
  ],
  typescript: [legacyDaily.typescript, beforeGarage.typescript],
}

function choices(templates: string[]) {
  const versions = new Map<string, string>()
  for (const template of templates) {
    for (const crop of ['Wheat', 'Carrot', 'Corn']) {
      const choice = 'Crop.' + crop
      const code = template.includes('Crop.Wheat')
        ? template.replace('Crop.Wheat', choice)
        : template.replace('"wheat"', JSON.stringify(crop.toLowerCase()))
      versions.set(code, choice)
    }
  }
  return versions
}
const released = {
  python: choices(previousDaily.python),
  typescript: choices(previousDaily.typescript),
}

export function legacySeed(program: Program) {
  return released[program.language ?? 'python'].get(program.code)
}
