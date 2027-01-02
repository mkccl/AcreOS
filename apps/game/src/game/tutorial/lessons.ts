import { money, type Farm, type Program } from '../farm.ts'
import { harvesterNames } from '../harvesters.ts'
import { machines, primaryName, tractorId, type Machine } from '../machines.ts'
import { activeOffer } from '../market.ts'
import { machineCall } from '../scriptReferences.ts'

export type Lesson = {
  title: string
  // Backticks mark the job ID.
  text: string
  // A line of code shown below the text.
  example?: string
  // The card sits below a machine in the scene, or points at a control.
  machine?: string
  control?: 'run' | 'scripts' | 'scriptId' | 'coach' | 'nextDay' | 'shop'
}

export type TutorialJob = { name: string; scriptId: string; unit: Machine }

// A job whose ID the tutorial can show without leaving this field. Prefer one the open code calls.
export function tutorialJob(
  farm: Farm,
  fieldId: number,
  programs: Program[],
  code: string,
): TutorialJob | undefined {
  const here = machines(farm).filter((m) => m.kind === 'harvester' || m.fieldId === fieldId)
  const primary = tractorId(farm.fields[fieldId])
  const jobs = [
    ...here.filter((m) => m.id === primary),
    ...here.filter((m) => m.id !== primary),
  ].flatMap((unit) =>
    programs.flatMap(({ name, role, scriptId, machines }) =>
      role === 'machine' && scriptId && machines?.includes(unit.id)
        ? [{ name, scriptId, unit }]
        : [],
    ),
  )
  return jobs.find((job) => code.includes(job.scriptId)) ?? jobs[0]
}

// Read the names and order from the farm, so a replay matches what the player owns now.
// `job` is the machine job open in the editor.
export function lessons(
  farm: Farm,
  fieldId: number,
  starterLoaded: boolean,
  job?: TutorialJob,
): Lesson[] {
  const field = farm.fields[fieldId]
  const harvester = machines(farm).find((m) => m.kind === 'harvester')!
  const named = harvester.name !== harvesterNames[harvester.model]
  const offer = activeOffer(farm)
  return [
    {
      title: 'Meet your tractor',
      text: `${primaryName(farm, field)} ${farm.parking ? `starts without a tool. Its cultivator, seeder and sprayer wait in the parking yard. A script tells it which tool to pick up for ${field.name}. Click any machine or tool to see what it is.` : `tills, plants and waters ${field.name}. It only moves when a script tells it to, and parks to change tools.`}`,
      machine: tractorId(field),
    },
    {
      title: 'Meet your harvester',
      text: `${named ? harvester.name : 'Your ' + harvester.name.toLowerCase()} harvests wheat and other grain. It has its own scripts, fuel and shift, so it can work at the same time as the tractor.`,
      machine: harvester.id,
    },
    {
      title: 'How scripts work',
      text:
        'A script is a list of commands that runs from top to bottom. ' +
        (starterLoaded ? 'Press Run script to till every row. ' : 'Run plays the open script. ') +
        'Preview shows what will happen without changing the farm. The API tab above the code lists every command.',
      control: 'run',
    },
    {
      title: 'Global scripts',
      text:
        'Your global script runs the farm. It calls jobs, and each job drives one machine. ' +
        'Pick a tractor or harvester here to open or add its jobs. ' +
        (starterLoaded
          ? 'Click the underlined ID in the code to open the tractor’s job. Edits save automatically for the next run.'
          : 'Edits to a job save automatically, and the global script uses them on its next run.'),
      control: 'scripts',
    },
    {
      title: 'Copy a job ID',
      text:
        (job
          ? `Every job has an ID. Click \`${job.scriptId}\` at the top of the editor`
          : 'Every job has an ID. Open a job on a tractor or harvester, click its ID at the top of the editor') +
        ' and choose Copy run call. Paste the call into your global script to run the job from there. Copy script ID copies only the ID, which stays the same if you rename the job.',
      example: job && machineCall(job.unit, job.scriptId),
      control: 'scriptId',
    },
    {
      title: 'Ask the coach',
      text: 'Stuck on a script? Open Gemini coach above the console. It points out the rows and the line involved and suggests a fix you can review.',
      control: 'coach',
    },
    {
      title: 'Start the next day',
      text: 'After planting, run farm.sleep() in your global script. Wheat ripens in one night. You can also press Next day, the sunrise button.',
      control: 'nextDay',
    },
    {
      title: 'Visit the shop',
      text: `${offer ? `Fill the ${offer.name} order to earn ${money(offer.reward)}. Spend it here` : 'Spend your earnings here'} on engine upgrades, more tractors and harvesters for other crops.`,
      control: 'shop',
    },
  ]
}
