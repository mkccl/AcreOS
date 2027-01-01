import type { Language } from './language.ts'
import { member, pythonValues } from './pythonValues.ts'
import { buyerGoal, cropInfo, crops } from './market.ts'

function makeApi(language: Language) {
  const ts = language === 'typescript'
  return [
    [
      'field.rows',
      ts
        ? 'Rows on the selected field. Use field.rows[0] for the first row or for (const row of field.rows) to visit all rows.'
        : 'Rows on the selected tractor’s field. Use field.rows[0] for the first row or field.rows[::2] for alternate rows.',
    ],
    [
      'row.index · row.state',
      `Rows start at index 0. Check row.state ${ts ? '===' : '=='} RowState.Soil before cultivating. Type RowState. to see all four stages.`,
    ],
    [
      'RowState.Soil → RowState.Tilled → RowState.Growing → RowState.Ripe',
      'Cultivate soil, plant a tilled row and let it grow. Harvesting a ripe row returns it to soil.',
    ],
    [
      ts ? 'row.crop · row.readyDay' : 'row.crop · row.ready_day',
      `The planted crop (e.g. Crop.Wheat) or ${ts ? 'null' : 'None'}, and its expected harvest day (0 if empty). A dry day delays the crop.`,
    ],
    [
      ts ? 'row.isReady · row.isEmpty' : 'row.is_ready · row.is_empty',
      'Ready to harvest, or empty (soil or tilled).',
    ],
    [
      ts ? 'row.needsWater · row.moisture' : 'row.needs_water · row.moisture',
      'Dry below 25%. A sensor unlocks the exact 0–100 reading. Each night costs 25 points. Use a sprayer on growing crops or install irrigation.',
    ],
    [
      ts ? 'tractor.driveToField() · tractor.park()' : 'tractor.drive_to_field() · tractor.park()',
      'Drive to the field entrance before working. Park to return with the current tool. Repeating a trip at its destination is free.',
    ],
    [
      ts ? 'tractor.inGarage · tractor.inField' : 'tractor.in_garage · tractor.in_field',
      'Check this tractor’s location. It stays there between runs and overnight.',
    ],
    [
      ts
        ? 'tractor.travelMinutes · tractor.changeMinutes'
        : 'tractor.travel_minutes · tractor.change_minutes',
      'Time for one trip, and time to change tools including the return to the garage if needed. Budget another trip to drive out.',
    ],
    [
      'tractor.attach(Attachment.Cultivator)',
      'Switch tools only in the garage. Use Attachment.Cultivator to prepare soil, Attachment.Seeder to plant, Attachment.Sprayer to water and Attachment.Harvester to collect ripe crops.',
    ],
    [
      'tractor.work(row, Crop.Wheat)',
      'One pass with the attached tool. A seeder uses the crop argument, defaulting to wheat. Harvest puts crates in storage.',
    ],
    ...crops.map((c) => {
      const { seed, days, unlock } = cropInfo[c]
      const tier = unlock ? ' ' + buyerGoal(unlock) + ' to unlock.' : ''
      return [
        'Crop.' + member(c),
        '$' +
          seed +
          ' per row · ' +
          days +
          (days === 1 ? ' day.' : ' days.') +
          tier +
          (c === 'corn' ? ' Water before the third night.' : ''),
      ]
    }),
    [
      ts ? 'tractor.canWork(row, Crop.Wheat)' : 'tractor.can_work(row, Crop.Wheat)',
      `Returns false in the garage. Checks the attached tool, row, shift, storage, unlocks and cash before a pass. Add ${ts ? 'true as the third argument' : 'pair=True'} for two rows.`,
    ],
    [
      ts ? 'tractor.workPair(row, Crop.Wheat)' : 'tractor.work_pair(row, Crop.Wheat)',
      'With wide implements, work this row and its next neighbor together in one pass.',
    ],
    ['tractor.cultivate(row)', 'Prepare soil in the field with the cultivator attached.'],
    [
      'tractor.plant(row, Crop.Carrot)',
      'Plant a tilled row in the field with the seeder attached.',
    ],
    [
      'tractor.harvest(row) · tractor.water(row)',
      'Harvest ripe rows with the harvester or water growing rows with the sprayer. Attach the matching tool before driving out.',
    ],
    [
      'field.index · field.name',
      'The selected field, or the field assigned to a scheduled run. Field indices start at zero.',
    ],
    [
      'field.wide · field.sensor',
      'Check for usable wide implements and a moisture sensor. The compact only works single rows.',
    ],
    ['field.irrigation · field.greenhouse', 'Check for automatic watering and double yield.'],
    [
      ts ? 'farm.day · farm.minutesLeft' : 'farm.day · farm.minutes_left',
      'Day number and minutes left on this tractor’s 06:00–18:00 shift. Editing and playback speed never cost time.',
    ],
    [
      'tractor.model · tractor.tool',
      `Compare tractor.model with TractorModel.A84, TractorModel.C65 or TractorModel.H180. Check tractor.tool ${ts ? '===' : '=='} Attachment.Seeder before planting.`,
    ],
    [
      ts
        ? 'tractor.passMinutes · tractor.attachMinutes'
        : 'tractor.pass_minutes · tractor.attach_minutes',
      'Time for the next pass including any refill, and time to hitch a different tool while parked.',
    ],
    [
      ts ? 'tractor.fuel · tractor.fuelPerPass' : 'tractor.fuel · tractor.fuel_per_pass',
      'Litres remaining and used per pass. Fields start each day with 60 L. A mid-shift refill adds 12 minutes.',
    ],
    [
      'farm.wait(1)',
      'Advance 1–30 days. Each morning resets shifts, updates crops and runs assigned scripts. Daily scripts cannot wait.',
    ],
    [
      ts ? 'farm.balance · farm.storageLeft' : 'farm.balance · farm.storage_left',
      'Shared cash and remaining crate slots.',
    ],
    [
      'farm.stock(Crop.Wheat) · farm.need(Crop.Wheat)',
      'Crates stored and additional crates needed for the active order.',
    ],
    [
      ts ? 'farm.due · farm.canDeliver' : 'farm.due · farm.can_deliver',
      `Deadline day (${ts ? 'null' : 'None'} without a contract) and whether you can deliver now.`,
    ],
    ['farm.deliver()', 'Ship the entire order for its reward. Recurring orders renew.'],
    [
      'farm.price(Crop.Wheat) · farm.sell(Crop.Wheat, 2)',
      'Read today’s market price or sell a specific number of crates. Selling uses stock even if needed for a contract.',
    ],
    ['farm.unlocked(Crop.Corn)', 'Check if the crop is available.'],
    [
      'farm.buy(Gear.Sensor)',
      'Choose ' +
        pythonValues.Gear.map((id) => 'Gear.' + member(id)).join(', ') +
        '. Purchases keep enough cash for a full wheat planting.',
    ],
    [
      'farm.expand() · farm.upgrade()',
      'Buy two rows ($600) or the faster engine ($900) for this field.',
    ],
    [ts ? 'console.log("Hello, farm!")' : 'print("Hello, farm!")', 'Send text to the console.'],
  ]
}
export const api = makeApi('python')
const tsApi = makeApi('typescript')
export function apiFor(language: Language) {
  return language === 'typescript' ? tsApi : api
}
