import type { Crop } from '../crops.ts'

// What the coach needs to know about an exercise beyond its goal and hints.
// `{snake_name}` marks an API name that differs between languages.
export type CoachNotes = {
  // The programming idea the solution should use.
  concept: string
  // What the exercise's check requires.
  constraints: string[]
  // Commands a solution has to use that the farm coach would not add.
  needs?: ('wait' | 'deliver')[]
  // Crops the solution plants.
  plants?: Crop[]
}

const today = 'Finish on the starting day. Do not call farm.sleep().'
const layout = 'Keep the field layout. Do not buy rows or fields.'
const equipment = 'Keep the starting tractor and equipment. Do not buy upgrades, rows or fields.'
const delivery = 'The first delivery of the run must be this order, on or before its deadline.'

export const coachNotes: Record<string, CoachNotes> = {
  sections: {
    concept: 'a counted for loop that repeats one move and one work call per section',
    constraints: [
      today,
      layout,
      'Cultivate all five sections of row 1 and leave that row tilled.',
      'Do not plant, harvest or deliver anything.',
      'Leave rows 2 to 6 as untouched soil.',
    ],
  },
  water: {
    concept: 'a condition on row.{needs_water} that selects every dry row',
    constraints: [
      today,
      'Water every row that needs water.',
      'Leave the moisture and state of every other row unchanged.',
      'Every row must still be growing corn.',
    ],
  },
  quota: {
    concept: 'a counter variable that is updated after each planted row and stops the work at 3',
    plants: ['carrot'],
    constraints: [
      today,
      layout,
      'Plant Crop.Carrot on exactly 3 of the 4 tilled rows, all five sections each.',
      'Leave the fourth tilled row tilled and untouched.',
      'Leave the growing wheat on rows 1 and 4 untouched.',
    ],
  },
  helper: {
    concept:
      'one reusable helper function with a row parameter and a crop parameter, called for both cultivating and planting',
    plants: ['carrot'],
    constraints: [
      today,
      layout,
      'Cultivate the bare rows, then switch to the seeder in the garage.',
      'All 6 rows must end up fully planted with Crop.Carrot.',
    ],
  },
  filter: {
    concept: 'building a filtered list of rows before the loop',
    plants: ['soybean'],
    constraints: [
      today,
      layout,
      'Plant Crop.Soybean on every tilled row whose soil is "loam", all five sections each.',
      'Leave the tilled sand and clay rows tilled and untouched.',
      'Leave the growing wheat on row 4 untouched, even though its soil is loam.',
    ],
  },
  priority: {
    concept: 'sorting a list of rows by row.crates, highest yield first',
    constraints: [
      today,
      equipment,
      'Have at least 12 crates in storage at the end. Do not sell them.',
      'Only three harvest passes fit before the shift ends.',
    ],
  },
  limits: {
    concept:
      'a while loop whose condition compares farm.{minutes_left} with the time for one pass plus the trip back',
    constraints: [
      today,
      equipment,
      'Fully cultivate at least 3 rows and leave no row partly cultivated.',
      'Do not plant anything.',
      'The tractor must end parked in the garage.',
    ],
  },
  harvest: {
    concept: 'working two rows in one pass with the wide harvester to fit the shift',
    needs: ['deliver'],
    constraints: [
      'Deliver the bistro order today. Do not call farm.sleep() before delivering.',
      delivery,
      'Only three passes fit before the shift ends, and all six rows are needed.',
      'Keep every crate for the order. Do not sell any.',
    ],
  },
  perishables: {
    concept: 'ordering rows by urgency with row.{pick_by}, earliest first',
    needs: ['wait'],
    constraints: [
      'Harvest all 6 rows by the end of day 7.',
      'No crates may spoil, in the field or in storage.',
      'Only three passes fit today, so wait one day with farm.sleep() and harvest the rest.',
      equipment,
    ],
  },
  deadline: {
    concept: 'planning several waves of planting and harvesting against a deadline',
    needs: ['wait', 'deliver'],
    plants: ['carrot'],
    constraints: [
      'Deliver the grocer order by day 5.',
      delivery,
      'One wave of six rows gives only 8 of 10 crates. Replant the shortage by day 3, the last sowing day.',
      'Harvested rows return to soil and need the cultivator before replanting.',
    ],
  },
  care: {
    concept: 'skipping unnecessary work based on the forecast in weather.{rain_expected}',
    constraints: [
      today,
      equipment,
      'Remove the weeds from every weedy row.',
      'Fertilize every row below 50 fertility. Each must reach at least 60.',
      'All 8 rows must still be growing soybeans.',
      'Only four passes fit before the shift ends.',
    ],
  },
  fleet: {
    concept:
      'coordinating two fields with farm.shortage(), which counts crops growing on every field',
    needs: ['wait', 'deliver'],
    plants: ['carrot'],
    constraints: [
      'Deliver the bistro order by day 5.',
      delivery,
      layout,
      'The script controls only North Field. East Field has its own scheduled script.',
    ],
  },
}
