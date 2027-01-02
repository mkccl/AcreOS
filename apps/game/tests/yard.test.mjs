import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadMicroPython } from '@micropython/micropython-webassembly-pyscript'
import { buyHarvester, initial, newGame, plan, purchase, resetFarm } from '../src/game/farm.ts'
import { rowReport } from '../src/game/fieldReport.ts'
import { forFarm } from '../src/game/yardScripts.ts'
import { drivePath } from '../src/game/fieldWorld.ts'
import { createFleetFile, wheatRotation } from '../src/game/fleetPrograms.ts'
import { harvesterIds } from '../src/game/harvesters.ts'
import { buyMachine, machines, MAX_EXTRA_MACHINES, transferTractor } from '../src/game/machines.ts'
import { sceneTraffic } from '../src/game/machineScene.ts'
import { parkingSlot, tractorSlot } from '../src/game/parking.ts'
import { timeline } from '../src/game/playback.ts'
import { compilePlan } from '../src/game/planner.ts'
import { pythonRunner } from '../src/game/python.ts'
import { careScript, farmSamples, mission, plantingScript } from '../src/game/scripts.ts'
import { freshScripts, initialScripts, tractorStarter } from '../src/game/starterScripts.ts'
import { loadTypeScript } from '../src/game/typescript.ts'
import {
  moveMachine,
  spotsOf,
  toolSpots,
  validParking,
  withParking,
  yardOf,
} from '../src/game/yard.ts'
import { parseFarm } from '../src/lib/saves.ts'

const runners = {
  python: pythonRunner(await loadMicroPython()),
  typescript: await loadTypeScript(),
}
const end = (steps, farm) => steps.at(-1)?.state ?? farm
const said = (steps) => steps.filter((s) => s.kind === 'print').map((s) => s.message)
const rich = () => ({ ...newGame(), balance: 500000 })

function consistent(farm) {
  assert.ok(validParking(farm))
  for (const field of farm.fields) {
    const yard = yardOf(farm, field.id)
    assert.deepEqual(yard, farm.parking[field.id])
    const spots = spotsOf(farm, field.id, yard)
    assert.ok(spots.some((s) => s.free))
    const stored = yard.tools.filter((t) => !t.holder).map((t) => t.spot)
    assert.equal(new Set(stored).size, stored.length)
    const parked = machines(farm).filter(
      (m) => m.parked && (m.kind === 'harvester' || m.fieldId === field.id),
    )
    const used = parked.map((m) => yard.spots[m.id])
    assert.equal(new Set(used).size, used.length)
    for (const m of parked) if (stored.includes(yard.spots[m.id])) assert.equal(m.tool, 'none')
    for (const m of machines(farm).filter((m) => m.fieldId === field.id))
      assert.equal(yard.tools.find((t) => t.holder === m.id)?.tool ?? 'none', m.tool)
  }
}

test('a new farm parks a bare tractor, the combine and each tool in its own spot', () => {
  const farm = newGame()
  assert.equal(farm.fields[0].tool, 'none')
  const spots = spotsOf(farm, 0)
  assert.equal(spots.length, 8)
  assert.deepEqual(
    spots.map((s) => s.machine ?? s.tool?.tool ?? ''),
    ['tractor-1', 'harvester-grain', 'cultivator', 'seeder', 'sprayer', '', '', ''],
  )
  consistent(farm)
  assert.equal(resetFarm(farm).fields[0].tool, 'none')
  const save = {
    name: 'A',
    createdAt: 1,
    lastPlayedAt: 1,
    progress: { farm, code: '', speed: 5, follow: true },
  }
  assert.deepEqual(parseFarm(JSON.stringify(save)).progress.farm, farm)
  const { parking: _, ...broken } = farm
  assert.throws(() =>
    parseFarm(JSON.stringify({ ...save, progress: { ...save.progress, farm: broken } })),
  )
})

test('older farms keep their attached tool', () => {
  const farm = withParking(initial())
  assert.equal(farm.fields[0].tool, 'cultivator')
  consistent(farm)
})

