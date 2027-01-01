import * as T from 'three'
import { MapControls } from 'three/addons/controls/MapControls.js'
import type { sunriseCamera } from './sunrise'

export type CameraMode = 'free' | 'follow' | 'overview' | 'overhead'
export type View = CameraMode | 'in' | 'out' | 'reset'

const switchDuration = 440
const overviewOffset = new T.Vector3(0, 95, 9)
const followOffset = new T.Vector3(-34, 55, 52)
const followPolar = new T.Spherical().setFromVector3(followOffset).phi

// Use the lens that drew the frame. The sunrise view and the grid have
// different projections, even though they share the same orbit controls.
export function vehicleAt(lens: T.Camera, point: T.Vector2, vehicles: T.Object3D[]) {
  const ray = new T.Raycaster()
  ray.setFromCamera(point, lens)
  let hit: T.Object3D | undefined
  for (const vehicle of vehicles) {
    vehicle.traverseVisible((part) => {
      if (!(part instanceof T.Mesh)) return
      const first = ray.intersectObject(part, false)[0]
      if (first && first.distance < ray.far) {
        ray.far = first.distance
        hit = vehicle
      }
    })
  }
  return hit
}

export function fieldCamera(
  canvas: HTMLCanvasElement,
  tractor: T.Object3D,
  overview: boolean,
  onMode: (mode: CameraMode) => void,
  bounds: () => { west: number; east: number; south: number },
) {
  const camera = new T.OrthographicCamera(-12, 12, 10, -10, 0.1, 350)
  const orbit = new MapControls(camera, canvas)
  orbit.minZoom = 0.075
  orbit.maxZoom = 2.3
  orbit.maxPolarAngle = 1.22
  orbit.minPolarAngle = 0.09
  let mode: CameraMode = overview ? 'overview' : 'free'
  let active = tractor
  let locked: T.Object3D | undefined
  let transition: { from: T.Vector3; start: number } | undefined
  let orthographic = overview
  let fieldId: number | undefined
  let heavy = false
  let aspect = 1
  let framingAspect: number | undefined
  let autoFit = false
  const center = new T.Vector3()

  function setMode(next: CameraMode, target?: T.Object3D) {
    transition = undefined
    locked = target
    if (mode === next) return
    mode = next
    onMode(next)
  }

  // Panning changes the orbit target. Zooming and rotating leave it alone.
  orbit.addEventListener('change', () => {
    autoFit = false
    if (locked && orbit.target.distanceToSquared(center) > 1e-10) setMode('free')
  })

  function fit() {
    const { west, east, south } = bounds()
    // Leave room for the objective, tractor and the equipment yard.
    const height = Math.max(0.6, 1 - 245 / Math.max(1, canvas.clientHeight))
    return Math.min((camera.right * 2) / (east - west), (camera.top * 2 * height) / (south + 23))
  }

  function aim(target: T.Object3D, progress = 1) {
    target.getWorldPosition(center)
    if (target === tractor) center.x -= (heavy ? 0.4 : 1.42) * Math.cos(tractor.rotation.y)
    center.y = 1
    center.z -= 0.42
    if (transition) center.lerp(transition.from, 1 - progress)
    camera.position.sub(orbit.target).add(center)
    orbit.target.copy(center)
  }

  // Folding the editor changes the canvas aspect. Only a new preset should
  // choose a camera distance and vertical span. Resizes reveal more or less at the sides.
  function resize() {
    const { clientWidth, clientHeight } = canvas
    if (!clientWidth || !clientHeight) return
    aspect = clientWidth / clientHeight
    framingAspect ??= aspect
    camera.top = Math.max(16.3, 18.9 / framingAspect) / 2
    camera.bottom = -camera.top
    camera.right = camera.top * aspect
    camera.left = -camera.right
    camera.updateProjectionMatrix()
  }

  function preset() {
    orthographic = mode === 'overview' || mode === 'overhead'
    framingAspect = undefined
    resize()
    if (mode === 'overview') {
      const { west, east, south } = bounds()
      orbit.target.set((west + east) / 2, 0, (south - 23) / 2)
    } else aim(locked ?? active)
    camera.position.copy(orbit.target).add(mode === 'overview' ? overviewOffset : followOffset)
    camera.zoom = mode === 'overview' ? fit() : 1
    camera.updateProjectionMatrix()
    orbit.update()
    autoFit = mode === 'overview'
  }

  function view(action: View) {
    if (action === 'in' || action === 'out') {
      autoFit = false
      camera.zoom = T.MathUtils.clamp(
        camera.zoom * (action === 'in' ? 1.25 : 0.8),
        orbit.minZoom,
        orbit.maxZoom,
      )
      camera.updateProjectionMatrix()
      orbit.update()
    } else if (action === 'free') {
      setMode('free')
    } else {
      setMode(action === 'reset' ? 'free' : action, action === 'follow' ? active : undefined)
      preset()
    }
  }

  return {
    camera,
    orbit,
    perspective(sky: ReturnType<typeof sunriseCamera>) {
      return sky.follow(
        orbit.target,
        orbit.getAzimuthalAngle(),
        orbit.getPolarAngle() - followPolar,
        camera.zoom,
        aspect,
        framingAspect,
      )
    },
    get mode() {
      return mode
    },
    get orthographic() {
      return orthographic
    },
    view,
    select(target: T.Object3D, now = performance.now()) {
      if (target === locked) return setMode('free')
      setMode('follow', target)
      autoFit = false
      // Keep the lens, zoom and orbit angle, including when selecting from the map.
      if (
        canvas.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        aim(target)
      } else {
        center.copy(orbit.target)
        transition = { from: center.clone(), start: now }
      }
    },
    animate(now: number) {
      if (!transition || !locked) return false
      // Aim at the live position so the camera meets a moving vehicle without a jump.
      const progress = T.MathUtils.smoothstep(now - transition.start, 0, switchDuration)
      if (progress === 1) transition = undefined
      aim(locked, progress)
      return progress < 1
    },
    resize,
    update(id: number, heavyTractor: boolean, resized: boolean, machine = tractor) {
      active = machine
      heavy = heavyTractor
      if (fieldId !== id) {
        fieldId = id
        if (locked) setMode('free')
        preset()
      } else if (autoFit && resized) {
        preset()
      } else if (locked) {
        if (!locked.visible) setMode('free')
        else if (!transition) aim(locked)
      }
    },
  }
}
