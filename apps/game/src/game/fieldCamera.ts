import * as T from 'three'
import { MapControls } from 'three/addons/controls/MapControls.js'
import { gap, length } from './fieldWorld.ts'
import type { sunriseCamera } from './sunrise'

export type CameraMode = 'free' | 'follow' | 'overview' | 'overhead' | 'rows'
export type View = CameraMode | 'in' | 'out' | 'reset'
export type Showcase = {
  // Fit the machine between these shares of the canvas height, clear of any panels.
  clear?: [top: number, bottom: number]
  // Start high above the farm.
  opening?: boolean
  // Stand back instead and stay with the machine when it drives off.
  follow?: boolean
}
type Shot = { target: T.Vector3; offset: T.Spherical; zoom: number; lift: number }

const switchDuration = 440
const overviewOffset = new T.Vector3(0, 95, 9)
const followOffset = new T.Vector3(-34, 55, 52)
const followView = new T.Spherical().setFromVector3(followOffset)
// The metres in view from top to bottom at zoom 1.
const span = (aspect: number) => Math.max(16.3, 18.9 / aspect)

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
  bounds: () => {
    west: number
    east: number
    south: number
    rows: number
    yard?: { x: number; z: number }
  },
  onRelease?: () => void,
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
  let lift = 0
  let flight:
    | { from: Shot; to: () => Shot; start?: number; duration: number; rise: number; land(): void }
    | undefined
  let placing = false
  // The view to return to after showing the machines.
  let home:
    | (Shot & { mode: CameraMode; locked?: T.Object3D; orthographic: boolean; autoFit: boolean })
    | undefined
  const center = new T.Vector3()

  function setMode(next: CameraMode, target?: T.Object3D) {
    transition = flight = undefined
    locked = target
    if (mode === next) return
    mode = next
    onMode(next)
  }

  // Only deliberate releases change the editor. Playback can also hide a
  // vehicle or switch fields while the player is still editing its job.
  function release() {
    if (!locked) return
    setMode('free')
    onRelease?.()
  }

  // Panning changes the orbit target. Zooming and rotating leave it alone.
  orbit.addEventListener('change', () => {
    if (placing) return
    flight = undefined
    autoFit = false
    if (locked && orbit.target.distanceToSquared(center) > 1e-10) release()
  })

  function fit() {
    const { west, east, south } = bounds()
    // Leave room for the objective, tractor and the equipment yard.
    const height = Math.max(0.6, 1 - 245 / Math.max(1, canvas.clientHeight))
    return Math.min((camera.right * 2) / (east - west), (camera.top * 2 * height) / (south + 23))
  }

  function locate(target: T.Object3D) {
    target.getWorldPosition(center)
    if (target === tractor) center.x -= (heavy ? 0.4 : 1.42) * Math.cos(tractor.rotation.y)
    center.y = 1
    center.z -= 0.42
    return center
  }

  function aim(target: T.Object3D, progress = 1) {
    locate(target)
    if (transition) center.lerp(transition.from, 1 - progress)
    camera.position.sub(orbit.target).add(center)
    orbit.target.copy(center)
  }

  function raise(amount: number) {
    lift = amount
    if (lift) camera.setViewOffset(1, 1, 0, lift, 1, 1)
    else camera.clearViewOffset()
  }

  const current = (): Shot => ({
    target: orbit.target.clone(),
    offset: new T.Spherical().setFromVector3(camera.position.clone().sub(orbit.target)),
    zoom: camera.zoom,
    lift,
  })

  function place(next: Shot) {
    orbit.target.copy(next.target)
    camera.position.setFromSpherical(next.offset).add(next.target)
    camera.zoom = next.zoom
    raise(next.lift)
    // The sunrise lens reads its angle from the controls.
    placing = true
    orbit.update()
    placing = false
  }

  function fly(to: () => Shot, land = () => {}, cut = still()) {
    const from = current()
    const next = to()
    const distance = from.target.distanceTo(next.target)
    // Rise on long trips so the ground doesn't rush past.
    const rise = Math.max(0, Math.log((distance * Math.sqrt(from.zoom * next.zoom)) / 22))
    const duration =
      900 + 14 * Math.min(distance, 60) + 420 * Math.abs(Math.log(next.zoom / from.zoom))
    flight = { from, to, duration, rise, land }
    if (cut) soar(Infinity)
  }

  function soar(now: number) {
    const { from, to, duration, rise, land } = flight!
    const start = (flight!.start ??= now)
    const progress = now === Infinity ? 1 : T.MathUtils.clamp((now - start) / duration, 0, 1)
    const eased = T.MathUtils.smootherstep(progress, 0, 1)
    const mix = (a: number, b: number) => a + (b - a) * eased
    // Machines can move in the meantime. Head for where they are now.
    const next = to()
    const turn = next.offset.theta - from.offset.theta
    place({
      target: from.target.clone().lerp(next.target, eased),
      offset: new T.Spherical(
        mix(from.offset.radius, next.offset.radius),
        mix(from.offset.phi, next.offset.phi),
        from.offset.theta + Math.atan2(Math.sin(turn), Math.cos(turn)) * eased,
      ),
      zoom: Math.exp(
        mix(Math.log(from.zoom), Math.log(next.zoom)) - rise * 4 * eased * (1 - eased),
      ),
      lift: mix(from.lift, next.lift),
    })
    if (progress < 1) return true
    flight = undefined
    land()
    return false
  }

  const still = () =>
    !!canvas.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches

  // Folding the editor changes the canvas aspect. Only a new preset should
  // choose a camera distance and vertical span. Resizes reveal more or less at the sides.
  function resize() {
    const { clientWidth, clientHeight } = canvas
    if (!clientWidth || !clientHeight) return
    aspect = clientWidth / clientHeight
    framingAspect ??= aspect
    camera.top = span(framingAspect) / 2
    camera.bottom = -camera.top
    camera.right = camera.top * aspect
    camera.left = -camera.right
    camera.updateProjectionMatrix()
  }

  function preset() {
    orthographic = mode === 'overview' || mode === 'overhead' || mode === 'rows'
    flight = home = undefined
    raise(0)
    framingAspect = undefined
    resize()
    if (mode === 'rows') {
      // Frame the crop itself, leaving space for the mission above and the dock below.
      const depth = bounds().rows * gap
      orbit.target.set(length / 2, 0, depth / 2 - gap)
      camera.position.copy(orbit.target).add(new T.Vector3(-17, 60, 72))
      camera.zoom = Math.min(
        (camera.right * 2) / (length + depth * 0.23 + 12),
        (camera.top * 2 * Math.max(0.47, 1 - 295 / canvas.clientHeight)) /
          (0.63 * (depth + length * 0.23)),
      )
      camera.updateProjectionMatrix()
      orbit.update()
      autoFit = true
      return
    }
    if (mode === 'overview') {
      const { west, east, south } = bounds()
      orbit.target.set((west + east) / 2, 0, (south - 23) / 2)
    } else aim(locked ?? active)
    camera.position.copy(orbit.target).add(mode === 'overview' ? overviewOffset : followOffset)
    camera.zoom = mode === 'overview' ? fit() : 1
    // Open on the whole parking yard while the tractor stands in it.
    const { yard } = bounds()
    if (mode === 'free' && yard && orbit.target.x < yard.x + 25 && orbit.target.z > 8) {
      orbit.target.set(yard.x, 1, yard.z)
      camera.position.copy(orbit.target).add(followOffset)
      camera.zoom = Math.min((camera.right * 2) / 100, (camera.top * 2) / 80)
    }
    camera.updateProjectionMatrix()
    orbit.update()
    autoFit = mode === 'overview'
  }

  function view(action: View) {
    if (action === 'in' || action === 'out') {
      flight = undefined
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
        orbit.getPolarAngle() - followView.phi,
        camera.zoom,
        aspect,
        framingAspect,
        lift,
      )
    },
    get mode() {
      return mode
    },
    get orthographic() {
      return orthographic
    },
    view,
    release,
    select(target: T.Object3D, now = performance.now()) {
      if (target === locked) return release()
      setMode('follow', target)
      autoFit = false
      // Keep the lens, zoom and orbit angle, including when selecting from the map.
      if (still()) {
        aim(target)
      } else {
        center.copy(orbit.target)
        transition = { from: center.clone(), start: now }
      }
    },
    // Visit a machine without changing the view the player had before.
    // Leave it out to return to that view.
    showcase(machine?: T.Object3D, { clear = [0, 1], opening, follow }: Showcase = {}) {
      const before = home ?? { ...current(), mode, locked, orthographic, autoFit }
      if (!machine) {
        // Choosing a preset or another field on the way replaces the earlier view.
        const back = { ...before, lift: 0 }
        home = undefined
        setMode(back.locked ? 'follow' : 'free', back.locked)
        return fly(
          () => (back.locked ? { ...back, target: locate(back.locked) } : back),
          () => {
            orthographic = back.orthographic
            autoFit = back.autoFit
            setMode(back.mode, back.locked)
          },
          // The map has a different lens. Flying there would end with a jump.
          back.orthographic || still(),
        )
      }
      home = before
      setMode(follow ? 'follow' : 'free', follow ? machine : undefined)
      orthographic = autoFit = false
      const scale = span(framingAspect ?? aspect) / span(aspect)
      if (follow)
        return fly(() => ({ target: locate(machine), offset: followView, zoom: scale, lift: 0 }))
      const [top, bottom] = clear
      // Combines stand taller than tractors.
      const size = machine === tractor ? 1.2 : 1.05
      const zoom = scale * size * T.MathUtils.clamp(1.9 * (bottom - top), 0.5, 1)
      // The wheels are closer to the camera, so the middle of a machine sits low in the picture.
      const lift = T.MathUtils.clamp(0.55 - (top + bottom) / 2, 0, 0.3)
      // Look up at its front from the side it faces. Zooming out must not raise the camera.
      const nose = machine.localToWorld(new T.Vector3(1, 0, 0))
      const east = nose.x > machine.getWorldPosition(new T.Vector3()).x
      const offset = new T.Spherical(
        followView.radius,
        Math.min(orbit.maxPolarAngle, followView.phi + 0.07 + 1.45 * Math.max(0, 1 - zoom)),
        east ? 0.6 : -0.6,
      )
      if (opening) {
        place({
          target: locate(machine)
            .clone()
            .add(new T.Vector3(6, 0, 5.5)),
          offset: new T.Spherical(offset.radius, followView.phi, offset.theta - 0.35),
          zoom: zoom / 5,
          lift,
        })
      }
      fly(() => ({ target: locate(machine), offset, zoom, lift }))
    },
    animate(now: number) {
      if (flight) return soar(now)
      // Ease out of the tour's shifted lens if the player takes over on the way back.
      const shifted = lift > 0 && !home
      if (shifted) raise(lift > 0.002 ? lift * 0.8 : 0)
      if (!transition || !locked) return shifted
      // Aim at the live position so the camera meets a moving vehicle without a jump.
      const progress = T.MathUtils.smoothstep(now - transition.start, 0, switchDuration)
      if (progress === 1) transition = undefined
      aim(locked, progress)
      return progress < 1 || shifted
    },
    resize() {
      if (autoFit && mode === 'rows') preset()
      else resize()
    },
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
        else if (!transition && !flight) aim(locked)
      }
    },
  }
}
