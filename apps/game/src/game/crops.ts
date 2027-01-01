import { rains, type Seed } from './seeds.ts'

export const seasons = ['spring', 'summer', 'autumn', 'winter'] as const
export type Season = (typeof seasons)[number]
export const seasonDays = 7
export const yearDays = seasonDays * seasons.length
export const soils = ['loam', 'sand', 'clay'] as const
export type Soil = (typeof soils)[number]
export type Header = 'lifter' | 'picker' | 'cutter'
export type CropProfile = {
  name: string
  seed: number
  days: number
  price: number
  unlock: number
  group:
    | 'Grains'
    | 'Roots'
    | 'Oilseeds'
    | 'Legumes'
    | 'Water crops'
    | 'Vegetables'
    | 'Industrial'
    | 'Fruit'
  seasons: readonly Season[]
  crates: number
  soil?: Soil
  header?: Header
  water?: number
  shelfLife?: number
  regrow?: number
}

const cool = ['spring', 'autumn'] as const
const warm = ['spring', 'summer'] as const
const hardy = ['autumn', 'winter'] as const

// Buyer milestones, planting windows and yields are shared by the shop, scripts and simulator.
// The first three crops remain available in every season so existing schedules keep working.
const catalogue = {
  wheat: {
    name: 'Wheat',
    seed: 25,
    days: 1,
    price: 100,
    unlock: 0,
    group: 'Grains',
    seasons,
    crates: 1,
  },
  carrot: {
    name: 'Carrots',
    seed: 40,
    days: 2,
    price: 150,
    unlock: 1,
    group: 'Roots',
    seasons,
    crates: 1,
  },
  corn: {
    name: 'Corn',
    seed: 60,
    days: 3,
    price: 195,
    unlock: 2,
    group: 'Water crops',
    seasons,
    crates: 1,
  },
  soybean: {
    name: 'Soybeans',
    seed: 65,
    days: 2,
    price: 110,
    unlock: 3,
    group: 'Legumes',
    seasons: warm,
    crates: 2,
    soil: 'loam',
  },
  potato: {
    name: 'Potatoes',
    seed: 85,
    days: 3,
    price: 125,
    unlock: 3,
    group: 'Roots',
    seasons: cool,
    crates: 3,
    soil: 'sand',
    header: 'lifter',
  },
  sunflower: {
    name: 'Sunflowers',
    seed: 70,
    days: 3,
    price: 145,
    unlock: 3,
    group: 'Oilseeds',
    seasons: warm,
    crates: 2,
    soil: 'sand',
    water: 20,
  },
  barley: {
    name: 'Barley',
    seed: 45,
    days: 2,
    price: 95,
    unlock: 3,
    group: 'Grains',
    seasons: hardy,
    crates: 2,
    soil: 'clay',
    water: 20,
  },
  oats: {
    name: 'Oats',
    seed: 50,
    days: 2,
    price: 105,
    unlock: 3,
    group: 'Grains',
    seasons: cool,
    crates: 2,
    soil: 'loam',
  },
  pea: {
    name: 'Peas',
    seed: 55,
    days: 2,
    price: 100,
    unlock: 3,
    group: 'Legumes',
    seasons: hardy,
    crates: 2,
    soil: 'clay',
  },
  canola: {
    name: 'Canola',
    seed: 75,
    days: 3,
    price: 155,
    unlock: 4,
    group: 'Oilseeds',
    seasons: hardy,
    crates: 2,
    soil: 'loam',
    water: 20,
  },
  sugar_beet: {
    name: 'Sugar beets',
    seed: 95,
    days: 4,
    price: 135,
    unlock: 4,
    group: 'Roots',
    seasons: cool,
    crates: 4,
    soil: 'clay',
    header: 'lifter',
  },
  rice: {
    name: 'Rice',
    seed: 100,
    days: 4,
    price: 160,
    unlock: 4,
    group: 'Water crops',
    seasons: ['summer'],
    crates: 4,
    soil: 'clay',
    water: 45,
  },
  tomato: {
    name: 'Tomatoes',
    seed: 75,
    days: 3,
    price: 160,
    unlock: 4,
    group: 'Vegetables',
    seasons: warm,
    crates: 3,
    soil: 'loam',
    shelfLife: 3,
    water: 30,
  },
  lettuce: {
    name: 'Lettuce',
    seed: 50,
    days: 1,
    price: 95,
    unlock: 4,
    group: 'Vegetables',
    seasons: cool,
    crates: 2,
    soil: 'loam',
    shelfLife: 2,
  },
  onion: {
    name: 'Onions',
    seed: 55,
    days: 2,
    price: 115,
    unlock: 4,
    group: 'Vegetables',
    seasons: hardy,
    crates: 2,
    soil: 'sand',
    shelfLife: 6,
  },
  cotton: {
    name: 'Cotton',
    seed: 110,
    days: 4,
    price: 205,
    unlock: 5,
    group: 'Industrial',
    seasons: warm,
    crates: 3,
    soil: 'sand',
    header: 'picker',
  },
  sugarcane: {
    name: 'Sugarcane',
    seed: 125,
    days: 5,
    price: 150,
    unlock: 5,
    group: 'Industrial',
    seasons: ['summer'],
    crates: 5,
    soil: 'clay',
    header: 'cutter',
    water: 35,
  },
  strawberry: {
    name: 'Strawberries',
    seed: 145,
    days: 3,
    price: 175,
    unlock: 5,
    group: 'Fruit',
    seasons: cool,
    crates: 2,
    soil: 'sand',
    shelfLife: 2,
    regrow: 2,
  },
  grape: {
    name: 'Grapes',
    seed: 175,
    days: 5,
    price: 205,
    unlock: 5,
    group: 'Fruit',
    seasons: warm,
    crates: 3,
    soil: 'loam',
    regrow: 3,
  },
  apple: {
    name: 'Apples',
    seed: 225,
    days: 6,
    price: 265,
    unlock: 6,
    group: 'Fruit',
    seasons: ['spring', 'autumn', 'winter'],
    crates: 4,
    soil: 'clay',
    regrow: 4,
  },
} satisfies Record<string, CropProfile>

export type Crop = keyof typeof catalogue
export const cropInfo: Record<Crop, CropProfile> = catalogue
export const crops = Object.keys(catalogue) as Crop[]
export type Stock = Record<Crop, number>
export const emptyStock = () => Object.fromEntries(crops.map((c) => [c, 0])) as Stock

export function calendar(day: number, seed: Seed) {
  const offset = (day - 1) % yearDays
  const year = Math.floor((day - 1) / yearDays) + 1
  const season = seasons[Math.floor(offset / seasonDays)]
  // The forecast for a day describes the coming night. Keep the introductory dry spell
  // predictable, then vary rainfall with the year. Reloading never rerolls the forecast.
  const rain = seed
    ? rains(seed, year, offset)
    : [5, 8, 13, 15, 17, 20, 25].includes((offset + (year - 1) * 3) % yearDays)
  return { season, year, seasonDay: (offset % seasonDays) + 1, rain }
}

export function inSeason(crop: Crop, day: number) {
  return cropInfo[crop].seasons.includes(calendar(day, undefined).season)
}

export function nextSeasonDay(crop: Crop, day: number) {
  for (let i = 0; i < seasons.length; i++) {
    if (inSeason(crop, day)) return day
    day += seasonDays - calendar(day, undefined).seasonDay + 1
  }
  throw Error('No planting window for ' + crop)
}
