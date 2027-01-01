import { cropInfo, crops, type Crop } from './crops.ts'

export const harvesterNames = {
  grain: 'Grain combine',
  carrot: 'Carrot top-lifter',
  corn: 'Corn combine',
  sunflower: 'Sunflower combine',
  pea: 'Pea viner',
  sieve: 'Potato and onion harvester',
  beet: 'Sugar beet harvester',
  lettuce: 'Lettuce harvester',
  tomato: 'Tomato harvester',
  cotton: 'Cotton module picker',
  cane: 'Sugarcane harvester',
  strawberry: 'Strawberry picking robot',
  grape: 'Grape straddle harvester',
  apple: 'Apple picking platform',
}
export type Harvester = keyof typeof harvesterNames

export const harvesterIds = Object.keys(harvesterNames) as Harvester[]
export function isHarvester(id: string): id is Harvester {
  return Object.hasOwn(harvesterNames, id)
}

// The grain combine comes with the A84. The carrot machine is affordable
// after the first bakery delivery, even with a full planting reserved.
export const harvesterPrices: Record<Harvester, number> = {
  grain: 0,
  carrot: 600,
  corn: 900,
  sunflower: 1400,
  pea: 1600,
  sieve: 1800,
  beet: 2400,
  lettuce: 2100,
  tomato: 2600,
  cotton: 3600,
  cane: 3800,
  strawberry: 4200,
  grape: 4800,
  apple: 5200,
}

// The machine is shared across the farm.
export const harvesterFor = {
  wheat: 'grain',
  barley: 'grain',
  oats: 'grain',
  canola: 'grain',
  soybean: 'grain',
  rice: 'grain',
  corn: 'corn',
  sunflower: 'sunflower',
  pea: 'pea',
  carrot: 'carrot',
  potato: 'sieve',
  onion: 'sieve',
  sugar_beet: 'beet',
  lettuce: 'lettuce',
  tomato: 'tomato',
  cotton: 'cotton',
  sugarcane: 'cane',
  strawberry: 'strawberry',
  grape: 'grape',
  apple: 'apple',
} as const satisfies Record<Crop, Harvester>

// Distance from the axle midpoint to the cutting line. Fruit is picked
// alongside or underneath the vehicle, leaving the plants standing.
export function intake(kind: Harvester) {
  return kind === 'apple' || kind === 'strawberry' || kind === 'grape' ? 0 : 3
}

export function harvesterCrops(kind: Harvester) {
  return crops.filter((crop) => harvesterFor[crop] === kind)
}

export function harvesterBlock(owned: readonly Harvester[], crop: Crop) {
  const kind = harvesterFor[crop]
  return owned.includes(kind)
    ? ''
    : 'Buy the ' +
        harvesterNames[kind].toLowerCase() +
        ' in Shop → Harvesters for ' +
        cropInfo[crop].name.toLowerCase() +
        '.'
}

// Full 40 m pass, litres per pass, tank capacity. Each model has one
// operating log across all fields. A new machine starts ready in its bay.
export const machineSpecs: Record<Harvester, { pass: number; fuel: number; tank: number }> = {
  grain: { pass: 5, fuel: 3, tank: 72 },
  carrot: { pass: 10, fuel: 4, tank: 64 },
  corn: { pass: 15, fuel: 4, tank: 80 },
  sunflower: { pass: 15, fuel: 3, tank: 66 },
  pea: { pass: 20, fuel: 4, tank: 72 },
  sieve: { pass: 25, fuel: 5, tank: 80 },
  beet: { pass: 25, fuel: 6, tank: 96 },
  lettuce: { pass: 20, fuel: 2, tank: 36 },
  tomato: { pass: 20, fuel: 4, tank: 64 },
  cotton: { pass: 25, fuel: 5, tank: 90 },
  cane: { pass: 30, fuel: 6, tank: 108 },
  strawberry: { pass: 35, fuel: 2, tank: 32 },
  grape: { pass: 20, fuel: 4, tank: 56 },
  apple: { pass: 30, fuel: 3, tank: 48 },
}

export type MachineLog = {
  fuel: number
  minutes: number
  metres: number
  // Running cost is settled with the rest of the farm's nightly operating expenses.
  cost: number
  morning?: number
}
export type Fleet = Partial<Record<Harvester, MachineLog>>
export const serviceInterval = 1000
export const serviceMinutes = 30
export const serviceCost = 25
export const bayTravel = 8

export function machineLog(fleet: Fleet | undefined, kind: Harvester): MachineLog {
  return fleet?.[kind] ?? { fuel: machineSpecs[kind].tank, minutes: 0, metres: 0, cost: 0 }
}

export function resetFleet(fleet: Fleet) {
  const next: Fleet = {}
  for (const kind of harvesterIds) {
    const log = fleet[kind]
    if (log) next[kind] = { ...log, minutes: 0, cost: 0, fuel: machineSpecs[kind].tank }
  }
  return next
}
