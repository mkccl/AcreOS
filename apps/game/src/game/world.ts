import * as T from 'three'
import type { NightFrame } from './overnight'
import { sunriseView } from './sunrise'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { shuttleCapacity } from './logistics'
import { cropInfo } from './crops'
import { frostSafe } from './growing'
import { farmModels, openerRadius } from './farmModels'
import { industryModels, plantIds, type Plant } from './industryModels'
import { acceleration, graphicsQuality, type Acceleration } from './graphics'
import { tractorRig } from './tractorRig'
import { aisleX, bayOffset, firstBayZ, bayPitch, occupiedRows, yardEnd } from './parking'
import { createParking } from './parkingModels'
import { harvesterFleet } from './harvesterModels'
import { intake, type Harvester } from './harvesters'
import {
  position,
  sectionResult,
  SECTIONS,
  hasWide,
  SHIFT_MINUTES,
  shiftTime,
  type Field,
  type Row,
  type Step,
} from './farm'
import {
  garage,
  gap,
  length,
  harvestMachine,
  fieldMachine,
  random,
  drivePath,
  tractorPose,
  sectionSpans,
  tileTransform,
  fitMeadow,
} from './fieldWorld'
import { cropKit, headroom, produceColor, type Planting } from './cropVisuals'

const sat = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (t: number) => t * t * (3 - 2 * t)
// Each field has its own light, soil and scenery so a glance tells them apart.
const themes = [
  { soil: 0xffffff, meadow: 0xffffff, grass: 0xffffff, lane: 0xe6d6c6, light: 1 },
  { soil: 0xb3a49b, meadow: 0x9fc7a4, grass: 0x9ed3a0, lane: 0xb9aa9c, light: 1.18 },
  { soil: 0xffa982, meadow: 0xf7d694, grass: 0xffd98a, lane: 0xf0b48e, light: 1.3 },
]
export type View = 'overhead' | 'follow' | 'overview' | 'in' | 'out' | 'reset'
type SceneField = Field & {
  silo: boolean
  ownedHarvesters: Harvester[]
  awayHarvesters: Harvester[]
  // Products whose processing plants stand at the home farm.
  plants?: readonly string[]
  shipping?: boolean
  // Strikes tonight, so the field shows it all day.
  event?: 'frost' | 'gale'
}
export interface World {
  acceleration: Acceleration
  // True while driving to a row with the implement raised.
  draw: (field: SceneField, step?: Step, t?: number) => boolean
  view: (mode: View) => void
  overnight: (frame?: NightFrame) => void
  grid: (project?: (transform: number[]) => void) => void
  capture: () => string
  dispose: () => void
}
export async function makeWorld(
  canvas: HTMLCanvasElement,
  initial: SceneField,
  overview = false,
  sunriseEnabled = false,
): Promise<World> {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
  })
  const status = acceleration(renderer.getContext())
  const quality = graphicsQuality(status)
  renderer.shadowMap.enabled = quality.shadows
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-12, 12, 10, -10, 0.1, 350)
  const orbit = new OrbitControls(camera, canvas)
  orbit.minZoom = 0.075
  orbit.maxZoom = 2.3
  orbit.enablePan = false
  orbit.maxPolarAngle = 1.22
  orbit.minPolarAngle = 0.09
  const loader = new T.TextureLoader()
  const [gltf, bodies, equipment, farmyard, soil, tilled, panorama] = await Promise.all([
    new GLTFLoader().loadAsync('/models/a84.glb'),
    new GLTFLoader().loadAsync('/models/tractors.glb'),
    new GLTFLoader().loadAsync('/models/implements.glb'),
    new GLTFLoader().loadAsync('/models/farmyard.glb'),
    loader.loadAsync('/farm/soil.jpg'),
    loader.loadAsync('/farm/tilled.jpg'),
    sunriseEnabled ? sunriseView().catch(() => null) : null,
  ])
  for (const tex of [soil, tilled]) {
    tex.wrapS = tex.wrapT = T.MirroredRepeatWrapping
    tex.colorSpace = T.SRGBColorSpace
    tex.anisotropy = Math.min(
      status === 'software' ? 1 : 4,
      renderer.capabilities.getMaxAnisotropy(),
    )
  }
  const vehicle = new T.Group()
  const rig = gltf.scene
  scene.add(vehicle, rig)
  const tool = rig.getObjectByName('Cultivator')!
  const hitchY = tool.position.y
  const sun = new T.DirectionalLight(0xffedce, 3.04)
  const sunrise = sun.color.clone()
  const midday = new T.Color(0xfff6e2)
  const dusk = new T.Color(0xffbf89)
  const weatherLight = { frost: new T.Color(0xb9dcff), gale: new T.Color(0xa9b6bd) }
  sun.castShadow = quality.shadows
  sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, {
    top: 16,
    bottom: -16,
    left: -16,
    right: 16,
    near: 0.5,
    far: 90,
  })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.012
  sun.shadow.bias = -0.00013
  sun.shadow.radius = 1.5
  const ambient = new T.HemisphereLight(0xeff4ff, 0xd4cdcd, 1.16)
  scene.add(sun, sun.target, ambient)
  const rim = new T.DirectionalLight(0xcce6ff, 0.5)
  rim.position.set(-5, 5, -4)
  scene.add(rim)
  const rand = random(501)
  const { box, boxGeo, tank, boom, createOpeners, createYard, createBackdrop, createGarage } =
    farmModels(rand)
  const drill = equipment.scene.getObjectByName('Seeder')!
  // The Direct drill bolts onto the seeder, so its folding copies carry it too.
  drill.add(createOpeners())
  rig.add(drill)
  // Keep the tree lines outside the new service lanes and moisture probes.
  farmyard.scene.scale.setScalar(1.07)
  farmyard.scene.position.set(((1 - farmyard.scene.scale.x) * length) / 2, 0, -15)
  scene.add(farmyard.scene)
  farmyard.scene.traverse((m) => {
    if (m instanceof T.Mesh) m.castShadow = m.receiveShadow = true
  })
  const carrier = new T.Group()
  box(carrier, 0x36434a, -2.95, 0.78, 0, 1.24, 0.16, 3.08)
  const crates = Array.from({ length: shuttleCapacity }, (_, i) => {
    const crate = new T.Group()
    crate.position.set(-2.95, 0.86 + Math.floor(i / 3) * 0.74, ((i % 3) - 1) * 1.01)
    box(crate, 0x92512c, 0, 0.34, 0, 1.08, 0.68, 0.94)
    for (const y of [0.1, 0.55]) box(crate, 0xe7ac60, 0, y, 0, 1.12, 0.15, 0.98)
    carrier.add(crate)
    return crate
  })
  rig.add(tank, boom, carrier)
  // Wide implements are the same machines on half-width folding wings. Opened,
  // the three sections cover exactly two rows.
  // Only the middle section needs a hitch, so trim it from the outer frames.
  const outer = tool.clone()
  outer.getObjectByName('Cultivator_geometry')!.traverse((m) => {
    if (!(m instanceof T.Mesh)) return
    const geo = m.geometry.clone() as T.BufferGeometry
    const pos = geo.attributes.position,
      index = Array.from(geo.index!.array),
      kept: number[] = []
    for (let i = 0; i < index.length; i += 3) {
      const face = index.slice(i, i + 3)
      if (face.reduce((x, v) => x + pos.getX(v), 0) / 3 < -0.76) kept.push(...face)
    }
    geo.setIndex(kept)
    m.geometry = geo
  })
  const wings = [-1, 1].map((side) => {
    const hinge = new T.Group(),
      wing = new T.Group()
    hinge.position.set(0, 0.85, side * 3.64)
    wing.position.set(0, -0.85, side * 1.83)
    wing.scale.z = 0.5
    wing.add(outer.clone(), drill.clone(), boom.clone())
    hinge.add(wing)
    rig.add(hinge)
    return { hinge, wing, side }
  })
  const sections = [rig, ...wings.map((w) => w.wing)].map((g, i) => {
    const part = (name: string) => g.getObjectByName(name)!
    return {
      folds: i > 0,
      tool: part('Cultivator'),
      drill: part('Seeder'),
      openers: part('openers'),
      discs: [part('Openers_front'), part('Openers_rear')],
      boom: part('boom'),
      roller: part('Cage_roller'),
      mist: part('mist'),
    }
  })
  // The engine upgrade adds a hood intake, twin chrome stacks and a stripe.
  const turbo = new T.Group()
  const chrome = new T.MeshStandardMaterial({ color: 0xdfe5e8, metalness: 0.65, roughness: 0.24 })
  for (const z of [-0.2, 0.2]) box(turbo, 0xffa51f, 1.62, 2.055, z, 1.42, 0.022, 0.1)
  box(turbo, 0x1d2326, 1.5, 2.13, 0, 0.62, 0.17, 0.26)
  box(turbo, 0xffa51f, 1.83, 2.14, 0, 0.05, 0.13, 0.22)
  for (const z of [-0.8, 0.8]) {
    const stack = new T.Mesh(new T.CylinderGeometry(0.085, 0.085, 1.5, 14), chrome)
    stack.position.set(0.72, 2.35, z)
    turbo.add(stack)
    box(turbo, 0x1d2326, 0.72, 1.75, z, 0.24, 0.4, 0.24)
  }
  const tractor = tractorRig(rig, bodies.scene, turbo)
  rig.traverse((m) => {
    if (m instanceof T.Mesh && m.name !== 'mist') {
      m.castShadow = true
      m.receiveShadow = true
      if (m.material.name === 'Cab glass') {
        m.material.transmission = 0
        m.material.color.setHex(0x244759)
      }
    }
  })
  // Cut straw over the same soil, aligned with the direction of travel.
  const straw = document.createElement('canvas')
  straw.width = straw.height = 768
  const cut = straw.getContext('2d')!
  cut.drawImage(soil.image, 0, 0, 768, 768)
  for (let i = 0; i < 7200; i++) {
    const x = rand() * 768,
      y = (((i % 43) + rand() ** 2) * 768) / 43
    cut.strokeStyle = ['#d3994c', '#f5c670', '#a36227', '#ffdf8d'][i % 4]
    cut.lineWidth = 1 + rand() * 2
    cut.beginPath()
    cut.moveTo(x, y)
    cut.lineTo(x + rand() * 12, y + rand() * 9 - 4)
    cut.stroke()
  }
  const stubble = new T.CanvasTexture(straw)
  stubble.wrapS = stubble.wrapT = T.MirroredRepeatWrapping
  stubble.colorSpace = T.SRGBColorSpace
  stubble.anisotropy = soil.anisotropy
  function tile(a: number, b: number, x: number, z: number, y: number, map: T.Texture, c: number) {
    const geo = new T.PlaneGeometry(a, b)
    const pos = geo.attributes.position,
      uv = geo.attributes.uv
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (x + pos.getX(i)) / 12, (pos.getY(i) - z) / 12)
    geo.rotateX(-Math.PI / 2)
    const plane = new T.Mesh(geo, new T.MeshLambertMaterial({ map, color: c }))
    plane.position.set(x, y, z)
    // Opaque soil and meadow go last so depth testing skips covered pixels.
    plane.renderOrder = 2
    plane.receiveShadow = true
    scene.add(plane)
    return plane
  }
  // Paint a mottled meadow texture in world units.
  const grassCanvas = document.createElement('canvas')
  grassCanvas.width = grassCanvas.height = 256
  const ctx = grassCanvas.getContext('2d')!
  ctx.fillStyle = '#748035'
  ctx.fillRect(0, 0, 256, 256)
  for (let j = 0; j < 6000; j++) {
    const h = rand() * rand()
    ctx.fillStyle = ['#a2ac49', '#748338', '#475323', '#d6b863', '#374421'][Math.floor(rand() * 5)]
    ctx.globalAlpha = 0.24 + rand() * 0.45
    ctx.fillRect(rand() * 256, rand() * 256, 1 + h * 3, 1.5 + h * 4)
  }
  const meadow = new T.CanvasTexture(grassCanvas)
  meadow.wrapS = meadow.wrapT = T.RepeatWrapping
  meadow.colorSpace = T.SRGBColorSpace
  const ground = tile(12, 12, 0, 0, -0.055, meadow, 0xffffff)
  ground.renderOrder = 3
  // Pale compacted gravel makes the service lanes distinct from unworked rows.
  const gravelCanvas = document.createElement('canvas')
  gravelCanvas.width = gravelCanvas.height = 256
  const road = gravelCanvas.getContext('2d')!
  road.fillStyle = '#c9b797'
  road.fillRect(0, 0, 256, 256)
  const stone = random(17)
  for (let i = 0; i < 9000; i++) {
    road.fillStyle = i % 2 ? '#f5e5bd' : '#735c47'
    road.globalAlpha = stone() * 0.45
    road.fillRect(stone() * 256, stone() * 256, 1 + stone() * 4, 1 + stone() * 3)
  }
  const gravel = new T.CanvasTexture(gravelCanvas)
  gravel.wrapS = gravel.wrapT = T.RepeatWrapping
  gravel.colorSpace = T.SRGBColorSpace
  const parking = createParking(random(112))
  scene.add(parking.yard)
  const parkingStart = firstBayZ - bayPitch / 2
  const apron = tile(2 * (bayOffset + 7.5), 1, aisleX, 0, -0.024, gravel, 0xe6d6c6)
  const driveway = tile(28, 12, aisleX + 6, 0, -0.028, gravel, 0xe6d6c6)
  const throat = tile(16, parkingStart, aisleX, parkingStart / 2, -0.026, gravel, 0xe6d6c6)
  const lanes = [
    apron,
    driveway,
    throat,
    tile(90, 9, 5, garage.z, -0.03, gravel, 0xe6d6c6),
    tile(30, 12, -25, 0, -0.035, gravel, 0xe6d6c6),
    tile(12, 12, -34, garage.z / 2, -0.033, gravel, 0xe6d6c6),
  ]
  const foliage = new T.MeshLambertMaterial({ side: T.DoubleSide, vertexColors: true })
  // Crops bow under the tractor instead of growing through its hood.
  const press = { value: new T.Vector4(0, 0, 1, 0) }
  const wind = { value: 0 }
  const footprint = { value: tractor.fleet[initial.tractor].footprint }
  foliage.onBeforeCompile = (shader) => {
    shader.uniforms.press = press
    shader.uniforms.footprint = footprint
    shader.uniforms.wind = wind
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec4 press;\nuniform vec2 footprint;\nuniform float wind;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec2 away = (modelMatrix * vec4(transformed, 1.0)).xz - press.xy;
        vec2 local = vec2(dot(away, press.zw), dot(away, vec2(-press.w, press.z)));
        float under = (1.0 - smoothstep(0.0, 0.35, abs(local.y) - footprint.y))
          * (1.0 - smoothstep(0.0, 0.5, local.x - footprint.x)) * smoothstep(-3.6, -2.6, local.x);
        transformed.y *= 1.0 - 0.9 * under;
        // A gale bends tall crops the most.
        float bend = wind * max(transformed.y, 0.0) * (0.55 + 0.15 * sin(transformed.x * 1.7));
        transformed.x += bend;
        transformed.y *= 1.0 - 0.25 * wind;`,
      )
  }
  const headlands = [-5, 45].map((x) => tile(10.24, 115, x, 40, -0.023, gravel, 0xc4b698))
  const passes = Array.from({ length: 12 }, (_, i) => {
    const plane = (y: number) => tile(length, gap, length / 2, i * gap, y, soil, 0xffffff)
    const cover = () => {
      const geo = new T.PlaneGeometry(length, gap).rotateX(-Math.PI / 2)
      const m = new T.Mesh(geo, new T.MeshLambertMaterial())
      m.receiveShadow = true
      m.position.z = i * gap
      return m
    }
    const row = new T.Group()
    const strips = Array.from({ length: SECTIONS + 1 }, () => {
      const base = plane(0)
      const canopy = cover()
      const plants = new T.Mesh(boxGeo as T.BufferGeometry, foliage)
      plants.position.z = i * gap
      row.add(base, canopy, plants)
      return { base, canopy, plants }
    })
    // A row's default bounding sphere is 40 m across in every direction.
    // Use its actual footprint plus clearance for tall and leaning crops.
    const bounds = new T.Box3(
      new T.Vector3(-1, -0.25, (i - 0.5) * gap - 1),
      new T.Vector3(length + 1, headroom, (i + 0.5) * gap + 1),
    )
    scene.add(row)
    return { row, bounds, strips }
  })
  const colors = [0xf1dfc7, 0xfcebd9, 0xede3ce, 0xffe8c9]
  const bay = createGarage()
  bay.position.set(garage.x - 0.4, 0, garage.z)
  scene.add(bay)
  const built = new Map<number, T.Object3D>()
  function backdrop(id: number) {
    farmyard.scene.visible = id === 0
    const key = id % themes.length
    if (!built.has(key)) {
      const m = createBackdrop(key)
      scene.add(m)
      m.position.z = -14
      built.set(key, m)
    }
    built.forEach((m, k) => (m.visible = k === key))
    const theme = themes[key]
    ground.material.color.setHex(theme.meadow).multiplyScalar(theme.light)
    grass.material.color.setHex(theme.grass).multiplyScalar(theme.light)
    lanes.forEach((lane) => lane.material.color.setHex(theme.lane))
    headlands.forEach((h) => h.material.color.setHex(theme.lane))
    // The creek takes the back half of the meadow strip.
    grass.scale.z = key === 1 ? 0.3 : 1
    return theme
  }
  const tint = new T.Color()
  // Purchased gear stands in a yard along the near edge of the field.
  const yard = new T.Group()
  const { house, silo, station, pump, glass } = createYard()
  scene.add(yard)
  yard.add(house, silo, station, pump)
  // The farm's shared silo stands at North Field, beside the sensor station.
  silo.position.x = 34.5
  // Processing plants face the field from beyond the east headland: outside the
  // widest turn, and behind the tractor as the follow camera sees it. Nothing
  // here is modelled until the farm first needs it.
  const industry = new T.Group()
  scene.add(industry)
  const sites: Record<Plant, [x: number, z: number]> = {
    flour: [60.9, 17.6],
    oil: [60.9, 32.2],
    sugar: [61.4, 55.8],
    wine: [61.1, -4.7],
    fabric: [74, 25],
  }
  let models: ReturnType<typeof industryModels> | undefined
  const standing = new Map<Plant | 'truck', T.Object3D>()
  function stand(key: Plant | 'truck', shown: boolean) {
    let m = standing.get(key)
    if (shown && !m) {
      if (!models) {
        models = industryModels(random(77))
        industry.add(
          tile(19.8, 3.86, 60, 25, -0.03, gravel, 0xe6d6c6),
          tile(3.4, 70, 67.6, 26, -0.032, gravel, 0xe6d6c6),
        )
      }
      if (key === 'truck') {
        m = models.createTruck()
        m.position.set(60.2, 0, 25)
        m.rotation.y = Math.PI
        contact(0, 0, 8.4, 3.9, 0.7, m)
      } else {
        m = models.createPlant(key)
        m.position.set(sites[key][0], 0, sites[key][1])
        m.rotation.y = -Math.PI / 2
      }
      industry.add(m)
      standing.set(key, m)
    }
    if (m) m.visible = shown
  }
  function estate(f: SceneField) {
    const home = f.id === 0
    for (const id of plantIds) stand(id, home && !!f.plants?.includes(id))
    stand('truck', home && !!f.shipping)
    industry.visible = home && (!!f.shipping || plantIds.some((id) => f.plants?.includes(id)))
  }
  const drip = new T.Group()
  scene.add(drip)
  const pipe = (parent: T.Object3D) => box(parent, 0x235a78, 0, 0.05, 0, 1, 0.06, 0.07)
  const main = pipe(drip),
    feed = pipe(drip)
  const lines = Array.from({ length: 13 }, (_, i) => {
    const m = pipe(drip)
    m.scale.x = length + 0.5
    m.position.set(length / 2 - 0.25, 0.09, (i - 0.5) * gap)
    return m
  })
  const ledGeo = new T.SphereGeometry(0.27, 16, 10)
  const probes = Array.from({ length: 12 }, (_, i) => {
    const g = new T.Group()
    // Clear the west driveway and the full swing of an unfolded implement on east turns.
    g.position.set(length + 18, 0, i * gap)
    box(g, 0xf4f3ec, 0, 0.55, 0, 0.17, 1.1, 0.17)
    const led = new T.Mesh(ledGeo, new T.MeshBasicMaterial())
    led.position.y = 1.25
    g.add(led)
    scene.add(g)
    return { group: g, light: led.material }
  })
  const dry = new T.Color(0xff9d2e),
    wet = new T.Color(0x2f9dff)
  for (const g of [yard, drip, ...probes.map((p) => p.group)])
    g.traverse((m) => {
      if (m instanceof T.Mesh && m.material !== glass) m.castShadow = m.receiveShadow = true
    })
  function blades(n: number, w: number, d: number) {
    const palette = [0x436221, 0x7a8827, 0x738b22, 0x9ea93b, 0x3c501c].map(
      (hex) => new T.Color(hex),
    )
    const flowerA = new T.Color(0xffdb53),
      flowerB = new T.Color(0xfff5e1)
    const tris = n * 2 + Math.ceil(n / 5)
    const vertices = new Float32Array(tris * 9),
      cols = new Float32Array(tris * 9)
    let vi = 0
    const add = (x: number, z: number, a: number, h: number, dx: number, c: T.Color, y = 0) => {
      vertices[vi] = x - a
      vertices[vi + 1] = y
      vertices[vi + 2] = z
      vertices[vi + 3] = x + a
      vertices[vi + 4] = y + 0.005
      vertices[vi + 5] = z + 0.018
      vertices[vi + 6] = x + dx
      vertices[vi + 7] = h
      vertices[vi + 8] = z + a
      cols[vi] = c.r * 0.48
      cols[vi + 1] = c.g * 0.48
      cols[vi + 2] = c.b * 0.48
      cols[vi + 3] = c.r * 0.67
      cols[vi + 4] = c.g * 0.67
      cols[vi + 5] = c.b * 0.67
      cols[vi + 6] = c.r * 1.21
      cols[vi + 7] = c.g * 1.21
      cols[vi + 8] = c.b * 1.21
      vi += 9
    }
    for (let i = 0; i < n; i++) {
      const x = rand() * w,
        z = -rand() * d
      const h = 0.085 + rand() ** 2 * 0.42
      const c = palette[i % 5]
      add(x, z, 0.055, h, (rand() - 0.54) * 0.35, c)
      add(x, z, 0.055, h * 0.86, (rand() - 0.54) * 0.35, c)
      if (i % 5 === 0) add(x, z, 0.068, h + 0.091, 0.05, i % 3 ? flowerA : flowerB)
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.BufferAttribute(vertices, 3))
    g.setAttribute('color', new T.BufferAttribute(cols, 3))
    g.computeVertexNormals()
    return g
  }
  const grass = new T.Mesh(
    blades(status === 'software' ? 900 : 5000, 65, 6),
    new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }),
  )
  grass.position.set(-11, -0.032, -16.6)
  scene.add(grass)
  const crops = cropKit(status === 'software')
  const dustGeo = new T.BufferGeometry()
  const dustPos = new T.BufferAttribute(new Float32Array(162 * 3), 3)
  dustGeo.setAttribute('position', dustPos)
  const dust = new T.Points(
    dustGeo,
    new T.PointsMaterial({
      color: 0xe9bc89,
      size: 3,
      sizeAttenuation: false,
      opacity: 0.43,
      transparent: true,
      depthWrite: false,
    }),
  )
  dust.frustumCulled = false
  const dustLook = dust.material
  vehicle.add(dust)
  // Soft contact shading keeps the tires grounded even at overview zoom.
  const shade = document.createElement('canvas')
  shade.width = shade.height = 128
  const ctx2 = shade.getContext('2d')!
  const radial = ctx2.createRadialGradient(64, 64, 3, 64, 64, 64)
  radial.addColorStop(0, '#000e')
  radial.addColorStop(0.54, '#0007')
  radial.addColorStop(1, '#0000')
  ctx2.fillStyle = radial
  ctx2.fillRect(0, 0, 128, 128)
  const shadeMap = new T.CanvasTexture(shade)
  function contact(
    x: number,
    z: number,
    w: number,
    h: number,
    opacity: number,
    parent: T.Object3D = rig,
  ) {
    const m = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ map: shadeMap, transparent: true, opacity, depthWrite: false }),
    )
    m.position.set(x, 0.04, z)
    m.rotation.x = -Math.PI / 2
    parent.add(m)
    return m
  }
  contact(0, 0, 7, 3.6, 0.79)
  const implementShade = contact(-4.3, 0, 3.4, 9, 0.53)
  for (const { body, wheels } of Object.values(tractor.fleet)) {
    for (const { mount } of wheels)
      contact(
        mount.position.x,
        mount.position.z,
        2.25 * mount.scale.x,
        1.1 * mount.scale.z,
        0.83,
        body,
      )
  }
  const harvesters = harvesterFleet(vehicle, (body, kind) => {
    contact(0, 0, 7, kind === 'apple' ? 2.5 : 4.7, 0.72, body)
  })
  scene.add(harvesters.parked)
  const noPress = new T.Vector2(-1, -1)
  let pairedOffset = 0
  let harvesting = false
  const center = new T.Vector3(),
    delta = new T.Vector3(),
    sunOffset = new T.Vector3(8, 19, 23),
    overviewOffset = new T.Vector3(0, 95, 9),
    followOffset = new T.Vector3(-34, 55, 52)
  const followPolar = new T.Spherical().setFromVector3(followOffset).phi
  let field = initial,
    anim: Step | undefined,
    progress = 0,
    odometer = 0
  let path: ReturnType<typeof drivePath> | undefined
  const frustum = new T.Frustum()
  const projection = new T.Matrix4()
  let projectGrid: ((transform: number[]) => void) | undefined
  function alignGrid() {
    projectGrid?.(tileTransform(projection, widthPx, heightPx))
  }
  // The overnight shot has its own lens so the player's orbit and grid stay intact.
  const nightCamera = new T.PerspectiveCamera(44, 1, 0.3, 180)
  const nightFog = new T.Fog(0, 38, 158)
  const moonlight = new T.Color(0x7d9dff)
  let nightSky: T.CanvasTexture | undefined
  function overnight(frame?: NightFrame) {
    if (!frame) {
      nightSky?.dispose()
      nightSky = undefined
      ambient.intensity = 1.16
      rim.intensity = 0.5
      aim()
    } else {
      const { sky, haze, zoom, night, dawn } = frame
      // WebGL texture storage keeps its original size when the canvas resizes.
      if (!nightSky || frame.resized) {
        nightSky?.dispose()
        nightSky = new T.CanvasTexture(sky)
        nightSky.colorSpace = T.SRGBColorSpace
        nightSky.generateMipmaps = false
        nightSky.minFilter = T.LinearFilter
        resize()
      }
      nightSky.needsUpdate = true
      nightFog.color.setStyle(haze)
      nightCamera.aspect = sky.width / sky.height
      // Frame the barn on North Field and the workshop on the other farms.
      // Narrow screens need a tighter aim to keep the building in the shot.
      const wide = sat((nightCamera.aspect - 0.55) / 1.05)
      const z = 37 - 22 * zoom
      const x =
        field.id === 0
          ? 17 - wide * (21 - 11 * zoom) + (z + 34) * 0.25
          : garage.x + 9 * wide + (z - garage.z) * 0.25
      nightCamera.position.set(x, 10 - 5 * zoom, z)
      nightCamera.rotation.y = Math.atan(0.25)
      nightCamera.updateProjectionMatrix()
      sun.color.setHex(0xff994c).lerp(sunrise, dawn).lerp(moonlight, night)
      sun.intensity = 2.8 - 2.2 * night
      ambient.intensity = 1.1 - night
      rim.intensity = 0.45 - 0.28 * night
    }
    render()
  }
  let overhead = false
  let pending = 0
  const render = () => {
    if (pending) cancelAnimationFrame(pending)
    pending = 0
    // Keep the yard in shadow coverage when zooming out from the tractor.
    const extent = T.MathUtils.clamp((camera.right / camera.zoom) * 1.5, 16, 110)
    const shadow = sun.shadow.camera
    if (extent !== shadow.right) {
      Object.assign(shadow, {
        top: extent,
        right: extent,
        bottom: -extent,
        left: -extent,
        far: 300,
      })
      shadow.updateProjectionMatrix()
      renderer.shadowMap.needsUpdate = true
    }
    sun.position.copy(vehicle.position).addScaledVector(sunOffset, Math.max(1, extent / 20))
    // Tile picking relies on the orthographic ground transform.
    const sky = !overview && !overhead && !projectGrid && widthPx && heightPx ? panorama : null
    scene.background = nightSky ?? sky?.background ?? null
    scene.fog = nightSky ? nightFog : sky?.fog ?? null
    const lens = nightSky
      ? nightCamera
      : sky?.follow(
          center,
          orbit.getAzimuthalAngle(),
          orbit.getPolarAngle() - followPolar,
          camera.zoom,
          widthPx / heightPx,
        ) ?? camera
    fitMeadow(lens, orbit.target, ground)
    lens.updateMatrixWorld()
    frustum.setFromProjectionMatrix(
      projection.multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse),
    )
    if (!nightSky) alignGrid()
    for (const pass of passes) {
      pass.row.visible = pass.strips[0].base.visible && frustum.intersectsBox(pass.bounds)
      // Canopy textures carry the crop at map scale.
      for (const strip of pass.strips)
        strip.plants.visible = strip.canopy.visible && (!!nightSky || camera.zoom > 0.34)
    }
    renderer.render(scene, lens)
  }
  function requestRender() {
    if (!pending) pending = requestAnimationFrame(render)
  }
  let widthPx = 0,
    heightPx = 0
  function updateBufferSize() {
    if (!widthPx || !heightPx) return
    renderer.setDrawingBufferSize(
      widthPx,
      heightPx,
      quality.ratio(widthPx, heightPx, window.devicePixelRatio),
    )
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h || (widthPx === w && heightPx === h)) return
    widthPx = w
    heightPx = h
    const width = Math.max(18.9, (16.3 * w) / h)
    updateBufferSize()
    requestRender()
    // A temporary fullscreen shot must not reset a manually zoomed overview.
    if (nightSky || (camera.right === width / 2 && camera.top === (width * h) / w / 2)) return
    camera.left = -width / 2
    camera.right = width / 2
    camera.top = (width * h) / w / 2
    camera.bottom = -camera.top
    if (overview) camera.zoom = fit()
    camera.updateProjectionMatrix()
  }
  const hasIndustry = (f: SceneField) => f.id === 0 && !!f.plants?.length
  let ranks = occupiedRows(initial.ownedHarvesters)
  function showParking() {
    apron.visible = driveway.visible = throat.visible = parking.yard.visible = ranks > 0
    parking.rows.forEach((row, i) => (row.visible = i < ranks))
    if (!ranks) return
    const depth = yardEnd(ranks) - parkingStart
    apron.scale.z = depth
    apron.position.z = parkingStart + depth / 2
    const uv = apron.geometry.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setY(i, i < 2 ? depth / 12 : 0)
    uv.needsUpdate = true
  }
  showParking()
  const west = () => (ranks ? aisleX - bayOffset - 10 : -43)
  const east = () => (hasIndustry(field) ? 84 : 61)
  const south = () =>
    Math.max(
      (field.rows.length - 1) * gap + 12,
      hasIndustry(field) ? 67 : 0,
      ranks ? yardEnd(ranks) : 0,
    )
  function fit() {
    // Leave room for the objective, tractor and the equipment yard.
    const height = Math.max(0.6, 1 - 245 / Math.max(1, canvas.clientHeight))
    return Math.min(
      (camera.right * 2) / (east() - west()),
      (camera.top * 2 * height) / (south() + 23),
    )
  }
  function aim() {
    const followDistance = harvesting ? 0 : field.tractor === 'heavy' ? 0.4 : 1.42
    center.set(
      overview
        ? (west() + east()) / 2
        : vehicle.position.x - followDistance * Math.cos(vehicle.rotation.y),
      overview ? 0 : 1,
      overview ? (south() - 23) / 2 : vehicle.position.z + pairedOffset - 0.42,
    )
    delta.subVectors(center, orbit.target)
    orbit.target.copy(center)
    camera.position.add(delta)
    const shift = shiftTime(field, anim, progress) / SHIFT_MINUTES
    const noon = Math.sin(shift * Math.PI)
    const evening = smooth(sat((shift - 0.55) / 0.45))
    sun.color.lerpColors(sunrise, midday, noon).lerp(dusk, evening)
    sun.intensity = 3.04 - 0.52 * noon - 0.15 * evening
    if (field.event) {
      sun.color.lerp(weatherLight[field.event], 0.75)
      sun.intensity *= field.event === 'gale' ? 0.62 : 0.85
    }
    sun.target.position.copy(vehicle.position)
    sunOffset.set(8 - shift * 28, 19 + noon * 9, 23 - 9 * noon)
  }
  function view(mode: View) {
    if (mode === 'in' || mode === 'out') {
      camera.zoom = T.MathUtils.clamp(camera.zoom * (mode === 'in' ? 1.25 : 0.8), 0.075, 2.3)
    } else {
      overhead = mode === 'overhead'
      overview = mode === 'overview'
      aim()
      camera.position.copy(center).add(overview ? overviewOffset : followOffset)
      camera.zoom = overview ? fit() : 1
    }
    camera.updateProjectionMatrix()
    orbit.update()
    render()
  }
  type Tile = (typeof passes)[number]['strips'][number]['base']
  // Stretch a ground tile over part of a row without stretching its texture.
  function span(m: Tile, from: number, to: number, unit: number) {
    m.visible = to - from > 0.01
    if (!m.visible) return
    m.scale.x = (to - from) / length
    m.position.x = (from + to) / 2
    const uv = m.geometry.attributes.uv
    if (uv.getX(0) === Math.fround(from / unit) && uv.getX(1) === Math.fround(to / unit)) return
    for (let j = 0; j < 4; j++) uv.setX(j, (j % 2 ? to : from) / unit)
    uv.needsUpdate = true
  }
  const damp = new T.Color(0.42, 0.47, 0.58)
  function moisten(c: T.Color, moisture: number, amount = 1) {
    const m = sat(moisture / 100) * amount
    c.r *= 1 - m * (1 - damp.r)
    c.g *= 1 - m * (1 - damp.g)
    c.b *= 1 - m * (1 - damp.b)
  }
  // White rows would freeze tonight. Watering one clears it section by section.
  // The glow lightens the texture, which a tint alone cannot do.
  const chill = (m: Tile, row: Row) => {
    const frozen = field.event === 'frost' && !frostSafe(row, field)
    m.material.emissive.setHex(frozen ? 0x6f8796 : 0)
  }
  function earth(m: Tile, row: Row, i: number, theme: (typeof themes)[number], harvested: boolean) {
    m.material.map = row.state === 'soil' ? (harvested ? stubble : soil) : tilled
    m.material.color
      .setHex(row.state === 'soil' && !harvested ? colors[i % 4] : row.crop ? 0xad9379 : 0xffffff)
      .multiply(tint.setHex(theme.soil))
    moisten(m.material.color, row.moisture)
    chill(m, row)
  }
  function leaves(m: Tile, row: Row, planting: Planting) {
    if (!m.material.map) m.material.needsUpdate = true
    m.material.map = planting.canopy
    m.material.color.setHex(0xffffff)
    moisten(m.material.color, row.moisture, row.state === 'ripe' ? 0.35 : 1)
    chill(m, row)
    m.position.y = planting.height
  }
  const planted = (row: Row) =>
    row.crop && (row.state === 'growing' || row.state === 'ripe')
      ? crops.get(row.crop, row.state === 'ripe')
      : undefined
  const particles = {
    cultivator: { color: 0xe9bc89, size: 3, opacity: 0.43 },
    seeder: { color: 0xffe2a0, size: 2.6, opacity: 0.8 },
    harvester: { color: 0xf3c75c, size: 3.4, opacity: 0.85 },
    sprayer: { color: 0xc5ebff, size: 2.8, opacity: 0.75 },
  }
  function draw(f: SceneField, step?: Step, t = 0) {
    // Dedicated jobs keep the field's tractor state intact. Use their own
    // endpoints for motion, cutting direction and the harvest animation.
    const from = step?.vehicle?.from ?? f
    const to = step?.vehicle?.to ?? step?.state.fields[f.id] ?? f
    const moving =
      step?.kind === 'work' ||
      step?.kind === 'move' ||
      step?.kind === 'drive' ||
      step?.kind === 'shuttle' ||
      step?.kind === 'park'
    const samePass = moving && anim === step && field.rows === f.rows
    if (anim !== step) {
      if (path && anim?.field === f.id) {
        const end = anim.vehicle?.to ?? anim.state.fields[f.id]
        if (
          end.last === from.last &&
          end.distance === from.distance &&
          end.activeHarvester === from.activeHarvester
        )
          odometer += path.rotationDistance
      }
      path = moving ? drivePath(from, to, step.kind === 'shuttle') : undefined
    }
    const nextRanks = occupiedRows(f.ownedHarvesters)
    const resized =
      ranks !== nextRanks ||
      field.rows.length !== f.rows.length ||
      field.id !== f.id ||
      hasIndustry(field) !== hasIndustry(f)
    if (ranks !== nextRanks) {
      ranks = nextRanks
      showParking()
    }
    field = f
    anim = step
    progress = t
    if (overview && resized) {
      camera.zoom = fit()
      camera.updateProjectionMatrix()
    }
    const theme = samePass ? themes[f.id % themes.length] : backdrop(f.id)
    const work = step?.worked
    if (quality.sample(moving ? performance.now() : 0)) {
      sun.castShadow = renderer.shadowMap.enabled = quality.shadows
      updateBufferSize()
    }
    const motion = path?.at(t)
    carrier.visible = step?.kind === 'shuttle'
    const primary = carrier.visible
      ? undefined
      : fieldMachine(from, work?.[0], f.ownedHarvesters, moving ? undefined : f.awayHarvesters)
    harvesting = !!primary
    const pose =
      motion?.pose ?? (from.last === -1 && !primary ? garage : tractorPose(from, primary))
    const tractorPosition = !harvesting ? pose : fieldMachine(f) ? garage : tractorPose(f)
    implementShade.visible = f.tool !== 'harvester' || carrier.visible
    rig.position.set(tractorPosition.x, 0, tractorPosition.z)
    rig.rotation.y = -tractorPosition.angle
    const runningTool = harvesting ? 'harvester' : from.tool
    const stationary = to.distance === from.distance
    const u = work ? (stationary ? t : (motion?.pass ?? 0)) : 0
    const driven = motion?.driven ?? 0
    const curvature = motion?.curvature ?? 0
    const alignment = motion?.alignment ?? 0
    const liftProgress = work ? alignment : t
    const lift = motion ? smooth(sat(Math.min(liftProgress, 1 - liftProgress) * 6)) : 0
    const open = T.MathUtils.lerp(
      Number(f.lastPair && hasWide(f)),
      Number(!!step?.state.fields[f.id].lastPair && hasWide(f)),
      smooth(alignment),
    )
    vehicle.position.set(pose.x, 0, pose.z)
    vehicle.rotation.y = -pose.angle
    press.value.set(pose.x, pose.z, Math.cos(pose.angle), Math.sin(pose.angle))
    wind.value = f.event === 'gale' ? 1 : 0
    const travel = odometer + driven
    const active = !!work && u > 0
    const target = work && f.rows[work[0]]
    // Front cutters meet the uncut edge directly. Orchard and vineyard
    // machines pass between or over the plants without pressing them down.
    footprint.value = harvesting ? noPress : tractor.fleet[f.tractor].footprint
    const index = work?.[0] ?? from.last
    const paired = work
      ? work.length === 2
      : f.lastPair && (!moving || (step?.kind === 'move' && step.state.fields[f.id].lastPair))
    const aligned = !motion || alignment === 1 || (stationary && !!work)
    const secondary =
      primary && !from.activeHarvester && paired && aligned && typeof index === 'number'
        ? harvestMachine(f, index + 1, f.ownedHarvesters)
        : undefined
    pairedOffset = secondary ? gap / 2 : 0
    const machines = harvesters.show(
      primary,
      secondary,
      Math.cos(pose.angle) > 0,
      f.ownedHarvesters,
      f.awayHarvesters,
    )
    const tractorTravel = harvesting ? 0 : travel
    tractor.drive(f.tractor, f.turbo, tractorTravel, harvesting ? 0 : curvature)
    for (const model of machines) model.drive(travel, curvature, lift, active)
    if (carrier.visible)
      crates.forEach((crate, i) => {
        crate.visible = t < 0.5 && i < Number(step?.value)
      })
    const hitchLift = harvesting ? 0 : lift
    for (const s of sections) {
      s.tool.visible = !carrier.visible && f.tool === 'cultivator'
      s.drill.visible = !carrier.visible && f.tool === 'seeder'
      s.openers.visible = f.drill
      s.boom.visible = !carrier.visible && f.tool === 'sprayer'
      s.tool.rotation.z = -hitchLift * 0.17
      s.tool.position.y = hitchY + hitchLift * 0.05
      s.drill.position.y = 0.36 * hitchLift
      s.boom.position.y = 0.2 * hitchLift
      s.roller.rotation.z = -tractorTravel / 0.244
      for (const gang of s.discs) gang.rotation.z = -tractorTravel / openerRadius
      s.mist.visible = !harvesting && active && (!s.folds || open === 1)
    }
    tank.visible = !carrier.visible && f.tool === 'sprayer'
    for (const { hinge, side } of wings) {
      hinge.visible = f.tool !== 'harvester' && hasWide(f)
      hinge.rotation.x = -side * 1.72 * (1 - open)
    }
    // Purchased gear
    const near = (f.rows.length - 0.5) * gap
    yard.position.z = near + 4.2
    silo.visible = f.silo && f.id === 0
    house.visible = f.greenhouse
    pump.visible = drip.visible = f.irrigation
    station.visible = f.sensor
    estate(f)
    house.position.x = 9
    pump.position.x = 20.5
    station.position.x = 27
    if (f.irrigation) {
      lines.forEach((l, i) => (l.visible = i <= f.rows.length))
      main.scale.set(0.07, 0.06, near + gap / 2 + 0.1)
      main.position.set(-0.45, 0.07, (near - gap / 2) / 2)
      feed.scale.x = 21
      feed.position.set(10, 0.07, near + 0.55)
    }
    headlands.forEach((s) => {
      s.scale.z = (f.rows.length * gap - garage.z) / 115
      s.position.z = ((f.rows.length - 1) * gap + garage.z) / 2
    })
    for (let i = 0; i < passes.length; i++) {
      const { strips } = passes[i]
      const before = f.rows[i] as Row | undefined
      const current = !!work?.includes(i)
      if (samePass && !current) continue
      probes[i].group.visible = !!before && f.sensor
      if (!before) {
        strips[0].base.visible = false
        continue
      }
      const section = current ? step?.section : undefined
      const spans = sectionSpans(
        before,
        section,
        u,
        section !== undefined && position(to) === section,
      )
      const after = sectionResult(
        before,
        before.progress?.seed ?? step?.crop ?? 'wheat',
        0,
        f.irrigation,
        runningTool,
        before.progress?.care ?? (current ? step?.care : undefined),
      )
      let moisture = 0
      for (const [j, strip] of strips.entries()) {
        const { base, canopy, plants } = strip
        const part = spans[j]
        base.visible = canopy.visible = false
        if (!part) continue
        const { from, to, worked } = part
        const row = worked ? after : before
        const harvested = worked
          ? before.state === 'ripe' &&
            !!before.crop &&
            (before.crop === 'corn' || cropInfo[before.crop].group === 'Grains')
          : f.stubble.includes(i)
        earth(base, row, i, theme, harvested)
        span(base, from, to, 12)
        moisture += (row.moisture * (to - from)) / length
        const crop = planted(row)
        if (crop) {
          leaves(canopy, row, crop)
          span(canopy, from, to, length)
          plants.geometry = crop.geometry
          plants.onBeforeRender = () => crop.clip(from, to)
        }
      }
      probes[i].light.color.lerpColors(dry, wet, smooth(sat(moisture / 100)))
    }
    dust.visible = active && (!primary || !!intake(primary))
    if (work && dust.visible) {
      // Discs throw up soil while the coulters behind them drop seed.
      const opening = runningTool === 'seeder' && target?.state === 'soil'
      const look = particles[opening ? 'cultivator' : runningTool]
      dustLook.color.setHex(
        runningTool === 'harvester' && target?.crop ? produceColor(target.crop) : look.color,
      )
      dustLook.size = look.size * sat(0.45 + camera.zoom * 0.55)
      dustLook.opacity = look.opacity
      const width = harvesting ? 5.2 : 7 * (1 + open)
      for (let i = 0; i < dustPos.count; i++) {
        const a = (i * 0.618 + t * 5) % 1,
          across = ((Math.abs(Math.sin(i * 12.9898) * 4375.85) % 1) - 0.5) * width
        if (runningTool === 'sprayer' || (runningTool === 'seeder' && !(opening && i % 2))) {
          // Drops and seed fall from the implement.
          const top = runningTool === 'sprayer' ? 0.85 : 0.75
          dustPos.setXYZ(i, -3.92 - a * (0.5 + Math.sin(i * 8) * 0.4), top * (1 - a * a), across)
        } else {
          const high = runningTool === 'harvester' ? 1.15 : 0.1
          dustPos.setXYZ(
            i,
            (harvesting ? 3.1 : -4.3) - a * 2.7,
            high * (1 - a) + 0.1 + Math.sin(i * 8) ** 2 * a,
            across,
          )
        }
      }
      dustPos.needsUpdate = true
    }
    aim()
    renderer.shadowMap.needsUpdate = true
    render()
    return moving && u === 0
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  camera.position.copy(overview ? overviewOffset : followOffset)
  orbit.update()
  draw(initial)
  orbit.addEventListener('change', requestRender)
  return {
    acceleration: status,
    draw,
    view,
    overnight,
    grid(project) {
      projectGrid = project
      // Align the newly mounted overlay before its first paint.
      if (project) render()
      else requestRender()
    },
    capture() {
      render()
      const out = document.createElement('canvas')
      out.width = 800
      out.height = Math.round((800 * canvas.height) / canvas.width)
      out.getContext('2d')!.drawImage(canvas, 0, 0, out.width, out.height)
      return out.toDataURL('image/jpeg', 0.78).split(',')[1]
    },
    dispose() {
      cancelAnimationFrame(pending)
      observer.disconnect()
      orbit.dispose()
      const owned = new Set<{ dispose: () => void }>([
        boxGeo,
        foliage,
        shadeMap,
        soil,
        tilled,
        stubble,
        meadow,
      ])
      scene.traverse((m) => {
        if (!(m instanceof T.Mesh || m instanceof T.Points)) return
        owned.add(m.geometry)
        for (const material of [m.material].flat()) {
          owned.add(material)
          for (const value of Object.values(material))
            if (value instanceof T.Texture) owned.add(value)
        }
      })
      owned.forEach((resource) => resource.dispose())
      crops.dispose()
      nightSky?.dispose()
      panorama?.background.dispose()
      sun.dispose()
      renderer.dispose()
    },
  }
}
