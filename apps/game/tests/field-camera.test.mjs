import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, BoxGeometry, Group, Mesh, Texture, Vector2, Vector3 } from 'three'
import { fieldCamera, vehicleAt } from '../src/game/fieldCamera.ts'
import { sunriseCamera } from '../src/game/sunrise.ts'

function setup(overview = false, clientWidth = 960, clientHeight = 800, release) {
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
      rows: 6,
      west: -43,
      east: 61,
      south: 56,
    }),
    release,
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

// The combine waits in the yard, facing the other way.
function tour(...args) {
  const scene = setup(...args)
  const { controls, tractor } = scene
  const harvester = new Group()
  harvester.position.set(-14, 0, 16)
  for (const [machine, size, x] of [
    [tractor, [6.4, 3.1, 2.8], -1.42],
    [harvester, [7, 3.9, 4.6], 0],
  ]) {
    const body = new Mesh(new BoxGeometry(...size))
    body.position.set(x, size[1] / 2, 0)
    machine.add(body)
    machine.updateMatrixWorld()
  }
  const { camera, orbit } = controls
  return {
    ...scene,
    harvester,
    land() {
      controls.animate(0)
      assert.equal(controls.animate(60_000), false)
    },
    shot: () =>
      [
        ...camera.position.toArray(),
        ...orbit.target.toArray(),
        camera.zoom,
        camera.view?.enabled ? camera.view.offsetY : 0,
      ].map((n) => Math.round(n * 1e6) / 1e6),
  }
}

test('the tour fits each machine between the panels on desktop, laptop and phone', () => {
  for (const [width, height, clear] of [
    [936, 900, [0.06, 0.57]],
    [832, 720, [0.08, 0.48]],
    [390, 502, [0.36, 0.78]],
  ]) {
    const { controls, tractor, harvester, land } = tour(false, width, height)
    const sky = sunriseCamera(new Texture())
    for (const machine of [tractor, harvester]) {
      controls.showcase(machine, { clear, opening: machine === tractor })
      land()
      const lens = controls.perspective(sky)
      lens.updateMatrixWorld()
      const { min, max } = new Box3().setFromObject(machine)
      for (const x of [min.x, max.x])
        for (const y of [min.y, max.y])
          for (const z of [min.z, max.z]) {
            const corner = new Vector3(x, y, z).project(lens)
            const down = (1 - corner.y) / 2
            assert.ok(Math.abs(corner.x) < 1, `too wide for ${width}×${height}`)
            assert.ok(down > clear[0] && down < clear[1], `${down} at ${width}×${height}`)
          }
    }
  }
})

test('the tour returns to the view the player had before', () => {
  for (const mode of ['free', 'follow', 'overview', 'overhead']) {
    const { controls, tractor, harvester, land, shot } = tour()
    controls.view(mode)
    controls.orbit.rotateLeft(0.3)
    controls.view('in')
    const before = shot()
    const { orthographic } = controls
    controls.showcase(tractor, { clear: [0.1, 0.5], opening: true })
    controls.animate(0)
    controls.animate(300)
    controls.showcase(harvester, { clear: [0.1, 0.5] })
    land()
    assert.notDeepEqual(shot(), before)
    controls.showcase(tractor, { follow: true })
    land()
    controls.showcase()
    land()
    assert.deepEqual(shot(), before, mode)
    assert.equal(controls.mode, mode)
    assert.equal(controls.orthographic, orthographic)
  }
})

test('the player can take the camera back at any point in the tour', () => {
  for (const move of [
    ({ orbit }) => orbit.pan(40, 30),
    ({ orbit }) => orbit.rotateLeft(0.4) ?? orbit.update(),
    ({ view }) => view('in'),
    ({ view }) => view('overview'),
    ({ update }) => update(1, false, true),
  ]) {
    const { controls, tractor, shot } = tour()
    controls.showcase(tractor, { clear: [0.1, 0.5] })
    controls.animate(0)
    controls.animate(300)
    move(controls)
    const chosen = shot()
    assert.equal(controls.animate(900), false)
    assert.deepEqual(shot(), chosen)
  }
})

test('taking over on the way back keeps the view and straightens the lens', () => {
  for (const move of [
    ({ orbit }) => orbit.pan(40, 30),
    ({ view }) => view('in'),
    ({ select }, machine) => select(machine, 300),
  ]) {
    const { controls, tractor, harvester, land } = tour()
    const { camera } = controls
    controls.showcase(tractor, { clear: [0.1, 0.5] })
    land()
    assert.ok(camera.view.offsetY > 0.1)
    controls.showcase()
    controls.animate(0)
    controls.animate(300)
    move(controls, harvester)
    const { zoom } = camera
    for (let now = 316; controls.animate(now); now += 16) assert.ok(now < 1200)
    assert.equal(camera.view.enabled, false)
    assert.equal(camera.zoom, zoom)
  }
})

test('a preset or another field chosen during the tour stays when it ends', () => {
  for (const choose of [({ view }) => view('overview'), ({ update }) => update(1, false, true)]) {
    const { controls, tractor, land, shot } = tour()
    controls.showcase(tractor, { clear: [0.1, 0.5] })
    land()
    choose(controls)
    const chosen = shot()
    controls.showcase()
    land()
    assert.deepEqual(shot(), chosen)
  }
})

test('the tour stays with a tractor that drives off and skips its flights for reduced motion', () => {
  const { controls, tractor, canvas } = tour()
  canvas.ownerDocument.defaultView = { matchMedia: () => ({ matches: true }) }
  controls.showcase(tractor, { follow: true })
  assert.equal(controls.animate(0), false)
  const start = controls.orbit.target.x
  tractor.position.x += 12
  controls.update(0, false, false)
  assert.ok(Math.abs(controls.orbit.target.x - start - 12) < 1e-8)
})

test('coach framing refits the six rows on resize until a player zooms', () => {
  const { controls, canvas } = setup()
  controls.view('rows')
  assert.ok(controls.orthographic)
  function checkCorners() {
    controls.camera.updateMatrixWorld()
    for (const x of [0, 40]) {
      for (const z of [-3.65, 40.15]) {
        const point = new Vector3(x, 0, z).project(controls.camera)
        assert.ok(Math.abs(point.x) < 0.9 && Math.abs(point.y) < 0.85)
      }
    }
  }
  checkCorners()
  Object.assign(canvas, { clientWidth: 360, clientHeight: 510 })
  controls.resize()
  checkCorners()
  controls.view('in')
  const chosen = controls.camera.zoom
  canvas.clientWidth = 720
  controls.resize()
  assert.equal(controls.camera.zoom, chosen)
})

test('tapping again or panning releases the editor target, zooming keeps it', () => {
  let released = 0
  const { controls, tractor } = setup(false, 960, 800, () => released++)
  controls.select(tractor, 0)
  controls.animate(500)
  controls.view('in')
  assert.equal(released, 0)
  controls.select(tractor)
  assert.equal(released, 1)
  controls.select(tractor, 0)
  controls.animate(500)
  controls.orbit.pan(45, 50)
  assert.equal(released, 2)
})
