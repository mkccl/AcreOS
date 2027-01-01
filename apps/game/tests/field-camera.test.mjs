import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, Group, Mesh, Texture, Vector2, Vector3 } from 'three'
import { fieldCamera, vehicleAt } from '../src/game/fieldCamera.ts'
import { sunriseCamera } from '../src/game/sunrise.ts'

function setup(overview = false, clientWidth = 960, clientHeight = 800) {
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: new EventTarget(),
    style: {},
    clientWidth,
    clientHeight,
  })
  const tractor = new Group()
  tractor.position.set(-23, 0, -12)
  tractor.rotation.y = Math.PI
  const modes = []
  const controls = fieldCamera(
    canvas,
    tractor,
    overview,
    (mode) => modes.push(mode),
    () => ({
      west: -43,
      east: 61,
      south: 56,
    }),
  )
  controls.resize()
  controls.update(0, false, false)
  controls.camera.updateMatrixWorld()
  return { controls, tractor, modes, canvas }
}

test('the camera stays free until a vehicle is selected and releases on pan', () => {
  const { controls, tractor, modes } = setup()
  const { orbit, camera } = controls
  const start = camera.position.clone()
  tractor.position.x += 8
  controls.update(0, false, false)
  assert.deepEqual(camera.position, start)
  orbit.pan(50, 20)
  assert.ok(camera.position.distanceTo(start) > 1)
  controls.select(tractor, 0)
  controls.animate(500)
  controls.view('in')
  orbit.rotateLeft(0.3)
  const locked = camera.position.clone()
  tractor.position.x += 8
  controls.update(0, false, false)
  assert.ok(camera.position.distanceTo(locked.add(new Vector3(8, 0, 0))) < 1e-8)
  assert.equal(camera.zoom, 1.25)
  orbit.pan(45, 50)
  const released = camera.position.clone()
  tractor.position.x += 8
  controls.update(0, false, false)
  assert.deepEqual(camera.position, released)
  assert.deepEqual(modes, ['follow', 'free'])
})

test('the selected machine can change, move between groups, or leave the field', () => {
  const { controls, tractor } = setup(true)
  const { orbit } = controls
  const other = new Group()
  const vehicle = new Group()
  const yard = new Group()
  yard.add(other)
  controls.select(tractor)
  assert.equal(controls.mode, 'follow')
  controls.select(other, 0)
  vehicle.add(other)
  vehicle.position.x = 29
  other.position.z = 7
  controls.update(0, false, false)
  controls.animate(500)
  assert.equal(orbit.target.x, 29)
  assert.equal(orbit.target.z, 7 - 0.42)
  controls.select(other)
  assert.equal(controls.mode, 'free')
  controls.select(other)
  other.visible = false
  controls.update(0, false, false)
  assert.equal(controls.mode, 'free')
  controls.view('follow')
  controls.update(1, false, true)
  assert.equal(controls.mode, 'free')
})

test('both lenses pick the nearest visible vehicle and ignore empty ground', () => {
  const { controls, tractor } = setup()
  const body = new Mesh(new BoxGeometry(3, 3, 2))
  body.position.y = 1.5
  tractor.add(body)
  tractor.updateMatrixWorld()
  const { camera, orbit } = controls
  const sunrise = sunriseCamera(new Texture())
  const center = body.getWorldPosition(new Vector3())
  for (const lens of [camera, sunrise.follow(orbit.target, -0.5, 0, 1, 1.2)]) {
    lens.updateMatrixWorld()
    const projected = center.clone().project(lens)
    const point = new Vector2(projected.x, projected.y)
    const closer = new Group()
    closer.add(new Mesh(new BoxGeometry(2, 2, 2)))
    closer.position.copy(center).lerp(lens.position, 0.3)
    closer.updateMatrixWorld()
    assert.equal(vehicleAt(lens, point, [tractor, closer]), closer)
    closer.visible = false
    assert.equal(vehicleAt(lens, point, [closer, tractor]), tractor)
    assert.equal(vehicleAt(lens, new Vector2(0.9, -0.9), [tractor]), undefined)
  }
})

test('folding the editor during playback keeps the chosen perspective, including mid-run edits', () => {
  const { controls, tractor, canvas } = setup(false, 540, 810)
  const { orbit, camera } = controls
  const sky = sunriseCamera(new Texture())
  function shot() {
    const lens = controls.perspective(sky)
    assert.equal(lens.aspect, canvas.clientWidth / canvas.clientHeight)
    return [
      lens.position.clone(),
      lens.quaternion.clone(),
      lens.fov,
      orbit.target.clone(),
      camera.zoom,
    ]
  }

  orbit.pan(75, 110)
  orbit.rotateLeft(0.7)
  controls.view('in')
  const before = shot()
  Object.assign(canvas, { clientWidth: 1440, clientHeight: 900 })
  controls.resize()
  tractor.position.x += 20
  controls.update(0, false, false)
  assert.deepEqual(shot(), before)

  orbit.pan(-130, 20)
  controls.view('out')
  const during = shot()
  assert.notDeepEqual(during, before)
  Object.assign(canvas, { clientWidth: 540, clientHeight: 810 })
  controls.resize()
  controls.update(0, false, false)
  assert.deepEqual(shot(), during)
})

