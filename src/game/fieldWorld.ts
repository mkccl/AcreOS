import * as T from 'three'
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

export type Crop = NonNullable<Row['crop']>
export const gap = 7.3,
  length = ROW_LENGTH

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

// The implement trails the tractor by four metres. A row change ends with
// the implement at the edge, ready to start a straight pass on the next command.
export function tractorPose(field: Field): Pose {
  if (field.last === -1) return garage
  if (field.last === 'entrance') return entrance
  const forward = facesRight(field)
  return {
    x: position(field) * STEP_LENGTH + (forward ? 4 : -4),
    z: (currentRow(field) + (field.lastPair ? 0.5 : 0)) * gap,
    angle: forward ? 0 : Math.PI,
  }
}

export function drivePath(before: Field, after: Field) {
  const start = tractorPose(before)
  const end = tractorPose(after)
  const across = before.distance !== after.distance
  const dx = (position(after) - position(before)) * STEP_LENGTH
  const entry = across ? { ...end, x: end.x - dx } : end
  // Back out before changing lanes when already facing into the field.
  // This leaves enough room to steer into the target without circling other rows.
  const trip =
    after.last === -1
      ? toGarage(start)
      : before.last === -1
        ? fromGarage()
        : before.last === 'entrance'
          ? fromEntrance(entry.z)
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

export interface Planting {
  geometry: T.BufferGeometry
  canopy: T.CanvasTexture
  height: number
  // Draw only the plants between two positions along the row.
  clip: (from: number, to: number) => void
}
type Point = [number, number, number]

// Every plant of a kind has the same vertex count and plants are sorted along
// the row. Partly worked rows are therefore just a smaller draw range.
export function cropKit(light = false) {
  const cache = new Map<string, Planting>()
  function plantsFor(crop: Crop, ripe: boolean, sample = false) {
    const rand = random(crop.length * 97 + (ripe ? 7 : 3))
    const between = (a: number, b: number) => a + rand() * (b - a)
    const pick = (list: number[]) => new T.Color(list[Math.floor(rand() * list.length)])
    const plants: { x: number; pos: number[]; col: number[] }[] = []
    let pos: number[] = [],
      col: number[] = []
    function tri(a: Point, b: Point, c: Point, color: T.Color, shade = [0.6, 0.8, 1.15]) {
      // Face upward so foliage catches the sun from the camera's side.
      const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
      pos.push(...a, ...(up < 0 ? [...c, ...b] : [...b, ...c]))
      for (const m of up < 0 ? [shade[0], shade[2], shade[1]] : shade)
        col.push(color.r * m, color.g * m, color.b * m)
    }
    function leaf(
      [x, y, z]: Point,
      a: number,
      reach: number,
      rise: number,
      droop: number,
      w: number,
      color: T.Color,
    ) {
      const c = Math.cos(a),
        s = Math.sin(a)
      const at = (t: number, h: number, side: number): Point => [
        x + c * reach * t - s * side,
        y + h,
        z + s * reach * t + c * side,
      ]
      const l = at(0.45, rise, -w),
        r = at(0.45, rise, w)
      tri(at(0, 0, 0), l, r, color, [0.45, 0.85, 0.95])
      tri(l, r, at(1, rise - droop, 0), color, [0.85, 0.95, 1.25])
    }
    function spindle(
      [x, y, z]: Point,
      r: number,
      h: number,
      tilt: number,
      a: number,
      color: T.Color,
    ) {
      const lean = (t: number): Point => [
        x + Math.cos(a) * tilt * t,
        y + h * t,
        z + Math.sin(a) * tilt * t,
      ]
      const [mx, my, mz] = lean(0.42)
      const ring = Array.from({ length: 5 }, (_, i): Point => {
        const b = (i * tau) / 5
        return [mx + r * Math.cos(b), my, mz + r * Math.sin(b)]
      })
      ring.forEach((p, i) => {
        const n = ring[(i + 1) % 5]
        tri(lean(0), p, n, color, [0.65, 0.85, 0.85])
        tri(p, n, lean(1), color, [0.95, 1.05, 1.2])
      })
    }
    function grow(x: number, z: number) {
      if (crop === 'wheat') {
        const h = between(0.52, 0.96) * (ripe ? 1 : 0.36)
        const c = pick(
          ripe
            ? [0xe9a72c, 0xf8c447, 0xc5901a, 0xffda73, 0xd58422]
            : [0x6f9d2a, 0x86ad33, 0x5c8a22, 0x9cba41],
        )
        const lean = between(-0.19, 0.16)
        for (let k = 0; k < 2; k++)
          tri(
            [x - 0.085, 0, z],
            [x + 0.085, 0.005, z + 0.018],
            [x + (k === 0 ? lean : between(-0.19, 0.16)), h * (1 - k * 0.13), z + 0.085],
            c,
            [0.48, 0.67, 1.21],
          )
        if (ripe) {
          // Three staggered kernels along the tip of the taller stem.
          for (let j = 0; j < 3; j++) {
            const y = h - 0.05 + j * 0.05
            tri(
              [x + lean - 0.04, y, z + 0.075],
              [x + lean + 0.04, y, z + 0.093],
              [x + lean + (j === 1 ? -0.055 : 0.055), y + 0.14, z + 0.115],
              c,
            )
          }
        }
      } else if (crop === 'carrot') {
        const n = ripe ? 6 : 4,
          size = ripe ? between(0.85, 1.15) : between(0.42, 0.6)
        if (ripe) {
          const orange = pick([0xff7a14, 0xf56a0c, 0xff8b26])
          spindle([x, -0.2, z], 0.17, 0.46, 0, 0, orange)
        }
        for (let i = 0; i < n; i++) {
          const a = (i / n) * tau + between(-0.3, 0.3)
          const c = pick(
            ripe ? [0x3f8a2c, 0x57a137, 0x2f7527, 0x6db043] : [0x5aa650, 0x6db85c, 0x489244],
          )
          const reach = between(0.3, 0.46) * size,
            rise = between(0.36, 0.56) * size
          const root: Point = [x + Math.cos(a) * 0.05, ripe ? 0.2 : 0, z + Math.sin(a) * 0.05]
          leaf(root, a, reach, rise, 0.12 * size, 0.055 * size, c)
          // Side leaflets give carrot tops their feathery outline.
          if (i % 2) continue
          const tip: Point = [
            x + Math.cos(a) * reach * 0.6,
            root[1] + rise * 0.96,
            z + Math.sin(a) * reach * 0.6,
          ]
          for (const s of [-1, 1]) {
            const b = a + s * 1.05
            tri(
              [tip[0], tip[1] - 0.09 * size, tip[2]],
              tip,
              [tip[0] + Math.cos(b) * 0.2 * size, tip[1] + 0.03, tip[2] + Math.sin(b) * 0.2 * size],
              c,
            )
          }
        }
      } else {
        const h = ripe ? between(1.75, 2.15) : between(0.55, 0.78)
        const stem = new T.Color(ripe ? 0x8d9440 : 0x78ab3a)
        const w = ripe ? 0.036 : 0.026
        tri([x - w, 0, z], [x + w, 0, z], [x, h, z], stem)
        tri([x, 0, z - w], [x, 0, z + w], [x, h, z], stem)
        const n = ripe ? 6 : 4,
          plane = rand() * tau
        for (let i = 0; i < n; i++) {
          const y = h * (0.12 + (0.72 * i) / n)
          const c = pick(
            ripe
              ? i < 3
                ? [0xb79c4a, 0xa8923f]
                : [0x5d8a2c, 0x6f9834, 0x4c7a27, 0x87a03c]
              : [0x86c440, 0x74b236, 0x9ad04f],
          )
          leaf(
            [x, y, z],
            plane + i * Math.PI + between(-0.5, 0.5),
            (ripe ? between(0.6, 0.85) : between(0.36, 0.52)) * (1 - i * 0.04),
            ripe ? 0.27 : 0.21,
            ripe ? 0.33 : 0.1,
            ripe ? 0.062 : 0.048,
            c,
          )
        }
        if (ripe) {
          const a = plane + 1.3
          for (const s of [0, 1]) {
            const b = a + s * Math.PI
            spindle(
              [x + Math.cos(b) * 0.05, h * (0.5 + s * 0.12), z + Math.sin(b) * 0.05],
              0.095,
              0.48,
              0.24,
              b,
              pick([0xffcb2e, 0xffd84f, 0xf7bb1c]),
            )
          }
          for (let i = 0; i < 4; i++)
            leaf(
              [x, h - 0.04, z],
              (i * tau) / 4 + a,
              0.24,
              0.27,
              0.02,
              0.026,
              pick([0xe9c367, 0xf4d78a]),
            )
        }
      }
    }
    const [lines, spacing] = { wheat: [26, 0.86], carrot: [7, 0.52], corn: [8, 0.75] }[crop]
    const across = sample ? 3 : Math.floor(length / spacing)
    const rows = sample ? (crop === 'wheat' ? 7 : 2) : lines
    for (let j = 0; j < rows; j += light ? 2 : 1)
      for (let i = 0; i < across; i++) {
        const x = Math.min(length, Math.max(0, (i + 0.5 + between(-0.3, 0.3)) * spacing))
        const wobble = crop === 'wheat' ? 0.06 : 0.05
        pos = []
        col = []
        grow(x, ((j + 0.5) * gap) / lines - gap / 2 + between(-wobble, wobble))
        plants.push({ x, pos, col })
      }
    plants.sort((a, b) => a.x - b.x)
    const each = plants[0].pos.length
    const vertices = new Float32Array(plants.length * each),
      colors = new Float32Array(vertices.length)
    plants.forEach((p, i) => {
      vertices.set(p.pos, i * each)
      colors.set(p.col, i * each)
    })
    const xs = plants.map((p) => p.x)
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.BufferAttribute(vertices, 3))
    geometry.setAttribute('color', new T.BufferAttribute(colors, 3))
    geometry.computeVertexNormals()
    return { geometry, xs, each, lines, rand }
  }
  function build(crop: Crop, ripe: boolean): Planting {
    const { geometry, xs, each, lines, rand } = plantsFor(crop, ripe)
    const index = (x: number) => {
      let lo = 0,
        hi = xs.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (xs[mid] < x) lo = mid + 1
        else hi = mid
      }
      return lo
    }
    return {
      geometry,
      canopy: canopy(crop, ripe, lines, rand, light),
      height: crop === 'wheat' && ripe ? 0.405 : 0.082,
      clip(from, to) {
        const a = from <= 0 ? 0 : index(from),
          b = to >= length ? xs.length : index(to)
        geometry.setDrawRange((a * each) / 3, (Math.max(0, b - a) * each) / 3)
      },
    }
  }
  return {
    sample(crop: Crop) {
      return plantsFor(crop, true, true).geometry
    },
    get(crop: Crop, ripe: boolean) {
      const key = crop + ripe
      let planting = cache.get(key)
      if (!planting) cache.set(key, (planting = build(crop, ripe)))
      return planting
    },
    dispose() {
      for (const p of cache.values()) {
        p.geometry.dispose()
        p.canopy.dispose()
      }
      cache.clear()
    },
  }
}

