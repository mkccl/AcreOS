import { cropInfo, crops, type Crop } from './crops.ts'

type Recipe = {
  name: string
  plant: string
  crops: readonly Crop[]
  unlock: number
  build: number
  fee: number
  days: number
  price: number
}

const recipes = {
  flour: {
    name: 'Flour',
    plant: 'Flour mill',
    crops: ['wheat'],
    unlock: 3,
    build: 1800,
    fee: 30,
    days: 1,
    price: 325,
  },
  oil: {
    name: 'Cooking oil',
    plant: 'Oil press',
    crops: ['sunflower', 'canola'],
    unlock: 3,
    build: 2600,
    fee: 45,
    days: 1,
    price: 470,
  },
  sugar: {
    name: 'Sugar',
    plant: 'Sugar factory',
    crops: ['sugar_beet', 'sugarcane'],
    unlock: 4,
    build: 3200,
    fee: 50,
    days: 2,
    price: 550,
  },
  wine: {
    name: 'Wine',
    plant: 'Winery',
    crops: ['grape'],
    unlock: 5,
    build: 5200,
    fee: 80,
    days: 3,
    price: 780,
  },
  fabric: {
    name: 'Fabric',
    plant: 'Textile mill',
    crops: ['cotton'],
    unlock: 5,
    build: 4500,
    fee: 70,
    days: 2,
    price: 690,
  },
} satisfies Record<string, Recipe>

export type Product = keyof typeof recipes
export type Item = Crop | Product
export const productInfo: Record<Product, Recipe> = recipes
export const products = Object.keys(recipes) as Product[]
export const items: Item[] = [...crops, ...products]
export const itemInfo = { ...cropInfo, ...productInfo }
export const isProduct = (id: string): id is Product => Object.hasOwn(productInfo, id)
export function asProduct(id: string) {
  if (!isProduct(id)) throw Error('Choose a product such as Product.Flour.')
  return id
}
export function asItem(id: string): Item {
  if (items.includes(id as Item)) return id as Item
  throw Error('Choose Crop.Wheat or another crop, or a product like Product.Flour.')
}
export function destination(crop: Crop) {
  const product = products.find((p) => productInfo[p].crops.includes(crop))
  if (!product) throw Error('No processing plant takes ' + cropInfo[crop].name.toLowerCase() + '.')
  return product
}

// All four counters are in batches. A full input pair reserves its output slot
// from departure until sale or delivery. Nothing can overflow overnight.
export const batchSize = 2
export const freightFee = 10
export const truckLimit = 8
export const plantCapacity = 24
export const dailyLimit = 6
export type Plant = {
  incoming: number
  inputs: number
  // Slots are indexed by nights remaining minus one, including today's starts.
  queue: number[]
  stock: number
}
export type Plants = Partial<Record<Product, Plant>>
export const newPlant = (product: Product): Plant => ({
  incoming: 0,
  inputs: 0,
  queue: Array(productInfo[product].days).fill(0),
  stock: 0,
})
export const processing = (plant: Plant) => plant.queue.reduce((sum, n) => sum + n, 0)
export const space = (plant: Plant) =>
  plantCapacity - plant.incoming - plant.inputs - processing(plant) - plant.stock
export const truckLeft = (plants: Plants) =>
  truckLimit - products.reduce((sum, p) => sum + (plants[p]?.incoming ?? 0), 0)

export function advancePlants(plants: Plants): Plants {
  const next: Plants = {}
  for (const product of products) {
    const plant = plants[product]
    if (!plant) continue
    next[product] = {
      incoming: 0,
      inputs: plant.inputs + plant.incoming,
      queue: [...plant.queue.slice(1), 0],
      stock: plant.stock + plant.queue[0],
    }
  }
  return next
}
