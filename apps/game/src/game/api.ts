import { harvesterFor, harvesterNames, harvesterPrices } from './harvesters.ts'
import { OUTLOOK_DAYS } from './storage.ts'
import type { Language } from './language.ts'
import type { FleetRole } from './machineExamples.ts'
import { member, pythonValues } from './pythonValues.ts'
import { productInfo, products } from './industry.ts'
import { EVENT_BUYERS, FROST_DELAY, FROST_MOISTURE, notice } from './events.ts'
import { waterUse } from './growing.ts'
import { buyerGoal, cropInfo, crops } from './market.ts'

// Marks the entries that need the Farm computer.
export const COMPUTER_ONLY = 'Requires the Farm computer. '

function parkingApi(ts: boolean) {
  const none = ts ? 'null' : 'None'
  return [
    [
      'parking.all · parking.get(1)',
      'Every parking spot beside this field. Any tractor, harvester or tool can use any free spot. Numbers start at 1 and match the numbers painted on the ground.',
    ],
    [
      ts ? 'spot.number · spot.isFree' : 'spot.number · spot.is_free',
      'The painted number of a parking spot, and whether it is empty.',
    ],
    [
      'spot.tool · spot.machine',
      `The tool stored in this spot and the ID of the machine parked there, or ${none}. A tractor without a tool can share a spot with a tool to pick it up or leave it.`,
    ],
  ]
}

const attachEntry = [
  'tractor.attach()',
  'Pick up the tool standing in the current parking spot. Drive to that spot by its number first. The call fails when the spot holds no tool or the tractor already has one. The cultivator prepares soil, the seeder plants and the sprayer waters.',
]
const waterEntry = [
  'tractor.water(row)',
  'Use the sprayer on the last section crossed to water a growing row.',
]

function yardApi(ts: boolean) {
  return [
    attachEntry,
    [
      'tractor.move(spot) · tractor.park(spot)',
      'Drive to a parking spot from the field or from another spot. The trip from the field costs the usual travel time. Moves inside the yard are free. tractor.park also accepts a spot number.',
    ],
    [
      'tractor.detach() · tractor.detach(Attachment.Cultivator)',
      'Leave the attached tool in the current parking spot. Name the tool to check that it is the one you expect. Detaching is free.',
    ],
    [
      ts ? 'tractor.spot · tractor.isParked' : 'tractor.spot · tractor.is_parked',
      `The parking spot this tractor stands in, or ${ts ? 'null' : 'None'} in the field, and whether it is parked.`,
    ],
  ]
}

