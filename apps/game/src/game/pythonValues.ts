import { eventKinds } from './events.ts'
import { directions, gear, stages, tools, tractors } from './farm.ts'
import { products } from './industry.ts'
import { crops, offers } from './market.ts'
import { seasonRuleIds } from './seasons.ts'

// Keep the Python names, editor suggestions and examples tied to the simulation's IDs.
export const pythonValues = {
  RowState: stages,
  Direction: directions,
  Attachment: tools,
  Crop: crops,
  Product: products,
  Buyer: offers.map((offer) => offer.id),
  TractorModel: Object.values(tractors).map((tractor) => tractor.code),
  Gear: Object.keys(gear),
  FarmEvent: eventKinds,
  Rule: seasonRuleIds,
}

export const member = (id: string) =>
  id
    .split('_')
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('')
