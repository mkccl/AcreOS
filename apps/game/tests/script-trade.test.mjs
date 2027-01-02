import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { farmGoals } from '../src/game/achievements.ts'
import { apiFor } from '../src/game/api.ts'
import { dailyId, findDaily } from '../src/game/challenges/daily.ts'
import { challenges } from '../src/game/challenges/registry.ts'
import { scoreRun } from '../src/game/challenges/score.ts'
import { buyHarvester, newGame, purchase, seedReserve } from '../src/game/farm.ts'
import {
  harvesterCrops,
  harvesterFor,
  harvesterIds,
  harvesterPrices,
} from '../src/game/harvesters.ts'
import { inspectPlan } from '../src/game/inspectPlan.ts'
import { buyMachine, machines } from '../src/game/machines.ts'
import { accept, cancel, deliver, storeCrop } from '../src/game/market.ts'
import { compilePlan } from '../src/game/planner.ts'
import { timeline } from '../src/game/playback.ts'
import { lessons } from '../src/game/practice/lessons.ts'
import { pythonRunner } from '../src/game/python.ts'
import { member } from '../src/game/pythonValues.ts'
import { newReport, recordCommit, reportTotals } from '../src/game/runReport.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import { suggestions } from '../src/game/workspaceLanguage.ts'
import { yardOf } from '../src/game/yard.ts'
import { parseFarm } from '../src/lib/saves.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}

const ready = (balance = 5000) => ({
  ...newGame(),
  day: 5,
  balance,
  deliveries: 2,
  served: ['bakery', 'stand'],
  contract: null,
})
const saved = (farm) =>
  parseFarm(
    JSON.stringify({
      name: 'Test',
      createdAt: 1,
      lastPlayedAt: 1,
      progress: { farm, speed: 1, follow: true, code: '' },
    }),
  ).progress.farm
const constant = (crop) => 'Crop.' + member(crop)

