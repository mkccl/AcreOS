import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import {
  Group,
  Line3,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  OrthographicCamera,
  Plane,
  PlaneGeometry,
  Texture,
  Vector3,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { sunriseCamera } from '../src/game/sunrise.ts'
import { tractorRig } from '../src/game/tractorRig.ts'
import { initial, plan, SECTIONS, STEP_LENGTH } from '../src/game/farm.ts'
import {
  drivePath,
  fitMeadow,
  garage,
  entrance,
  fromEntrance,
  fromGarage,
  harvestMachine,
  toGarage,
  gap,
  length,
  route,
  sectionSpans,
  tileTransform,
  tractorPose,
} from '../src/game/fieldWorld.ts'

test('the idle harvester uses the current crop and keeps its machine just after picking', () => {
  const field = initial().fields[0]
  field.last = 0
  Object.assign(field.rows[0], { previous: 'potato', crop: 'wheat', state: 'ripe' })
  Object.assign(field.rows[1], { previous: 'sugarcane', crop: 'cotton', state: 'ripe' })
  assert.equal(harvestMachine(field), 'grain')
  assert.equal(harvestMachine(field, 1), 'cotton')
  field.last = 1
  assert.equal(harvestMachine(field), 'cotton')
  Object.assign(field.rows[1], { previous: 'cotton', crop: null, state: 'soil' })
  assert.equal(harvestMachine(field), 'cotton')
  field.last = -1
  assert.equal(harvestMachine(field), 'grain')
})

test('the meadow fills the camera at maximum zoom out, including the near and far edges', () => {
  const map = new Texture()
  const ground = new Mesh(
    new PlaneGeometry(12, 12).rotateX(-Math.PI / 2),
    new MeshLambertMaterial({ map }),
  )
  ground.position.y = -0.055
  const plane = new Plane(new Vector3(0, 1, 0), -ground.position.y)
  const target = new Vector3(40, 1, 11 * gap)
  for (const [width, height, angle] of [
    [2000, 879, -0.56],
    [390, 844, Math.PI],
    [3440, 900, Math.PI / 2],
  ]) {
    const right = Math.max(18.9, (16.3 * width) / height) / 2
    const top = (right * height) / width
    const camera = new OrthographicCamera(-right, right, top, -top, 0.1, 350)
    camera.position.setFromSphericalCoords(83, 1.22, angle).add(target)
    camera.lookAt(target)
    camera.zoom = 0.075
    camera.updateProjectionMatrix()
    const sunrise = sunriseCamera(new Texture())
    const aspect = width / height
    for (const view of [
      () => camera,
      () => sunrise.follow(target, angle, 0.37, camera.zoom, aspect),
      // The tour shifts both lenses to keep a machine above its card.
      () => sunrise.follow(target, angle, 0.37, camera.zoom, aspect, aspect, 0.3),
      () => (camera.setViewOffset(1, 1, 0, 0.3, 1, 1), camera),
    ]) {
      const lens = view()
      lens.updateMatrixWorld()
      fitMeadow(lens, target, ground)
      for (const x of [-1, 1]) {
        for (const y of [-1, 1]) {
          const segment = new Line3(
            new Vector3(x, y, -1).unproject(lens),
            new Vector3(x, y, 1).unproject(lens),
          )
          const point = plane.intersectLine(segment, new Vector3())
          assert.ok(point, `camera clips the meadow at ${x},${y} in ${width}×${height}`)
          const local = ground.worldToLocal(point)
          assert.ok(Math.max(Math.abs(local.x), Math.abs(local.z)) <= 6, 'outside meadow')
        }
      }
      assert.equal(map.repeat.x, ground.scale.x)
      assert.equal(map.repeat.y, ground.scale.z)
    }
  }
})

test('tile corners follow the field through zoom, rotation and a change of aspect ratio', () => {
  for (const [width, height, zoom, eye] of [
    [375, 345, 0.14, [9, 95, 42]],
    [910, 834, 1, [-22, 55, 59]],
    [1280, 620, 0.6, [42, 18, -16]],
  ]) {
    const half = (10 * width) / height
    const camera = new OrthographicCamera(-half, half, 10, -10, 0.1, 350)
    camera.position.set(...eye)
    camera.lookAt(9, 0, 33)
    camera.zoom = zoom
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    const projection = new Matrix4().multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    )
    const [a, b, c, d, x, y] = tileTransform(projection, width, height)
    for (const row of [0, 1, 6, 12]) {
      for (const col of [0, 1, SECTIONS]) {
        const corner = new Vector3(col * STEP_LENGTH, 0, (row - 0.5) * gap).project(camera)
        assert.ok(Math.abs(x + a * col + c * row - ((1 + corner.x) * width) / 2) < 1e-6)
        assert.ok(Math.abs(y + b * col + d * row - ((1 - corner.y) * height) / 2) < 1e-6)
      }
    }
  }
})