test('the yard grows with purchases and follows transfers', () => {
  let farm = rich()
  farm = { ...farm, served: ['bakery', 'stand'] }
  farm = purchase(farm, 0, 'field')
  assert.equal(farm.fields[1].tool, 'none')
  for (const kind of harvesterIds.slice(1)) farm = buyHarvester(farm, kind)
  for (let i = 0; i < MAX_EXTRA_MACHINES; i++) farm = buyMachine(farm, 'a84', 0)
  consistent(farm)
  farm = plan(plan(farm, 'park', '4', 0).state, 'attach', '', 0).state
  consistent(farm)
  const extra = machines(farm).find((m) => !m.primary).id
  farm = transferTractor(farm, extra, 1)
  assert.equal(yardOf(farm, 1).tools.length, 6)
  consistent(farm)
  farm = transferTractor(farm, 'tractor-1', 1)
  consistent(farm)
})

const scripts = {
  python: {
    trip: `assert tractor.tool is None and tractor.spot.number == 1 and tractor.is_parked
assert len(parking.all) == 8 and parking.get(2).machine == "harvester-grain"
spot = parking.get(4)
assert spot.number == 4 and spot.tool == Attachment.Seeder and not spot.is_free
tractor.move(spot)
tractor.attach()
assert tractor.tool == Attachment.Seeder and spot.tool is None
tractor.drive_to_field()
assert tractor.spot is None and parking.get(4).is_free
tractor.move(parking.get(7))
tractor.detach(Attachment.Seeder)
tractor.park(6)
print(parking.get(7).tool, tractor.spot)`,
    out: 'seeder Spot 6',
    drive: 'tractor.drive_to_field()\ntractor.move("right")\ntractor.work()',
    move: (n) => `tractor.move(parking.get(${n}))`,
    harvester: 'harvester.park(parking.get(8))\nprint(harvester.spot.number)',
  },
  typescript: {
    trip: `const check = (ok) => { if (!ok) throw Error("check failed") }
check(tractor.tool === null && tractor.spot.number === 1 && tractor.isParked)
check(parking.all.length === 8 && parking.get(2).machine === "harvester-grain")
const spot = parking.get(4)
check(spot.number === 4 && spot.tool === Attachment.Seeder && !spot.isFree)
tractor.move(spot)
tractor.attach()
check(tractor.tool === Attachment.Seeder && spot.tool === null)
tractor.driveToField()
check(tractor.spot === null && parking.get(4).isFree)
tractor.move(parking.get(7))
tractor.detach(Attachment.Seeder)
tractor.park(6)
print(parking.get(7).tool, tractor.spot)`,
    out: 'seeder Spot 6',
    drive: 'tractor.driveToField(); tractor.move("right"); tractor.work()',
    move: (n) => `tractor.move(parking.get(${n}))`,
    harvester: 'harvester.park(parking.get(8)); print(harvester.spot.number)',
  },
}

function job(farm, programs, id, name, code, language) {
  return createFleetFile(
    farm,
    programs,
    { role: 'machine', machineId: id },
    language,
    name,
    code,
    false,
  )
}

