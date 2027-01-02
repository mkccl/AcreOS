import { harvesterIds } from './harvesters.ts'
import { cashStatement } from './cashFlow.ts'
import { bareRow } from './growing.ts'
import { fieldNames, initial, type Field } from './farm.ts'
import type { Crop } from './market.ts'
import { samplesFor } from './scripts.ts'
import { withParking } from './yard.ts'
import { forFarm } from './yardScripts.ts'
import type { Progress } from '../lib/saves.ts'

// The last morning before the seventh buyer in a played campaign. Use the
// regular daily examples so the demo exercises the same API as a new farm.
const python = `# The supermarket needs five corn crates.
# Check what is already growing.
corn = Crop.Corn
print("Missing", farm.need(corn))
print("To plant", farm.shortage(corn))

# Start the scheduled morning.
farm.wait(1)
print("Next deadline", farm.due)`

const typescript = `// The supermarket needs five corn crates.
// Check what is already growing.
const corn = Crop.Corn;
console.log("Missing", farm.need(corn));
console.log("To plant", farm.shortage(corn));

// Start the scheduled morning.
farm.wait(1);
console.log("Next deadline", farm.due);`

export function demoProgress(): Progress {
  const progress = campaign()
  const farm = withParking(progress.farm)
  return {
    ...progress,
    farm,
    programs: progress.programs!.map((p) => ({
      ...p,
      code: forFarm(farm, p.code, p.language ?? 'python', p.fields[0]),
    })),
  }
}

function campaign(): Progress {
  const farm = initial()
  farm.ownedHarvesters = [...harvesterIds]
  function plot(
    id: number,
    count: number,
    crop: Crop,
    readyDay: number,
    equipment: Pick<Field, 'minutes' | 'distance' | 'fuel' | 'tool'> &
      Partial<Pick<Field, 'wide' | 'drill' | 'turbo'>>,
  ): Field {
    return {
      ...farm.fields[0],
      ...equipment,
      id,
      name: fieldNames[id],
      last: count - (equipment.wide ? 2 : 1),
      lastPair: !!equipment.wide,
      lastDirection: -1,
      position: 0,
      facesRight: false,
      stubble: [],
      rows: Array.from({ length: count }, (_, index) => ({
        ...bareRow(id, index),
        state: 'growing',
        crop,
        readyDay,
        moisture: equipment.tool === 'sprayer' ? 100 : 60,
      })),
    }
  }
  const daily = samplesFor('python')['Daily routine']
  const cashFlow = [
    { day: 33, orders: 0, sales: 1152, seed: 540, purchases: 0 },
    { day: 34, orders: 0, sales: 1080, seed: 780, purchases: 0 },
    { day: 35, orders: 0, sales: 1104, seed: 540, purchases: 0 },
    { day: 36, orders: 0, sales: 1200, seed: 300, purchases: 0 },
    { day: 37, orders: 19500, sales: 1296, seed: 1020, purchases: 0 },
    { day: 38, orders: 0, sales: 0, seed: 300, purchases: 0 },
    { day: 39, orders: 0, sales: 0, seed: 540, purchases: 0 },
  ].map((entry) => ({ ...entry, operations: 0 }))
  return {
    farm: {
      ...farm,
      day: 39,
      balance: 26373,
      harvests: 439,
      silo: true,
      deliveries: 8,
      served: ['bakery', 'bistro', 'grocer', 'stand', 'grain', 'distributor'],
      availableFrom: { bakery: 4, bistro: 7, grocer: 10, stand: 11, grain: 31, distributor: 38 },
      contract: { id: 'supermarket', due: 40 },
      stock: { ...farm.stock, wheat: 24, carrot: 14, corn: 2 },
      cashFlow,
      net: cashStatement({ ...farm, day: 39, cashFlow })
        .days.slice(0, -1)
        .map((d) => d.net),
      fields: [
        plot(0, 12, 'wheat', 40, {
          minutes: 472,
          distance: 21016,
          fuel: 36,
          tool: 'seeder',
          wide: true,
          drill: true,
        }),
        plot(1, 6, 'carrot', 41, { minutes: 708, distance: 5520, fuel: 24, tool: 'seeder' }),
        plot(2, 8, 'corn', 40, {
          minutes: 212,
          distance: 6080,
          fuel: 44,
          tool: 'sprayer',
          turbo: true,
        }),
      ],
    },
    fieldId: 2,
    speed: 10,
    follow: true,
    language: 'python',
    code: python,
    otherDrafts: { typescript: { code: typescript } },
    programs: [
      {
        name: 'Drill wheat',
        language: 'python',
        fields: [0],
        code:
          daily +
          `

surplus = farm.stock(Crop.Wheat) - 40
if surplus > 0:
    farm.sell(Crop.Wheat, surplus)`,
      },
      {
        name: 'Carrot rotation',
        language: 'typescript',
        fields: [1],
        code: samplesFor('typescript')['Daily routine'].replace('= Crop.Wheat;', '= Crop.Carrot;'),
      },
      {
        name: 'Corn and water',
        language: 'python',
        fields: [2],
        code: daily.replace('crop = Crop.Wheat', 'crop = Crop.Corn'),
      },
    ],
  }
}
