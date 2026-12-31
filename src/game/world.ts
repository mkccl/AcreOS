import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Farm, Step, Stage } from './farm'

const gap = 7.3,
  length = 40,
  startX = 13
const sat = (x: number) => Math.min(1, Math.max(0, x))
const heading = (i: number) => (i % 2 === 0 ? 0 : Math.PI)
const end = (i: number) => (i < 0 ? startX : i % 2 === 0 ? length + 4 : -4)
const ease = (t: number) => t * t * (3 - 2 * t)
export type View = 'follow' | 'overview' | 'in' | 'out' | 'reset'
export interface World {
  // True while driving to a row with the implement raised.
  draw: (farm: Farm, step?: Step, t?: number) => boolean
  view: (mode: View) => void
  capture: () => string
  dispose: () => void
}
export async function makeWorld(canvas: HTMLCanvasElement, initial: Farm): Promise<World> {
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
  renderer.shadowMap.enabled = true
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
  const [gltf, equipment, yard, soil, tilled] = await Promise.all([
    new GLTFLoader().loadAsync('/models/a84.glb'),
    new GLTFLoader().loadAsync('/models/implements.glb'),
    new GLTFLoader().loadAsync('/models/farmyard.glb'),
    loader.loadAsync('/farm/soil.jpg'),
    loader.loadAsync('/farm/tilled.jpg'),
  ])
  for (const tex of [soil, tilled]) {
    tex.wrapS = tex.wrapT = T.MirroredRepeatWrapping
    tex.colorSpace = T.SRGBColorSpace
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
  }
  const rig = gltf.scene
  scene.add(rig)
  const node = (s: string) => rig.getObjectByName(s)!
  const tool = node('Cultivator')
  const wheels = ['Front', 'Rear'].flatMap((a) => ['L', 'R'].map((s) => node('Wheel' + a + s)))
  const steer = [node('SteerL'), node('SteerR')]
  const roller = node('Cage_roller')
  const sun = new T.DirectionalLight(0xffedce, 3.04)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, { top: 16, bottom: -16, left: -16, right: 16, near: 0.5, far: 90 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias = 0.012
  sun.shadow.bias = -0.00013
  sun.shadow.radius = 1.5
  scene.add(sun, sun.target, new T.HemisphereLight(0xeff4ff, 0xd4cdcd, 1.16))
  const rim = new T.DirectionalLight(0xcce6ff, 0.5)
  rim.position.set(-5, 5, -4)
  scene.add(rim)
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
  const drill = equipment.scene.getObjectByName('Seeder')!
  const header = equipment.scene.getObjectByName('Harvester')!
  const reel = equipment.scene.getObjectByName('Reel')!
  header.add(reel)
  rig.add(drill, header)
  scene.add(yard.scene)
  yard.scene.traverse((m) => {
    if (m instanceof T.Mesh) m.castShadow = m.receiveShadow = true
  })
  rig.traverse((m) => {
    if (m instanceof T.Mesh) {
      m.castShadow = true
      m.receiveShadow = true
      if (m.material.name === 'Cab glass') {
        m.material.transmission = 0
        m.material.color.setHex(0x244759)
      }
    }
  })
  let seed = 501
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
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
    plane.receiveShadow = true
    scene.add(plane)
    return plane
  }
  const ground = tile(500, 500, 18, 18, -0.055, soil, 0x75b256)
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
  tile(60, 3.86, 20, -5.55, -0.03, soil, 0xe6d6c6)
  const headlands = [-5, 45].map((x) => tile(10.24, 100, x, 40, -0.023, soil, 0xc4b698))
  const passes = Array.from({ length: 12 }, (_, i) => {
    const base = tile(length, gap, length / 2, i * gap, 0, soil, 0xf3dcbe)
    const patch = tile(length, gap, length / 2, i * gap, 0.012, tilled, 0xffffff)
    return { base, patch }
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
  const sceneryParts: T.BufferGeometry[] = []
  const block = (x: number, y: number, z: number, w: number, h: number, d: number, c: number) =>
    sceneryParts.push(paint(new T.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), c))
  for (let i = 0; i <= 24; i++) {
    const x = -16 + i * 3
    block(x, 0.665, -6.12, 0.185, 1.37, 0.19, 0x74502d)
    if (i < 24) for (const y of [0.42, 1.014]) block(x + 1.5, y, -6.05, 3, 0.135, 0.084, 0x9b7041)
    if (i % 3 === 0 && (x < -5 || x > 34)) {
      const r = 1.35 + rand() * 0.73
      const z = -10 - rand() * 3
      block(x, 1.18, z, 0.37, 2.78, 0.38, 0x594129)
      for (let k = 0; k < 12; k++) {
        const g = new T.IcosahedronGeometry(0.68 + rand() * 0.72, 0)
        g.translate(x + (rand() - 0.5) * r * 1.6, 2.5 + rand() * 2.2, z + (rand() - 0.5) * r * 1.5)
        sceneryParts.push(paint(g, [0x485a25, 0x819539, 0x687d30, 0x415522][k % 4]))
      }
    }
  }
  for (let i = 0; i < 120; i++) {
    const r = 0.065 + rand() ** 3 * 0.55
    sceneryParts.push(
      paint(
        new T.IcosahedronGeometry(r, 0)
          .scale(1, 0.75, 1)
          .translate(rand() * 60 - 10, 0.06, -4 - rand() * 5),
        [0x808631, 0x58722a, 0x94845a, 0x77832a][i % 4],
      ),
    )
  }
  scenery(sceneryParts, scene).position.z = -3.76
  function blades(n: number, w: number, d: number, grass: boolean, ripe = false) {
    const palette = (
      grass
        ? [0x436221, 0x7a8827, 0x738b22, 0x9ea93b, 0x3c501c]
        : [0xe9a72c, 0xf8c447, 0xc5901a, 0xffda73, 0xd58422]
    ).map((hex) => new T.Color(hex))
    const flowerA = new T.Color(0xffdb53),
      flowerB = new T.Color(0xfff5e1)
    const tris = n * (ripe ? 5 : 2) + (grass ? Math.ceil(n / 5) : 0)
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
        z = grass ? -rand() * d : (((i % 26) + 0.5) * gap) / 26 - gap / 2 + (rand() - 0.5) * 0.118
      const h = grass ? 0.085 + rand() ** 2 * 0.42 : 0.518 + rand() * 0.44
      const c = palette[i % 5]
      const lean = (rand() - 0.54) * 0.35
      add(x, z, grass ? 0.055 : 0.085, h, lean, c)
      add(x, z, grass ? 0.055 : 0.085, h * 0.86, (rand() - 0.54) * 0.35, c)
      if (ripe) {
        // Stagger the kernels on either side of the tip of the stem.
        for (let j = 0; j < 3; j++) {
          const y = h - 0.05 + j * 0.05
          add(x + lean, z + 0.075, 0.04, y + 0.14, j === 1 ? -0.055 : 0.055, c, y)
        }
      }
      if (grass && i % 5 === 0)
        add(x, z, 0.068, h + 0.091, 0.05, i % 3 ? flowerA : flowerB)
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.BufferAttribute(vertices, 3))
    g.setAttribute('color', new T.BufferAttribute(cols, 3))
    g.computeVertexNormals()
    return g
  }
  const grass = new T.Mesh(
    blades(5000, 65, 6, true),
    new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }),
  )
  grass.position.set(-11, -0.032, -7.25)
  scene.add(grass)
  const grain = blades(1200, length, gap, false, true)
  const wheat = new T.MeshLambertMaterial({ side: T.DoubleSide, vertexColors: true })
  const sprouts = wheat.clone()
  // Replace gold vertex colors for the young crop.
  const young = blades(1200, length, gap, false)
  const attr = young.attributes.color
  for (let i = 0; i < attr.count; i++) attr.setXYZ(i, attr.getX(i) * 0.27, attr.getY(i) * 1.6, 0.026)
  // A flecked canopy fills the spaces between stems in aerial views.
  function canopy(ripe: boolean) {
    const buffer = document.createElement('canvas')
    buffer.width = 512
    buffer.height = 256
    const c = buffer.getContext('2d')!
    c.fillStyle = ripe ? '#986324' : '#503b1f'
    c.fillRect(0, 0, 512, 256)
    const flecks = ripe
      ? ['#c98e2e', '#ffd464', '#e2a53a', '#875619', '#dea533']
      : ['#7c9a2c', '#93aa30', '#94b439', '#344b1a', '#62791b']
    for (let j = 0; j < 26; j++) {
      const y = ((j + 0.5) * 256) / 26
      c.fillStyle = ripe ? '#bb7f26' : '#486522'
      c.fillRect(0, y - 3.5, 512, 7)
      for (let k = 0; k < 300; k++) {
        c.fillStyle = flecks[k % 5]
        c.fillRect(
          rand() * 512,
          y + (rand() - 0.5) * (ripe ? 9 : 6),
          1.5 + rand() * 3.5,
          1 + rand() * 2.5,
        )
      }
    }
    const map = new T.CanvasTexture(buffer)
    map.wrapS = T.RepeatWrapping
    map.repeat.x = 2
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 4
    return new T.MeshLambertMaterial({ map })
  }
  const gold = canopy(true),
    green = canopy(false)
  const leafLayer = passes.map((_, i) => {
    const plane = new T.Mesh(new T.PlaneGeometry(length, gap).rotateX(-Math.PI / 2), gold)
    plane.receiveShadow = true
    plane.position.z = i * gap
    scene.add(plane)
    return plane
  })
  const crops = passes.map((_, i) => {
    const m = new T.Mesh(grain, wheat)
    m.position.z = i * gap
    scene.add(m)
    return m
  })
  const dustGeo = new T.BufferGeometry()
  const dustPos = new T.BufferAttribute(new Float32Array(108 * 3), 3)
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
  function contact(x: number, z: number, w: number, h: number, opacity: number) {
    const m = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ map: shadeMap, transparent: true, opacity, depthWrite: false }),
    )
    m.position.set(x, 0.04, z)
    m.rotation.x = -Math.PI / 2
    rig.add(m)
  }
  contact(0, 0, 7, 3.6, 0.79)
  contact(-4.3, 0, 3.4, 9, 0.53)
  for (const x of [-1.05, 1.48]) for (const side of [-0.98, 0.98]) contact(x, side, 2.25, 1.1, 0.83)
  const center = new T.Vector3(),
    delta = new T.Vector3(),
    sunOffset = new T.Vector3(8, 19, 23),
    overviewOffset = new T.Vector3(0, 95, 9),
    followOffset = new T.Vector3(-34, 55, 52),
    curvePoint = new T.Vector3(),
    curveTan = new T.Vector3()
  let curveKey = '',
    cachedCurve: T.CubicBezierCurve3 | null = null
  const lastCanopyX = Array<number>(passes.length).fill(NaN),
    lastCanopySize = Array<number>(passes.length).fill(NaN)
  let overview = false,
    farm = initial,
    anim: Step | undefined,
    progress = 0
  const render = () => {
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
    renderer.render(scene, camera)
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    const width = Math.max(18.9, (16.3 * w) / h)
    renderer.setSize(w, h, false)
    camera.left = -width / 2
    camera.right = width / 2
    camera.top = (width * h) / w / 2
    camera.bottom = -camera.top
    if (overview) camera.zoom = fit()
    camera.updateProjectionMatrix()
    render()
  }
  function fit() {
    return Math.min(
      (camera.right * 2) / 66,
      (camera.top * 2) / Math.max(53, farm.rows.length * gap + 17),
    )
  }
  function aim() {
    center.set(
      overview ? 20 : rig.position.x - 1.42,
      overview ? 0 : 1,
      overview ? (farm.rows.length - 1) * gap * 0.5 : rig.position.z - 0.42,
    )
    delta.subVectors(center, orbit.target)
    orbit.target.copy(center)
    camera.position.add(delta)
    sun.target.position.copy(rig.position)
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
  function draw(f: Farm, step?: Step, t = 0) {
    const expanded = farm.rows.length !== f.rows.length
    farm = f
    anim = step
    progress = t
    if (overview && expanded) {
      camera.zoom = fit()
      camera.updateProjectionMatrix()
    }
    const working = step?.kind === 'work'
    const idx = working ? Number(step.value) : -1
    const from = Math.max(f.last, 0)
    const direction = idx % 2 === 0 ? 1 : -1
    let x = end(f.last),
      z = gap * from,
      angle = heading(from),
      u = 0,
      turn = 0
    if (working) {
      const resume = f.last === -1 && idx === 0
      const tx = resume ? startX : direction === 1 ? 4 : length - 4
      const route = resume
        ? 0
        : Math.min(0.65, 0.27 + Math.abs(tx - x) * 0.008 + Math.abs(idx - from) * 0.03)
      const v = route ? sat(t / route) : 1
      u = resume ? 0.225 + t * 0.775 : sat((t - route) / (1 - route))
      if (v < 1) {
        turn = Math.sin(v * Math.PI)
        const sign = from % 2 === 0 ? 1 : -1
        const a = heading(idx)
        if (Math.abs(idx - from) === 1 && f.last >= 0) {
          const cx = x,
            cz = z + ((idx - from) * gap) / 2
          const arc = sat(v / 0.64)
          turn = Math.sin(arc * Math.PI)
          x = cx + sign * ((gap / 2) * turn - 8 * sat((v - 0.64) / 0.36))
          z = cz - (((idx - from) * gap) / 2) * Math.cos(arc * Math.PI)
          angle = Math.atan2((idx - from) * turn, sign * Math.cos(Math.PI * arc))
        } else {
          const nextKey = `${x},${z},${sign},${tx},${direction},${idx}`
          if (curveKey !== nextKey || !cachedCurve) {
            curveKey = nextKey
            cachedCurve = new T.CubicBezierCurve3(
              new T.Vector3(x, 0, z),
              new T.Vector3(x + sign * 10, 0, z),
              new T.Vector3(tx - direction * 10, 0, idx * gap),
              new T.Vector3(tx, 0, idx * gap),
            )
          }
          cachedCurve.getPointAt(v, curvePoint)
          cachedCurve.getTangentAt(v, curveTan)
          x = curvePoint.x
          z = curvePoint.z
          angle = Math.atan2(curveTan.z, curveTan.x)
        }
        if (v > 0.82)
          angle += Math.atan2(Math.sin(a - angle), Math.cos(a - angle)) * ease((v - 0.82) / 0.18)
      } else {
        x = direction === 1 ? 4 + u * length : length - 4 - u * length
        z = idx * gap
        angle = heading(idx)
      }
    }
    rig.position.set(x, 0, z)
    rig.rotation.y = -angle
    tool.visible = f.tool === 'cultivator'
    header.visible = f.tool === 'harvester'
    drill.visible = f.tool === 'seeder'
    tool.rotation.z = -turn * 0.17
    drill.position.y = header.position.y = 0.36 * turn
    const travel = f.distance + (working ? t * 40 : 0)
    wheels.forEach((w, i) => (w.rotation.z = -travel / (i < 2 ? 0.655 : 0.945)))
    steer.forEach((a) => (a.rotation.y = -turn * 0.45 * direction))
    roller.rotation.z = -travel / 0.244
    reel.rotation.z = -travel / 0.485
    headlands.forEach((s) => {
      s.scale.z = (f.rows.length * gap) / 100
      s.position.z = ((f.rows.length - 1) * gap) / 2
    })
    for (let i = 0; i < passes.length; i++) {
      const { base, patch } = passes[i],
        crop = crops[i]
      const before = f.rows[i] as Stage | undefined
      const current = i === idx
      const after = current ? step!.state.rows[i] : before
      const canopyPlane = leafLayer[i]
      canopyPlane.visible = false
      base.visible = !!before
      patch.visible = false
      crop.visible = false
      if (!before) continue
      const harvested = f.stubble?.includes(i)
      base.material.map = before === 'soil' ? (harvested ? stubble : soil) : tilled
      base.material.color.setHex(before === 'soil' && !harvested ? colors[i % 4] : 0xffffff)
      const parked = !working && i === 0 && f.last < 0 && before === 'soil'
      if (current || parked) {
        const frac = parked ? 0.225 : u
        patch.visible = frac > 0
        patch.scale.x = frac
        patch.position.x = parked || direction === 1 ? frac * 20 : 40 - frac * 20
        patch.material.map = after === 'soil' && !parked ? stubble : tilled
        patch.material.color.setHex(after === 'growing' ? 0xad9379 : 0xffffff)
        const uv = patch.geometry.attributes.uv
        for (let j = 0; j < 4; j++) uv.setX(j, (patch.position.x + (j % 2 ? 20 : -20) * frac) / 12)
        uv.needsUpdate = true
      }
      const sow = current && after === 'growing'
      if (before === 'ripe' || before === 'growing' || sow) {
        const ripe = before === 'ripe'
        crop.geometry = ripe ? grain : young
        crop.material = ripe ? wheat : sprouts
        const size = current ? (sow ? u : 1 - u) : 1
        crop.visible = size > 0.001
        crop.scale.set(size, ripe ? 1 : 0.32, 1)
        const reverse = current && (sow ? direction === -1 : direction === 1)
        crop.position.x = reverse ? 40 * (1 - size) : 0
        canopyPlane.visible = crop.visible
        canopyPlane.material = ripe ? gold : green
        canopyPlane.scale.x = size
        canopyPlane.position.x = crop.position.x + 20 * size
        canopyPlane.position.y = ripe ? 0.405 : 0.082
        if (lastCanopyX[i] !== crop.position.x || lastCanopySize[i] !== size) {
          lastCanopyX[i] = crop.position.x
          lastCanopySize[i] = size
          const uv = canopyPlane.geometry.attributes.uv
          for (let j = 0; j < 4; j++) uv.setX(j, crop.position.x / length + (j % 2) * size)
          uv.needsUpdate = true
        }
      }
    }
    dust.visible = working && u > 0
    if (dust.visible) {
      for (let i = 0; i < dustPos.count; i++) {
        const a = (i * 0.618 + t * 5) % 1
        dustPos.setXYZ(
          i,
          -4.3 - a * 2.7,
          0.1 + Math.sin(i * 8) ** 2 * a,
          ((i % 17) - 8) * 0.423 + a * 0.43,
        )
      }
      dustPos.needsUpdate = true
    }
    aim()
    renderer.shadowMap.needsUpdate = true
    render()
    return working && u === 0
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  draw(initial)
  view('reset')
  orbit.addEventListener('change', render)
  return {
    draw,
    view,
    capture() {
      draw(farm, anim, progress)
      const out = document.createElement('canvas')
      out.width = 800
      out.height = Math.round((800 * canvas.height) / canvas.width)
      out.getContext('2d')!.drawImage(canvas, 0, 0, out.width, out.height)
      return out.toDataURL('image/jpeg', 0.78).split(',')[1]
    },
    dispose() {
      observer.disconnect()
      orbit.dispose()
      scene.traverse((m) => {
        if (m instanceof T.Mesh || m instanceof T.Points) {
          m.geometry.dispose()
          m.material.dispose()
        }
      })
      gold.map?.dispose()
      green.map?.dispose()
      ;[grain, young, green, gold, wheat, sprouts, shadeMap, soil, tilled, meadow, stubble].forEach((m) =>
        m.dispose(),
      )
      renderer.dispose()
    },
  }
}