for (const language of ['python', 'typescript']) {
  const s = scripts[language]
  const run = (code, farm = newGame(), options = {}) =>
    compilePlan(runners, code, farm, { language, fromGarage: true, ...options })

  test(language + ' fetches a tool and leaves it in any free spot', () => {
    const steps = run(s.trip)
    assert.deepEqual(said(steps), [s.out])
    assert.deepEqual(
      steps.map((x) => x.kind),
      ['park', 'attach', 'drive', 'park', 'detach', 'park', 'print'],
    )
    const after = end(steps)
    assert.equal(after.fields[0].minutes, 4 + 8 + 8)
    consistent(after)
  })

  test(language + ' explains refused yard moves', () => {
    assert.throws(() => run(s.drive), /No tool attached/)
    assert.throws(() => run(s.move(2)), /Spot 2 is taken/)
    assert.throws(() => run('tractor.park(9)'), /from 1 to 8/)
    assert.throws(() => run('tractor.attach()'), /nothing to attach/)
    assert.throws(() => run('tractor.detach()'), /no tool to detach/)
    const held = s.move(3) + '\ntractor.attach()\n'
    assert.throws(() => run(held + s.move(4)), /Detach your cultivator/)
    assert.throws(() => run(held + 'tractor.detach(Attachment.Seeder)'), /cultivator attached/)
  })

  test(language + ' tools can only be taken from the spot the tractor stands in', () => {
    assert.throws(() => run('parking.find(Attachment.Seeder)'))
    assert.throws(() => run('print(parking.free.number)'))
    assert.throws(() => run('tractor.attach(Attachment.Cultivator)'), /takes no tool/)
    assert.throws(() => run(s.move(3) + '\ntractor.attach(Attachment.Cultivator)'), /takes no tool/)
    assert.throws(() => run('tractor.attach(Attachment.Harvester)'), /cannot attach a harvester/)
    assert.throws(() => run(s.move(7) + '\ntractor.attach()'), /Spot 7 has nothing to attach/)
    assert.throws(() => run(s.move(3) + '\ntractor.attach()\ntractor.attach()'), /already attached/)
    // Whatever is in the spot gets attached.
    assert.equal(end(run(s.move(5) + '\ntractor.attach()')).fields[0].tool, 'sprayer')
  })

  test(language + ' bundled scripts use fixed spots and keep tools in place', () => {
    const farm = newGame()
    const samples = farmSamples(farm, language)
    const extra = [
      forFarm(farm, plantingScript('wheat', false, language, farm.fields[0]), language),
      forFarm(farm, careScript('clear', language), language),
    ]
    for (const code of [...Object.values(samples), ...extra])
      assert.doesNotMatch(code, /tractor\.attach\([^)]|Attachment\.Harvester/)
    for (const name of [
      'Daily routine',
      'Farm manager',
      'Prepare for events',
      'Automate three seasons',
      'Full season',
    ]) {
      let now = farm
      for (let day = 0; day < 3; day++) {
        now = end(run(samples[name] + '\nfarm.wait(1)', now))
        consistent(now)
        assert.deepEqual(toolSpots(now, 0), toolSpots(farm, 0), name)
      }
      assert.ok(now.harvests > 0, name)
    }
    for (const code of extra) end(run(code, farm))
    // A suggestion still works when another tool is attached.
    const held = end(run(s.move(5) + '\ntractor.attach()'))
    const after = end(run(mission(held, 0, language).code, held))
    assert.ok(after.fields[0].rows.every((r) => r.state === 'tilled'))
    assert.deepEqual(toolSpots(after, 0), toolSpots(farm, 0))
  })

  test(language + ' a harvester can change spots and free one for the tractor', () => {
    const farm = newGame()
    const programs = job(farm, [], 'harvester-grain', 'Shift', s.harvester, language)
    const steps = run('machines.harvester("grain").run("Shift")\ntractor.park(2)', farm, {
      programs,
    })
    assert.deepEqual(said(steps), ['8'])
    const after = timeline(farm, steps).at(-1).step.state
    assert.deepEqual(yardOf(after, 0).spots, { 'tractor-1': 1, 'harvester-grain': 7 })
    consistent(after)
  })

  test(language + ' the starter and suggestions pick up and return tools', () => {
    let farm = newGame()
    const { editor, programs } = freshScripts(farm, language)
    for (let i = 0; i < 2; i++) {
      farm = end(run(editor.code, farm, { programs }))
      assert.ok(farm.fields[0].rows.every((r) => r.state === 'tilled'))
      assert.equal(farm.fields[0].tool, 'none')
    }
    assert.match(programs[0].code, /parking\.get\(3\)/)
    assert.match(mission(newGame(), 0, language).code, /parking\.get\(3\)/)
    for (const state of ['growing']) {
      const { code } = mission(farm, 0, language)
      assert.match(code, /parking\.get\(4\)/)
      assert.equal(rowReport(farm, farm.fields[0], 3).blocker, '')
      farm = end(run(code, farm))
      assert.ok(farm.fields[0].rows.every((r) => r.state === state))
      assert.equal(farm.fields[0].tool, 'none')
      consistent(farm)
    }
    const old = freshScripts(initial(), language)
    const upgraded = initialScripts(newGame(), { ...old.editor, programs: old.programs })
    assert.equal(upgraded.programs[0].code, tractorStarter(language, farm))
  })

  test(language + ' generated scripts cope with full storage and other held tools', () => {
    const full = newGame()
    full.stock.wheat = 24
    for (const row of full.fields[0].rows)
      Object.assign(row, { state: 'ripe', crop: 'wheat', readyDay: 1 })
    const managed = run(farmSamples(full, language)['Farm manager'], full)
    assert.deepEqual(
      managed.filter((x) => x.error).map((x) => x.message),
      [],
    )
    assert.ok(end(managed).harvests > 0)

    const old = initial()
    old.fields[0].tool = 'harvester'
    const upgraded = withParking(old)
    assert.equal(upgraded.fields[0].tool, 'none')
    assert.ok(
      end(run(mission(upgraded, 0, language).code, upgraded)).fields[0].rows.every(
        (r) => r.state === 'tilled',
      ),
    )

    const { programs } = wheatRotation(newGame(), [], 0, language, true)
    const water = programs.find((p) => p.name === 'Water')
    const held = end(run(s.move(4) + '\ntractor.attach()'))
    const after = end(
      run(water.code, held, { program: water, programs, machineId: 'tractor-1' }),
      held,
    )
    assert.equal(after.fields[0].tool, 'seeder')
  })

  test(language + ' the wheat rotation and shared tools survive parallel playback', () => {
    let farm = buyMachine(rich(), 'a84', 0)
    const extra = machines(farm).find((m) => !m.primary).id
    const { name, programs } = wheatRotation(farm, [], 0, language, true)
    const program = programs.find((p) => p.name === name)
    farm = end(run(program.code, farm, { program, programs }))
    assert.ok(farm.fields[0].rows.every((r) => r.state === 'growing'))
    consistent(farm)
    // The second tractor takes the spot the first one left.
    const code = (body) => body.join('\n')
    const [x, y] = spotsOf(farm, 0)
      .filter((p) => p.free)
      .map((p) => p.index + 1)
    const home = yardOf(farm, 0).spots[extra] + 1
    const [one, two] = yardOf(farm, 0)
      .tools.filter((t) => t.tool === 'sprayer')
      .map((t) => t.spot + 1)
    let files = job(
      farm,
      [],
      'tractor-1',
      'A',
      code([s.move(x), s.move(one), 'tractor.attach()', s.move(y)]),
      language,
    )
    files = job(
      farm,
      files,
      extra,
      'B',
      code([s.move(x), s.move(two), 'tractor.attach()', 'tractor.detach()', s.move(home)]),
      language,
    )
    const steps = run(`machines.tractor().run("A")\nmachines.tractor("${extra}").run("B")`, farm, {
      programs: files,
    })
    for (const clip of timeline(farm, steps)) consistent(clip.step.state)
  })
}