function makeApi(language: Language) {
  const ts = language === 'typescript'
  return [
    [
      'field.rows',
      'The list of rows on the selected field. Counting starts at zero, so field.rows[0] means the first row. A loop visits one row at a time.',
    ],
    [
      'row.index · row.state',
      `Rows start at index 0. Check row.state ${ts ? '===' : '=='} RowState.Soil before cultivating. Type RowState. to see all four stages.`,
    ],
    [
      'RowState.Soil → RowState.Tilled → RowState.Growing → RowState.Ripe',
      'Cultivate soil, plant a tilled row and let it grow. Harvested annuals return to soil. Fruit regrows.',
    ],
    [
      'row.seed',
      `Seed already paid for on a partly sown row, or ${ts ? 'null' : 'None'}. Finish with this crop and the seeder, even after its planting window closes. Once planted, read row.crop instead.`,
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
      'Dry when the row cannot cover its next night. Rain adds 50 before growth. Buy a sensor for the exact 0–100 reading, or install irrigation.',
    ],
    [
      ts ? 'row.pickBy' : 'row.pick_by',
      'Last harvest day for perishables. Unpicked produce spoils overnight.',
    ],
    [
      ts
        ? 'weather.season · weather.seasonDay · weather.year'
        : 'weather.season · weather.season_day · weather.year',
      'Spring, summer, autumn and winter, in lowercase. Seven days each. Planting windows apply only to sowing.',
    ],
    [
      ts
        ? 'weather.rainExpected · weather.rainMoisture'
        : 'weather.rain_expected · weather.rain_moisture',
      'True when rain is forecast for tonight, and the moisture points rain adds before overnight growth (50 normally, 25 under Rule.Dry).',
    ],
    [
      'weather.forecast(2)',
      COMPUTER_ONLY +
        `True when rain is forecast for the night after that day. Pass a whole number from 0 for tonight to ${OUTLOOK_DAYS - 1}, the same week the Crops forecast shows.`,
    ],
    [
      'farm.events',
      `Announced events, soonest first. Empty on farms without events and before ${EVENT_BUYERS} buyers are supplied. Frost and gales are announced ${notice.frost} days ahead, rush orders ${notice.rush}. The same seed always brings the same events.`,
    ],
    [
      ts ? 'event.kind · event.day · event.daysLeft' : 'event.kind · event.day · event.days_left',
      `Read these from each event in farm.events. Compare event.kind with FarmEvent.Frost, FarmEvent.Gale or FarmEvent.Rush. Frost and gales strike in the night after event.day, and 0 days left means tonight. A rush order can be delivered through event.day.`,
    ],
    [
      ts
        ? 'event.crop · event.crates · event.reward · event.sowBy'
        : 'event.crop · event.crates · event.reward · event.sow_by',
      `What a rush order wants, what it pays and the last day to plant for it. All are ${ts ? 'null' : 'None'} for frost and gales.`,
    ],
    [
      ts ? 'farm.eventTonight(FarmEvent.Frost)' : 'farm.event_tonight(FarmEvent.Frost)',
      'True when this event strikes tonight, or when a rush order ends today.',
    ],
    [
      ts ? 'row.frostSafe' : 'row.frost_safe',
      `False when a frost tonight would set this growing row back ${FROST_DELAY} days. Water it to ${FROST_MOISTURE} moisture or more. Irrigation and greenhouses also protect it. Freshly sown rows start at 60.`,
    ],
    [
      'FarmEvent.Gale',
      'Destroys ripe rows left standing, greenhouses included. Harvest them first. Tractors left in the field start the next shift at 09:00, so use tractor.park before nightfall.',
    ],
    [
      ts
        ? 'farm.canDeliverRush · farm.deliverRush()'
        : 'farm.can_deliver_rush · farm.deliver_rush()',
      'Check whether home storage holds the whole rush order, then ship it for its reward. It runs beside your contract and does not count as a new buyer.',
    ],
    [
      'row.soil · row.previous',
      'Soil is "sand", "loam" or "clay". Previous is the last harvested crop, or empty.',
    ],
    [
      'row.fertility · row.weeds · row.crates',
      'Fertility (0–100), weed flag and current expected yield. Peas and soybeans restore 30 fertility.',
    ],
    [
      'tractor.fertilize(row) · tractor.weed(row)',
      'Use the sprayer for +40 fertility ($20) before ripening or to remove weeds (free). Work each section with the sprayer. Effects apply on completion.',
    ],
    [
      'row.perennial · tractor.clear(row)',
      'Fruit regrows after harvest. Clear a fruit row to remove it and any remaining fruit.',
    ],
    [
      ts
        ? 'farm.inSeason(Crop.Rice) · farm.canPlant(Crop.Rice)'
        : 'farm.in_season(Crop.Rice) · farm.can_plant(Crop.Rice)',
      'Check the natural planting window, or check season, greenhouse, buyer, harvester requirements on this field. Check shift, cash and row eligibility separately.',
    ],
    [
      ts ? 'farm.affordableRows(Crop.Tomato)' : 'farm.affordable_rows(Crop.Tomato)',
      'New rows you can pay for now. Leaves $25 for wheat when planting perishables or perennial fruit. Check planting rules and field space separately.',
    ],
    [
      ts ? 'farm.expiringTonight(Crop.Lettuce)' : 'farm.expiring_tonight(Crop.Lettuce)',
      'Number of crates at home that will spoil at the next dawn. Finished products do not spoil.',
    ],
    [
      'farm.expires(Crop.Lettuce)',
      'Day when the oldest stored lot spoils at dawn, or empty. Sell or deliver before that day.',
    ],
    [
      ts ? 'tractor.driveToField() · tractor.park()' : 'tractor.drive_to_field() · tractor.park()',
      'Drive to the field entrance before working. Park to return with the current tool. Repeating a trip at its destination is free.',
    ],
    [
      ts ? 'tractor.inGarage · tractor.inField' : 'tractor.in_garage · tractor.in_field',
      'Check this tractor’s location. Manual runs on your farm start and end in the parking yard for the usual travel time. Practice and challenges have their own starting positions. Scheduled scripts start where the tractor stopped.',
    ],
    [
      ts
        ? 'tractor.travelMinutes · tractor.changeMinutes'
        : 'tractor.travel_minutes · tractor.change_minutes',
      'Time for one trip, and time to change tools including the return to the parking yard if needed. Budget another trip to drive out.',
    ],
    [
      'farm.harvest(Crop.Wheat)',
      'Dispatch the owned machine for this crop. It collects matching ripe rows on the current field, then returns to its parking spot. It uses its own fuel and shift. Schedule a machine in Harvesters to run before tractor scripts.',
    ],
    [
      'tractor.attach(Attachment.Cultivator)',
      'Switch tools only while parked. Use Attachment.Cultivator to prepare soil, Attachment.Seeder to plant, Attachment.Sprayer to water and Attachment.Harvester to collect ripe crops.',
    ],
    [
      'tractor.move(Direction.Right)',
      'Move 8 m with Direction.Right or Direction.Left. Use Direction.Down or Direction.Up to change rows at the same position. Lowercase strings also work.',
    ],
    [
      'tractor.work()',
      'Call after each left or right move to work the section you crossed. Wide cultivators, seeders, direct drills and sprayers unfold automatically when both rows can be worked together. Planting costs seed for each new row. Pass tractor.row to work just one row. Skip the call to leave the section untouched.',
    ],
    [
      'tractor.row · tractor.position',
      'Read tractor.row for crop and progress. In the console, tractor.position shows the current row and grid line (R1 C0 at the entrance, Garage when parked). Read it again after moving.',
    ],
    [
      'tractor.position.row · tractor.position.column',
      `Row index starting at 0 and the grid line along that row, from 0 on the left to field.size.columns on the right. Both are ${ts ? 'null' : 'None'} in the parking yard.`,
    ],
    [
      'tractor.position.isRowStart · tractor.position.isRowEnd',
      'Check the left edge (start) and right edge (end) of the row. These stay fixed when driving left. Both are false in the parking yard.',
    ],
    [
      'tractor.position.isFirstRow · tractor.position.isLastRow',
      'Check the first and last rows before moving up or down. The field entrance counts as the first row. Both are false in the parking yard.',
    ],
    [
      'tractor.position.tile',
      `Grid label of the last tile crossed on this row, such as "R2 C5". It stays available after work and reads ${ts ? 'null' : 'None'} before the first crossing, after changing rows or in the parking yard.`,
    ],
    ['field.size', 'Dimensions of the selected field. Read again after expanding the field.'],
    [
      'field.size.rows · field.size.columns · field.size.tiles',
      'Number of rows, columns per row and total tiles. A starting field has 6 rows and 5 columns, for 30 tiles.',
    ],
    [
      'row.care',
      'Unfinished care action (fertilize, weed or clear). Resume it with the same tool.',
    ],
    [
      'row.completed · field.sections',
      'Number of sections worked in the current stage and total per row. The stage changes after all five sections are worked.',
    ],
    [
      ts ? 'row.workMinutes' : 'row.work_minutes',
      'Minutes to finish this row’s next pass, including interrupted work, tool changes, travel and fuel stops. Assumes the usual tool for the row’s stage or the tool for its unfinished care.',
    ],
    [
      'tractor.move(row)',
      'Change to a specific row at the same position. Changing rows costs no extra fuel or shift time.',
    ],
    [
      ts ? 'tractor.routeMinutes' : 'tractor.route_minutes',
      'Minutes to follow the current route, including repositioning and fuel stops. Check after moving to the row.',
    ],
    [
      'tractor.route',
      'Directions to cover the unfinished sections of this row, possibly crossing worked ground. Read it again after moving down. From the right edge of a fresh row, the route goes left.',
    ],
    [
      'tractor.work(row, Crop.Wheat)',
      'The row must be the current one. A seeder charges once at the first section. Use the same crop for the whole row. Harvest adds crates on the final section.',
    ],
    ...crops.map((c) => {
      const { seed, days, unlock, seasons } = cropInfo[c]
      const tier = unlock ? ' ' + buyerGoal(unlock) + ' to unlock.' : ''
      return [
        'Crop.' + member(c),
        '$' +
          seed +
          ' per row · ' +
          days +
          (days === 1 ? ' day.' : ' days.') +
          tier +
          ' ' +
          waterUse(c) +
          ' moisture/night. ' +
          (seasons.length === 4 ? 'All seasons.' : seasons.join(', ') + '.') +
          (c === 'corn'
            ? ' Water before the third night unless rain or irrigation covers it.'
            : '') +
          ' Machine: ' +
          harvesterNames[harvesterFor[c]] +
          (harvesterPrices[harvesterFor[c]] ? ' ($' + harvesterPrices[harvesterFor[c]] + ').' : '.'),
      ]
    }),
    [
      ts ? 'tractor.canWork(row, Crop.Wheat)' : 'tractor.can_work(row, Crop.Wheat)',
      `Returns false in the parking yard. Checks the attached tool, row, shift, storage, unlocks and cash before a pass. Cultivated rows return false for the cultivator, so scans skip them. If time runs out for the full route, you can still work the last section you crossed. Add ${ts ? 'true as the third argument' : 'pair=True'} for two rows.`,
    ],
    [
      ts ? 'tractor.workPair(row, Crop.Wheat)' : 'tractor.work_pair(row, Crop.Wheat)',
      'With wide implements, work the same section of the current row and the row below. Both rows must have matching progress. A paired harvest uses a second machine.',
    ],
    [
      'tractor.cultivate(row)',
      'Cultivate the last section crossed with the cultivator attached. Repeating a cultivated row uses time and fuel but changes nothing.',
    ],
    [
      'tractor.plant(row, Crop.Carrot)',
      'Plant the last section crossed on a tilled row with the seeder attached. With a Direct drill, bare soil works too.',
    ],
    [
      'tractor.harvest(row) · tractor.water(row)',
      'Harvest or water the last section crossed. Attach the matching tool before driving out.',
    ],
    [
      'field.index · field.name',
      'The selected field, or the field assigned to a scheduled run. Field indices start at zero.',
    ],
    [
      'field.wide · field.sensor',
      'Check for usable wide implements and a moisture sensor. The compact only works single rows.',
    ],
    [
      'field.drill',
      'Check for a Direct drill. The seeder then turns RowState.Soil straight into RowState.Growing, one move and one work call per section. Finish partly cultivated rows (row.completed without row.seed) with the cultivator first.',
    ],
    [
      ts ? 'field.cratesPerRow' : 'field.crates_per_row',
      'Base crates for a starter crop on this field. A greenhouse doubles the base from 1 to 2. Read row.crates for the actual yield after soil, fertility and weeds.',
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
      'farm.sleep() · farm.sleep(3) · farm.wait()',
      'Start the next morning or skip 1–30 days. Each morning resets shifts, grows crops and runs assigned scripts. Daily scripts cannot advance time. The older name farm.wait works the same way.',
    ],
    [
      ts ? 'farm.balance · farm.storageLeft' : 'farm.balance · farm.storage_left',
      'Shared cash and remaining crate slots.',
    ],
    [
      ts ? 'farm.storagePercent' : 'farm.storage_percent',
      'Share of home crate storage in use, rounded down to a whole percent. Check after a harvest to decide when to sell or deliver.',
    ],
    [
      'farm.stock(Crop.Wheat) · farm.need(Crop.Wheat)',
      'Crates stored and additional crates needed for the active order based on stock alone.',
    ],
    [
      'farm.shortage(Crop.Wheat)',
      'Crates still missing after home stock, depots and all fields’ ripe and on-time growing rows. Greenhouses count double. Thirsty rows count until delayed past the deadline. Partly sown rows do not count. Returns 0 for crops outside the active order or when there is no order.',
    ],
    [
      ts ? 'farm.sowBy(Crop.Wheat)' : 'farm.sow_by(Crop.Wheat)',
      `Last day to plant based on growth time and timely watering, even if that day has passed or demand is covered. Check the planting window separately. Returns ${ts ? 'null' : 'None'} if the crop is not ordered or there is no order.`,
    ],
    [
      ts ? 'farm.due · farm.canDeliver' : 'farm.due · farm.can_deliver',
      `Deadline day (${ts ? 'null' : 'None'} without a contract) and whether you can deliver now.`,
    ],
    [
      'farm.buyer',
      `Active buyer ID or ${ts ? 'null' : 'None'} when free. Compare with ` +
        pythonValues.Buyer.map((id) => 'Buyer.' + member(id)).join(', ') +
        '.',
    ],
    [
      'farm.supplied(Buyer.Bakery)',
      'True once you have delivered to this buyer at least once. Repeat deliveries do not unlock another milestone.',
    ],
    [
      ts ? 'farm.canAccept(Buyer.Bakery)' : 'farm.can_accept(Buyer.Bakery)',
      'True only when you have no contract and this buyer is unlocked and available today. Check again after deliveries or day changes.',
    ],
    [
      ts ? 'farm.hasComputer' : 'farm.has_computer',
      `True once you own the Farm computer. ${buyerGoal(2)}, then buy Gear.Computer for $600. A new season starts without it, so check this before using its commands.`,
    ],
    [
      'farm.orders',
      COMPUTER_ONLY +
        'Every order whose buyer milestone you have reached, including the active one. Read the list again after a delivery or a day change.',
    ],
    [
      'order.buyer · order.needs · order.reward · order.due · order.available · order.recurring',
      COMPUTER_ONLY +
        `Read these from each order in farm.orders. Needs maps each crop or product to its crates. Due is the deadline of the active order, or the one you would get by accepting today. Available matches ${ts ? 'farm.canAccept' : 'farm.can_accept'}.`,
    ],
    [
      'farm.accept(Buyer.Bakery)',
      'Take an available order at its current deadline. An unavailable buyer or an existing contract raises an error. Recurring orders stay active after delivery.',
    ],
    [
      'farm.cancel()',
      'Cancel the active order, including a recurring one. Your stock stays in storage. That buyer is unavailable for the rest of today, or until its next pickup window after a delivery. Check farm.buyer first, because cancelling without an order raises an error.',
    ],
    [
      ts ? 'farm.readyFor(Buyer.Bakery)' : 'farm.ready_for(Buyer.Bakery)',
      'Check whether home storage and plants hold the entire order.',
    ],
    [
      ts ? 'farm.sowingNeed(Crop.Wheat)' : 'farm.sowing_need(Crop.Wheat)',
      'Raw crates still to grow for the order and its products. Includes depots, rows expected by the deadline, plant queues and alternative inputs. Allow time for hauling and processing.',
    ],
    ['farm.deliver()', 'Ship the entire order for its reward. Recurring orders renew.'],
    [
      'farm.surplus(Crop.Wheat)',
      'Crops at home or finished goods at a plant left after reserving the full current order, including a renewed recurring order.',
    ],
    [
      'farm.price(Crop.Wheat) · farm.price(Crop.Wheat, 1)',
      `Price of the next crate today, including any demand discount. Pass a whole number from 0 to ${OUTLOOK_DAYS - 1} for the Storage outlook. Future quotes include recovery assuming no further sales.`,
    ],
    [
      'farm.discount(Crop.Wheat) · farm.upkeep',
      'Today’s price reduction in percent from past sales, and tonight’s farm upkeep in dollars at the current balance. Sales add 5 points per raw crate or 10 per product tomorrow (max 60). Skip a day to recover 12 points.',
    ],
    [
      'farm.sell(Crop.Wheat, 2)',
      'Sell the specified number of crates at today’s demand rates, even if reserved for a contract.',
    ],
    [
      'farm.season · farm.rules',
      'Current season number (starts at 1) and list of active season rule IDs for this farm.',
    ],
    [
      ts ? 'farm.hasRule(Rule.Dry)' : 'farm.has_rule(Rule.Dry)',
      'True when a season rule is active. Check Rule.Dry, Rule.Upkeep, Rule.Market, Rule.Compact or Rule.Events.',
    ],
    [
      ts
        ? 'farm.waterUse(Crop.Corn) · farm.codeLimit'
        : 'farm.water_use(Crop.Corn) · farm.code_limit',
      `Nightly moisture used by a crop under the active rules, and the token limit for this language under Rule.Compact (${ts ? 'null' : 'None'} when unlimited).`,
    ],
    [
      'farm.demand(Crop.Wheat) · farm.margin(Crop.Wheat)',
      'Remaining full-price crates today (65% after that, or 50% under Rule.Market), and estimated cash after seed and active row upkeep per night on this field’s empty rows using today’s prices. Check planting eligibility separately.',
    ],
    [
      ts ? 'farm.netToday · farm.farmCount' : 'farm.net_today · farm.farm_count',
      'Change in cash since dawn, including purchases, and number of farms owned.',
    ],
    ['field.site · field.remote', 'Farm name and whether harvests go to a local depot.'],
    [
      ts
        ? 'farm.localStock(Crop.Wheat) · farm.localLeft'
        : 'farm.local_stock(Crop.Wheat) · farm.local_left',
      'Crates and free slots where this field harvests. Home storage supplies buyers and plants.',
    ],
    [
      ts
        ? 'farm.haulLeft · farm.haulLimit(Crop.Wheat)'
        : 'farm.haul_left · farm.haul_limit(Crop.Wheat)',
      'Unused daily pickup capacity, and how much of a crop fits now at home. Each remote farm shares 36 pickups per day.',
    ],
    [
      'tractor.shuttle(Crop.Wheat, 6)',
      'From a remote parking yard, carry 1–6 crates from the shared depot to home and return in 120 shift minutes. Independent of daily pickup. Schedule the harvester on the first field and the shuttle on the second.',
    ],
    [
      'farm.haul(Crop.Wheat, 6) · farm.collect()',
      'Move a specific quantity from this depot or collect everything that fits, earliest expiry first.',
    ],
    [
      ts ? 'farm.autoHaul · farm.setRoute(true)' : 'farm.auto_haul · farm.set_route(True)',
      'Read or change automatic pickup for this depot. Routes run at dawn after spoilage, before daily scripts.',
    ],
    [
      'farm.unlocked(Crop.Corn)',
      'Check whether a crop or product has reached its buyer milestone.',
    ],
    [
      'farm.target(Crop.Wheat)',
      'Full order quantity, including stock you already have. Keep this much before selling or processing extras.',
    ],
    ...products.map((p) => {
      const recipe = productInfo[p]
      return [
        'Product.' + member(p),
        recipe.plant +
          ' · ' +
          recipe.crops.map((c) => 'Crop.' + member(c)).join(' or ') +
          ' → ' +
          recipe.name +
          '. Use stock, surplus, need, target, price and sell for products too.',
      ]
    }),
    [
      ts
        ? 'farm.hasPlant(Product.Flour) · farm.canBuild(Product.Flour)'
        : 'farm.has_plant(Product.Flour) · farm.can_build(Product.Flour)',
      'Check ownership or whether you can build now, including the seed reserve.',
    ],
    ['farm.build(Product.Flour)', 'Build the plant for a product once. All fields share it.'],
    [
      ts
        ? 'farm.truckLeft · farm.shipLimit(Crop.Wheat)'
        : 'farm.truck_left · farm.ship_limit(Crop.Wheat)',
      'Remaining truck slots and the number of batches you can ship now, accounting for raw stock, space and cash.',
    ],
    [
      'farm.ship(Crop.Wheat, 2)',
      'Send two batches (four crates) to the flour mill at $10 per batch. They arrive tomorrow.',
    ],
    [
      ts ? 'farm.inTransit(Product.Flour)' : 'farm.in_transit(Product.Flour)',
      'Batches arriving at the plant tomorrow.',
    ],
    [
      'farm.inputs(Product.Flour) · farm.processing(Product.Flour)',
      'Batches waiting to be processed and those already in production.',
    ],
    [
      'farm.space(Product.Flour)',
      'Free slots. A batch reserves one from dispatch through sale or delivery.',
    ],
    [
      ts ? 'farm.processLimit(Product.Flour)' : 'farm.process_limit(Product.Flour)',
      'Maximum batches you can start now, including stock, cost and daily capacity.',
    ],
    [
      'farm.process(Product.Flour, 2)',
      'Start two batches. Each makes one finished crate after the processing time in Production.',
    ],
    [
      'farm.buy(Gear.Sensor)',
      'Choose ' +
        pythonValues.Gear.map((id) => 'Gear.' + member(id)).join(', ') +
        '. Purchases keep enough cash for a full wheat planting.',
    ],
    [
      ts
        ? 'farm.hasHarvester(Crop.Carrot) · farm.canBuyHarvester(Crop.Carrot)'
        : 'farm.has_harvester(Crop.Carrot) · farm.can_buy_harvester(Crop.Carrot)',
      'Check whether you own the machine that harvests this crop, or whether you can buy it now and keep enough cash for a full wheat planting. The grain combine comes with the farm.',
    ],
    [
      ts ? 'farm.buyHarvester(Crop.Carrot)' : 'farm.buy_harvester(Crop.Carrot)',
      'Buy the machine that harvests this crop once. All fields share it, and it is ready in the same run. As in the shop, you can buy it before the crop unlocks, so check farm.unlocked first. Each crop in this reference lists its machine and price.',
    ],
    [
      'farm.expand() · farm.upgrade()',
      'Buy two rows ($600) or the faster engine ($900) for this field.',
    ],
    [
      'memory.get(key, fallback) · memory.set(key, value)',
      'Share values across runs and machines in planning order. Use string keys and plain numbers, strings, booleans, lists or dictionaries. Reads return copies. The farm holds 8 KiB. Inspect or clear it in Schedules.',
    ],
    [
      'use("Helper name")',
      'Mark a saved script as Helper in Schedules. Put this on its own line to load its functions in the same language. Helpers run once before your script. Update the name after renaming.',
    ],
    [ts ? 'console.log("Hello, farm!")' : 'print("Hello, farm!")', 'Send text to the console.'],
    [
      ts ? 'field.hasRipe(Crop.Wheat)' : 'field.has_ripe(Crop.Wheat)',
      'Check for ripe rows of this crop on the current field. Omit the crop to check for any ripe row.',
    ],
    [
      ts
        ? 'field.hasSoil · field.hasTilled · field.needsWater'
        : 'field.has_soil · field.has_tilled · field.needs_water',
      'Check whether any row has bare soil, tilled soil or a thirsty crop. Check again after a job to see what changed.',
    ],
  ]
}

