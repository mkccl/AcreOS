import { money, type Farm } from '../farm.ts'
import { harvesterNames } from '../harvesters.ts'
import { machines, primaryName, tractorId } from '../machines.ts'
import { activeOffer } from '../market.ts'

export type Lesson = {
  title: string
  text: string
  // The card sits below a machine in the scene, or points at a control.
  machine?: string
  control?: 'scripts' | 'coach' | 'nextDay' | 'shop'
}

// Read the names and order from the farm, so a replay matches what the player owns now.
export function lessons(farm: Farm, fieldId: number, starterLoaded: boolean): Lesson[] {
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
      title: 'Find your scripts',
      text:
        'Pick a tractor or harvester here to write or open its scripts. ' +
        (starterLoaded
          ? 'Click the underlined ID to open the tractor’s job, then use the global tab to return. Press Run script to till every row.'
          : 'Preview shows what a script will do before you run it.'),
      control: 'scripts',
    },
    {
      title: 'Ask the coach',
      text: 'Stuck on a script? Open Gemini coach above the console. It points out the rows and the line involved and suggests a fix you can review.',
      control: 'coach',
    },
    {
      title: 'Start the next day',
      text: 'Crops grow overnight. After planting, press Next day, the sunrise button, to start a fresh shift the next morning. Wheat ripens in one night.',
      control: 'nextDay',
    },
    {
      title: 'Visit the shop',
      text: `${offer ? `Fill the ${offer.name} order to earn ${money(offer.reward)}. Spend it here` : 'Spend your earnings here'} on engine upgrades, more tractors and harvesters for other crops.`,
      control: 'shop',
    },
  ]
}
