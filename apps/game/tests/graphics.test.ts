import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Texture, Vector3 } from 'three'
import { nightFrame } from '../src/game/overnight.ts'
import { sunriseCamera } from '../src/game/sunrise.ts'
import { acceleration, graphicsQuality } from '../src/game/graphics.ts'

test('WebGL availability alone does not imply hardware acceleration', () => {
  function detect(name?: string) {
    return acceleration({
      getExtension: () => (name ? { UNMASKED_RENDERER_WEBGL: 1 } : null),
      getParameter: () => name,
    } as unknown as WebGLRenderingContext)
  }
  assert.equal(detect('ANGLE (Google, Vulkan 1.3, SwiftShader Device (Subzero))'), 'software')
  assert.equal(detect('Mesa llvmpipe (LLVM 17.0.6, 256 bits)'), 'software')
  assert.equal(detect('ANGLE (Microsoft Basic Render Driver Direct3D11)'), 'software')
  assert.equal(detect('ANGLE (Intel, Intel(R) UHD Graphics)'), 'likely')
  assert.equal(detect('Apple M2'), 'likely')
  assert.equal(detect('WebKit WebGL'), 'unknown')
  assert.equal(detect(), 'unknown')
  assert.equal(
    acceleration({
      getExtension() {
        throw Error('blocked')
      },
    } as unknown as WebGLRenderingContext),
    'unknown',
  )
})

test('software rendering skips shadow maps from the first frame and bounds full-screen cost', () => {
  const software = graphicsQuality('software')
  const hardware = graphicsQuality('likely')
  assert.equal(software.shadows, false)
  assert.equal(hardware.shadows, true)
  assert.equal(hardware.ratio(800, 600, 1), 1)
  assert.equal(hardware.ratio(800, 600, 3), 1.5)
  assert.ok(software.ratio(800, 600, 2) < 1)
  assert.ok(3840 * 2160 * software.ratio(3840, 2160, 2) ** 2 <= 300001)
})

test('sustained slow movement reduces cost even when GPU information is hidden', () => {
  const quality = graphicsQuality('unknown')
  const ratio = () => quality.ratio(800, 600, 2)
  let time = 5000
  for (const delta of [0, 16, 200, 16, 16, 5000, 16])
    assert.equal(quality.sample((time += delta)), false)
  assert.equal(quality.shadows, true)
  for (let i = 0; i < 7; i++) assert.equal(quality.sample((time += 50)), false)
  quality.sample(0) // The tractor stopped.
  assert.equal(quality.sample((time += 60)), false)
  const before = ratio()
  for (let i = 0; i < 8; i++) quality.sample((time += 50))
  assert.equal(quality.shadows, false)
  assert.ok(ratio() < before)
  for (let i = 0; i < 50; i++) quality.sample((time += 100))
  const minimum = ratio()
  assert.ok(minimum > 0)
  assert.equal(quality.sample((time += 100)), false)
  assert.equal(ratio(), minimum)
})

test('the tractor stays in front of the haze and inside the follow camera at both zoom limits', () => {
  const view = sunriseCamera(new Texture())
  const tractor = new Vector3(24, 1, 21.9)
  for (const aspect of [0.5, 1, 2]) {
    for (const zoom of [0.075, 1, 2.3]) {
      const camera = view.follow(tractor, -0.6, 0, zoom, aspect)
      camera.updateMatrixWorld()
      const point = tractor.clone().project(camera)
      assert.ok([point.x, point.y, point.z].every((v) => Math.abs(v) < 1))
      assert.ok(camera.position.distanceTo(tractor) < view.fog.near)
    }
  }
})

test('the overnight camera moves in through sunset, moonrise and dawn', () => {
  const [evening, dusk, midnight, dawn, morning] = [0, 0.2, 0.5, 0.8, 1].map(nightFrame)
  const horizon = 0.5
  assert.ok(evening.sunY < dusk.sunY && dusk.sunY < horizon && midnight.sunY > horizon)
  assert.ok(evening.moonY > horizon && midnight.moonY < horizon && morning.moonY > horizon)
  assert.ok(morning.sunY < dawn.sunY && dawn.sunY < horizon && morning.sunX < evening.sunX)
  assert.equal(evening.night, 0)
  assert.ok(dusk.night > 0 && dusk.night < midnight.night)
  assert.ok(dawn.night < midnight.night && dawn.night > 0)
  assert.equal(morning.night, 0)
  assert.ok(evening.zoom < midnight.zoom && midnight.zoom < morning.zoom)
})
