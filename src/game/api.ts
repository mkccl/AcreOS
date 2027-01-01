import { gear } from './farm.ts'
import { buyerGoal, cropInfo, crops } from './market.ts'

export const api = [
  [
    'field.rows',
    'Rows on the selected tractor’s field. Use field.rows[0] for the first row or field.rows[::2] for alternate rows.',
  ],
  [
    'row.index · row.state',
    'Zero-based index. States cycle from "soil" to "tilled", "growing", "ripe" and back to "soil".',
  ],
  [
    'row.crop · row.ready_day',
    'The crop name or None, and its expected harvest day (0 if empty). A dry day delays the crop.',
  ],
  ['row.is_ready · row.is_empty', 'Ready to harvest, or empty (soil or tilled).'],
  [
    'row.needs_water · row.moisture',
    'Dry below 25%. A sensor unlocks the exact 0–100 reading. Each night costs 25 points. Use a sprayer on growing crops or install irrigation.',
  ],
  [
    'tractor.attach("cultivator")',
    'Choose "cultivator", "seeder", "sprayer" or "harvester". The model determines the time to switch.',
  ],
  [
    'tractor.work(row, "wheat")',
    'One pass with the attached tool. A seeder uses the crop argument, defaulting to wheat. Harvest puts crates in storage.',
  ],
  ...crops.map((c) => {
    const { seed, days, unlock } = cropInfo[c]
    const tier = unlock ? ' ' + buyerGoal(unlock) + ' to unlock.' : ''
    return [
      '"' + c + '"',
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
    'tractor.can_work(row, "wheat")',
    'Check the attached tool, row, shift, storage, unlocks and cash before a pass. Add pair=True for two rows.',
  ],
  [
    'tractor.work_pair(row, "wheat")',
    'With wide implements, work this row and its next neighbor together in one pass.',
  ],
  ['tractor.cultivate(row)', 'Attach the cultivator if needed and prepare the row.'],
  ['tractor.plant(row, "carrot")', 'Cultivate bare soil if needed, attach the seeder and plant.'],
  [
    'tractor.harvest(row) · tractor.water(row)',
    'Attach the right tool, then harvest a ripe row or water a growing one.',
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
    'farm.day · farm.minutes_left',
    'Day number and minutes left on this tractor’s 06:00–18:00 shift. Editing and playback speed never cost time.',
  ],
  ['tractor.model · tractor.tool', 'Model code (A84, C65 or H180) and attached tool.'],
  [
    'tractor.pass_minutes · tractor.attach_minutes',
    'Time for the next pass including any refill, and time to switch tools.',
  ],
  [
    'tractor.fuel · tractor.fuel_per_pass',
    'Litres remaining and used per pass. Fields start each day with 60 L. A mid-shift refill adds 12 minutes.',
  ],
  [
    'farm.wait(1)',
    'Advance 1–30 days. Each morning resets shifts, updates crops and runs assigned scripts. Daily scripts cannot wait.',
  ],
  ['farm.balance · farm.storage_left', 'Shared cash and remaining crate slots.'],
  [
    'farm.stock("wheat") · farm.need("wheat")',
    'Crates stored and additional crates needed for the active order.',
  ],
  [
    'farm.due · farm.can_deliver',
    'Deadline day (None without a contract) and whether you can deliver now.',
  ],
  ['farm.deliver()', 'Ship the entire order for its reward. Recurring orders renew.'],
  [
    'farm.price("wheat") · farm.sell("wheat", 2)',
    'Read today’s market price or sell a specific number of crates. Selling uses stock even if needed for a contract.',
  ],
  ['farm.unlocked("corn")', 'Check if the crop is available.'],
  [
    'farm.buy("sensor")',
    'Shop IDs include ' +
      Object.keys(gear).join(', ') +
      '. Purchases keep enough cash for a full wheat planting.',
  ],
  [
    'farm.expand() · farm.upgrade()',
    'Buy two rows ($600) or the faster engine ($900) for this field.',
  ],
  ['print("Hello, farm!")', 'Send text to the console.'],
]
