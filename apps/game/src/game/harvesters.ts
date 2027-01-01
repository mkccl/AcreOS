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

// The machine is shared across the farm. Specialty field upgrades are separate.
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
