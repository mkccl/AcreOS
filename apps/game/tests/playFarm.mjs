// Plays a farm with the real rules, without a script runtime. Every pass goes through
// plan(), so shifts, fuel, storage, seed money and unlocks apply as they do to a player.
import { calendar, cropInfo, crops, inSeason } from '../src/game/crops.ts'
import { harvesterFor } from '../src/game/harvesters.ts'
import {
  buyHarvester,
  harvesterQuote,
  canSow,
  currentRow,
  hasWide,
  nextTool,
  plan,
  purchase,
  quote,
  rowRoute,
  workMinutes,
  SHIFT_MINUTES,
} from '../src/game/farm.ts'
import {
  rowYield,
  cropPlan,
  plantingBlock,
  affordableRows,
  rainCovers,
  rowNeedsWater,
} from '../src/game/growing.ts'
import { batchSize, isProduct, items, productInfo, products } from '../src/game/industry.ts'
import {
  accept,
  canDeliver,
  cancel,
  capacity,
  deliver,
  demand,
  inventory,
  offersFor,
  sell,
  stored,
  unavailable,
} from '../src/game/market.ts'
import {
  build,
  buildBlock,
  processBatches,
  processLimit,
  ship,
  shipLimit,
} from '../src/game/production.ts'
import { setRoute } from '../src/game/logistics.ts'

function tend(farm, id, tool, wanted, crop = 'wheat') {
  const act = (kind, value, pair) => (farm = plan(farm, kind, value, 0, id, crop, pair).state)
  for (let i = 0; i < farm.fields[id].rows.length; i++) {
    const field = farm.fields[id]
    const row = field.rows[i]
    if (!wanted(row, field) || nextTool(field, row) !== tool) continue
    if (field.minutes + workMinutes(field, i) > SHIFT_MINUTES) continue
    const below = field.rows[i + 1]
    const seeds = tool === 'seeder' ? affordableRows(farm, crop) : 2
    if (!seeds) return farm
    const pair =
      seeds > 1 &&
      hasWide(field) &&
      !!below &&
      wanted(below, field) &&
      nextTool(field, below) === tool &&
      cropInfo[row.crop ?? 'wheat'].header === cropInfo[below.crop ?? 'wheat'].header
    if (field.tool !== tool) {
      if (field.last !== -1) act('park', '')
      act('attach', tool)
    }
    if (farm.fields[id].last === -1) act('drive', '')
    if (currentRow(farm.fields[id]) !== i || farm.fields[id].last === 'entrance')
      act('move', String(i))
    const before = farm
    try {
      for (const direction of rowRoute(farm.fields[id])) {
        act('move', direction)
        act('work', String(i), pair)
      }
    } catch (error) {
      // A full store is the only refusal the checks above cannot see.
      if (!/full/.test(error.message)) throw error
      return before
    }
  }
  return farm
}

// What the next order still needs, with products turned into the crops that make them.
function wants(farm, offer) {
  const raw = {}
  for (const item of items) {
    const need = offer?.needs[item] ?? 0
    if (!need) continue
    if (!isProduct(item)) raw[item] = (raw[item] ?? 0) + need
    else {
      const plant = farm.plants[item]
      const made = plant
        ? plant.stock + plant.inputs + plant.incoming + plant.queue.reduce((a, b) => a + b, 0)
        : 0
      const crop =
        productInfo[item].crops.find((c) => inSeason(c, farm.day)) ?? productInfo[item].crops[0]
      const key = productInfo[item].crops.find((c) => farm.stock[c] >= batchSize) ?? crop
      raw[key] = (raw[key] ?? 0) + Math.max(0, need - made) * batchSize
    }
  }
  return raw
}

