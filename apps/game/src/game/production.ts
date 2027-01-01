import { postCash } from './cashFlow.ts'
import type { Farm } from './farm.ts'
import { cropInfo, type Crop } from './crops.ts'
import { seedReserve } from './growing.ts'
import {
  batchSize,
  dailyLimit,
  destination,
  freightFee,
  newPlant,
  productInfo,
  space,
  truckLeft,
  type Plant,
  type Product,
} from './industry.ts'
import { buyerGoal, takeCrop } from './market.ts'

export function buildBlock(farm: Farm, product: Product) {
  const recipe = productInfo[product]
  if (farm.plants[product]) return 'Already built.'
  if (farm.served.length < recipe.unlock) return buyerGoal(recipe.unlock) + ' to unlock.'
  const short = recipe.build + seedReserve(farm) - farm.balance
  return short > 0 ? 'Need $' + short + ' more to build and keep enough seed money.' : ''
}

function update(farm: Farm, id: Product, plant: Plant, cost: number): Farm {
  const category = farm.plants[id] ? 'operations' : 'purchases'
  return { ...postCash(farm, category, cost), plants: { ...farm.plants, [id]: plant } }
}
export function build(farm: Farm, product: Product) {
  const reason = buildBlock(farm, product)
  if (reason) throw Error(reason)
  return update(farm, product, newPlant(product), productInfo[product].build)
}

// The limits used by the controls and both script runtimes include costs.
// Leave at least one wheat planting in cash, even if every crate is at a plant.
function affordable(farm: Farm, fee: number) {
  return Math.max(0, Math.floor((farm.balance - cropInfo.wheat.seed) / fee))
}
export function shipLimit(farm: Farm, crop: Crop) {
  const plant = farm.plants[destination(crop)]
  return plant
    ? Math.min(
        Math.floor(farm.stock[crop] / batchSize),
        truckLeft(farm.plants),
        space(plant),
        affordable(farm, freightFee),
      )
    : 0
}
export function processLimit(farm: Farm, product: Product) {
  const plant = farm.plants[product]
  return plant
    ? Math.min(
        plant.inputs,
        dailyLimit - plant.queue.at(-1)!,
        affordable(farm, productInfo[product].fee),
      )
    : 0
}

function checkBatches(farm: Farm, id: Product, batches: number) {
  const plant = farm.plants[id]
  if (!plant) throw Error('Build the ' + productInfo[id].plant.toLowerCase() + ' first.')
  if (!Number.isSafeInteger(batches) || batches < 1)
    throw Error('Use a positive whole number of batches.')
  return plant
}
export function ship(farm: Farm, crop: Crop, batches: number) {
  const id = destination(crop)
  const plant = checkBatches(farm, id, batches)
  if (batches > shipLimit(farm, crop)) {
    if (batches > truckLeft(farm.plants)) throw Error('Not enough truck space today.')
    if (batches > space(plant))
      throw Error('Plant storage full. Sell or deliver finished goods first.')
    if (batches * batchSize > farm.stock[crop])
      throw Error(
        'Each batch needs ' + batchSize + ' crates of ' + cropInfo[crop].name.toLowerCase() + '.',
      )
    throw Error('Freight must leave $25 for seed.')
  }
  return update(
    takeCrop(farm, crop, batches * batchSize),
    id,
    { ...plant, incoming: plant.incoming + batches },
    batches * freightFee,
  )
}

export function processBatches(farm: Farm, product: Product, batches: number) {
  const plant = checkBatches(farm, product, batches)
  const recipe = productInfo[product]
  if (batches > processLimit(farm, product)) {
    if (batches > plant.inputs) throw Error('Not enough inputs. Shipments arrive tomorrow.')
    if (batches + plant.queue.at(-1)! > dailyLimit)
      throw Error('Start up to ' + dailyLimit + ' batches per plant each day.')
    throw Error('Processing must leave $25 for seed.')
  }
  const queue = [...plant.queue]
  queue[recipe.days - 1] += batches
  return update(
    farm,
    product,
    { ...plant, inputs: plant.inputs - batches, queue },
    batches * recipe.fee,
  )
}