// A flecked ground layer fills the gaps between plants and carries the crop's
// colour when the whole field is in view.
function canopy(crop: Crop, ripe: boolean, lines: number, rand: () => number, light: boolean) {
  const [soil, band, width, flecks] = {
    wheat: ripe
      ? ['#986324', '#bb7f26', 18, ['#c98e2e', '#ffd464', '#e2a53a', '#875619', '#dea533']]
      : ['#503b1f', '#486522', 12, ['#7c9a2c', '#93aa30', '#94b439', '#344b1a', '#62791b']],
    carrot: ripe
      ? ['#4a3018', '#2c5a1f', 46, ['#3f8a2c', '#2f7527', '#57a137', '#24491a', '#e96f16']]
      : ['#5b3c20', '#53602a', 16, ['#5aa650', '#489244', '#4e3a1e', '#6db85c', '#3b6a34']],
    corn: ripe
      ? ['#4f3d1d', '#4b5a20', 40, ['#5d7a2a', '#8c7f36', '#3b4c1a', '#b49a48', '#6f8a30']]
      : ['#583d20', '#4d6826', 20, ['#74b236', '#86c440', '#466b22', '#5b8f2c', '#3d4a1c']],
  }[crop] as [string, string, number, string[]]
  const buffer = document.createElement('canvas')
  buffer.width = 512
  buffer.height = 256
  const c = buffer.getContext('2d')!
  c.scale(0.5, 0.5)
  c.fillStyle = soil
  c.fillRect(0, 0, 1024, 512)
  for (let k = 0; k < 1500; k++) {
    c.fillStyle = k % 2 ? '#0002' : '#fff1'
    c.fillRect(rand() * 1024, rand() * 512, 2 + rand() * 4, 1 + rand() * 3)
  }
  for (let j = 0; j < lines; j++) {
    const y = ((j + 0.5) * 512) / lines
    c.fillStyle = band
    c.globalAlpha = 0.8
    c.fillRect(0, y - width * 0.38, 1024, width * 0.76)
    c.globalAlpha = 1
    for (let k = 0; k < 7800 / lines; k++) {
      c.fillStyle = flecks[k % 5]
      c.fillRect(rand() * 1024, y + (rand() - 0.5) * width, 3 + rand() * 7, 2 + rand() * 5)
    }
  }
  const map = new T.CanvasTexture(buffer)
  map.wrapS = T.RepeatWrapping
  map.repeat.x = 2
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = light ? 1 : 4
  return map
}
