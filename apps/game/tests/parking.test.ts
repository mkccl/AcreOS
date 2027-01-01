import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Group } from 'three'
import { dispatchHarvester, initial, SECTIONS, type Field } from '../src/game/farm.ts'
import {
  drivePath,
  awayMachines,
  entrance,
  fieldMachine,
  gap,
  garage,
  length,
  random,
  tractorPose,
  type Pose,
} from '../src/game/fieldWorld.ts'
import { harvesterFleet } from '../src/game/harvesterModels.ts'
import { harvesterIds, harvesterNames } from '../src/game/harvesters.ts'
import { aisleX, bayPitch, occupiedRows, parkingBay, yardEnd } from '../src/game/parking.ts'
import { createParking } from '../src/game/parkingModels.ts'

function close(a: Pose, b: Pose) {
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-6)
  assert.ok(Math.cos(a.angle - b.angle) > 1 - 1e-6)
}

test('each owned harvester fits between its own lines and faces the aisle', () => {
  const { rows } = createParking(random(112))
  assert.equal(occupiedRows([]), 0)
  assert.equal(occupiedRows(['grain']), 1)
  assert.equal(occupiedRows([...harvesterIds].reverse()), rows.length)
  const fleet = harvesterFleet(new Group(), () => {})
  fleet.show(undefined, undefined, true, harvesterIds)
  const used = new Set<string>()
  for (const kind of harvesterIds) {
    const { x, z, angle } = parkingBay(kind)
    assert.ok((aisleX - x) * Math.cos(angle) > 0)
    used.add([x, z].join())
    const body = fleet.parked.getObjectByName(harvesterNames[kind])!
    const bounds = new Box3().setFromObject(body, true)
    assert.ok(bounds.min.z > z - bayPitch / 2 && bounds.max.z < z + bayPitch / 2, kind)
    assert.ok(bounds.min.x > x - 5.2 && bounds.max.x < x + 5.2, kind)
    const row = occupiedRows([kind]) - 1
    assert.ok(new Box3().setFromObject(rows[row]).containsBox(bounds))
    assert.ok(bounds.max.z < yardEnd(row + 1))
  }
  assert.equal(used.size, harvesterIds.length)
})

test('the same bodies leave and return, excluding away machines and both legacy wide lanes', () => {
  const moving = new Group()
  const fleet = harvesterFleet(moving, () => {})
  const owned = ['grain', 'carrot', 'apple'] as const
  const parked = () => fleet.parked.children.filter((m) => m.visible)
  fleet.show(undefined, undefined, true, owned)
  const apple = fleet.parked.getObjectByName(harvesterNames.apple)!
  const home = apple.position.clone()
  assert.equal(parked().length, 3)
  const [lead, second] = fleet.show('apple', 'grain', false, owned, ['carrot'])
  assert.equal(lead.body, apple)
  assert.equal(parked().length, 0)
  assert.equal(second.body.position.z, -gap)
  fleet.show('grain', 'grain', true, owned)
  assert.equal(moving.children.filter((m) => m.visible).length, 2)
  assert.equal(parked().length, 2)
  assert.ok(apple.position.equals(home))
  fleet.show(undefined, undefined, true, ['grain', 'apple'], ['grain'])
  assert.deepEqual(parked(), [apple])
  assert.ok(moving.children.every((m) => !m.visible))
})

test('all bays connect to the entrance and both headlands without crossing occupied stalls or other rows', () => {
  for (const activeHarvester of harvesterIds) {
    const home = { ...initial().fields[0], activeHarvester }
    const bay = parkingBay(activeHarvester)
    close(tractorPose(home), bay)
    const gate: Field = { ...home, last: 'entrance', facesRight: true }
    close(tractorPose(gate), entrance)
    function check(before: Field, after: Field) {
      const path = drivePath(before, after)
      let last = tractorPose(before)
      close(path.at(0).pose, last)
      for (let i = 1; i <= 500; i++) {
        const { pose, curvature } = path.at(i / 500)
        const { x, z } = pose
        assert.ok(Math.hypot(x - last.x, z - last.z) < 0.8)
        assert.ok(Math.abs(curvature) <= 2 / gap + 1e-6)
        if (x < -30 && z > 7 && Math.abs(x - aisleX) > 7) assert.ok(Math.abs(z - bay.z) < 1.5)
        if (x < -16 && x > -31) assert.ok(z > -2 && z < 6.5)
        if (x > 0.001 && x < length - 0.001 && z > -gap / 2)
          assert.ok(Math.abs(z - Number(before.last) * gap) < 1e-6)
        last = pose
      }
      close(last, tractorPose(after))
      assert.ok(Math.abs(path.at(1).driven - path.rotationDistance) < 1e-6)
      if (after.last === -1) assert.ok(path.at(1).driven < path.at(0.99).driven)
    }
    check(home, gate)
    check(gate, home)
    for (const last of [0, 1, 11]) {
      for (const position of [0, 2, SECTIONS]) {
        for (const facesRight of [false, true]) check({ ...home, last, position, facesRight }, home)
      }
    }
  }
})

test('dedicated jobs use their own bay and cutting line while the tractor stays put', () => {
  const farm = initial()
  farm.ownedHarvesters.push('carrot')
  const field = farm.fields[0]
  Object.assign(field.rows[0], { crop: 'wheat', state: 'ripe' })
  Object.assign(field.rows[1], { crop: 'carrot', state: 'ripe' })
  const legacy: Field = { ...field, tool: 'harvester' }
  assert.equal(fieldMachine(legacy), 'grain')
  assert.equal(fieldMachine(legacy, undefined, farm.ownedHarvesters, ['grain']), undefined)
  assert.equal(fieldMachine(legacy, 1), 'carrot')
  close(tractorPose(legacy), parkingBay('grain'))
  const steps = dispatchHarvester(farm, 0, 'carrot')
  assert.equal(steps[0].kind, 'drive')
  assert.equal(steps.at(-1)?.kind, 'park')
  let previous = parkingBay('carrot')
  for (const step of steps) {
    const { from, to } = step.vehicle!
    assert.equal(fieldMachine(from), 'carrot')
    const path = drivePath(from, to)
    close(path.at(0).pose, previous)
    previous = path.at(1).pose
    close(previous, tractorPose(to))
    close(tractorPose(step.state.fields[0]), garage)
  }
  close(previous, parkingBay('carrot'))
})

test('the idle yard tracks another field from departure through parking', () => {
  const farm = initial()
  const east = structuredClone(farm.fields[0])
  east.id = 1
  farm.fields.push(east)
  Object.assign(east.rows[0], { state: 'ripe', crop: 'wheat', readyDay: 1 })
  const trip = dispatchHarvester(farm, 1, 'grain')
  for (const step of trip) {
    assert.deepEqual(awayMachines(farm, 0, [{ step }]), ['grain'])
    assert.deepEqual(awayMachines(farm, 1, [{ step }]), [])
  }
  assert.deepEqual(awayMachines(farm, 0, []), [])
  east.tool = 'harvester'
  assert.deepEqual(awayMachines(farm, 0, [{ step: { ...trip[0], vehicle: undefined } }]), ['grain'])
})
