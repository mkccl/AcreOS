import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createHarvester } from './harvesterModels'
import { isHarvester } from './harvesters'
import { farmModels } from './farmModels'
import { random } from './fieldWorld'
import { outdoors, type ShopItem } from './shopScenes'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
async function load(name: string, signal: AbortSignal) {
  const response = await fetch('/shop/' + name + '.glb', { signal })
  if (!response.ok) throw Error('Could not load ' + name)
  const { scene } = await loader.parseAsync(await response.arrayBuffer(), '')
  scene.traverse((part) => {
    if (!(part instanceof T.Mesh)) return
    // Blender's procedural concrete shader has no glTF equivalent.
    if (part.material.name === '575b5c') part.material.color.setHex(0x747373)
    part.receiveShadow = true
    part.castShadow = !part.material.transparent
    if (part.material.transparent) part.material.depthWrite = false
  })
  return scene
}

// The shop exports only geometry and solid colours, with no external textures.
function release(root: T.Object3D) {
  root.removeFromParent()
  root.traverse((part) => {
    if (!(part instanceof T.Mesh)) return
    part.geometry.dispose()
    part.material.dispose()
  })
}

export function createShopViewer(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true })
  renderer.toneMapping = T.NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  const scene = new T.Scene()
  // Soften the contact between the model and the sunlit floor.
  const buffer = document.createElement('canvas')
  buffer.width = buffer.height = 128
  const ctx = buffer.getContext('2d')!
  const shade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  shade.addColorStop(0, '#0009')
  shade.addColorStop(0.55, '#0005')
  shade.addColorStop(1, '#0000')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, 128, 128)
  const gradient = new T.CanvasTexture(buffer)
  const contact = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshBasicMaterial({
      map: gradient,
      transparent: true,
      depthWrite: false,
    }),
  )
  contact.rotation.x = -Math.PI / 2
  contact.position.y = 0.005
  scene.add(contact)
  const distance = 11
  const camera = new T.PerspectiveCamera(28, 1, 0.1, 100)
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.minPolarAngle = 0.16
  controls.maxPolarAngle = Math.PI / 2 - 0.07
  controls.minDistance = 4.4
  controls.maxDistance = 14
  controls.rotateSpeed = 0.7

  // Softbox reflections keep the glass, paint and bare steel distinct.
  const room = new RoomEnvironment()
  const generator = new T.PMREMGenerator(renderer)
  const reflections = generator.fromScene(room, 0.04, 0.1, 60, { size: 64 })
  scene.environment = reflections.texture
  scene.environmentIntensity = 0.42
  room.dispose()
  generator.dispose()
  const daylight = new T.HemisphereLight(0xfffbef, 0xd7e2ff, 0.42)
  const key = new T.DirectionalLight(0xffefcf)
  key.position.set(-7, 12, 6)
  key.castShadow = true
  key.shadow.mapSize.set(1536, 1536)
  key.shadow.normalBias = 0.012
  key.shadow.bias = -0.00015
  key.shadow.radius = 3
  Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, far: 40 })
  key.shadow.camera.updateProjectionMatrix()
  const rim = new T.DirectionalLight(0xdfedff, 1.5)
  rim.position.set(4, 5, -6)
  const studio = new T.Group().add(key, rim)
  scene.add(daylight, studio)

  let garage: T.Group | undefined
  let pasture: T.Mesh | undefined
  let product: T.Group | undefined
  let frame = 0
  let height = 6
  let width = 8
  function draw() {
    cancelAnimationFrame(frame)
    frame = 0
    if (!product) return
    // Keep the open-front service bay behind the turntable. Outside, orbit
    // the whole plot so the landscape stays fixed relative to the building.
    if (garage?.parent && garage.rotation.y !== controls.getAzimuthalAngle()) {
      studio.rotation.y = garage.rotation.y = controls.getAzimuthalAngle()
      renderer.shadowMap.needsUpdate = true
    }
    renderer.render(scene, camera)
  }
  function invalidate() {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    const ratio = Math.min(window.devicePixelRatio, 2, Math.sqrt(2_000_000 / (w * h)))
    renderer.setSize(w * ratio, h * ratio, false)
    camera.aspect = w / h
    camera.fov = T.MathUtils.radToDeg(
      2 * Math.atan(Math.max(height, width / camera.aspect) / (2 * distance)),
    )
    camera.updateProjectionMatrix()
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  controls.addEventListener('change', invalidate)

  async function show(item: ShopItem, signal: AbortSignal) {
    const outside = outdoors(item)
    const [model, bay] = await Promise.all([
      isHarvester(item) ? createHarvester(item).body : load(item, signal),
      outside ? undefined : (garage ?? load('garage', signal)),
    ])
    if (signal.aborted) {
      release(model)
      if (bay && bay !== garage) release(bay)
      return
    }
    if (product) release(product)
    garage?.removeFromParent()
    pasture?.removeFromParent()
    if (bay) {
      garage = bay
      scene.add(garage)
    } else {
      pasture ??= farmModels(random(57)).createPasture()
      scene.add(pasture)
    }
    scene.background = new T.Color(outside ? 0xb9e4fa : 0x253638)
    scene.fog = outside ? new T.Fog(0xd5edf5, 13, 54) : null
    studio.rotation.y = 0
    key.intensity = outside ? 2.3 : 2.1
    rim.intensity = outside ? 0.15 : 0.94

    // Match the three-quarter view on the cards. Fit even the widest
    // cutter and the tallest straddle machine inside the inspection bay.
    if (isHarvester(item)) {
      model.rotation.y = -0.75
      const size = new T.Box3().setFromObject(model, true).getSize(new T.Vector3())
      model.scale.setScalar(Math.min(7.1 / size.x, 4.1 / size.y, 6.6 / size.z))
    }
    const bounds = new T.Box3().setFromObject(model, true)
    const center = bounds.getCenter(new T.Vector3())
    model.position.set(-center.x, outside ? 0 : 0.006 - bounds.min.y, -center.z)
    const size = bounds.getSize(new T.Vector3())
    contact.scale.set(size.x * 1.35, size.z * 1.35, 1)
    contact.material.opacity = outside ? 0.58 : 1
    product = model
    scene.add(model)
    const low = bounds.max.y < 2
    const elevation =
      low || item === 'field' || item === 'expand' || item === 'farm' ? 0.5 : outside ? 0.21 : 0.27
    height = isHarvester(item) ? 6.9 : low ? 5.7 : outside ? 5 : 6
    width = isHarvester(item) ? 10.2 : low ? 9.5 : outside ? 7.3 : 8
    controls.target.set(0, center.y * 0.84, 0)
    camera.position
      .setFromSphericalCoords(distance, Math.PI / 2 - elevation, 0)
      .add(controls.target)
    controls.update()
    controls.saveState()
    renderer.shadowMap.needsUpdate = true
    resize()
  }

  return {
    show,
    controls,
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.dispose()
      if (product) release(product)
      if (garage) release(garage)
      if (pasture) release(pasture)
      release(contact)
      gradient.dispose()
      key.dispose()
      reflections.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
