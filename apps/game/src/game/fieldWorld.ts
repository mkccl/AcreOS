import type {
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Vector3,
} from 'three'
import { harvesterFor, intake, type Harvester } from './harvesters.ts'
import {
  facesRight,
  position,
  currentRow,
  ROW_LENGTH,
  STEP_LENGTH,
  SECTIONS,
  type Field,
  type Row,
} from './farm.ts'

export function harvestMachine(field: Field, working?: number, owned?: readonly Harvester[]) {
  const index = working ?? field.last
  const row = typeof index === 'number' ? field.rows[index] : undefined
  const crop = row?.crop ?? row?.previous ?? field.rows.find((r) => r.state === 'ripe')?.crop
  const kind = harvesterFor[crop ?? 'wheat']
  return !owned || owned.includes(kind) ? kind : 'grain'
}

export const gap = 7.3,
  length = ROW_LENGTH

export function fitMeadow(
  camera: OrthographicCamera | PerspectiveCamera,
  target: Vector3,
  ground: Mesh<PlaneGeometry, MeshLambertMaterial>,
) {
  const radius = meadowRadius(camera, target, ground.position.y)
  const scale = Math.ceil((2 * radius) / ground.geometry.parameters.width)
  ground.scale.set(scale, 1, scale)
  ground.material.map?.repeat.setScalar(scale)
}

function meadowRadius(
  camera: OrthographicCamera | PerspectiveCamera,
  target: Vector3,
  groundY: number,
) {
  if ('isPerspectiveCamera' in camera) {
    // Every visible ground point lies inside the sphere through the far plane corners.
    const halfHeight = camera.far * Math.tan((camera.getEffectiveFOV() * Math.PI) / 360)
    const reach = Math.hypot(camera.far, halfHeight, halfHeight * camera.aspect)
    return reach + Math.max(Math.abs(camera.position.x), Math.abs(camera.position.z))
  }
  // At a shallow angle, a screen-space metre spans more than a metre of ground.
  const distance = camera.position.distanceTo(target)
  const cosTilt = (camera.position.y - target.y) / distance
  const reach = (camera.top / camera.zoom + Math.abs(target.y - groundY)) / cosTilt

  // The bottom of an orthographic view can reach behind the camera.
  const near = Math.min(0, Math.floor(distance - reach))
  const far = Math.ceil(distance + reach)
  if (camera.near !== near || camera.far !== far) {
    camera.near = near
    camera.far = far
    camera.updateProjectionMatrix()
  }

  return (
    Math.hypot(camera.right / camera.zoom, reach) + Math.max(Math.abs(target.x), Math.abs(target.z))
  )
}

// With an orthographic camera the whole ground plane has one affine transform.
// One grid unit spans one section across or one row down. Row 1 is centred on z = 0.
export function tileTransform(projection: Matrix4, width: number, height: number) {
  // The X and Z columns give the projected axes. SVG's Y points down.
  const m = projection.elements
  const dx = (m[8] * gap * width) / 2
  const dy = (-m[9] * gap * height) / 2
  return [
    (m[0] * STEP_LENGTH * width) / 2,
    (-m[1] * STEP_LENGTH * height) / 2,
    dx,
    dy,
    ((1 + m[12]) * width - dx) / 2,
    ((1 - m[13]) * height - dy) / 2,
  ]
}

