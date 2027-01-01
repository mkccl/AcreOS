import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { buyHarvester, harvesterQuote, gear, initial, purchase, quote } from '../src/game/farm.ts'
import { compile } from '../src/game/python.ts'
import { samples } from '../src/game/scripts.ts'

// Run with node benchmarks/economy.mjs. Buy before each wait, then record
// the resulting morning before spending again. No plants or tractor models.
console.log('gear day balance fields buyers missed')
const mp = await loadMicroPython()
for (const shop of [true, false]) {
  let farm = initial()
  while (farm.day < 225) {
    if (shop) {
      for (const kind of ['carrot', 'corn'])
        if (!harvesterQuote(farm, kind).reason) farm = buyHarvester(farm, kind)
    }
    let buying = shop
    while (buying) {
      buying = false
      for (const item of Object.keys(gear)) {
        for (const field of farm.fields) {
          if (quote(farm, field, item).reason) continue
          farm = purchase(farm, field.id, item)
          buying = true
        }
      }
    }
    const programs = [
      {
        name: 'Manager',
        fields: farm.fields.map((f) => f.id),
        language: 'python',
        code: samples['Farm manager'],
      },
    ]
    const steps = compile(mp, 'farm.wait(1)', farm, { programs })
    for (const step of steps) if (step.error) throw Error(step.message)
    farm = steps.at(-1).state
    if ([14, 28, 42, 56, 70, 84, 112, 168, 225].includes(farm.day))
      console.log(shop, farm.day, farm.balance, farm.fields.length, farm.served.length, farm.missed)
  }
}
