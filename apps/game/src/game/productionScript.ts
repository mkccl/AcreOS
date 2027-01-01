import { batchSize, type Product } from './industry.ts'
import type { Crop } from './crops.ts'
import type { Language } from './language.ts'
import { member } from './pythonValues.ts'

// A worker for one line. Keep raw and finished contract stock out of spot sales.
export function productionScript(product: Product, crop: Crop, language: Language) {
  const name = 'Product.' + member(product)
  const raw = 'Crop.' + member(crop)
  if (language === 'typescript')
    return `// Build once. Schedule this on one tractor after harvesting.
{
  const product = ${name};
  const crop = ${raw};
  if (farm.canBuild(product)) farm.build(product);
  if (farm.hasPlant(product)) {
    if (farm.canDeliver) farm.deliver();
    const extra = farm.stock(product) - farm.target(product);
    if (extra > 0) farm.sell(product, extra);
    const ready = farm.processLimit(product);
    if (ready) farm.process(product, ready);
    const spare = farm.stock(crop) - farm.target(crop);
    const send = Math.min(farm.shipLimit(crop), Math.floor(spare / ${batchSize}));
    if (send > 0) farm.ship(crop, send);
    console.log("In production", farm.processing(product));
  }
}`
  return `# Build once. Schedule this on one tractor after harvesting.
product = ${name}
crop = ${raw}
if farm.can_build(product):
    farm.build(product)
if farm.has_plant(product):
    if farm.can_deliver:
        farm.deliver()
    extra = farm.stock(product) - farm.target(product)
    if extra > 0:
        farm.sell(product, extra)
    ready = farm.process_limit(product)
    if ready:
        farm.process(product, ready)
    spare = farm.stock(crop) - farm.target(crop)
    send = min(farm.ship_limit(crop), spare // ${batchSize})
    if send > 0:
        farm.ship(crop, send)
    print("In production", farm.processing(product))`
}
