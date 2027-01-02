import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { initial, newField, dispatchHarvester, plan } from '../src/game/farm.ts'
import { farmModels } from '../src/game/farmModels.ts'
import { awayMachines, drivePath, entrance, gap, random } from '../src/game/fieldWorld.ts'
import { fieldTractors } from '../src/game/fieldTractor.ts'
import { fieldVehicles } from '../src/game/fieldVehicles.ts'
import { harvesterIds, intake } from '../src/game/harvesters.ts'
import { vehicleAt } from '../src/game/fieldCamera.ts'
import { sceneTraffic } from '../src/game/machineScene.ts'
import { buyMachine, machines, machineView, MAX_EXTRA_MACHINES } from '../src/game/machines.ts'
import { equipmentYard, parkingBay } from '../src/game/parking.ts'
import { createParking } from '../src/game/parkingModels.ts'

const ready = () => ({ ...initial(), balance: 100000 })

function fieldFor(farm, field = 0, activities = []) {
  const roster = machines(farm)
  return {
    ...farm.fields[field],
    machines: roster,
    tractorPoses: Object.fromEntries(
      roster
        .filter((m) => m.fieldId === field)
        .map((m) => [m.id, machineView(farm, m.id, field).fields[field]]),
    ),
    ownedHarvesters: farm.ownedHarvesters,
    awayHarvesters: awayMachines(farm, field, activities),
  }
}

function close(a, b) {
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-6)
  assert.ok(Math.cos(a.angle - b.angle) > 1 - 1e-6)
}

test('spare units have distinct bays, with connected drive, return and shuttle paths', () => {
  let farm = { ...ready(), ownedHarvesters: [...harvesterIds] }
  for (let i = 0; i < MAX_EXTRA_MACHINES; i++)
    farm = buyMachine(farm, i % 2 === 0 ? 'grain' : 'a84', 0)
  const roster = machines(farm)
  const { homes, rows } = equipmentYard(farm.ownedHarvesters, roster, 0)
  const apron = createParking(random(112))
  apron.show(rows)
  assert.equal(
    apron.rows.filter((r) => r.visible).length,
    Math.ceil((harvesterIds.length + MAX_EXTRA_MACHINES) / 2),
  )
  const all = [...harvesterIds.map(parkingBay), ...homes.values()]
  assert.equal(
    new Set(all.map(({ x, z }) => [x, z].join())).size,
    harvesterIds.length + MAX_EXTRA_MACHINES,
  )
  for (const [id, bay] of homes) {
    const unit = roster.find((m) => m.id === id)
    const home = {
      ...farm.fields[0],
      ...(unit.kind === 'harvester' && { activeHarvester: unit.model, tool: 'harvester' }),
    }
    const gate = { ...home, last: 'entrance', facesRight: true }
    const out = drivePath(home, gate, false, bay)
    close(out.at(0).pose, bay)
    close(out.at(1).pose, entrance)
    const back = drivePath(gate, home, false, bay)
    close(back.at(0).pose, entrance)
    close(back.at(1).pose, bay)
    if (unit.kind === 'tractor') {
      const shuttle = drivePath(home, home, true, bay)
      close(shuttle.at(0).pose, bay)
      close(shuttle.at(1).pose, bay)
    }
  }
  apron.show(1)
  assert.equal(apron.rows.filter((r) => r.visible).length, 1)
})

test('sending a duplicate grain combine away leaves the original in its own bay', () => {
  const farm = buyMachine(ready(), 'grain', 0)
  farm.fields.push(newField(1))
  Object.assign(farm.fields[1].rows[0], { crop: 'wheat', state: 'ripe' })
  const spare = machines(farm).find((m) => !m.primary)
  const trip = dispatchHarvester(farm, 1, 'grain')
  for (const action of trip) {
    const active = [{ step: { ...action, machineId: spare.id }, progress: 0.5 }]
    const other = sceneTraffic(fieldFor(farm, 0, active), undefined, 0, active)
    assert.deepEqual(
      other.parked.map((p) => p.id),
      ['harvester-grain'],
    )
    const here = sceneTraffic(fieldFor(farm, 1, active), active[0].step, 0.5, active)
    assert.deepEqual(
      here.parked.map((p) => p.id),
      ['harvester-grain'],
    )
    assert.ok(here.units.some((u) => u.id === spare.id))
  }
})

async function loadVehicles(scene) {
  const load = async (name) => {
    const file = await readFile(new URL('../public/models/' + name + '.glb', import.meta.url))
    return (await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '')).scene
  }
  const contact = () => new T.Mesh()
  const create = fieldTractors(
    await load('a84'),
    await load('tractors'),
    await load('implements'),
    farmModels(random(501)),
    contact,
  )
  return fieldVehicles(scene, create, contact, new T.MeshLambertMaterial())
}

