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
  Gear: Object.keys(gear).map((id) => (id === 'workspace' ? 'computer' : id)),
  FarmEvent: eventKinds,
  Rule: seasonRuleIds,
}

// The Farm computer keeps its original ID in saves. Scripts written before the
// rename still buy it as Gear.Workspace.
const gearValues: Record<string, string> = { computer: 'workspace' }
export const gearAliases = { Workspace: 'workspace' }
export const constantValue = (group: string, id: string) =>
  (group === 'Gear' && gearValues[id]) || id

export const member = (id: string) =>
  id
    .split('_')
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('')