test('the scene shows parked tools and drives between spots', () => {
  const farm = moveMachine(newGame(), 0, 'harvester-grain', '8').farm
  const view = (f) => ({
    ...f.fields[0],
    ownedHarvesters: f.ownedHarvesters,
    awayHarvesters: [],
    yard: yardOf(f, 0),
  })
  const idle = sceneTraffic(view(farm))
  assert.deepEqual(idle.units[0].bay, tractorSlot(0))
  assert.deepEqual(idle.parked[0].bay, parkingSlot(7))
  assert.equal(idle.tools.length, 3)
  const there = plan(farm, 'park', '3', 1).state
  const take = plan(there, 'attach', '', 2)
  assert.equal(sceneTraffic(view(there), take, 0.2).tools.length, 3)
  assert.equal(sceneTraffic(view(there), take, 0.8).tools.length, 2)
  for (let a = 0; a < 8; a++)
    for (let b = 0; b < 8; b++) {
      if (a === b) continue
      const f = farm.fields[0]
      const path = drivePath(f, f, false, parkingSlot(a), parkingSlot(b))
      for (const [t, spot] of [
        [0, a],
        [1, b],
      ]) {
        const p = path.at(t).pose
        assert.ok(Math.hypot(p.x - parkingSlot(spot).x, p.z - parkingSlot(spot).z) < 1e-6)
      }
    }
})
