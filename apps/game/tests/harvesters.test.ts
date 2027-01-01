import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Box3, Group, Mesh } from 'three'
import { crops } from '../src/game/crops.ts'
import { initial, STEP_LENGTH } from '../src/game/farm.ts'
import { drivePath, gap, harvestMachine, tractorPose } from '../src/game/fieldWorld.ts'
import { harvesterFor, harvesterNames, intake, type Harvester } from '../src/game/harvesters.ts'
import { createHarvester, harvesterFleet } from '../src/game/harvesterModels.ts'

const kinds = Object.keys(harvesterNames) as Harvester[]

test('all crops dispatch a harvester with a field preview and a working mechanism', async () => {
  assert.deepEqual(new Set(crops.map((c) => harvesterFor[c])), new Set(kinds))
  const shapes = new Set<string>()
  for (const kind of kinds) {
    const preview = await readFile(
      new URL('../public/farm/harvesters/' + kind + '.webp', import.meta.url),
    )
    assert.equal(preview.toString('ascii', 8, 12), 'WEBP')
    const { body, drive } = createHarvester(kind)
    assert.equal(body.name, harvesterNames[kind])
    const parts: Mesh[] = []
    body.traverse((m) => {
      if (m instanceof Mesh) parts.push(m)
    })
    const tires = parts.filter((m) => m.name === 'Drive wheel')
    assert.ok(tires.length >= 4, kind)
    assert.ok(body.getObjectByName('Chassis'), kind)
    let triangles = 0
    for (const mesh of parts) {
      const { position, color, normal } = mesh.geometry.attributes
      for (const attr of [position, color, normal]) {
        assert.equal(attr.count, position.count)
        assert.ok(attr.array.every(Number.isFinite), kind)
      }
      triangles += position.count / 3
    }
    assert.ok(parts.length <= 18 && triangles < 10000, kind)
    const bounds = new Box3().setFromObject(body, true)
    assert.ok(Math.abs(bounds.min.y) < 0.02 && bounds.max.y < 4.8, kind)
    assert.ok(bounds.min.z > -gap / 2 && bounds.max.z < gap / 2, kind)
    shapes.add([...bounds.min.toArray(), ...bounds.max.toArray(), triangles].join())
    drive(0, 0, 0, false)
    const mechanisms = parts.filter((m) => m.name !== 'Drive wheel' && m.name !== 'Chassis')
    const transforms = () =>
      mechanisms.map((m) => {
        m.updateMatrix()
        return m.matrix.toArray()
      })
    const parked = transforms()
    drive(2, 0.2, 1, false)
    assert.deepEqual(transforms(), parked, kind + ' transport')
    assert.ok(tires.every((wheel) => wheel.rotation.z < 0))
    assert.ok(tires.some((wheel) => wheel.parent!.rotation.y > 0))
    drive(4, 0, 0, true)
    assert.notDeepEqual(transforms(), parked, kind + ' harvesting')
    assert.ok(tires.every((wheel) => wheel.parent!.rotation.y === 0))
  }
  assert.equal(shapes.size, kinds.length)
})

test('the cutting line follows each section in either direction and survives harvest', () => {
  for (const crop of crops)
    for (const forward of [true, false]) {
      const field = initial().fields[0]
      field.tool = 'harvester'
      field.last = 0
      field.position = forward ? 0 : 1
      field.facesRight = forward
      Object.assign(field.rows[0], { crop, state: 'ripe' })
      const kind = harvestMachine(field)
      assert.equal(kind, harvesterFor[crop])
      const after = { ...field, position: forward ? 1 : 0, distance: STEP_LENGTH }
      const path = drivePath(field, after)
      for (const t of [0, 0.25, 0.5, 1]) {
        const { pose, pass } = path.at(t)
        const cut = pose.x + Math.cos(pose.angle) * intake(kind)
        assert.ok(Math.abs(cut - STEP_LENGTH * (forward ? pass : 1 - pass)) < 1e-6, crop)
      }
      const parked = tractorPose(after)
      Object.assign(after.rows[0], { state: 'soil', previous: crop, crop: null })
      assert.equal(harvestMachine(after), kind)
      assert.deepEqual(tractorPose(after), parked)
    }
})

test('wide passes put an independent machine on each row with aligned pickups', () => {
  const parent = new Group()
  const fleet = harvesterFleet(parent, () => {})
  assert.equal(parent.children.length, 0)
  for (const forward of [true, false]) {
    for (const pair of [
      ['grain', 'grain'],
      ['apple', 'carrot'],
      ['corn', 'grape'],
    ] as const) {
      const [lead, other] = fleet.show(pair[0], pair[1], forward)
      assert.notEqual(lead, other)
      assert.equal(parent.children.filter((m) => m.visible).length, 2)
      assert.equal(lead.body.position.z, 0)
      assert.equal(other.body.position.z, forward ? gap : -gap)
      assert.equal(other.body.position.x + intake(pair[1]), intake(pair[0]))
      assert.equal(fleet.show(pair[1])[0].body.position.length(), 0)
      assert.equal(parent.children.filter((m) => m.visible).length, 1)
    }
  }
  assert.equal(parent.children.length, 6)
  fleet.show()
  assert.ok(parent.children.every((m) => !m.visible))
})
