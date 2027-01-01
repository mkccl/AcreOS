import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

import type { FarmModel } from './catalog'

// Fit the actual projected vertices, so a curved tool or a long hedgerow
// gets the same margin as a box-shaped machine.
function prepare({ object, angle, elevation }: FarmModel) {
  const group = new T.Group().add(object)
  const bounds = new T.Box3().setFromObject(group, true)
  const floor = bounds.min.y
  group.rotation.set(elevation, -angle, 0)
  bounds.setFromObject(group, true)
  const size = bounds.getSize(new T.Vector3())
  const center = bounds
    .getCenter(new T.Vector3())
    .applyQuaternion(group.quaternion.clone().invert())
  group.rotation.set(0, 0, 0)
  object.position.sub(center)
  const scale = 1 / Math.max(size.x, size.y, size.z)
  group.scale.setScalar(scale)
  let triangles = 0
  group.traverse((part) => {
    if (!(part instanceof T.Mesh)) return
    part.castShadow = !part.material.transparent
    triangles += (part.geometry.index ?? part.geometry.attributes.position).count / 3
  })
  return {
    group,
    floor: (floor - center.y) * scale,
    width: size.x * scale,
    height: size.y * scale,
    offset: new T.Vector3().setFromSphericalCoords(4, Math.PI / 2 - elevation, angle),
    triangles,
  }
}

type Prepared = ReturnType<typeof prepare>

// One WebGL context draws the stills and then moves into the active dialog.
// The page has no idle animation loop.
export function createViewer(models: FarmModel[]) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
  const canvas = renderer.domElement
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 20)
  const sun = new T.DirectionalLight(0xfff0d7, 2.85)
  sun.position.set(3, 6, 4)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -1, right: 1, top: 1, bottom: -1 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.radius = 3
  const rim = new T.DirectionalLight(0xe4efff, 1.4)
  rim.position.set(-4, 3, -4)
  const ground = new T.Mesh(new T.PlaneGeometry(5, 5), new T.ShadowMaterial({ opacity: 0.22 }))
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(sun, rim, ground, new T.HemisphereLight(0xfffcf5, 0xd7e3ff, 1.6))

  function frame(model: Prepared, width: number, height: number) {
    const aspect = width / height
    const half = Math.max(model.height, model.width / aspect) * 0.63
    camera.top = half
    camera.bottom = -half
    camera.left = -half * aspect
    camera.right = half * aspect
    camera.updateProjectionMatrix()
  }

  function show(model: Prepared) {
    scene.add(model.group)
    renderer.shadowMap.needsUpdate = true
    ground.position.y = model.floor - 0.001
    camera.position.copy(model.offset)
    camera.lookAt(0, 0, 0)
    camera.zoom = 1
  }

  renderer.setSize(480, 320, false)
  const items = models.map((model) => {
    const item = prepare(model)
    show(item)
    frame(item, 480, 320)
    renderer.render(scene, camera)
    scene.remove(item.group)
    return {
      ...item,
      name: model.name,
      category: model.category,
      image: canvas.toDataURL('image/webp', 0.94),
    }
  })

  function inspect(model: Prepared, host: HTMLElement) {
    show(model)
    host.append(canvas)
    const controls = new OrbitControls(camera, canvas)
    controls.minZoom = 0.35
    controls.maxZoom = 12
    controls.zoomToCursor = true
    const draw = () => renderer.render(scene, camera)
    controls.addEventListener('change', draw)
    const resize = () => {
      const { clientWidth: w, clientHeight: h } = host
      if (!w || !h) return
      const dpr = Math.min(window.devicePixelRatio, 2, Math.sqrt(2_000_000 / (w * h)))
      renderer.setSize(w * dpr, h * dpr, false)
      frame(model, w, h)
      draw()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    resize()
    return {
      reset: () => controls.reset(),
      rotate(x: number, y: number) {
        controls.rotateLeft(x)
        controls.rotateUp(y)
        controls.update()
      },
      zoom(factor: number) {
        camera.zoom = T.MathUtils.clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom)
        camera.updateProjectionMatrix()
        draw()
      },
      dispose() {
        observer.disconnect()
        controls.dispose()
        canvas.remove()
        scene.remove(model.group)
      },
    }
  }

  function dispose() {
    const resources = new Set<{ dispose(): void }>()
    for (const { group } of items) {
      group.traverse((part) => {
        if (!(part instanceof T.Mesh)) return
        resources.add(part.geometry)
        for (const material of [part.material].flat()) {
          resources.add(material)
          for (const value of Object.values(material)) {
            if (value instanceof T.Texture) resources.add(value)
          }
        }
      })
    }
    resources.forEach((resource) => resource.dispose())
    ground.geometry.dispose()
    ground.material.dispose()
    sun.dispose()
    renderer.dispose()
  }

  return { items, inspect, dispose }
}

export type Viewer = ReturnType<typeof createViewer>
