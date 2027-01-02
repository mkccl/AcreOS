import { cropInfo, type Crop } from './crops.ts'
import type { Language } from './language.ts'
import { member } from './pythonValues.ts'

// Starter crops grow in every season and give one crate per row.
const planned: Crop[] = ['wheat', 'carrot', 'corn']
const table = (ts: boolean) =>
  planned
    .map((c) => {
      const { days, seed } = cropInfo[c]
      const key = 'Crop.' + member(c)
      return ts ? `[${key}]: [${days}, ${seed}]` : `${key}: (${days}, ${seed})`
    })
    .join(', ')

const python = `# Take the best-paying order this field can fill.
if not farm.has_computer:
    print("Buy the Farm computer in Shop > Farm after supplying two buyers.")
else:
    # Nights to grow and seed cost per row for crops you plant.
    # Each gives one crate per row. Other goods must be in storage.
    crops = {${table(false)}}
    per_row = field.crates_per_row

    def can_fill(order):
        rows = len([row for row in field.rows if row.is_empty])
        space = farm.storage_left
        cash = farm.balance
        for crop in order.needs:
            missing = order.needs[crop] - farm.stock(crop)
            if missing <= 0:
                continue
            space -= missing
            if crop not in crops or space < 0:
                return False
            for row in field.rows:
                if row.crop == crop and row.ready_day <= order.due:
                    missing -= row.crates
            if missing > 0:
                nights, cost = crops[crop]
                # Plan at most two harvests from the same rows.
                harvests = min(2, (order.due - farm.day) // nights)
                if not harvests or not farm.can_plant(crop):
                    return False
                seeds = (missing + per_row - 1) // per_row
                cash -= seeds * cost
                rows -= (seeds + harvests - 1) // harvests
        return rows >= 0 and cash >= 0

    if farm.can_deliver:
        farm.deliver()
    if farm.buyer:
        print("Finish the order for", farm.buyer, "first.")
    else:
        best = None
        for order in farm.orders:
            # Recurring orders renew after every delivery.
            if order.available and not order.recurring and can_fill(order):
                if best is None or order.reward > best.reward:
                    best = order
        if best:
            farm.accept(best.buyer)
            print("Accepted", best.buyer, "for $" + str(best.reward), "due day", best.due)
            if farm.can_deliver:
                farm.deliver()
            for crop in crops:
                if farm.shortage(crop):
                    print("Grow", farm.shortage(crop), crop)
        else:
            print("No order fits this field today.")

    rain = [day for day in range(7) if weather.forecast(day)]
    print("Rainy nights in the next week:", len(rain))`

const typescript = `// Take the best-paying order this field can fill.
if (!farm.hasComputer) {
  console.log("Buy the Farm computer in Shop > Farm after supplying two buyers.");
} else {
  // Nights to grow and seed cost per row for crops you plant.
  // Each gives one crate per row. Other goods must be in storage.
  const crops = {${table(true)}};

  function canFill(order: Order) {
    let rows = field.rows.filter(row => row.isEmpty).length;
    let space = farm.storageLeft;
    let cash = farm.balance;
    for (const crop of Object.keys(order.needs) as Crop[]) {
      let missing = order.needs[crop] - farm.stock(crop);
      if (missing <= 0) continue;
      space -= missing;
      if (!crops[crop] || space < 0) return false;
      for (const row of field.rows) {
        if (row.crop === crop && row.readyDay <= order.due) missing -= row.crates;
      }
      if (missing > 0) {
        const [nights, cost] = crops[crop];
        // Plan at most two harvests from the same rows.
        const harvests = Math.min(2, Math.floor((order.due - farm.day) / nights));
        if (!harvests || !farm.canPlant(crop)) return false;
        const seeds = Math.ceil(missing / field.cratesPerRow);
        cash -= seeds * cost;
        rows -= Math.ceil(seeds / harvests);
      }
    }
    return rows >= 0 && cash >= 0;
  }

  if (farm.canDeliver) farm.deliver();
  if (farm.buyer) {
    console.log("Finish the order for", farm.buyer, "first.");
  } else {
    let best: Order | null = null;
    for (const order of farm.orders) {
      // Recurring orders renew after every delivery.
      if (order.available && !order.recurring && canFill(order)) {
        if (!best || order.reward > best.reward) best = order;
      }
    }
    if (best) {
      farm.accept(best.buyer);
      console.log("Accepted", best.buyer, "for $" + best.reward, "due day", best.due);
      if (farm.canDeliver) farm.deliver();
      for (const crop of Object.keys(crops) as Crop[]) {
        if (farm.shortage(crop)) console.log("Grow", farm.shortage(crop), crop);
      }
    } else {
      console.log("No order fits this field today.");
    }
  }

  let rain = 0;
  for (let day = 0; day < 7; day++) if (weather.forecast(day)) rain++;
  console.log("Rainy nights in the next week:", rain);
}`

export const computerExample = (language: Language) => (language === 'python' ? python : typescript)