function fleetApi(language: Language, role: FleetRole) {
  const ts = language === 'typescript'
  if (role === 'farm')
    return [
      [
        'fields.all · fields.get(0) · fields.north',
        'Loop over every owned field, look up a field by zero-based index or use the first word of its name in lowercase.',
      ],
      [
        'fields.north.index · fields.north.name · fields.north.scheduled',
        'The field’s index, name and whether it has a morning assignment.',
      ],
      [
        'fields.north.priority',
        'Set a whole number from 1 to 99. Lower numbers get first use of shared machines and storage. Ties follow field order.',
      ],
      [
        ts ? 'fields.north.hasRipe(Crop.Wheat)' : 'fields.north.has_ripe(Crop.Wheat)',
        COMPUTER_ONLY +
          'Check for ripe rows of this crop on that field. Omit the crop to check for any ripe row.',
      ],
      [
        ts
          ? 'fields.north.hasSoil · fields.north.hasTilled · fields.north.needsWater'
          : 'fields.north.has_soil · fields.north.has_tilled · fields.north.needs_water',
        COMPUTER_ONLY +
          'Check whether any row on that field has bare soil, tilled soil or a thirsty crop.',
      ],
      [
        ts ? 'fields.north.runPlan()' : 'fields.north.run_plan()',
        'Run this field’s assignment once and return true if it did fieldwork. At dawn the remaining assignments follow in priority order. A manual farm plan runs only the fields you call.',
      ],
    ]
  if (role === 'field')
    return [
      [
        'machines.all · machines.tractors · machines.harvesters',
        'List every vehicle you own across all fields, or just tractors or harvesters. Each vehicle has its own scripts and run method.',
      ],
      [
        'machines.tractor().id · machines.tractor().name · machines.tractor().kind',
        'Each vehicle has a stable ID, display name and kind (tractor or harvester). Use its ID when two vehicles have the same model.',
      ],
      [
        'machines.tractor().model · machines.tractor().field',
        'Read the model and assigned field name. Shared harvesters have no assigned field. A tractor runs on its assigned field.',
      ],
      [
        ts
          ? 'machines.tractor().fuel · machines.tractor().minutesLeft'
          : 'machines.tractor().fuel · machines.tractor().minutes_left',
        COMPUTER_ONLY +
          'Litres remaining and shift minutes left on any machine from machines.all. Read them again after a job to choose the machine that can still finish.',
      ],
      [
        'machines.tractor().scripts · machines.harvester("grain").scripts',
        'List the script names linked to this vehicle. Call run with one of these names to run the saved version.',
      ],
      [
        ts ? 'machines.tractor().scriptIds' : 'machines.tractor().script_ids',
        'Look up each linked script’s short ID by name. Copy an ID or a complete run call from the script toolbar. The ID survives a rename.',
      ],
      [
        'machines.tractor() · machines.tractor("tractor-1")',
        'Choose the primary tractor here or specify a tractor assigned to this field by name or ID. Its scripts follow it when you move it.',
      ],
      [
        'machines.harvester("grain")',
        'Choose a shared harvester by name, ID or type. A type selects the original machine. Use the ID to request a specific extra machine.',
      ],
      [
        'machines.tractor().run("Plant", Crop.Wheat) · machines.harvester("grain").run("Harvest")',
        'Run a saved script by ID or name on the selected machine. The optional crop becomes job.crop and defaults to wheat. A third argument like "09:30" reserves that machine until this time before starting. The call returns true if the machine did work.',
      ],
    ]
  const common = [
    [
      'job.crop',
      'The crop passed by the caller, or Crop.Wheat by default. Write your job at the top level or define a run function with one crop parameter.',
    ],
    [
      'machine.id · machine.name · machine.kind',
      'Stable ID, display name and type of the selected tractor or harvester.',
    ],
    [
      ts
        ? 'machine.fuel · machine.tank · machine.minutesLeft · machine.metres'
        : 'machine.fuel · machine.tank · machine.minutes_left · machine.metres',
      'Remaining fuel and tank size in litres, shift minutes left and distance worked by this machine in metres.',
    ],
  ]
  if (role === 'tractor')
    return [
      waterEntry,
      ...common,
    ]
  const none = ts ? 'null' : 'None'
  return [
    [
      'harvester',
      'The harvester this script controls. Drive it with the same commands as a tractor, or hand it whole rows to collect by itself.',
    ],
    [
      ts
        ? 'harvester.driveToField() · harvester.park()'
        : 'harvester.drive_to_field() · harvester.park()',
      'Drive to the field entrance and stay there for the rest of this job. Park to return. Leaving reserves the time for both trips. Repeating a trip at its destination is free. A harvester left in the field returns when its job ends.',
    ],
    [
      ts ? 'harvester.inGarage · harvester.inField' : 'harvester.in_garage · harvester.in_field',
      'Check this harvester’s location. Every harvester job starts in the parking yard.',
    ],
    [
      'harvester.move(Direction.Right)',
      'Move 8 m with Direction.Right or Direction.Left. Use Direction.Down or Direction.Up to change rows at the same position. Lowercase strings also work. Moves cost nothing until you work a section.',
    ],
    [
      'harvester.move(row)',
      'Change to a specific row at the same position. Changing rows costs no extra fuel or shift time.',
    ],
    [
      'harvester.work() · harvester.work(row)',
      'Call after each left or right move to harvest the section you crossed. The row must be the current one. The final section adds the crates. Skip the call to leave the section untouched.',
    ],
    [
      ts ? 'harvester.canWork(row)' : 'harvester.can_work(row)',
      'Returns false in the parking yard. Checks the row, its crop, shift and storage before a pass. Move to the row first.',
    ],
    [
      ts ? 'harvester.canHarvest(row)' : 'harvester.can_harvest(row)',
      'Check whether this machine can collect a ripe row with the remaining space and shift time, even from the parking yard. A check does not reserve either resource.',
    ],
    [
      'harvester.harvest(row) · harvester.harvest(rows)',
      'Collect one whole row or an ordered list in a single trip. From the parking yard the machine drives out and back. In the field it continues from where it stands and stays there. The call returns true if it harvested any sections.',
    ],
    [
      'harvester.row · harvester.position',
      'Read harvester.row for crop and progress. In the console, harvester.position shows the current row and grid line (R1 C0 at the entrance, Garage when parked). Read it again after moving.',
    ],
    [
      'harvester.position.row · harvester.position.column',
      `Row index starting at 0 and the grid line along that row, from 0 on the left to field.size.columns on the right. Both are ${none} in the parking yard.`,
    ],
    [
      'harvester.position.isRowStart · harvester.position.isRowEnd',
      'Check the left edge (start) and right edge (end) of the row. These stay fixed when driving left. Both are false in the parking yard.',
    ],
    [
      'harvester.position.isFirstRow · harvester.position.isLastRow',
      'Check the first and last rows before moving up or down. The field entrance counts as the first row. Both are false in the parking yard.',
    ],
    [
      'harvester.position.tile',
      `Grid label of the last tile crossed on this row, such as "R2 C5". It stays available after work and reads ${none} before the first crossing, after changing rows or in the parking yard.`,
    ],
    [
      'harvester.route',
      'Directions to cover the unfinished sections of this row, possibly crossing harvested ground. Read it again after moving down. From the right edge of a fresh row, the route goes left.',
    ],
    [
      ts ? 'harvester.routeMinutes' : 'harvester.route_minutes',
      'Minutes to harvest the unfinished sections of this row, including fuel and service stops. Check after moving to the row.',
    ],
    [
      'harvester.move(spot) · harvester.park(spot)',
      'Drive to a parking spot from the field or from another spot. The trip home was reserved when leaving. Moves inside the yard are free. harvester.park also accepts a spot number.',
    ],
    [
      ts ? 'harvester.spot · harvester.isParked' : 'harvester.spot · harvester.is_parked',
      `The parking spot this harvester stands in, or ${none} in the field, and whether it is parked. A harvester keeps its spot while it is away.`,
    ],
    [
      'harvester.model · harvester.crops',
      'The type of this machine, such as "grain", and the crops it can collect. Only choose ripe rows with compatible crops.',
    ],
    [
      ts
        ? 'harvester.travelMinutes · harvester.passMinutes'
        : 'harvester.travel_minutes · harvester.pass_minutes',
      'Time for one trip, and time to harvest a full row including any refill or service.',
    ],
    [
      ts ? 'harvester.fuel · harvester.fuelPerPass' : 'harvester.fuel · harvester.fuel_per_pass',
      'Litres remaining and used per full row. Tanks refill at dawn. A mid-shift refill adds 12 minutes.',
    ],
    [
      ts ? 'harvester.minutesLeft · harvester.metres' : 'harvester.minutes_left · harvester.metres',
      'Read shift minutes left and distance worked across all fields.',
    ],
    ...common,
  ]
}