test('custom overview and overhead framing survive playback and farm expansion', () => {
  for (const mode of ['overview', 'overhead']) {
    const { controls, canvas } = setup(false, 540, 810)
    const { camera, orbit } = controls
    controls.view(mode)
    orbit.pan(90, 40)
    orbit.rotateLeft(0.2)
    controls.view('in')
    const shot = () => [
      camera.position.clone(),
      camera.quaternion.clone(),
      orbit.target.clone(),
      camera.zoom,
      camera.top,
    ]
    const before = shot()
    for (const [width, height] of [
      [1440, 900],
      [540, 810],
    ]) {
      Object.assign(canvas, { clientWidth: width, clientHeight: height })
      controls.resize()
      controls.update(0, false, true)
      assert.deepEqual(shot(), before)
      assert.ok(Math.abs(camera.right / camera.top - width / height) < 1e-8)
    }
  }
})

test('using only the zoom button also keeps overview scale until another explicit fit', () => {
  const { controls } = setup(true, 540, 810)
  const fitted = controls.camera.zoom
  controls.view('in')
  const chosen = controls.camera.zoom
  assert.ok(chosen > fitted)
  controls.update(0, false, true)
  assert.equal(controls.camera.zoom, chosen)
  controls.view('overview')
  assert.equal(controls.camera.zoom, fitted)
})

test('switching vehicles eases toward the live position, then tracks without lag', () => {
  const { controls, tractor } = setup()
  const { camera, orbit } = controls
  controls.select(tractor, 0)
  controls.animate(500)
  controls.view('in')
  orbit.rotateLeft(0.7)
  const start = orbit.target.clone()
  const offset = camera.position.clone().sub(start)
  const next = new Group()
  next.position.x = start.x + 20
  controls.select(next, 500)
  assert.deepEqual(orbit.target, start)
  const progress = []
  for (const elapsed of [0, 110, 220, 330, 440]) {
    next.position.x += 1
    controls.update(0, false, false)
    assert.equal(controls.animate(500 + elapsed), elapsed < 440)
    progress.push((orbit.target.x - start.x) / (next.position.x - start.x))
    assert.ok(camera.position.clone().sub(orbit.target).distanceTo(offset) < 1e-8)
    assert.equal(camera.zoom, 1.25)
  }
  assert.equal(progress[0], 0)
  assert.ok(progress[1] > 0 && progress[1] < 0.25)
  assert.equal(progress[2], 0.5)
  assert.ok(progress[3] > 0.75 && progress[3] < 1)
  assert.equal(progress[4], 1)
  next.position.x += 5
  controls.update(0, false, false)
  assert.equal(orbit.target.x, next.position.x)
})

test('another click redirects a map transition from its current point and dragging cancels it', () => {
  const { controls, tractor } = setup(true)
  const { camera, orbit } = controls
  const zoom = camera.zoom
  controls.select(tractor, 0)
  controls.animate(180)
  const halfway = orbit.target.clone()
  const other = new Group()
  other.position.x = 35
  controls.select(other, 180)
  controls.animate(180)
  assert.ok(orbit.target.distanceTo(halfway) < 1e-8)
  controls.animate(300)
  assert.ok(orbit.target.x > halfway.x && orbit.target.x < other.position.x)
  assert.equal(controls.orthographic, true)
  assert.equal(camera.zoom, zoom)
  orbit.pan(50, 20)
  const released = orbit.target.clone()
  assert.equal(controls.mode, 'free')
  assert.equal(controls.animate(1000), false)
  controls.update(0, false, false)
  assert.deepEqual(orbit.target, released)
})

test('reduced motion selects the new vehicle immediately', () => {
  const { controls, canvas } = setup()
  canvas.ownerDocument.defaultView = { matchMedia: () => ({ matches: true }) }
  const other = new Group()
  other.position.x = 22
  controls.select(other, 0)
  assert.equal(controls.orbit.target.x, 22)
  assert.equal(controls.animate(0), false)
})

test('presets frame the active harvester while a direct click can still follow the tractor', () => {
  const { controls, tractor } = setup()
  const harvester = new Group()
  harvester.position.set(-13, 0, 0)
  controls.update(1, false, true, harvester)
  assert.equal(controls.mode, 'free')
  assert.equal(controls.orbit.target.x, -13)
  harvester.position.x = 8
  controls.update(1, false, false, harvester)
  assert.equal(controls.orbit.target.x, -13)
  controls.view('overhead')
  assert.equal(controls.orbit.target.x, 8)
  controls.view('follow')
  harvester.position.x = 16
  controls.update(1, false, false, harvester)
  assert.equal(controls.orbit.target.x, 16)
  controls.select(tractor, 0)
  controls.animate(500)
  const parked = controls.orbit.target.clone()
  harvester.position.x = 24
  controls.update(1, false, false, harvester)
  assert.deepEqual(controls.orbit.target, parked)
  assert.ok(Math.abs(parked.x - tractor.position.x) < 2)
})