test('wide implements unfold over both rows during work and fold on return', async () => {
  const scene = new T.Scene()
  const vehicles = await loadVehicles(scene)
  for (const [tool, stage, partName] of [
    ['cultivator', 'soil', 'Cage_roller'],
    ['seeder', 'tilled', 'Seeder'],
    ['seeder', 'soil', 'openers'],
    ['sprayer', 'growing', 'boom'],
  ]) {
    const farm = initial()
    const field = farm.fields[0]
    Object.assign(field, { wide: true, tool, drill: partName === 'openers' })
    for (const row of field.rows) {
      row.state = stage
      if (stage === 'growing') Object.assign(row, { crop: 'wheat', moisture: 10 })
    }
    const gate = plan(farm, 'drive', '', 1).state
    const start = plan(gate, 'move', '1', 2).state
    const moved = plan(start, 'move', 'right', 3).state
    const work = plan(moved, 'work', 'current', 4)
    const park = plan(work.state, 'park', '', 5)

    function boundsAt(before, step, t) {
      vehicles.draw(fieldFor(before), step, t, [], 1, false)
      scene.updateMatrixWorld(true)
      const bounds = new T.Box3()
      let mist = 0
      scene.traverseVisible((part) => {
        if (part.name === partName) bounds.expandByObject(part, true)
        if (part.name === 'mist') mist++
      })
      assert.equal(mist, tool === 'sprayer' && step === work && t > 0 ? 3 : 0)
      return bounds
    }
    assert.ok(boundsAt(start, work, 0).max.y > 4, partName)
    const down = boundsAt(start, work, 0.9)
    assert.ok(down.max.y < 3, partName)
    assert.ok(Math.abs(down.min.z - 0.5 * gap) < 0.15, partName)
    assert.ok(Math.abs(down.max.z - 2.5 * gap) < 0.15, partName)
    assert.ok(boundsAt(work.state, park, 1).max.y > 4, partName)
  }
})

test('each simultaneous job drives its own model, wheels, implement and strip of ground', async () => {
  const scene = new T.Scene()
  const vehicles = await loadVehicles(scene)
  const farm = buyMachine(buyMachine(ready(), 'a84', 0), 'grain', 0)
  const field = fieldFor(farm)
  const spareTractor = field.machines.find((m) => m.kind === 'tractor' && !m.primary).id
  const spareCombine = field.machines.find((m) => m.kind === 'harvester' && !m.primary).id
  const draw = (actions = [], id) => {
    const frame = vehicles.draw(
      { ...field, selectedMachineId: id },
      actions[0]?.step,
      actions[0]?.progress,
      actions,
      1,
      false,
    )
    scene.updateMatrixWorld(true)
    return frame
  }
  function body(id) {
    const object = [...vehicles.roots].find(([, unit]) => unit === id)?.[0]
    assert.ok(object?.visible, id)
    return object
  }
  function work(id, row, tool, progress) {
    const from = {
      ...field,
      tool,
      last: row,
      position: 0,
      facesRight: true,
      ...(tool === 'harvester' && { activeHarvester: 'grain' }),
    }
    const to = { ...from, position: 1, distance: 8 }
    const step = {
      kind: 'work',
      field: 0,
      state: farm,
      vehicle: { from, to },
      machineId: id,
      worked: [row],
      section: 0,
    }
    return { step, progress, line: 0 }
  }
  close(
    draw().pose,
    equipmentYard(farm.ownedHarvesters, field.machines, 0, 'tractor-1').homes.get('tractor-1'),
  )
  const homeGrain = body('harvester-grain')
  const homeSpare = body(spareCombine)
  assert.notEqual(homeGrain, homeSpare)
  assert.ok(!homeGrain.position.equals(homeSpare.position))
  close(draw([], spareCombine).pose, { ...homeSpare.position, angle: -homeSpare.rotation.y })
  const passes = [
    work('harvester-grain', 3, 'harvester', 0.25),
    work('tractor-1', 1, 'cultivator', 0.5),
    work(spareTractor, 0, 'seeder', 0.75),
    work(spareCombine, 5, 'harvester', 0.9),
  ]
  const frame = draw(passes, spareTractor)
  assert.equal(frame.working.size, 4)
  assert.equal(frame.focus.id, spareTractor)
  assert.equal(frame.pose.z, 0)
  assert.equal(frame.pose.x, 4 + 6)
  const first = body('tractor-1'),
    second = body(spareTractor)
  assert.notEqual(first, second)
  assert.equal(frame.target, second)
  const camera = new T.OrthographicCamera(-35, 35, 35, -35, 0.1, 240)
  camera.position.set(20, 66, 2.5 * gap)
  camera.lookAt(20, 0, 2.5 * gap)
  camera.updateMatrixWorld()
  for (const [object, id] of vehicles.roots) {
    const point = object.getWorldPosition(new T.Vector3()).project(camera)
    const hit = vehicleAt(camera, new T.Vector2(point.x, point.y), [...vehicles.roots.keys()])
    assert.equal(vehicles.roots.get(hit), id)
  }
  assert.equal(first.position.z, gap)
  assert.equal(first.position.x, 4 + 4)
  assert.ok(first.getObjectByName('Cultivator').visible && !first.getObjectByName('Seeder').visible)
  assert.ok(
    second.getObjectByName('Seeder').visible && !second.getObjectByName('Cultivator').visible,
  )
  assert.notEqual(
    first.getObjectByName('WheelFrontL').rotation.z,
    second.getObjectByName('WheelFrontL').rotation.z,
  )
  const grainPosition = body('harvester-grain').getWorldPosition(new T.Vector3())
  assert.equal(grainPosition.z, 3 * gap)
  assert.ok(Math.abs(grainPosition.x + intake('grain') - 2) < 1e-6)
  assert.equal(body(spareCombine).getWorldPosition(new T.Vector3()).z, 5 * gap)
  assert.equal(homeSpare, body(spareCombine))
  assert.equal(scene.children.filter((m) => m instanceof T.Points && m.visible).length, 4)
  // Tracking another machine during the same frame leaves the other poses intact.
  assert.equal(draw(passes, 'harvester-grain').focus.id, 'harvester-grain')
  assert.equal(first, body('tractor-1'))
  assert.ok(grainPosition.equals(homeGrain.getWorldPosition(new T.Vector3())))
  draw()
  assert.equal(homeGrain, body('harvester-grain'))
  assert.equal(homeSpare, body(spareCombine))
  assert.equal(scene.children.filter((m) => m instanceof T.Points && m.visible).length, 0)
})
