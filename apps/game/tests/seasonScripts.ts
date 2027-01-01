import type { Language } from '../src/game/language.ts'

// Compact scripts within the Compact code rule limits (400 Py / 500 TS tokens)
// that handle dry climate, high upkeep, tight market, farm events, depots and processing plants.
export const compactScripts: Record<Language, { worker: string; trade: string }> = {
  python: {
    worker: `C = 'sugarcane,apple,grape,rice,cotton,sugar_beet,tomato,corn,potato,sunflower,canola,strawberry,soybean,barley,oats,pea,onion,carrot,lettuce,wheat'.split(',')
F, G = farm.event_tonight('frost'), farm.event_tonight('gale')
R = tractor.travel_minutes if G else 0
def go(t, fn, c='wheat'):
    for r in field.rows:
        if not fn(r) or farm.minutes_left < r.work_minutes + R: continue
        if tractor.tool != t:
            tractor.park()
            tractor.attach(t)
        tractor.drive_to_field()
        tractor.move(r)
        p = field.wide and tractor.can_work(r, c, True)
        if p or tractor.can_work(r, c):
            for d in tractor.route:
                tractor.move(d)
                (tractor.work_pair if p else tractor.work)(r, c)

if farm.haul_left and farm.storage_left: farm.collect()
go('harvester', lambda r: r.is_ready)
if F or not weather.rain_expected or farm.has_rule(Rule.Dry):
    go('sprayer', lambda r: not r.frost_safe if F else r.needs_water)
go('cultivator', lambda r: r.state == 'soil')
av = [c for c in C if farm.can_plant(c) and farm.affordable_rows(c)]
if av and (not F or field.greenhouse):
    crop = next((c for c in av if farm.sowing_need(c)), max([c for c in av if c not in 'strawberry grape apple'] or av, key=farm.margin))
    go('seeder', lambda r: r.state == 'tilled', crop)
if G: tractor.park()
`,
    trade: `C = 'wheat,carrot,corn,soybean,potato,sunflower,barley,oats,pea,canola,sugar_beet,rice,tomato,lettuce,onion,cotton,sugarcane,strawberry,grape,apple,flour,oil,sugar,wine,fabric'.split(',')
P = [('wheat','flour'),('sunflower','oil'),('canola','oil'),('sugar_beet','sugar'),('sugarcane','sugar'),('grape','wine'),('cotton','fabric')]
if farm.can_deliver: farm.deliver()
if not farm.due and farm.can_deliver_rush: farm.deliver_rush()
keep = {}
for raw, prod in P:
    if not farm.has_plant(prod): continue
    n = farm.process_limit(prod)
    if n: farm.process(prod, n)
    pend = farm.in_transit(prod) + farm.inputs(prod) + farm.processing(prod)
    miss = max(0, farm.need(prod) - pend)
    keep[raw] = miss * 2
    b = min(farm.ship_limit(raw), miss if farm.due else 8)
    if b > 0: farm.ship(raw, b)
for x in C:
    sp = farm.stock(x) - farm.target(x) - keep.get(x, 0)
    if sp <= 0: continue
    ex = farm.expiring_tonight(x)
    urg = farm.storage_left < 20 or farm.balance < 500
    if not urg and not ex and farm.discount(x) >= 24: continue
    n = sp if urg else min(sp, max(farm.demand(x), ex))
    if n > 0: farm.sell(x, n)
`,
  },
  typescript: {
    worker: `const C = 'sugarcane,apple,grape,rice,cotton,sugar_beet,tomato,corn,potato,sunflower,canola,strawberry,soybean,barley,oats,pea,onion,carrot,lettuce,wheat'.split(',');
const F = farm.eventTonight('frost'), G = farm.eventTonight('gale'), R = G ? tractor.travelMinutes : 0;
function go(t: string, fn: (r: any) => boolean, c = 'wheat') {
  for (const r of field.rows) {
    if (!fn(r) || farm.minutesLeft < r.workMinutes + R) continue;
    if (tractor.tool !== t) { tractor.park(); tractor.attach(t); }
    tractor.driveToField();
    tractor.move(r);
    const p = field.wide && tractor.canWork(r, c, true);
    if (p || tractor.canWork(r, c))
      for (const d of tractor.route) { tractor.move(d); p ? tractor.workPair(r, c) : tractor.work(r, c); }
  }
}
if (farm.haulLeft && farm.storageLeft) farm.collect();
go('harvester', r => r.isReady);
if (F || !weather.rainExpected || farm.hasRule(Rule.Dry)) go('sprayer', r => F ? !r.frostSafe : r.needsWater);
go('cultivator', r => r.state === 'soil');
const av = C.filter(c => farm.canPlant(c) && farm.affordableRows(c));
if (av.length && (!F || field.greenhouse)) {
  const crop = av.find(c => farm.sowingNeed(c)) || av.filter(c => !'strawberry grape apple'.includes(c)).sort((a, b) => farm.margin(b) - farm.margin(a))[0] || av[0];
  go('seeder', r => r.state === 'tilled', crop);
}
if (G) tractor.park();
`,
    trade: `const C = 'wheat,carrot,corn,soybean,potato,sunflower,barley,oats,pea,canola,sugar_beet,rice,tomato,lettuce,onion,cotton,sugarcane,strawberry,grape,apple,flour,oil,sugar,wine,fabric'.split(',');
const P = [['wheat','flour'],['sunflower','oil'],['canola','oil'],['sugar_beet','sugar'],['sugarcane','sugar'],['grape','wine'],['cotton','fabric']];
if (farm.canDeliver) farm.deliver();
if (!farm.due && farm.canDeliverRush) farm.deliverRush();
const keep: Record<string, number> = {};
for (const [raw, prod] of P) {
  if (!farm.hasPlant(prod)) continue;
  const n = farm.processLimit(prod);
  if (n) farm.process(prod, n);
  const pend = farm.inTransit(prod) + farm.inputs(prod) + farm.processing(prod);
  const miss = Math.max(0, farm.need(prod) - pend);
  keep[raw] = miss * 2;
  const b = Math.min(farm.shipLimit(raw), farm.due ? miss : 8);
  if (b > 0) farm.ship(raw, b);
}
for (const x of C) {
  const sp = farm.stock(x) - farm.target(x) - (keep[x] || 0);
  if (sp <= 0) continue;
  const ex = farm.expiringTonight(x);
  const urg = farm.storageLeft < 20 || farm.balance < 500;
  if (!urg && !ex && farm.discount(x) >= 24) continue;
  const n = urg ? sp : Math.min(sp, Math.max(farm.demand(x), ex));
  if (n > 0) farm.sell(x, n);
}
`,
  },
}