test('a pass stops on its row and each explicit move ends at the next saved pose', () => {
  let farm = plan(initial(), 'drive', '', 1).state
  for (const [command, value] of [
    ['move', 'right'],
    ['work', '0'],
    ['move', 'down'],
    ['move', 'down'],
    ['move', 'left'],
    ['move', 'right'],
    ['move', 'up'],
    ['move', 'right'],
    ['work', '1'],
    ['move', 'up'],
  ]) {
    const before = farm.fields[0]
    farm = plan(farm, command, value, 1).state
    const after = farm.fields[0]
    const path = drivePath(before, after)
    const start = tractorPose(before)
    const end = tractorPose(after)
    for (let i = 0; i <= 100; i++) {
      const { pose, curvature } = path.at(i / 100)
      assert.ok(Number.isFinite(curvature))
      assert.ok(pose.z >= Math.min(start.z, end.z) - 1e-6)
      assert.ok(pose.z <= Math.max(start.z, end.z) + 1e-6)
      if (i === 0 || i === 100) {
        const target = i === 0 ? start : end
        assert.ok(Math.hypot(pose.x - target.x, pose.z - target.z) < 1e-6)
        assert.ok(Math.cos(pose.angle - target.angle) > 1 - 1e-6)
      }
    }
  }
})

test('a skipped strip stays untouched and only the active 8 m segment animates', () => {
  const row = { ...initial().fields[0].rows[0], progress: { sections: [0, 2] } }
  assert.deepEqual(sectionSpans(row, 3, 0.5), [
    { from: 0, to: 8, worked: true },
    { from: 8, to: 16, worked: false },
    { from: 16, to: 28, worked: true },
    { from: 28, to: 40, worked: false },
  ])
  assert.deepEqual(sectionSpans(row, 1, 0.5, true)[1], { from: 8, to: 12, worked: false })
})

test('tractors can turn into every single or paired row from either end of the field', () => {
  // Half steps include the centerlines used by wide implements.
  for (const right of [true, false]) {
    for (let from = 0; from <= 11; from += 0.5) {
      for (let to = 0; to <= 11; to += 0.5) {
        const start = { x: right ? length + 4 : -4, z: from * gap, angle: right ? 0 : Math.PI }
        const target = { x: right ? length - 4 : 4, z: to * gap, angle: right ? Math.PI : 0 }
        const path = route(start, target)
        const end = path.at(path.length)
        assert.ok(Math.hypot(end.x - target.x, end.z - target.z) < 1e-6)
        assert.ok(Math.cos(end.angle - target.angle) > 1 - 1e-6)
        let previous = start
        for (let n = 1; n <= 16; n++) {
          const point = path.at((path.length * n) / 16)
          const chord = Math.hypot(point.x - previous.x, point.z - previous.z)
          assert.ok(chord <= path.length / 16 + 1e-6, 'The path must be continuous through turns')
          previous = point
        }
      }
    }
  }
})

test('all bodies steer and roll on grounded axles without replacing the implement', async () => {
  const loader = new GLTFLoader()
  async function load(name) {
    const file = await readFile(new URL('../public/models/' + name + '.glb', import.meta.url))
    return (
      await loader.parseAsync(
        file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
        '',
      )
    ).scene
  }
  const rig = await load('a84')
  const cultivator = rig.getObjectByName('Cultivator')
  const { fleet, drive } = tractorRig(rig, await load('tractors'), new Group())
  assert.ok(cultivator)
  for (const model of ['compact', 'heavy', 'a84']) {
    const { body, engine, wheels, wheelbase } = fleet[model]
    drive(model, true, 12, 0.25)
    assert.equal(body.visible, true)
    assert.equal(engine.visible, true)
    assert.equal(Object.values(fleet).filter((t) => t.body.visible).length, 1)
    assert.ok(cultivator.visible && cultivator.parent.visible)
    assert.equal(wheels.length, 4)
    for (const { mount, wheel, front, radius } of wheels) {
      assert.ok(Math.abs(mount.position.y - radius + 0.012) < 1e-6)
      assert.equal(wheel.rotation.z, -12 / radius)
      assert.equal(mount.rotation.y, front ? -Math.atan(0.25 * wheelbase) : 0)
    }
    drive(model, false, 40, 0)
    assert.equal(engine.visible, false)
    assert.ok(wheels.every((w) => w.mount.rotation.y === 0))
  }
  assert.ok(fleet.compact.wheelbase < fleet.a84.wheelbase)
  assert.ok(fleet.heavy.wheelbase > fleet.a84.wheelbase)
})

test('garage trips connect both headlands and every row without cutting through crops', () => {
  function check(path, start, end) {
    const finish = path.at(path.length)
    assert.ok(Math.hypot(finish.x - end.x, finish.z - end.z) < 1e-6)
    assert.ok(Math.cos(finish.angle - end.angle) > 1 - 1e-6)
    let last = start
    for (let d = 0; d < path.length; d += 0.25) {
      const point = path.at(d)
      assert.ok(Math.hypot(point.x - last.x, point.z - last.z) <= 0.250001)
      assert.ok(Math.cos(point.angle - last.angle) > 0.997)
      if (point.x > 0 && point.x < length && point.z > -gap / 2)
        assert.ok(Math.abs(point.z - end.z) < 1e-6 && point.x <= 4)
      last = point
    }
  }
  check(fromGarage(), garage, entrance)
  check(toGarage(entrance), entrance, garage)
  for (let row = 0; row <= 11; row += 0.5) {
    const z = row * gap
    check(fromEntrance(z), entrance, { x: 4, z, angle: 0 })
    for (const x of [-4, length + 4]) {
      const start = { x, z, angle: x < 0 ? Math.PI : 0 }
      check(toGarage(start), start, garage)
    }
  }
})