export function playMorning(farm) {
  const next = () =>
    offersFor(farm)
      .filter((o) => !farm.served.includes(o.id) && farm.served.length >= o.unlock)
      .sort((a, b) => a.unlock - b.unlock || a.days - b.days)
  const ready = () => {
    if (farm.contract && canDeliver(farm)) {
      farm = deliver(farm)
      if (farm.contract) farm = cancel(farm)
    }
    for (const offer of next()) {
      if (farm.contract || unavailable(farm, offer)) continue
      const trial = accept(farm, offer.id)
      if (canDeliver(trial)) farm = deliver(trial)
      if (farm.contract) farm = cancel(farm)
    }
  }
  farm.depots.forEach((d, i) => d.auto || (farm = setRoute(farm, i, true)))
  const ripe = (row) => row.state === 'ripe'
  for (const f of farm.fields) farm = tend(farm, f.id, 'harvester', ripe)
  ready()
  // Save for an order only once the store can hold it. Until then, sell to earn the silo.
  const upcoming = next()[0]
  const size = crops.reduce((sum, c) => sum + (upcoming?.needs[c] ?? 0), 0)
  const target = size <= capacity(farm) ? upcoming : undefined
  const need = wants(farm, target)
  for (const p of products)
    if (target?.needs[p] && !farm.plants[p] && !buildBlock(farm, p)) farm = build(farm, p)
  for (const p of products) {
    if (!farm.plants[p] || !target?.needs[p]) continue
    const n = processLimit(farm, p)
    if (n) farm = processBatches(farm, p, n)
    for (const c of productInfo[p].crops) {
      const extra = Math.floor(
        Math.max(0, Math.min(need[c] ?? 0, farm.stock[c] - (target.needs[c] ?? 0))) / batchSize,
      )
      const count = Math.min(extra, shipLimit(farm, c))
      if (count > 0) farm = ship(farm, c, count)
    }
  }
  const tight = capacity(farm) - stored(farm) < 24
  for (const item of items) {
    const keep = isProduct(item) ? (target?.needs[item] ?? 0) : (wants(farm, target)[item] ?? 0)
    const spare = inventory(farm, item) - (farm.balance < 100 ? 0 : keep)
    const count = tight || farm.balance < 500 ? spare : Math.min(spare, demand(farm, item))
    if (count > 0) farm = sell(farm, item, count)
  }
  for (const f of farm.fields) farm = tend(farm, f.id, 'harvester', ripe)
  // Shopping
  const buy = (id, item) => {
    if (!quote(farm, farm.fields[id], item).reason) farm = purchase(farm, id, item)
  }
  for (const crop of Object.keys(need)) {
    const kind = harvesterFor[crop]
    if (!harvesterQuote(farm, kind).reason) farm = buyHarvester(farm, kind)
  }
  const late = Object.keys(target?.needs ?? {}).some((c) =>
    farm.fields.every((f) => cropInfo[c]?.header && !f[cropInfo[c].header]),
  )
  if (upcoming !== target || farm.served.length > 2) buy(0, 'silo')
  const plants = products.some((p) => target?.needs[p] && !farm.plants[p])
  for (const c of [...Object.keys(wants(farm, target))]) {
    const h = cropInfo[c].header
    if (h && farm.fields.every((f) => !f[h])) buy(farm.fields.length > 1 ? 1 : 0, h)
  }
  if (!late && !plants) {
    if (farm.silo) buy(0, 'field')
    for (const f of farm.fields)
      for (const item of ['wide', 'irrigation', 'turbo', 'expand', 'greenhouse'])
        if (farm.silo) buy(f.id, item)
    buy(0, 'warehouse')
    if (target?.farms && farm.warehouse && farm.depots.length + 1 < target.farms) buy(0, 'farm')
  }
  for (const { id } of farm.fields) {
    if (!farm.fields[id].irrigation)
      farm = tend(
        farm,
        id,
        'sprayer',
        (row) => rowNeedsWater(row, farm) && !rainCovers(row, farm),
      )
    farm = tend(farm, id, 'cultivator', (row) => row.state === 'soil')
    // Count what already grows towards the order.
    const missing = (c) => {
      let n = wants(farm, target)[c] ?? 0
      // Fresh crops must arrive together, so older crates do not count.
      if (!cropInfo[c].shelfLife)
        n -= farm.stock[c] + farm.depots.reduce((sum, depot) => sum + depot.stock[c], 0)
      for (const f of farm.fields) for (const r of f.rows) if (r.crop === c) n -= rowYield(r, f)
      return n
    }
    for (let i = 0; i < farm.fields[id].rows.length; i += 2) {
      const field = farm.fields[id]
      // Fruit never leaves its row. Keep the field with the special headers free for crops
      // that need them.
      const special = farm.fields.length > 1 && id === 1
      const open = crops.filter(
        (c) => !plantingBlock(farm, field, c) && !(special && cropInfo[c].regrow),
      )
      const wanted = open
        .filter((c) => missing(c) > 0)
        .sort((a, b) => cropInfo[b].days - cropInfo[a].days)[0]
      const pool = open.filter((c) => !cropInfo[c].regrow)
      const best = pool.sort(
        (a, b) => cropPlan(farm, field, b).margin - cropPlan(farm, field, a).margin,
      )[0]
      const crop = wanted ?? (farm.served.length < 3 ? 'wheat' : best)
      // Outlying depots only carry order crops, so surplus never blocks the daily pickup.
      if (!wanted && id > 2) continue
      const two = field.rows.slice(i, i + 2)
      farm = tend(farm, id, 'seeder', (row, f) => canSow(f, row) && two.includes(row), crop)
    }
  }
  ready()
  return plan(farm, 'wait', '1', 0).state
}
