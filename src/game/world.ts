import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { acceleration, graphicsQuality, type Acceleration } from './graphics'
import { tractorRig } from './tractorRig'
import { hasWide, SHIFT_MINUTES, shiftTime, type Field, type Row, type Step } from './farm'
import {
  cropKit,
  gap,
  length,
  random,
  route,
  type Planting,
  type Pose,
  type Route,
} from './fieldWorld'

const startX = 13
const sat = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (t: number) => t * t * (3 - 2 * t)
const mid = (rows: number[]) => (rows.reduce((a, b) => a + b, 0) / rows.length) * gap
// Each field has its own light, soil and scenery so a glance tells them apart.
const themes = [
  { soil: 0xffffff, meadow: 0xffffff, grass: 0xffffff, lane: 0xe6d6c6, light: 1 },
  { soil: 0xb3a49b, meadow: 0x9fc7a4, grass: 0x9ed3a0, lane: 0xb9aa9c, light: 1.18 },
  { soil: 0xffa982, meadow: 0xf7d694, grass: 0xffd98a, lane: 0xf0b48e, light: 1.3 },
]
export type View = 'follow' | 'overview' | 'in' | 'out' | 'reset'
type SceneField = Field & { silo: boolean }
export interface World {
  acceleration: Acceleration
  // True while driving to a row with the implement raised.
  draw: (field: SceneField, step?: Step, t?: number) => boolean
  view: (mode: View) => void
  capture: () => string
  dispose: () => void
}
export async function makeWorld(
  canvas: HTMLCanvasElement,
  initial: SceneField,
  overview = false,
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
  const [gltf, bodies, equipment, farmyard, soil, tilled] = await Promise.all([
    new GLTFLoader().loadAsync('/models/a84.glb'),
    new GLTFLoader().loadAsync('/models/tractors.glb'),
    new GLTFLoader().loadAsync('/models/implements.glb'),
    new GLTFLoader().loadAsync('/models/farmyard.glb'),
    loader.loadAsync('/farm/soil.jpg'),
    loader.loadAsync('/farm/tilled.jpg'),
  ])
  for (const tex of [soil, tilled]) {
    tex.wrapS = tex.wrapT = T.MirroredRepeatWrapping
    tex.colorSpace = T.SRGBColorSpace
    tex.anisotropy = Math.min(
      status === 'software' ? 1 : 4,
      renderer.capabilities.getMaxAnisotropy(),
    )
  }
  const rig = gltf.scene
  scene.add(rig)
  const tool = rig.getObjectByName('Cultivator')!
  const hitchY = tool.position.y
  const sun = new T.DirectionalLight(0xffedce, 3.04)
  const sunrise = sun.color.clone()
  const midday = new T.Color(0xfff6e2)
  const dusk = new T.Color(0xffbf89)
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
  scene.add(sun, sun.target, new T.HemisphereLight(0xeff4ff, 0xd4cdcd, 1.16))
  const rim = new T.DirectionalLight(0xcce6ff, 0.5)
  rim.position.set(-5, 5, -4)
  scene.add(rim)
  const boxGeo = new T.BoxGeometry()
  const mats = new Map<number, T.MeshStandardMaterial>()
  function box(
    parent: T.Object3D,
    col: number,
    x: number,
    y: number,
    z: number,
    a: number,
    h: number,
    w: number,
  ) {
    if (!mats.has(col)) mats.set(col, new T.MeshStandardMaterial({ color: col }))
    const m = new T.Mesh(boxGeo, mats.get(col))
    m.position.set(x, y, z)
    m.scale.set(a, h, w)
    parent.add(m)
    return m
  }
  const drill = equipment.scene.getObjectByName('Seeder')!
  const header = equipment.scene.getObjectByName('Harvester')!
  const reel = equipment.scene.getObjectByName('Reel')!
  header.add(reel)
  rig.add(drill, header)
  scene.add(farmyard.scene)
  farmyard.scene.traverse((m) => {
    if (m instanceof T.Mesh) m.castShadow = m.receiveShadow = true
  })
  // Sprayer: a poly tank on the hitch and a boom with drop nozzles.
  const tank = new T.Group(),
    boom = new T.Group()
  boom.name = 'boom'
  rig.add(tank, boom)
  const poly = new T.Mesh(
    new T.CapsuleGeometry(0.56, 1.25, 6, 20).rotateX(Math.PI / 2),
    new T.MeshStandardMaterial({ color: 0xf2f1e6, roughness: 0.38 }),
  )
  poly.position.set(-2.94, 1.36, 0)
  tank.add(poly)
  box(tank, 0x2f86c9, -2.94, 1.36, 0, 1.16, 1.16, 0.26)
  box(tank, 0x23282b, -2.94, 1.97, 0, 0.42, 0.14, 0.42)
  for (const z of [-0.62, 0.62]) {
    box(tank, 0xd9481c, -2.95, 0.72, z, 1.5, 0.13, 0.13)
    box(tank, 0xd9481c, -3.62, 1.02, z, 0.13, 0.72, 0.13)
  }
  for (const y of [0.98, 1.36]) box(boom, 0xd9481c, -3.86, y, 0, 0.085, 0.085, 7.2)
  const fans: number[] = []
  for (let i = 0; i < 14; i++) {
    const z = (i - 6.5) * 0.52
    const strut = box(boom, 0xd9481c, -3.86, 1.17, z, 0.05, 0.62, 0.05)
    strut.rotation.x = i % 2 ? 0.88 : -0.88
    box(boom, 0x2f86c9, -3.9, 0.87, z, 0.1, 0.17, 0.1)
    fans.push(-3.92, 0.8, z, -4.02, 0.04, z - 0.36, -4.02, 0.04, z + 0.36)
    fans.push(-3.92, 0.8, z, -4.5, 0.04, z, -3.6, 0.04, z)
  }
  const mist = new T.Mesh(
    new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(fans, 3)),
    new T.MeshBasicMaterial({
      color: 0xd6f0ff,
      transparent: true,
      opacity: 0.42,
      side: T.DoubleSide,
      depthWrite: false,
    }),
  )
  mist.name = 'mist'
  boom.add(mist)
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
    wing.add(outer.clone(), drill.clone(), header.clone(), boom.clone())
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
      header: part('Harvester'),
      boom: part('boom'),
      roller: part('Cage_roller'),
      reel: part('Reel'),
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
  const rand = random(501)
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
  const ground = tile(500, 500, 18, 18, -0.055, soil, 0x75b256)
  ground.renderOrder = 3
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
  ground.material.map = meadow
  ground.material.color.setHex(0xffffff)
  const lane = tile(60, 3.86, 20, -5.55, -0.03, soil, 0xe6d6c6)
  const foliage = new T.MeshLambertMaterial({ side: T.DoubleSide, vertexColors: true })
  // Crops bow under the tractor instead of growing through its hood.
  const press = { value: new T.Vector4(0, 0, 1, 0) }
  const footprint = { value: tractor.fleet[initial.tractor].footprint }
  foliage.onBeforeCompile = (shader) => {
    shader.uniforms.press = press
    shader.uniforms.footprint = footprint
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec4 press;\nuniform vec2 footprint;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec2 away = (modelMatrix * vec4(transformed, 1.0)).xz - press.xy;
        vec2 local = vec2(dot(away, press.zw), dot(away, vec2(-press.w, press.z)));
        float under = (1.0 - smoothstep(0.0, 0.35, abs(local.y) - footprint.y))
          * (1.0 - smoothstep(0.0, 0.5, local.x - footprint.x)) * smoothstep(-3.6, -2.6, local.x);
        transformed.y *= 1.0 - 0.9 * under;`,
      )
  }
  const headlands = [-5, 45].map((x) => tile(10.24, 100, x, 40, -0.023, soil, 0xc4b698))
  const passes = Array.from({ length: 12 }, (_, i) => {
    const plane = (y: number) => tile(length, gap, length / 2, i * gap, y, soil, 0xffffff)
    const cover = () => {
      const geo = new T.PlaneGeometry(length, gap).rotateX(-Math.PI / 2)
      const m = new T.Mesh(geo, new T.MeshLambertMaterial())
      m.receiveShadow = true
      m.position.z = i * gap
      return m
    }
    const plants = new T.Mesh(boxGeo as T.BufferGeometry, foliage)
    plants.position.z = i * gap
    // Before and after versions of the ground and crop canopy meet at the tool.
    const patch = plane(0.012)
    patch.renderOrder = 1
    // A row's default bounding sphere is 40 m across in every direction.
    // Use its actual footprint plus clearance for leaning corn.
    const bounds = new T.Box3(
      new T.Vector3(-1, -0.25, (i - 0.5) * gap - 1),
      new T.Vector3(length + 1, 3, (i + 0.5) * gap + 1),
    )
    const row = new T.Group()
    const base = plane(0),
      old = cover(),
      fresh = cover()
    row.add(base, patch, old, fresh, plants)
    scene.add(row)
    return { row, bounds, base, patch, old, fresh, plants, hasPlants: false }
  })
  const colors = [0xf1dfc7, 0xfcebd9, 0xede3ce, 0xffe8c9]
  // Static details share geometry and vertex colors.
  function scenery(geos: T.BufferGeometry[], parent: T.Object3D) {
    const merged = mergeGeometries(geos)
    const m = new T.Mesh(
      merged,
      new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }),
    )
    m.castShadow = m.receiveShadow = true
    parent.add(m)
    geos.forEach((g) => g.dispose())
    return m
  }
  const tmpColor = new T.Color()
  function paint(g: T.BufferGeometry, col: number) {
    tmpColor.setHex(col)
    const count = g.attributes.position.count
    const colors = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      colors[i * 3] = tmpColor.r
      colors[i * 3 + 1] = tmpColor.g
      colors[i * 3 + 2] = tmpColor.b
    }
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    if (g.attributes.uv) g.deleteAttribute('uv')
    return g
  }
  let parts: T.BufferGeometry[] = []
  const block = (x: number, y: number, z: number, w: number, h: number, d: number, c: number) =>
    parts.push(paint(new T.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), c))
  const rock = (x: number, y: number, z: number, r: number, c: number, flat = 0.75) =>
    parts.push(
      paint(
        new T.IcosahedronGeometry(r, 0)
          .rotateY(rand() * 6)
          .scale(1, flat, 1)
          .translate(x, y, z),
        c,
      ),
    )
  function tree(x: number, z: number, r: number, leaves: number[], trunk: number) {
    block(x, 1.18, z, 0.37, 2.78, 0.38, trunk)
    for (let k = 0; k < 12; k++)
      parts.push(
        paint(
          new T.IcosahedronGeometry(0.68 + rand() * 0.72, 0).translate(
            x + (rand() - 0.5) * r * 1.6,
            2.5 + rand() * 2.2,
            z + (rand() - 0.5) * r * 1.5,
          ),
          leaves[k % 4],
        ),
      )
  }
  function verge(colors: number[], depth = 5) {
    for (let i = 0; i < 120; i++)
      rock(rand() * 60 - 10, 0.06, -4 - rand() * depth, 0.055 + rand() ** 3 * 0.55, colors[i % 4])
  }
  const backdrops = [
    // North: a timber fence and a row of broadleaf trees.
    () => {
      for (let i = 0; i <= 24; i++) {
        const x = -16 + i * 3
        block(x, 0.665, -6.12, 0.185, 1.37, 0.19, 0x74502d)
        if (i < 24)
          for (const y of [0.42, 1.014]) block(x + 1.5, y, -6.05, 3, 0.135, 0.084, 0x9b7041)
        if (i % 3 === 0 && (x < -5 || x > 34))
          tree(
            x,
            -10 - rand() * 3,
            1.35 + rand() * 0.73,
            [0x485a25, 0x819539, 0x687d30, 0x415522],
            0x594129,
          )
      }
      verge([0x808631, 0x58722a, 0x94845a, 0x77832a])
    },
    // East: a creek with reeds, stones and silvery willows.
    () => {
      const bank = (width: number, y: number, c: number) => {
        const shape = new T.PlaneGeometry(100, width, 80, 1).rotateX(-Math.PI / 2).toNonIndexed()
        const p = shape.attributes.position
        for (let i = 0; i < p.count; i++)
          p.setZ(
            i,
            p.getZ(i) - 8 + Math.sin(p.getX(i) * 0.16) * 0.85 + Math.sin(p.getX(i) * 0.41) * 0.3,
          )
        shape.translate(20, y, 0)
        shape.computeVertexNormals()
        parts.push(paint(shape, c))
      }
      bank(5.6, -0.03, 0x8f8462)
      bank(4.2, -0.015, 0x3c7f8f)
      bank(2.1, -0.005, 0x4f98a5)
      const edge = (x: number) => -8 + Math.sin(x * 0.16) * 0.85 + Math.sin(x * 0.41) * 0.3
      for (let i = 0; i < 150; i++) {
        const x = rand() * 84 - 22,
          side = i % 2 ? 1 : -1
        const z = edge(x) + side * (2.1 + rand() * 0.6)
        if (i % 3) {
          const h = 0.7 + rand() * 0.9
          block(x, h / 2, z, 0.045, h, 0.045, i % 4 ? 0x6f9a3c : 0x8fb04b)
          if (i % 2) block(x, h, z, 0.1, 0.28, 0.1, 0x7a4a24)
        } else rock(x, 0.05, z, 0.16 + rand() * 0.42, i % 4 ? 0x9a9d97 : 0x7d837f)
      }
      for (let i = 0; i < 7; i++)
        tree(
          -13 + i * 10.5 + rand() * 3,
          -13.4 - rand() * 2,
          2.1,
          [0x6f9478, 0x8fb08a, 0x7fa381, 0x5b7f68],
          0x6a5a45,
        )
      verge([0x5f8a52, 0x7f9a86, 0x4a7446, 0x8d948d], 0.9)
    },
    // South: a dry-stone wall, slender cypresses and round bales.
    () => {
      for (let i = 0; i < 190; i++) {
        const low = i < 120
        const x = -17 + (low ? i * 0.61 : (i - 120) * 1.04) + rand() * 0.2
        rock(
          x,
          low ? 0.24 : 0.62,
          -6.1 + (rand() - 0.5) * 0.16,
          0.36 + rand() * 0.13,
          [0xc9b18d, 0xb59a76, 0xd8c4a0][i % 3],
          0.8,
        )
      }
      for (let i = 0; i < 15; i++) {
        const h = 5 + rand() * 2.6,
          x = -14 + i * 5 + rand(),
          z = -9.6 - rand() * 2.6
        block(x, 0.4, z, 0.26, 0.9, 0.26, 0x6b4a30)
        for (let k = 0; k < 3; k++)
          parts.push(
            paint(
              new T.ConeGeometry(0.86 - k * 0.16, h * 0.62, 9)
                .toNonIndexed()
                .translate(x, 0.5 + h * (0.28 + k * 0.2), z),
              [0x3f5a2c, 0x4b6833, 0x587739][k],
            ),
          )
      }
      for (const [x, z] of [
        [-9, -4.9],
        [31, -5],
        [33.2, -4.8],
        [48, -4.8],
      ])
        parts.push(
          paint(
            new T.CylinderGeometry(0.72, 0.72, 1.3, 18)
              .toNonIndexed()
              .rotateZ(Math.PI / 2)
              .translate(x, 0.7, z),
            0xd9ab4c,
          ),
        )
      verge([0xb98f4a, 0x8f8a3c, 0xc9a878, 0xa2803e])
    },
  ]
  const built = new Map<number, T.Object3D>()
  function backdrop(id: number) {
    farmyard.scene.visible = id === 0
    const key = id % backdrops.length
    if (!built.has(key)) {
      parts = []
      backdrops[key]()
      const m = scenery(parts, scene)
      m.position.z = -3.76
      built.set(key, m)
    }
    built.forEach((m, k) => (m.visible = k === key))
    const theme = themes[key]
    ground.material.color.setHex(theme.meadow).multiplyScalar(theme.light)
    grass.material.color.setHex(theme.grass).multiplyScalar(theme.light)
    lane.material.color.setHex(theme.lane)
    headlands.forEach((h) => h.material.color.setHex(0xc4b698).multiply(tint.setHex(theme.soil)))
    // The creek takes the back half of the meadow strip.
    grass.scale.z = key === 1 ? 0.3 : 1
    return theme
  }
  const tint = new T.Color()
  // Purchased gear stands in a yard along the near edge of the field.
  const yard = new T.Group(),
    house = new T.Group(),
    silo = new T.Group(),
    station = new T.Group(),
    pump = new T.Group()
  scene.add(yard)
  yard.add(house, silo, station, pump)
  // The farm's shared silo stands at North Field, beside the sensor station.
  silo.position.x = 34.5
  parts = []
  function drum(top: number, bottom: number, height: number, y: number, color: number) {
    parts.push(
      paint(
        new T.CylinderGeometry(top, bottom, height, 28).toNonIndexed().translate(0, y, 0),
        color,
      ),
    )
  }
  drum(2.5, 2.5, 0.36, 0.18, 0xaaa79b)
  drum(2.22, 2.22, 5.2, 2.95, 0xb9c8ce)
  for (let i = 0; i < 13; i++) drum(2.24, 2.25, 0.08, 0.55 + i * 0.4, 0x81949d)
  drum(0.35, 2.43, 1.26, 6.16, 0xb93121)
  drum(0.42, 0.42, 0.22, 6.87, 0xe9e3cc)
  for (const x of [-0.28, 0.28]) block(x, 2.96, 2.31, 0.07, 5.4, 0.1, 0x4d5657)
  for (let i = 0; i < 14; i++) block(0, 0.48 + i * 0.39, 2.32, 0.59, 0.06, 0.07, 0x657376)
  scenery(parts, silo)
  parts = []
  block(0, 0.12, 0, 13.2, 0.26, 4.9, 0xb9b3a5)
  for (const z of [-1.25, 1.25]) block(0, 0.42, z, 12.2, 0.42, 1.5, 0x5b3c22)
  for (let i = 0; i <= 6; i++) {
    const x = -6.3 + i * 2.1
    for (const s of [-1, 1]) {
      block(x, 1.2, s * 2.2, 0.1, 2, 0.1, 0xf4f3ec)
      const rafter = new T.BoxGeometry(0.1, 0.1, 2.5).toNonIndexed()
      parts.push(paint(rafter.rotateX(s * 0.5).translate(x, 2.74, s * 1.1), 0xf4f3ec))
    }
  }
  for (const s of [-1, 1])
    for (const y of [0.3, 1.2, 2.2]) block(0, y, s * 2.2, 12.7, 0.09, 0.09, 0xf4f3ec)
  block(0, 3.33, 0, 12.8, 0.13, 0.15, 0xf4f3ec)
  for (const x of [-6.3, 6.3]) block(x, 2.2, 0, 0.09, 0.09, 4.4, 0xf4f3ec)
  for (let i = 0; i < 44; i++) {
    const x = -5.7 + (i % 22) * 0.54,
      z = i < 22 ? -1.25 : 1.25
    rock(
      x,
      0.88,
      z + (rand() - 0.5) * 0.5,
      0.34 + rand() * 0.16,
      [0x5da238, 0x86bd45, 0x438431][i % 3],
      1,
    )
    if (i % 2) rock(x, 1.2, z + 0.16, 0.12, i % 4 === 1 ? 0xf0512d : 0xffb52e, 1)
  }
  scenery(parts, house)
  const glass = new T.MeshStandardMaterial({
    color: 0xc9edf2,
    transparent: true,
    opacity: 0.3,
    roughness: 0.12,
    side: T.DoubleSide,
    depthWrite: false,
  })
  const pane = (w: number, h: number) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), glass)
    house.add(m)
    return m
  }
  for (const s of [-1, 1]) {
    pane(12.6, 1.95).position.set(0, 1.22, s * 2.2)
    const roof = pane(12.6, 2.5)
    roof.position.set(0, 2.76, s * 1.1)
    roof.rotation.x = -Math.PI / 2 + s * 0.5
    const wall = pane(4.4, 1.95)
    wall.position.set(s * 6.3, 1.22, 0)
    wall.rotation.y = Math.PI / 2
  }
  // Drip irrigation: a tank and pump, one main and a line beside every row.
  const barrel = new T.Mesh(
    new T.CylinderGeometry(1.35, 1.35, 2.5, 28),
    new T.MeshStandardMaterial({ color: 0x3d93bd, roughness: 0.45 }),
  )
  barrel.position.y = 1.5
  const lid = new T.Mesh(
    new T.ConeGeometry(1.42, 0.42, 28),
    new T.MeshStandardMaterial({ color: 0xe9eef0, roughness: 0.5 }),
  )
  lid.position.y = 2.95
  pump.add(barrel, lid)
  box(pump, 0xb9b3a5, 0.5, 0.13, 0, 4.2, 0.26, 3.1)
  box(pump, 0xe9eef0, 0, 1.5, 0, 2.74, 0.12, 0.7)
  box(pump, 0xd9481c, 2, 0.6, 0, 0.8, 0.7, 0.8)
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
  // Moisture sensor: a solar mast plus one probe per row, amber when dry and
  // blue when wet.
  box(station, 0xe9eef0, 0, 1.7, 0, 0.13, 3.4, 0.13)
  const solar = box(station, 0x1f3e63, 0, 2.55, 0.42, 1.3, 0.07, 0.9)
  solar.rotation.x = 0.62
  box(station, 0xf4f3ec, 0, 1.55, 0.2, 0.6, 0.75, 0.34)
  box(station, 0x44bd7a, 0, 1.68, 0.39, 0.3, 0.2, 0.03)
  box(station, 0x2b3134, 0, 3.4, 0, 1.1, 0.06, 0.06)
  for (const x of [-0.55, 0.55]) box(station, 0xf4f3ec, x, 3.52, 0, 0.2, 0.2, 0.2)
  const ledGeo = new T.SphereGeometry(0.27, 16, 10)
  const probes = Array.from({ length: 12 }, (_, i) => {
    const g = new T.Group()
    g.position.set(-10.7, 0, i * gap)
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
  grass.position.set(-11, -0.032, -7.25)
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
      opacity: 0.43,
      transparent: true,
      depthWrite: false,
    }),
  )
  dust.frustumCulled = false
  const dustLook = dust.material
  rig.add(dust)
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
  }
  contact(0, 0, 7, 3.6, 0.79)
  contact(-4.3, 0, 3.4, 9, 0.53)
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
  const center = new T.Vector3(),
    delta = new T.Vector3(),
    sunOffset = new T.Vector3(8, 19, 23),
    overviewOffset = new T.Vector3(0, 95, 9),
    followOffset = new T.Vector3(-34, 55, 52)
  let field = initial,
    anim: Step | undefined,
    progress = 0,
    odometer = 0
  // Each completed pass changes ends, independent of which row was chosen.
  type Rest = { last: number; rows: number[]; dir: number; open: number }
  type Job = {
    step: Step
    field: number
    distance: number
    index: number
    rows: number[]
    dir: number
    open: number
    from: Rest
    path?: Route
    split: number
  }
  let job: Job | undefined
  function restFor(f: Field): Rest {
    if (f.last >= 0)
      return {
        last: f.last,
        rows: f.lastPair ? [f.last, f.last + 1] : [f.last],
        dir: Math.floor(f.distance / length) % 2 === 1 ? 1 : -1,
        open: Number(f.lastPair && hasWide(f)),
      }
    return { last: -1, rows: hasWide(f) ? [0, 1] : [0], dir: 1, open: hasWide(f) ? 1 : 0 }
  }
  function restPose(r: Rest): Pose {
    return {
      x: r.last < 0 ? startX : r.dir === 1 ? length + 4 : -4,
      z: mid(r.rows),
      angle: r.dir === 1 ? 0 : Math.PI,
    }
  }
  // Remember a finished pass once its result shows up in the field.
  function settle(f: Field) {
    if (!job || job.field !== f.id || f.distance === job.distance || !job.rows.includes(f.last))
      return
    odometer += (job.path?.length ?? 0) + length
    job = undefined
  }
  function plan(f: Field, step: Step): Job {
    if (job?.step === step) return job
    const index = Number(step.value)
    const rows = step.worked?.length ? step.worked : [index]
    const from = restFor(f)
    const resume = from.last < 0 && rows.join() === from.rows.join()
    // Work back from whichever end the tractor is standing at.
    const dir = from.last < 0 ? 1 : -from.dir
    const path = resume
      ? undefined
      : route(restPose(from), {
          x: dir === 1 ? 4 : length - 4,
          z: mid(rows),
          angle: dir === 1 ? 0 : Math.PI,
        })
    // Drive the turn and the row at one speed unless the turn is very long.
    const split = path ? Math.min(0.6, path.length / (path.length + length)) : 0
    const open = rows.length > 1 ? 1 : 0
    return (job = {
      step,
      field: f.id,
      distance: f.distance,
      index,
      rows,
      dir,
      open,
      from,
      path,
      split,
    })
  }
  const frustum = new T.Frustum()
  const projection = new T.Matrix4()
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
    sun.position.copy(rig.position).addScaledVector(sunOffset, Math.max(1, extent / 20))
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    for (const pass of passes) {
      pass.row.visible = pass.base.visible && frustum.intersectsBox(pass.bounds)
      // Canopy textures carry the crop at map scale.
      pass.plants.visible = pass.hasPlants && camera.zoom > 0.34
    }
    renderer.render(scene, camera)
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
    camera.left = -width / 2
    camera.right = width / 2
    camera.top = (width * h) / w / 2
    camera.bottom = -camera.top
    if (overview) camera.zoom = fit()
    camera.updateProjectionMatrix()
    requestRender()
  }
  function fit() {
    // Leave room for the objective, tractor and the equipment yard.
    const height = Math.max(0.6, 1 - 245 / Math.max(1, canvas.clientHeight))
    return Math.min(
      (camera.right * 2) / 72,
      (camera.top * 2 * height) / (field.rows.length * gap + 9),
    )
  }
  function aim() {
    center.set(
      overview ? 20 : rig.position.x - (field.tractor === 'heavy' ? 0.4 : 1.42),
      overview ? 0 : 1,
      overview ? (field.rows.length - 1) * gap * 0.5 : rig.position.z - 0.42,
    )
    delta.subVectors(center, orbit.target)
    orbit.target.copy(center)
    camera.position.add(delta)
    const shift = shiftTime(field, anim, progress) / SHIFT_MINUTES
    const noon = Math.sin(shift * Math.PI)
    const evening = smooth(sat((shift - 0.55) / 0.45))
    sun.color.lerpColors(sunrise, midday, noon).lerp(dusk, evening)
    sun.intensity = 3.04 - 0.52 * noon - 0.15 * evening
    sun.target.position.copy(rig.position)
    sunOffset.set(8 - shift * 28, 19 + noon * 9, 23 - 9 * noon)
  }
  function view(mode: View) {
    if (mode === 'in' || mode === 'out') {
      camera.zoom = T.MathUtils.clamp(camera.zoom * (mode === 'in' ? 1.25 : 0.8), 0.075, 2.3)
    } else {
      overview = mode === 'overview'
      aim()
      camera.position.copy(center).add(overview ? overviewOffset : followOffset)
      camera.zoom = overview ? fit() : 1
    }
    camera.updateProjectionMatrix()
    orbit.update()
    render()
  }
  type Tile = (typeof passes)[number]['base']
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
  function earth(m: Tile, row: Row, i: number, theme: (typeof themes)[number], harvested: boolean) {
    m.material.map = row.state === 'soil' ? (harvested ? stubble : soil) : tilled
    m.material.color
      .setHex(row.state === 'soil' && !harvested ? colors[i % 4] : row.crop ? 0xad9379 : 0xffffff)
      .multiply(tint.setHex(theme.soil))
    moisten(m.material.color, row.moisture)
  }
  function leaves(m: Tile, row: Row, planting: Planting) {
    if (!m.material.map) m.material.needsUpdate = true
    m.material.map = planting.canopy
    m.material.color.setHex(0xffffff)
    moisten(m.material.color, row.moisture, row.state === 'ripe' ? 0.35 : 1)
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
  const produce = { wheat: 0xe5b23a, carrot: 0xf47a1c, corn: 0xffd23f }
  function draw(f: SceneField, step?: Step, t = 0) {
    settle(f)
    const samePass = step?.kind === 'work' && anim === step && field.rows === f.rows
    const resized = field.rows.length !== f.rows.length || field.id !== f.id
    field = f
    anim = step
    progress = t
    if (overview && resized) {
      camera.zoom = fit()
      camera.updateProjectionMatrix()
    }
    const theme = samePass ? themes[f.id] : backdrop(f.id)
    const work = step?.kind === 'work' ? plan(f, step) : undefined
    if (quality.sample(work ? performance.now() : 0)) {
      sun.castShadow = renderer.shadowMap.enabled = quality.shadows
      updateBufferSize()
    }
    const rest = work?.from ?? restFor(f)
    let pose = restPose(rest),
      u = 0,
      lift = 0,
      curvature = 0,
      open = rest.open,
      driven = 0
    if (work) {
      const { path, split, dir } = work
      if (path && t < split) {
        const s = (t / split) * path.length
        pose = path.at(s)
        driven = s
        lift = smooth(sat(Math.min(s, path.length - s) / 3.5))
        open += (work.open - open) * smooth(t / split)
        // Average the curve around the axle so the front wheels turn gradually.
        const a = Math.max(0, s - 1.1),
          b = Math.min(path.length, s + 1.1)
        curvature = (path.at(b).angle - path.at(a).angle) / (b - a)
      } else {
        u = path ? sat((t - split) / (1 - split)) : 0.225 + t * 0.775
        open = work.open
        pose = {
          x: dir === 1 ? 4 + u * length : length - 4 - u * length,
          z: mid(work.rows),
          angle: dir === 1 ? 0 : Math.PI,
        }
        driven = (path?.length ?? 0) + (u - (path ? 0 : 0.225)) * length
      }
    }
    rig.position.set(pose.x, 0, pose.z)
    rig.rotation.y = -pose.angle
    press.value.set(pose.x, pose.z, Math.cos(pose.angle), Math.sin(pose.angle))
    footprint.value = tractor.fleet[f.tractor].footprint
    const travel = odometer + driven
    tractor.drive(f.tractor, f.turbo, travel, curvature)
    const active = !!work && u > 0
    const target = work && f.rows[work.index]
    for (const s of sections) {
      s.tool.visible = f.tool === 'cultivator'
      s.drill.visible = f.tool === 'seeder'
      s.header.visible = f.tool === 'harvester'
      s.boom.visible = f.tool === 'sprayer'
      s.tool.rotation.z = -lift * 0.17
      s.tool.position.y = hitchY + lift * 0.05
      s.drill.position.y = s.header.position.y = 0.36 * lift
      s.boom.position.y = 0.2 * lift
      s.roller.rotation.z = -travel / 0.244
      s.reel.rotation.z = -travel / 0.485
      s.mist.visible = active && (!s.folds || open === 1)
    }
    tank.visible = f.tool === 'sprayer'
    for (const { hinge, side } of wings) {
      hinge.visible = hasWide(f)
      hinge.rotation.x = -side * 1.72 * (1 - open)
    }
    // Purchased gear
    const near = (f.rows.length - 0.5) * gap
    yard.position.z = near + 4.2
    silo.visible = f.silo && f.id === 0
    house.visible = f.greenhouse
    pump.visible = drip.visible = f.irrigation
    station.visible = f.sensor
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
      s.scale.z = (f.rows.length * gap) / 100
      s.position.z = ((f.rows.length - 1) * gap) / 2
    })
    for (let i = 0; i < passes.length; i++) {
      const { base, patch, old, fresh, plants } = passes[i]
      const before = f.rows[i] as Row | undefined
      const current = !!work?.rows.includes(i)
      if (samePass && !current) continue
      const after = (current && step?.state.fields[f.id]?.rows[i]) || before
      base.visible = !!before
      patch.visible = old.visible = fresh.visible = passes[i].hasPlants = false
      probes[i].group.visible = !!before && f.sensor
      if (!before || !after) continue
      const parked = !work && f.last < 0 && before.state === 'soil' && rest.rows.includes(i)
      const done = (parked ? 0.225 : current ? u : 0) * length
      const back = !!work && work.dir === -1
      const worked: [number, number] = back ? [length - done, length] : [0, done]
      const left: [number, number] = back ? [0, length - done] : [done, length]
      earth(base, before, i, theme, f.stubble.includes(i))
      if (done) {
        earth(
          patch,
          parked ? { ...after, state: 'tilled' } : after,
          i,
          theme,
          step?.state.fields[f.id].stubble.includes(i) ?? false,
        )
        span(patch, ...worked, 12)
      }
      probes[i].light.color.lerpColors(
        dry,
        wet,
        smooth(sat(T.MathUtils.lerp(before.moisture, after.moisture, done / length) / 100)),
      )
      const was = planted(before),
        next = done ? planted(after) : undefined
      if (was) {
        leaves(old, before, was)
        span(old, ...left, length)
      }
      if (next) {
        leaves(fresh, after, next)
        span(fresh, ...worked, length)
      }
      // Sown plants appear behind the drill, harvested ones vanish at the
      // header, and watered ones stay where they are.
      const crop = was ?? next
      if (crop) {
        const [from, to] = was && (next || !done) ? [0, length] : was ? left : worked
        passes[i].hasPlants = to > from
        plants.geometry = crop.geometry
        plants.onBeforeRender = () => crop.clip(from, to)
      }
    }
    dust.visible = active
    if (work && active) {
      const look = particles[f.tool]
      dustLook.color.setHex(
        f.tool === 'harvester' && target?.crop ? produce[target.crop] : look.color,
      )
      dustLook.size = look.size * sat(0.45 + camera.zoom * 0.55)
      dustLook.opacity = look.opacity
      const width = 7 * (1 + work.open)
      for (let i = 0; i < dustPos.count; i++) {
        const a = (i * 0.618 + t * 5) % 1,
          across = ((Math.abs(Math.sin(i * 12.9898) * 4375.85) % 1) - 0.5) * width
        if (f.tool === 'sprayer' || f.tool === 'seeder') {
          // Drops and seed fall from the implement.
          const top = f.tool === 'sprayer' ? 0.85 : 0.75
          dustPos.setXYZ(i, -3.92 - a * (0.5 + Math.sin(i * 8) * 0.4), top * (1 - a * a), across)
        } else {
          const high = f.tool === 'harvester' ? 1.15 : 0.1
          dustPos.setXYZ(i, -4.3 - a * 2.7, high * (1 - a) + 0.1 + Math.sin(i * 8) ** 2 * a, across)
        }
      }
      dustPos.needsUpdate = true
    }
    aim()
    renderer.shadowMap.needsUpdate = true
    render()
    return !!work && u === 0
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
      sun.dispose()
      renderer.dispose()
    },
  }
}