// Other scripts cannot drive a harvester, but their readers should know it exists.
export function harvesterPointer(language: Language, role?: FleetRole) {
  if (!role || role === 'harvester') return []
  const ts = language === 'typescript'
  const next =
    role === 'global'
      ? ' Here, call its saved job with machines.harvester or send one directly with farm.harvest.'
      : role === 'field'
        ? ' Here, call its saved job with machines.harvester.'
        : ''
  return [
    [
      'harvester',
      `The object that controls a harvester inside a harvester script, with commands such as harvester.${ts ? 'driveToField' : 'drive_to_field'}, harvester.move and harvester.harvest. Select a harvester and open one of its scripts to use it and see its full API.` +
        next,
    ],
  ]
}

export const api = makeApi('python')
const tsApi = makeApi('typescript')
// Practice and challenges harvest with the tractor, so they have no farm.harvest.
const practiceApi = (entries: string[][]) =>
  entries.filter(([heading]) => !heading.startsWith('farm.harvest('))
const practice = { python: practiceApi(api), typescript: practiceApi(tsApi) }

// Tractors on a player's farm cannot harvest.
function yardDescription(heading: string, description: string, ts: boolean) {
  if (heading === 'tractor.model · tractor.tool')
    return description + ` Without a tool, tractor.tool is ${ts ? 'null' : 'None'}.`
  if (heading === 'row.work_minutes' || heading === 'row.workMinutes')
    return (
      description +
      ' For a ripe row this is only a tractor estimate. Harvesters collect ripe crops on their own shift.'
    )
  return description
    .replace(' Harvest adds crates on the final section.', '')
    .replace(' A paired harvest uses a second machine.', '')
}