for (const language of Object.keys(runners)) {
  const py = language === 'python'
  const pick = (python, typescript) => (py ? python : typescript)
  const has = pick('has_harvester', 'hasHarvester')
  const can = pick('can_buy_harvester', 'canBuyHarvester')
  const buy = pick('buy_harvester', 'buyHarvester')
  const file = (code, role, extra) => ({
    name: 'Probe',
    fields: [],
    language,
    code,
    role,
    ...extra,
  })
  const run = (code, farm = ready(), options = {}) =>
    compilePlan(runners, code, farm, { language, ...options })
  const output = (steps) =>
    steps.filter((s) => s.kind === 'print').map((s) => s.value.toLowerCase())
  const check = (crop) => `print(farm.${has}(${crop}), farm.${can}(${crop}))`

  test(language + ' buys each harvester on the shop’s terms', () => {
    const farm = ready(100000)
    const kinds = harvesterIds.filter((kind) => kind !== 'grain')
    assert.equal(kinds.length, 13)
    const code = kinds
      .map((kind) => {
        const crop = constant(harvesterCrops(kind)[0])
        return `${check(crop)}\nfarm.${buy}(${crop})\n${check(crop)}`
      })
      .join('\n')
    const steps = run(code, farm)
    assert.deepEqual(
      output(steps),
      kinds.flatMap(() => ['false true', 'true false']),
    )
    const after = steps.at(-1).state
    assert.deepEqual(after, kinds.reduce(buyHarvester, farm))
    assert.ok(farmGoals(after).includes('machinery'))
    assert.deepEqual(saved(after).ownedHarvesters, after.ownedHarvesters)
  })

  test(language + ' keeps the seed reserve and refuses a second purchase', () => {
    const cost = harvesterPrices.carrot + seedReserve(ready())
    assert.deepEqual(output(run(check('Crop.Carrot'), ready(cost - 1))), ['false false'])
    assert.throws(() => run(`farm.${buy}(Crop.Carrot)`, ready(cost - 1)), /for seed. Need \$1 more/)
    const [step] = run(`farm.${buy}(Crop.Carrot)`, ready(cost))
    assert.equal(step.state.balance, seedReserve(ready()))
    assert.equal(step.message, 'Carrot top-lifter purchased · −$600')

    assert.deepEqual(output(run(check('Crop.Rice'))), ['true false'])
    assert.throws(() => run(`farm.${buy}(Crop.Wheat)`), /already own the grain combine/)
    assert.throws(
      () => run(`farm.${buy}(Crop.Potato)\nfarm.${buy}(Crop.Onion)`),
      /Line 2 · .*already own the potato and onion harvester/,
    )
    for (const name of [has, can, buy])
      assert.throws(() => run(`farm.${name}(Product.Flour)`), /Choose Crop.Wheat/)
  })

  test(language + ' uses a new harvester in the same run', () => {
    const farm = ready()
    Object.assign(farm.fields[0].rows[0], { state: 'ripe', crop: 'carrot', readyDay: 5 })
    const plant = pick('farm.can_plant', 'farm.canPlant')
    const count = pick('len(machines.harvesters)', 'machines.harvesters.length')
    const steps = run(
      `print(${plant}(Crop.Carrot))\nfarm.${buy}(Crop.Carrot)\nprint(${plant}(Crop.Carrot), ${count})\nfarm.harvest(Crop.Carrot)`,
      farm,
    )
    assert.deepEqual(output(steps), ['false', 'true 2'])
    assert.equal(steps.at(-1).state.stock.carrot, 1)
  })

  test(language + ' cancels an order like the Contracts screen', () => {
    const farm = storeCrop(accept(ready(), 'bakery'), 'wheat', 3)
    const steps = run(
      `farm.cancel()\nprint(farm.buyer, farm.due, farm.surplus(Crop.Wheat), farm.${pick('can_accept', 'canAccept')}(Buyer.Bakery))\nfarm.accept(Buyer.Stand)`,
      farm,
    )
    assert.equal(steps[0].message, 'Local bakery cancelled · Stock kept')
    assert.deepEqual(steps[0].state, cancel(farm))
    assert.deepEqual(output(steps), [pick('none none 3 false', 'null null 3 false')])
    assert.equal(steps.at(-1).state.contract.id, 'stand')
    assert.throws(() => run('farm.cancel()'), /No active contract to cancel/)
  })

  test(language + ' ends a renewed supermarket order', () => {
    const stocked = storeCrop(storeCrop(accept(ready(), 'supermarket'), 'carrot', 5), 'corn', 5)
    const renewed = deliver(stocked)
    assert.equal(renewed.contract.id, 'supermarket')
    const [step] = run('farm.cancel()', renewed)
    assert.deepEqual(step.state, cancel(renewed))
    assert.equal(step.state.contract, null)
    assert.equal(step.state.missed, 0)
    assert.equal(saved(step.state).contract, null)
  })

  test(language + ' trades from plans and machine scripts and reports it', () => {
    let farm = purchase({ ...ready(20000), contract: { id: 'bakery', due: 6 } }, 0, 'field')
    farm = buyMachine(buyMachine(farm, 'a84', 0), 'grain', 0)
    const extras = machines(farm).filter((m) => !m.primary)
    const code = `farm.${buy}(Crop.Carrot)\nfarm.cancel()`
    const expected = cancel(buyHarvester(farm, 'carrot'))
    const runs = [
      ...extras.map((m) => ({ program: file(code, 'machine'), machineId: m.id })),
      { program: file(code, 'field') },
      { program: file(code, 'farm') },
    ]
    for (const options of runs) {
      const steps = run(code, farm, options)
      const after = steps.at(-1).state
      assert.deepEqual(after.ownedHarvesters, expected.ownedHarvesters)
      assert.equal(after.balance, expected.balance)
      assert.equal(after.contract, null)
      assert.deepEqual(after.parking, expected.parking)
      assert.equal(typeof yardOf(after, 1).spots['harvester-carrot'], 'number')
      saved(after)

      const clips = timeline(farm, steps)
      assert.equal(inspectPlan(farm, clips, 0).totals[0].change, -600)
      const report = newReport()
      let before = farm
      for (const { step } of clips) {
        recordCommit(report, before, step)
        before = step.state
      }
      assert.deepEqual(
        report.days[0].tractors.flatMap((t) => t.events),
        steps.map((s) => s.message),
      )
      assert.equal(reportTotals(report.days).net, -600)
    }
  })

  test(language + ' trades from a morning routine and undoes a failed one', () => {
    const farm = { ...ready(), contract: { id: 'bakery', due: 7 } }
    const routine = file(`farm.${buy}(Crop.Carrot)\nfarm.cancel()`, undefined, { fields: [0] })
    const steps = run('farm.wait(1)', farm, { programs: [routine] })
    assert.deepEqual(
      steps.map((s) => s.kind),
      ['wait', 'buy_harvester', 'cancel'],
    )
    const failed = run('farm.wait(1)', farm, {
      programs: [{ ...routine, code: routine.code + '\nfarm.cancel()' }],
    })
    assert.equal(failed.at(-1).error, true)
    assert.deepEqual(failed.at(-1).state, failed[0].state)
  })

  test(language + ' cannot buy harvesters in challenges', () => {
    const dailies = [1, 2, 3, 4].map((d) => findDaily(dailyId('2027-01-0' + d)))
    for (const challenge of [...challenges, ...dailies]) {
      const farm = challenge.start()
      const guarded = pick(
        `if farm.${can}(Crop.Carrot):\n    farm.${buy}(Crop.Carrot)`,
        `if (farm.${can}(Crop.Carrot)) farm.${buy}(Crop.Carrot)`,
      )
      assert.deepEqual(run(guarded, farm), [], challenge.id)
      assert.throws(() => run(`farm.${buy}(Crop.Carrot)`, farm), /already own/)
    }
    // A challenge that leaves a harvester out still refuses the purchase.
    const bare = {
      ...challenges[0],
      start: () => ({ ...challenges[0].start(), ownedHarvesters: ['grain'] }),
    }
    const code = `farm.${buy}(Crop.Carrot)`
    const result = scoreRun(bare, run(code, bare.start()), code, language)
    assert.equal(result.done, false)
    assert.equal(result.progress, 'Equipment bought')
  })

  test(language + ' cannot solve practice by buying or cancelling', () => {
    for (const lesson of lessons) {
      const farm = lesson.start()
      for (const row of farm.fields.flatMap((f) => f.rows))
        if (row.crop) assert.ok(farm.ownedHarvesters.includes(harvesterFor[row.crop]), lesson.id)
      const options = { programs: lesson.programs?.[language] ?? [] }
      const offers = harvesterIds.map((kind) => constant(harvesterCrops(kind)[0])).join(', ')
      const code = pick(
        `if farm.buyer:\n    farm.cancel()\nfor crop in [${offers}]:\n    if farm.${can}(crop):\n        farm.${buy}(crop)`,
        `if (farm.buyer) farm.cancel();\nfor (const crop of [${offers}]) if (farm.${can}(crop)) farm.${buy}(crop);`,
      )
      const steps = run(code, farm, options)
      assert.ok(steps.length > 0, lesson.id)
      const result = lesson.check(steps.at(-1).state, steps)
      assert.equal(result.done, false, lesson.id)
      assert.ok(result.progress && result.feedback, lesson.id)
      if (['harvest', 'deadline', 'fleet'].includes(lesson.id))
        assert.equal(result.progress, 'Order missed', lesson.id)
    }
  })

  test(language + ' documents and suggests the new commands', async () => {
    const farm = ready()
    for (const role of [undefined, 'global', 'field', 'farm', 'tractor', 'harvester']) {
      const context = role && {
        role,
        machines: machines(farm),
        programs: [],
        field: farm.fields[0],
        fields: farm.fields,
      }
      const labels = async (code) =>
        (await suggestions(code, code.length, language, [], context || undefined)).map(
          (o) => o.label,
        )
      const listed = apiFor(language, role)
        .flatMap(([heading]) => heading.split(' · '))
        .map((entry) => entry.split('(')[0])
      const offered = await labels('farm.')
      for (const name of [has, can, buy, 'cancel']) {
        assert.ok(listed.includes('farm.' + name), `${role} lists ${name}`)
        assert.ok(offered.includes(name), `${role} suggests ${name}`)
      }
      for (const name of [has, can, buy])
        assert.ok((await labels(`farm.${name}(`)).includes('Crop.Carrot'), name)
    }
  })
}