const tau = Math.PI * 2
export function random(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

export interface Pose {
  x: number
  z: number
  angle: number
}
export interface Route {
  length: number
  at: (s: number) => Pose
}
// Shortest drivable path for a tractor with a fixed turning circle (Dubins).
export function route(a: Pose, b: Pose, radius = gap / 2): Route {
  const wrap = (v: number) => {
    const w = ((v % tau) + tau) % tau
    return tau - w < 1e-6 ? 0 : w
  }
  const dx = b.x - a.x,
    dz = b.z - a.z
  const d = Math.hypot(dx, dz) / radius,
    base = Math.atan2(dz, dx)
  const p = wrap(a.angle - base),
    q = wrap(b.angle - base)
  const sp = Math.sin(p),
    sq = Math.sin(q),
    cp = Math.cos(p),
    cq = Math.cos(q),
    cpq = Math.cos(p - q)
  let best: number[] = [],
    turns = [0, 0, 0],
    total = Infinity
  const offer = (word: number[], arcs: number[]) => {
    const sum = arcs[0] + arcs[1] + arcs[2]
    if (Number.isFinite(sum) && sum < total) {
      total = sum
      best = arcs
      turns = word
    }
  }
  const root = (v: number) => (v < 0 && v > -1e-9 ? 0 : Math.sqrt(v))
  for (const s of [1, -1]) {
    // One side is the mirror image of the other.
    const same = Math.atan2(s * (cq - cp), d + s * (sp - sq))
    offer(
      [s, 0, s],
      [
        wrap(s * (same - p)),
        root(2 + d * d - 2 * cpq + 2 * d * s * (sp - sq)),
        wrap(s * (q - same)),
      ],
    )
    const mid = root(d * d - 2 + 2 * cpq + 2 * d * s * (sp + sq))
    const cross = Math.atan2(-s * (cp + cq), d + s * (sp + sq)) - s * Math.atan2(-2, mid)
    offer([s, 0, -s], [wrap(s * (cross - p)), mid, wrap(s * (cross - q))])
    const k = (6 - d * d + 2 * cpq + 2 * d * s * (sq - sp)) / 8
    const turn = wrap(tau - Math.acos(k))
    const first = wrap(s * (Math.atan2(s * (cq - cp), d + s * (sp - sq)) - p) + turn / 2)
    offer([s, -s, s], [first, turn, wrap(s * (q - p) - first + turn)])
  }
  return {
    length: total * radius,
    at(distance) {
      let { x, z, angle } = a
      let left = distance / radius
      for (let i = 0; i < 3 && left > 0; i++) {
        const s = Math.min(left, best[i]),
          t = turns[i]
        if (t) {
          x += radius * t * (Math.sin(angle + t * s) - Math.sin(angle))
          z -= radius * t * (Math.cos(angle + t * s) - Math.cos(angle))
          angle += t * s
        } else {
          x += radius * s * Math.cos(angle)
          z += radius * s * Math.sin(angle)
        }
        left -= s
      }
      return { x, z, angle }
    },
  }
}

// Drive through the bay facing west. The north lane connects both headlands
// without crossing planted rows. Leave straight until the implement clears the doors.
export const garage: Pose = { x: -23, z: -12, angle: Math.PI }

export const entrance: Pose = { x: -13, z: 0, angle: 0 }

function through(...points: Pose[]): Route {
  const legs = points.slice(1).map((end, i) => route(points[i], end))
  return {
    length: legs.reduce((sum, leg) => sum + leg.length, 0),
    at(distance) {
      for (const leg of legs) {
        if (distance <= leg.length) return leg.at(distance)
        distance -= leg.length
      }
      return points[points.length - 1]
    },
  }
}

export function toGarage(from: Pose) {
  // A partial pass can leave the tractor mid-row. Exit straight before turning
  // onto the service lane, with the implement raised.
  const east = Math.cos(from.angle) > 0
  if (from.x >= 0 && from.x <= length) {
    const exit = { ...from, x: east ? length + 4 : -4 }
    return through(from, exit, { ...garage, x: east ? length - 1 : -12 }, garage)
  }
  return through(from, { ...garage, x: from.x > 0 ? length - 1 : -12 }, garage)
}

export function fromGarage() {
  return through(garage, { ...garage, x: -34 }, { x: -34, z: 0, angle: 0 }, entrance)
}

export function fromEntrance(rowZ: number) {
  return through(entrance, { x: -1, z: rowZ, angle: 0 }, { x: 4, z: rowZ, angle: 0 })
}

// A tractor tows its implement four metres behind it. Harvesters cut in
// front or pick alongside, with one vehicle per row on a paired pass.
export function tractorPose(field: Field): Pose {
  if (field.last === -1) return garage
  if (field.last === 'entrance') return entrance
  const forward = facesRight(field)
  const harvesting = field.tool === 'harvester'
  const offset = harvesting ? -intake(harvestMachine(field)) : 4
  return {
    x: position(field) * STEP_LENGTH + (forward ? offset : -offset),
    z: (currentRow(field) + (field.lastPair && !harvesting ? 0.5 : 0)) * gap,
    angle: forward ? 0 : Math.PI,
  }
}

export function drivePath(before: Field, after: Field, shuttle = false) {
  const start = tractorPose(before)
  const end = tractorPose(after)
  const across = before.distance !== after.distance
  const dx = (position(after) - position(before)) * STEP_LENGTH
  const entry = across ? { ...end, x: end.x - dx } : end
  // Back out before changing lanes when already facing into the field.
  // This leaves enough room to steer into the target without circling other rows.
  const trip = shuttle
    ? through(
        garage,
        { ...garage, x: -34 },
        { x: -34, z: 0, angle: 0 },
        entrance,
        { ...garage, x: -12 },
        garage,
      )
    : after.last === -1
      ? toGarage(start)
      : before.last === -1
        ? fromGarage()
        : before.last === 'entrance'
          ? before.tool === 'harvester'
            ? route(entrance, entry)
            : fromEntrance(entry.z)
          : undefined
  const back = !trip && start.angle === entry.angle && start.z !== entry.z ? 8 : 0
  const reverse = (s: number) => ({ ...start, x: start.x - Math.cos(start.angle) * s })
  const turn = trip ?? route(reverse(back), entry)
  const approach = back + turn.length
  const split = across ? Math.min(0.6, approach / (approach + STEP_LENGTH)) : 1
  const travel = facesRight(after) ? dx : -dx
  return {
    rotationDistance: turn.length - back + travel,
    at(t: number) {
      if (t < split || !across) {
        const alignment = t / split
        const s = alignment * approach - back
        if (s < 0)
          return { pose: reverse(s + back), driven: -s - back, curvature: 0, pass: 0, alignment }
        // Average the curve around the axle so the front wheels turn gradually.
        const a = Math.max(0, s - 1.1)
        const b = Math.min(turn.length, s + 1.1)
        const curvature = b > a ? (turn.at(b).angle - turn.at(a).angle) / (b - a) : 0
        return { pose: turn.at(s), driven: s - back, curvature, pass: 0, alignment }
      }
      const pass = (t - split) / (1 - split)
      const pose = { ...entry, x: entry.x + pass * dx }
      return { pose, driven: turn.length - back + pass * travel, curvature: 0, pass, alignment: 1 }
    },
  }
}

// Keep gaps when the player skips sections. Merge adjacent spans so a
// complete row still uses a single ground mesh and crop draw call.
export function sectionSpans(row: Row, active?: number, progress = 0, reverse = false) {
  const spans: { from: number; to: number; worked: boolean }[] = []
  function add(from: number, to: number, worked: boolean) {
    if (from >= to) return
    const prev = spans.at(-1)
    if (prev?.worked === worked) prev.to = to
    else spans.push({ from, to, worked })
  }
  for (let i = 0; i < SECTIONS; i++) {
    const from = i * STEP_LENGTH
    const to = from + STEP_LENGTH
    if (row.progress?.sections.includes(i)) add(from, to, true)
    else if (active === i) {
      const cut = reverse ? to - progress * STEP_LENGTH : from + progress * STEP_LENGTH
      add(from, cut, !reverse)
      add(cut, to, reverse)
    } else add(from, to, false)
  }
  return spans
}