export function apiFor(language: Language, role?: FleetRole, inPractice = false) {
  const base = language === 'typescript' ? tsApi : api
  if (!role) return inPractice ? practice[language] : base
  // Roles only exist on a player's farm, where tools wait in the parking yard.
  const ts = language === 'typescript'
  const yard = base.map(([heading, description]) => [
    heading,
    yardDescription(heading, description, ts),
  ])
  if (role === 'global')
    return [
      ...yard.flatMap((entry) =>
        entry[0].startsWith('tractor.attach(')
          ? [...yardApi(ts), ...parkingApi(ts)]
          : entry[0].startsWith('tractor.harvest(')
            ? [waterEntry]
            : [entry],
      ),
      ...fleetApi(language, 'field'),
    ]
  const entries = fleetApi(language, role)
  if (role === 'tractor') entries.push(...yardApi(ts))
  if (role !== 'farm') entries.push(...parkingApi(ts))
  // The reference and editor draw from the same list. Remove old
  // combined entries before adding their supported members individually.
  for (const [heading, description] of yard) {
    if (/^(farm\.(sleep|wait|harvest)|tractor\.(attach|harvest))\(/.test(heading)) continue
    if (role !== 'tractor') {
      if (heading.startsWith('tractor.')) continue
      if (heading.startsWith('row.perennial')) {
        entries.push(['row.perennial', 'True for fruit that grows back after harvesting.'])
        continue
      }
      if (role === 'harvester' && heading.startsWith('farm.day ')) {
        entries.push([
          heading,
          'Day number and minutes left on this harvester’s 06:00–18:00 shift. Editing and playback speed never cost time.',
        ])
        continue
      }
      if (role === 'harvester' && heading.startsWith('row.work')) {
        entries.push([
          heading,
          'Minutes this harvester needs to finish the row, including fuel and service stops and the trip out when parked. Leaving also reserves the trip home.',
        ])
        continue
      }
      if (heading.startsWith('farm.day ')) {
        entries.push(['farm.day', 'The current day, starting at 1.'])
        continue
      }
      if (heading.startsWith('row.work')) continue
    }
    entries.push([heading, description])
  }
  return entries
}
