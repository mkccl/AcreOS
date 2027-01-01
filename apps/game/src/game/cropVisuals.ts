import * as T from 'three'
import type { Crop } from './market'
import { gap, length, random } from './fieldWorld.ts'

export interface Planting {
  geometry: T.BufferGeometry
  canopy: T.CanvasTexture
  height: number
  // Draw only the plants between two positions along the row.
  clip: (from: number, to: number) => void
}
type Point = [number, number, number]
type Plant = ReturnType<typeof shaper>
// Soil, band, band width, flecks, height above the soil, plants per 20 m.
type Ground = [string, string, number, string[], number?, number?]
interface Look {
  lines: number
  spacing: number
  wobble?: number
  jitter?: number
  // Picked plants keep their place, stems and leaves, and lose only the fruit.
  perennial?: boolean
  // Colour of the harvest spray behind the header.
  produce: number
  growing: Ground
  ripe: Ground
  grow: (p: Plant, x: number, z: number, ripe: boolean) => void
}

const tau = Math.PI * 2
// No plant reaches higher, so rows can be culled by a fixed box.
export const headroom = 4

// The few shapes every plant is made of. They collect one plant at a time.
function shaper(rand: () => number, fruitRand: () => number, light: boolean) {
  let source = rand
  let pos: number[] = [],
    col: number[] = []
  const between = (a: number, b: number) => a + source() * (b - a)
  const pick = (list: number[]) => new T.Color(list[Math.floor(source() * list.length)])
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
    sides = 5,
    waist = 0.42,
  ) {
    const lean = (t: number): Point => [
      x + Math.cos(a) * tilt * t,
      y + h * t,
      z + Math.sin(a) * tilt * t,
    ]
    const [mx, my, mz] = lean(waist)
    const ring = Array.from({ length: sides }, (_, i): Point => {
      const b = (i * tau) / sides
      return [mx + r * Math.cos(b), my, mz + r * Math.sin(b)]
    })
    ring.forEach((p, i) => {
      const n = ring[(i + 1) % sides]
      tri(lean(0), p, n, color, [0.65, 0.85, 0.85])
      tri(p, n, lean(1), color, [0.95, 1.05, 1.2])
    })
  }
  // Two crossed triangles that taper to a point.
  function stem(x: number, z: number, w: number, h: number, color: T.Color) {
    tri([x - w, 0, z], [x + w, 0, z], [x, h, z], color)
    tri([x, 0, z - w], [x, 0, z + w], [x, h, z], color)
  }
  // A three-sided post, trunk, branch or cane.
  function pole(a: Point, b: Point, r: number, color: T.Color, end = r) {
    const corner = ([x, y, z]: Point, i: number, r: number): Point => [
      x + Math.cos((i * tau) / 3 + 0.5) * r,
      y,
      z + Math.sin((i * tau) / 3 + 0.5) * r,
    ]
    for (let i = 0; i < 3; i++) {
      const m = 0.72 + i * 0.16
      tri(corner(a, i, r), corner(a, i + 1, r), corner(b, i, end), color, [m, m, m])
      tri(corner(a, i + 1, r), corner(b, i, end), corner(b, i + 1, end), color, [m, m, m])
    }
  }
  // A flat diamond for petals, pods and blossom.
  function chip([x, y, z]: Point, a: number, w: number, h: number, color: T.Color, tilt = 0.5) {
    const dx = Math.cos(a) * w,
      dz = Math.sin(a) * w
    const tx = -Math.sin(a) * h * tilt,
      tz = Math.cos(a) * h * tilt
    const l: Point = [x - dx, y, z - dz],
      r: Point = [x + dx, y, z + dz]
    tri(l, r, [x + tx, y - h, z + tz], color, [0.95, 0.95, 0.8])
    tri(l, r, [x - tx, y + h, z - tz], color, [1, 1, 1.2])
  }
  // Leaves spiral up a stem. Later leaves start higher and reach less far.
  function bush(
    [x, y, z]: Point,
    n: number,
    h: number,
    reach: number,
    w: number,
    colors: number[],
    rise = 0.16,
    droop = 0.12,
  ) {
    const a = source() * tau
    for (let i = 0; i < n; i++)
      leaf(
        [x, y + (h * i) / n, z],
        a + i * 2.4 + between(-0.25, 0.25),
        reach * between(0.85, 1.15) * (1 - (0.45 * i) / n),
        rise * between(0.85, 1.15),
        droop,
        w,
        pick(colors),
      )
  }
  // Single blades fan out from one root.
  function tuft(
    x: number,
    z: number,
    n: number,
    h: number,
    r: number,
    w: number,
    colors: number[],
  ) {
    const a = source() * tau
    for (let i = 0; i < n; i++) {
      const b = a + (i * tau) / n + between(-0.3, 0.3),
        out = r * between(0.5, 1.2)
      const dx = -Math.sin(b) * w,
        dz = Math.cos(b) * w
      tri(
        [x - dx, 0, z - dz],
        [x + dx, 0.005, z + dz],
        [x + Math.cos(b) * out, h * between(0.8, 1.1), z + Math.sin(b) * out],
        pick(colors),
        [0.5, 0.7, 1.2],
      )
    }
  }
  // Cereal straw. Returns where the taller stem leans.
  function straw(x: number, z: number, h: number, color: T.Color) {
    const lean = between(-0.19, 0.16)
    for (let k = 0; k < 2; k++)
      tri(
        [x - 0.085, 0, z],
        [x + 0.085, 0.005, z + 0.018],
        [x + (k === 0 ? lean : between(-0.19, 0.16)), h * (1 - k * 0.13), z + 0.085],
        color,
        [0.48, 0.67, 1.21],
      )
    return lean
  }
  return {
    light,
    between,
    pick,
    tri,
    leaf,
    spindle,
    stem,
    pole,
    chip,
    bush,
    tuft,
    straw,
    // Fruit has its own random stream, so picking it leaves the plant alone.
    fruit(draw: () => void) {
      source = fruitRand
      draw()
      source = rand
    },
    take() {
      const plant = { pos, col }
      pos = []
      col = []
      return plant
    },
  }
}

const bark = [0x6b4a2c, 0x7a5836, 0x5c3f26]

const looks: Record<Crop, Look> = {
  wheat: {
    lines: 26,
    spacing: 0.86,
    wobble: 0.06,
    produce: 0xe5b23a,
    growing: ['#503b1f', '#486522', 12, ['#7c9a2c', '#93aa30', '#94b439', '#344b1a', '#62791b']],
    ripe: [
      '#986324',
      '#bb7f26',
      18,
      ['#c98e2e', '#ffd464', '#e2a53a', '#875619', '#dea533'],
      0.405,
    ],
    grow({ between, pick, tri, straw }, x, z, ripe) {
      const h = between(0.52, 0.96) * (ripe ? 1 : 0.36)
      const c = pick(
        ripe
          ? [0xe9a72c, 0xf8c447, 0xc5901a, 0xffda73, 0xd58422]
          : [0x6f9d2a, 0x86ad33, 0x5c8a22, 0x9cba41],
      )
      const lean = straw(x, z, h, c)
      if (!ripe) return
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
    },
  },
  barley: {
    lines: 26,
    spacing: 0.86,
    wobble: 0.06,
    produce: 0xf0dca0,
    growing: ['#4d3c22', '#4f7a3c', 13, ['#7fb05a', '#98c46c', '#6a9c4c', '#36562c', '#a9cf7c']],
    ripe: ['#a5814a', '#cfae6c', 19, ['#e6cf92', '#f6e6b6', '#d2b070', '#a8844c', '#ecd8a0'], 0.34],
    grow({ between, pick, tri, straw }, x, z, ripe) {
      const h = between(0.5, 0.82) * (ripe ? 1 : 0.46)
      const c = pick(
        ripe ? [0xe3c67c, 0xf0dca0, 0xd2ae62, 0xf6e7b8] : [0x7fb35a, 0x92c26a, 0x6aa04a, 0xa6cf7a],
      )
      const lean = straw(x, z, h, c)
      if (!ripe) return
      // Ears nod over, and their long pale awns keep going.
      const tip: Point = [x + lean, h - 0.02, z + 0.085]
      const s = between(0.85, 1.15)
      const neck: Point = [tip[0] - 0.1 * s, tip[1] + 0.07, tip[2] + 0.02]
      const end: Point = [tip[0] - 0.27 * s, tip[1] - 0.03, tip[2] + 0.05]
      tri(tip, [neck[0], neck[1] - 0.07, neck[2] + 0.04], end, c, [0.8, 0.85, 1])
      tri(tip, neck, end, c, [1, 1.1, 1.2])
      const awn = new T.Color(0xfff0c4)
      for (let j = 0; j < 3; j++)
        tri(
          [neck[0] - j * 0.05, neck[1] - j * 0.03, neck[2]],
          [neck[0] - j * 0.05 - 0.025, neck[1] - j * 0.03 - 0.03, neck[2] + 0.02],
          [end[0] - 0.2 * s, end[1] + 0.1 - j * 0.1, end[2] - 0.04 + j * 0.05],
          awn,
          [0.9, 0.9, 1.1],
        )
    },
  },
  oats: {
    lines: 24,
    spacing: 0.9,
    wobble: 0.07,
    produce: 0xe9dcb4,
    growing: ['#4b3b24', '#3f6c48', 12, ['#6fa578', '#86b98a', '#5b9166', '#2f5038', '#9acca0']],
    ripe: ['#8f7d4c', '#b5a468', 18, ['#d6c88e', '#efe6c0', '#bfae72', '#87784a', '#a9ac66'], 0.38],
    grow({ between, pick, tri, straw }, x, z, ripe) {
      const h = between(0.66, 1.02) * (ripe ? 1 : 0.4)
      const c = pick(
        ripe ? [0xc9b673, 0xb5a862, 0xd8c88a, 0xa8a65c] : [0x6fa87c, 0x84ba8c, 0x5a9468],
      )
      const lean = straw(x, z, h, c)
      if (!ripe) return
      // Loose spikelets hang on both sides of an open panicle.
      const husk = pick([0xf3eac8, 0xe8dbb0, 0xfaf3da])
      for (let j = 0; j < 6; j++) {
        const t = 0.62 + j * 0.075,
          side = (j % 2 ? 1 : -1) * (0.17 - j * 0.018)
        const px = x + lean * t + side,
          pz = z + 0.085 * t + (j % 3) * 0.03
        tri(
          [px - 0.035, h * t + 0.02, pz],
          [px + 0.035, h * t + 0.03, pz + 0.02],
          [px + side * 0.25, h * t - 0.12, pz + 0.03],
          husk,
          [1, 1.05, 0.8],
        )
      }
    },
  },
  rice: {
    lines: 16,
    spacing: 0.6,
    wobble: 0.04,
    jitter: 0.14,
    produce: 0xf2e2a6,
    // Young rice stands in a flooded paddy.
    growing: [
      '#4f7a86',
      '#5f8f86',
      9,
      ['#86d24e', '#9be060', '#6cba44', '#a8d8de', '#7cc8a0'],
      0.05,
      32,
    ],
    ripe: ['#7d7a34', '#a99c3c', 24, ['#c9b548', '#e6cf6a', '#9aa63c', '#788436', '#d9bd52'], 0.24],
    grow({ between, pick, leaf, tuft }, x, z, ripe) {
      if (!ripe)
        return tuft(x, z, 5, between(0.36, 0.5), 0.15, 0.028, [0x86dc4c, 0x9cea62, 0x6cc43e])
      const h = between(0.52, 0.68)
      tuft(x, z, 5, h, 0.24, 0.036, [0xa8b443, 0x8fa83a, 0xc4ba4c])
      // Heavy heads bend over and hang from the clump.
      const a = between(0, tau)
      for (let i = 0; i < 3; i++)
        leaf(
          [x, h * 0.3, z],
          a + (i * tau) / 3 + between(-0.4, 0.4),
          between(0.34, 0.44),
          h * 0.62,
          0.24,
          0.05,
          pick([0xf0cf5e, 0xe2b944, 0xf8e08a]),
        )
    },
  },
  canola: {
    lines: 14,
    spacing: 0.62,
    wobble: 0.1,
    produce: 0xffe23a,
    growing: ['#4f3b22', '#3f6f4a', 22, ['#5f9a66', '#76ae76', '#4b8256', '#2f5a3c', '#a9b84a']],
    ripe: ['#77801c', '#c2b414', 34, ['#ffe21c', '#fff05a', '#eec90e', '#8f9a24', '#ffd800'], 0.46],
    grow({ between, pick, stem, leaf, chip, bush }, x, z, ripe) {
      if (!ripe) return bush([x, 0, z], 5, 0.14, 0.3, 0.085, [0x5f9f72, 0x78b384, 0x4c8a60], 0.15)
      const h = between(0.86, 1.14)
      stem(x, z, 0.03, h, pick([0x7da042, 0x6b9038]))
      const a = between(0, tau)
      for (const s of [0, 1])
        leaf([x, h * 0.4, z], a + s * 2.8, 0.26, 0.1, 0.1, 0.06, pick([0x6c9a4a, 0x82aa52]))
      // Loose clusters of four-petalled flowers.
      for (let i = 0; i < 5; i++) {
        const b = a + i * 2.4,
          r = 0.05 + i * 0.032
        chip(
          [x + Math.cos(b) * r, h - i * 0.055 + 0.03, z + Math.sin(b) * r],
          b,
          0.085,
          0.05,
          pick([0xffe21c, 0xffef4d, 0xf8d00a]),
          1.5,
        )
      }
    },
  },
  corn: {
    lines: 8,
    spacing: 0.75,
    produce: 0xffd23f,
    growing: ['#583d20', '#4d6826', 20, ['#74b236', '#86c440', '#466b22', '#5b8f2c', '#3d4a1c']],
    ripe: ['#4f3d1d', '#4b5a20', 40, ['#5d7a2a', '#8c7f36', '#3b4c1a', '#b49a48', '#6f8a30']],
    grow({ between, pick, leaf, spindle, stem }, x, z, ripe) {
      const h = ripe ? between(1.75, 2.15) : between(0.55, 0.78)
      stem(x, z, ripe ? 0.036 : 0.026, h, new T.Color(ripe ? 0x8d9440 : 0x78ab3a))
      const n = ripe ? 6 : 4,
        plane = between(0, tau)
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
      if (!ripe) return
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
    },
  },
  sugarcane: {
    lines: 6,
    spacing: 0.8,
    wobble: 0.1,
    produce: 0xcfd98a,
    growing: ['#553c22', '#56803a', 26, ['#8ecb5a', '#a5dc6c', '#6fae46', '#44702c', '#7cbc50']],
    ripe: ['#3f3a1c', '#466a2a', 62, ['#6fa23e', '#8fc052', '#4f7a2e', '#a78a5a', '#2f4a1c']],
    grow({ between, pick, leaf, pole }, x, z, ripe) {
      const a = between(0, tau)
      if (!ripe) {
        for (let i = 0; i < 6; i++)
          leaf(
            [x, 0, z],
            a + (i * tau) / 6 + between(-0.3, 0.3),
            between(0.32, 0.55),
            between(0.5, 0.78),
            0.16,
            0.045,
            pick([0x9bdc5c, 0x84cb4c, 0xb0e673]),
          )
        return
      }
      for (const s of [0, 1]) {
        const b = a + s * Math.PI
        const h = between(2, 2.45) - s * 0.25
        const foot: Point = [x + Math.cos(b) * 0.09, 0, z + Math.sin(b) * 0.09]
        const at = (t: number): Point => [
          foot[0] + Math.cos(b) * 0.16 * t,
          h * t,
          foot[2] + Math.sin(b) * 0.16 * t,
        ]
        // Joints alternate between green and purple cane.
        const tones = [0xa9703f, 0xc9c25c, 0x9a5f4c]
        for (let i = 0; i < 3; i++)
          pole(at(i / 3), at((i + 1) / 3), 0.055, new T.Color(tones[i]), 0.045)
        for (let i = 0; i < 5; i++)
          leaf(
            at(0.84 + i * 0.04),
            b + i * 2.4 + between(-0.3, 0.3),
            between(0.6, 0.9),
            between(0.34, 0.55),
            between(0.3, 0.6),
            0.055,
            pick([0x7cb944, 0x94cf58, 0x67a238]),
          )
      }
    },
  },
  sunflower: {
    lines: 6,
    spacing: 0.92,
    produce: 0x5b4632,
    growing: [
      '#563c20',
      '#587a2c',
      34,
      ['#82b840', '#9acb54', '#659a34', '#466c26', '#b5d266'],
      0.082,
      22,
    ],
    ripe: [
      '#4c4a1e',
      '#55702a',
      58,
      ['#f2b81c', '#5f8030', '#ffcf34', '#7a5a22', '#d99a14', '#4f6e28'],
      0.082,
      22,
    ],
    grow({ between, pick, tri, leaf, pole, spindle }, x, z, ripe) {
      const h = ripe ? between(1.5, 1.95) : between(0.52, 0.72)
      const a = between(0, tau)
      const stalk = new T.Color(ripe ? 0x7f9a3c : 0x8fbd4a)
      pole([x, 0, z], [x, h, z], ripe ? 0.04 : 0.03, stalk, 0.024)
      const n = ripe ? 6 : 5
      for (let i = 0; i < n; i++)
        leaf(
          [x, h * (0.16 + (0.66 * i) / n), z],
          a + i * 2.4 + between(-0.2, 0.2),
          (ripe ? 0.52 : 0.36) * (1 - i * 0.07),
          0.13,
          0.2,
          ripe ? 0.15 : 0.11,
          pick(ripe ? [0x5f9434, 0x74a840, 0x4f822c] : [0x86c244, 0x9ad058, 0x74b038]),
        )
      if (!ripe) return spindle([x, h - 0.03, z], 0.085, 0.19, 0, 0, pick([0xb5d85c, 0xa2cb4c]))
      // All heads follow the sun, tilted up towards the open side of the field.
      const turn = between(1.75, 2.45)
      const out: Point = [Math.cos(turn) * 0.76, 0.65, Math.sin(turn) * 0.76]
      const side: Point = [-Math.sin(turn), 0, Math.cos(turn)]
      const top: Point = [-out[1] * Math.cos(turn), 0.76, -out[1] * Math.sin(turn)]
      const size = between(0.88, 1.12)
      const at = (b: number, r: number, lift: number): Point => {
        const u = Math.cos(b) * r * size,
          v = Math.sin(b) * r * size
        return [
          x + side[0] * u + top[0] * v + out[0] * lift,
          h + side[1] * u + top[1] * v + out[1] * lift,
          z + side[2] * u + top[2] * v + out[2] * lift,
        ]
      }
      for (let i = 0; i < 14; i++) {
        const b = (i * tau) / 14
        const c = pick([0xffc61a, 0xffd93a, 0xffb30f])
        tri(
          at(b - 0.3, 0.19, 0.05),
          at(b + 0.3, 0.19, 0.05),
          at(b, 0.44, 0.08),
          c,
          [0.95, 0.95, 1.1],
        )
      }
      const seeds = new T.Color(0x6b3d1a)
      for (let i = 0; i < 8; i++) {
        const b = (i * tau) / 8
        tri(at(0, 0, 0.13), at(b, 0.2, 0.07), at(b + tau / 8, 0.2, 0.07), seeds, [0.62, 1.15, 1.15])
      }
    },
  },
  soybean: {
    lines: 9,
    spacing: 0.56,
    produce: 0xdcbf7c,
    growing: ['#54391f', '#47742c', 42, ['#62a53c', '#78b94a', '#4c8a30', '#35601f', '#8cc65c']],
    ripe: ['#5c4023', '#8a6530', 40, ['#b98d48', '#d6ae62', '#99703a', '#6b4b26', '#c9a040']],
    grow({ between, pick, stem, chip, bush }, x, z, ripe) {
      if (!ripe)
        return bush([x, 0.02, z], 8, 0.3, 0.32, 0.105, [0x66ad3e, 0x7cc04c, 0x539434, 0x8ecb5e])
      const h = between(0.6, 0.78)
      stem(x, z, 0.035, h, pick([0x8a6434, 0x9c7540]))
      bush([x, 0.16, z], 4, 0.34, 0.27, 0.085, [0xcfa23e, 0xb98838, 0xdcb756], 0.08, 0.16)
      // Dry, furry pods hang all along the stem.
      const a = between(0, tau)
      for (let i = 0; i < 6; i++) {
        const b = a + i * 2.1
        chip(
          [x + Math.cos(b) * 0.11, h * (0.3 + i * 0.12), z + Math.sin(b) * 0.11],
          b + 1.57,
          0.045,
          0.105,
          pick([0xd9b670, 0xc49a54, 0xe8cc8e]),
          0.3,
        )
      }
    },
  },
  pea: {
    lines: 8,
    spacing: 0.58,
    produce: 0x9be04a,
    growing: [
      '#553b22',
      '#5a8a58',
      36,
      ['#8cc68a', '#a4d6a0', '#6fac72', '#4c7c50', '#80bc80', '#98cc94', '#e4ecd8'],
    ],
    ripe: ['#4c3a20', '#5c9440', 50, ['#8fd04e', '#b2ea62', '#6bab48', '#477a34', '#c9f27e']],
    grow({ between, pick, stem, chip, bush, leaf }, x, z, ripe) {
      const h = ripe ? between(0.6, 0.78) : between(0.34, 0.46)
      const greens = ripe ? [0x76b860, 0x8cc872, 0x62a452] : [0x92cc96, 0x7dbc86, 0xa8d9a8]
      stem(x, z, 0.022, h + 0.04, new T.Color(ripe ? 0x6fae58 : 0x86c48c))
      bush([x, 0, z], ripe ? 8 : 7, h, 0.27, 0.075, greens, 0.1, 0.07)
      const a = between(0, tau)
      // Curling tendrils reach above the leaves.
      for (const s of [0, 1])
        leaf([x, h, z], a + s * 2.9, 0.2, 0.16, 0.05, 0.014, new T.Color(0xb4e088))
      if (ripe)
        for (let i = 0; i < 5; i++) {
          // Plump pods, three times as long as they are wide.
          const b = a + i * 2.4
          chip(
            [x + Math.cos(b) * 0.09, h * (0.36 + i * 0.13), z + Math.sin(b) * 0.09],
            b + 1.57,
            0.05,
            0.15,
            pick([0xb6f04c, 0xa4e43e, 0xc8f76c]),
            0.25,
          )
        }
      else
        for (let i = 0; i < 2; i++) {
          const b = a + 1 + i * 2.6
          chip(
            [x + Math.cos(b) * 0.13, h * (0.85 + i * 0.2), z + Math.sin(b) * 0.13],
            b,
            0.055,
            0.05,
            pick([0xffffff, 0xfff4fa, 0xf3d9ee]),
            1,
          )
        }
    },
  },
  potato: {
    lines: 7,
    spacing: 0.68,
    produce: 0xd9b06a,
    growing: [
      '#523a22',
      '#3f6a2c',
      40,
      ['#4f8f38', '#63a546', '#3c7430', '#2e5a24', '#58983e', '#468634', '#e6dcee'],
    ],
    ripe: ['#5f4024', '#70652e', 40, ['#8f9440', '#b0a84c', '#d9b271', '#6c7434', '#a98648']],
    grow({ between, pick, bush, chip, spindle }, x, z, ripe) {
      bush(
        [x, 0.03, z],
        7,
        ripe ? 0.16 : 0.26,
        ripe ? 0.38 : 0.36,
        0.095,
        ripe ? [0xa3a34a, 0x8a9a44, 0xbdae54, 0x72883c] : [0x4f9440, 0x62a84c, 0x3f7f36],
        ripe ? 0.11 : 0.15,
        0.14,
      )
      const a = between(0, tau)
      if (!ripe) {
        for (let i = 0; i < 3; i++) {
          const b = a + i * 2.1
          chip(
            [x + Math.cos(b) * 0.09, 0.47 + i * 0.02, z + Math.sin(b) * 0.09],
            b,
            0.055,
            0.045,
            pick([0xffffff, 0xf3e6ff, 0xd6b6f0]),
            1.3,
          )
        }
        return
      }
      // Tubers push out of the ridge.
      for (let i = 0; i < 3; i++) {
        const b = a + i * 2.1
        spindle(
          [x + Math.cos(b) * 0.34, -0.05, z + Math.sin(b) * 0.34],
          0.14,
          0.23,
          0.06,
          b,
          pick([0xe3bd7e, 0xd2a662, 0xeccb92]),
          4,
          0.5,
        )
      }
    },
  },
  sugar_beet: {
    lines: 7,
    spacing: 0.66,
    produce: 0xefe2c4,
    growing: [
      '#573d23',
      '#54722c',
      26,
      ['#5ea83e', '#74bc4c', '#488c34', '#4e3a1e', '#35662a'],
      0.082,
      30,
    ],
    ripe: [
      '#43301b',
      '#245a28',
      58,
      ['#2f8038', '#44994a', '#1f662c', '#5cb058', '#38883f', '#c9bd96'],
      0.082,
      30,
    ],
    grow({ between, pick, bush, spindle }, x, z, ripe) {
      if (!ripe)
        return bush([x, 0, z], 6, 0.05, 0.27, 0.07, [0x5fb044, 0x76c254, 0x4a983a], 0.17, 0.08)
      const size = between(0.88, 1.12)
      spindle([x, -0.14, z], 0.19 * size, 0.36, 0, 0, pick([0xf1e6cc, 0xe6d6b4, 0xf7efdc]))
      // A tall crown of broad, glossy leaves.
      bush(
        [x, 0.16, z],
        10,
        0.1,
        0.48 * size,
        0.115,
        [0x2e8a3c, 0x3f9f4a, 0x257432, 0x57b45a],
        0.37 * size,
        0.15,
      )
    },
  },
  carrot: {
    lines: 7,
    spacing: 0.52,
    produce: 0xf47a1c,
    growing: ['#5b3c20', '#53602a', 16, ['#5aa650', '#489244', '#4e3a1e', '#6db85c', '#3b6a34']],
    ripe: ['#4a3018', '#2c5a1f', 46, ['#3f8a2c', '#2f7527', '#57a137', '#24491a', '#e96f16']],
    grow({ between, pick, tri, leaf, spindle }, x, z, ripe) {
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
    },
  },
  onion: {
    lines: 10,
    spacing: 0.46,
    produce: 0xd98f3a,
    growing: ['#5f4327', '#54724a', 10, ['#6fa886', '#88bd98', '#5b9272', '#4e3a22', '#a2d0ac']],
    ripe: ['#6a4929', '#8a6a34', 26, ['#d98f3a', '#efb25a', '#a8a44c', '#b8692a', '#8f9a48']],
    grow({ between, pick, leaf, spindle, tuft }, x, z, ripe) {
      if (!ripe)
        return tuft(x, z, 5, between(0.36, 0.5), 0.13, 0.024, [0x74b08e, 0x8cc4a2, 0x5e9a7a])
      // Golden bulbs sit on the soil once their tops have flopped over.
      spindle(
        [x, -0.05, z],
        between(0.12, 0.15),
        0.27,
        0,
        0,
        pick([0xe09a3e, 0xcf7f30, 0xf0b45c, 0xb95f34]),
      )
      const a = between(0, tau)
      for (let i = 0; i < 3; i++)
        leaf(
          [x, 0.17, z],
          a + i * 0.55 + between(-0.2, 0.2),
          between(0.32, 0.46),
          0.07,
          0.2,
          0.024,
          pick([0xa8b055, 0xc2bb62, 0x8fa24a]),
        )
    },
  },
  lettuce: {
    lines: 8,
    spacing: 0.62,
    jitter: 0.1,
    produce: 0xa6e05a,
    growing: [
      '#573b22',
      '#6a8a38',
      16,
      ['#a2dc58', '#b8ea70', '#84c044', '#4c351c', '#c9f288'],
      0.082,
      32,
    ],
    ripe: [
      '#54391f',
      '#5f9a34',
      48,
      ['#9be04e', '#bdf078', '#78bf3e', '#d6f9a0', '#8f4560'],
      0.082,
      32,
    ],
    grow({ between, pick, bush, spindle }, x, z, ripe) {
      if (!ripe)
        return bush([x, 0, z], 6, 0.05, 0.17, 0.06, [0xa6e25c, 0xbcee78, 0x8fd04a], 0.08, 0.03)
      // Every few heads is a red-leaf variety.
      const red = between(0, 1) < 0.22
      const size = between(0.88, 1.1)
      bush(
        [x, 0.01, z],
        7,
        0.06,
        0.4 * size,
        0.15,
        red ? [0x8c3f58, 0xa4506a, 0x74324a] : [0x84cc44, 0x98dc54, 0x70b83a],
        0.15,
        0.02,
      )
      bush(
        [x, 0.08, z],
        4,
        0.08,
        0.22 * size,
        0.12,
        red ? [0xb86a7c, 0xc98a8c] : [0xc4f284, 0xb2e86c],
        0.19,
        0.05,
      )
      spindle([x, 0.05, z], 0.13, 0.25, 0, 0, pick(red ? [0xc9a070] : [0xdcfba6, 0xccf492]), 4, 0.6)
    },
  },
  tomato: {
    lines: 5,
    spacing: 0.95,
    jitter: 0.12,
    produce: 0xe8321e,
    growing: [
      '#5a3d23',
      '#4f7a34',
      34,
      ['#5fa644', '#76b954', '#4a8a38', '#ffe04a', '#35652a'],
      0.082,
      21,
    ],
    ripe: [
      '#4c3520',
      '#33642a',
      62,
      ['#3f8a38', '#d42c1a', '#54a046', '#2b6428', '#e8402a', '#357a30'],
      0.082,
      21,
    ],
    grow({ light, between, pick, pole, bush, chip, spindle }, x, z, ripe) {
      const h = ripe ? between(0.95, 1.12) : between(0.46, 0.6)
      // Every plant is tied to a wooden stake.
      pole([x, 0, z], [x + between(-0.05, 0.05), ripe ? 1.42 : 1, z], 0.028, pick(bark))
      bush(
        [x, 0.06, z],
        ripe ? (light ? 12 : 14) : 8,
        h,
        ripe ? 0.46 : 0.32,
        0.115,
        ripe ? [0x3f9440, 0x55a84c, 0x307c34] : [0x62ae4a, 0x7ac25c, 0x4f983e],
        0.1,
        0.16,
      )
      const a = between(0, tau)
      for (let i = 0; i < (!ripe ? 3 : light ? 4 : 5); i++) {
        const b = a + i * 2.4,
          r = ripe ? 0.19 - i * 0.012 : 0.13
        const at: Point = [
          x + Math.cos(b) * r,
          h * (ripe ? 0.18 + i * 0.16 : 0.55 + i * 0.25),
          z + Math.sin(b) * r,
        ]
        if (ripe)
          spindle(at, 0.115, 0.2, 0, 0, pick([0xf0301c, 0xff4a2a, 0xdc2214, 0xff8a2c]), 5, 0.5)
        else chip(at, b, 0.05, 0.045, new T.Color(0xffe23c), 1)
      }
    },
  },
  cotton: {
    lines: 6,
    spacing: 0.86,
    produce: 0xffffff,
    growing: [
      '#5a3d22',
      '#4c7434',
      40,
      ['#5f9c46', '#74b056', '#4a8038', '#35602a', '#68a64e', '#548e3e', '#ebe2a4'],
    ],
    ripe: ['#54391f', '#6a4c2c', 56, ['#ffffff', '#f4f1e6', '#7a5a34', '#e6e2d4', '#8a7c44']],
    grow({ between, pick, tri, stem, bush, chip, spindle }, x, z, ripe) {
      const h = ripe ? between(0.84, 1.04) : between(0.5, 0.66)
      const a = between(0, tau)
      stem(x, z, 0.035, h, new T.Color(ripe ? 0x6e4a2e : 0x6f9444))
      if (!ripe) {
        bush([x, 0.08, z], 9, h * 0.8, 0.36, 0.115, [0x5fa048, 0x74b458, 0x4c883a], 0.1)
        for (let i = 0; i < 2; i++)
          chip(
            [
              x + Math.cos(a + i * 2.6) * 0.15,
              h * (0.85 + i * 0.2),
              z + Math.sin(a + i * 2.6) * 0.15,
            ],
            a,
            0.06,
            0.06,
            pick([0xfff6c0, 0xffdbe4]),
            1,
          )
        return
      }
      bush([x, 0.1, z], 3, h * 0.6, 0.32, 0.085, [0x8a7a3c, 0x9a6a38, 0x6f7a3a], 0.04, 0.14)
      // Open bolls sit at the ends of bare branches.
      const wood = new T.Color(0x6e4a2e)
      for (let i = 0; i < 5; i++) {
        const b = a + i * 2.4,
          r = 0.33 - i * 0.045,
          y = h * (0.36 + i * 0.15)
        const at: Point = [x + Math.cos(b) * r, y, z + Math.sin(b) * r]
        tri([x, y - 0.14, z], [x, y - 0.09, z], at, wood)
        spindle([at[0], y - 0.07, at[2]], 0.12, 0.2, 0, 0, pick([0xffffff, 0xfaf7ee]), 5, 0.5)
      }
    },
  },
  strawberry: {
    lines: 6,
    spacing: 0.6,
    jitter: 0.12,
    perennial: true,
    produce: 0xf02a3c,
    // Beds are mulched with straw to keep the berries clean.
    growing: [
      '#b9924e',
      '#6f7f38',
      38,
      ['#3f8f3c', '#56a64a', '#2f7832', '#ffffff', '#d9b66c'],
      0.082,
      33,
    ],
    ripe: [
      '#b9924e',
      '#6f7f38',
      44,
      ['#3f8f3c', '#e8243a', '#2f7832', '#ff4a54', '#56a64a'],
      0.082,
      33,
    ],
    grow({ between, pick, bush, chip, spindle, fruit }, x, z, ripe) {
      bush([x, 0.02, z], 7, 0.1, 0.32, 0.11, [0x3f9a42, 0x58b054, 0x2f8236, 0x6cc062], 0.17, 0.07)
      fruit(() => {
        const a = between(0, tau)
        for (let i = 0; i < 5; i++) {
          const b = a + i * 1.257 + between(-0.2, 0.2),
            r = between(0.27, 0.36)
          // Berries hang tip down outside the leaves. Flowers stand above them.
          if (ripe)
            spindle(
              [x + Math.cos(b) * r, 0.03, z + Math.sin(b) * r],
              0.085,
              0.19,
              0,
              0,
              pick([0xf0203a, 0xff3d48, 0xdb1630]),
              3,
              0.68,
            )
          else
            chip(
              [x + Math.cos(b) * r * 0.6, between(0.25, 0.31), z + Math.sin(b) * r * 0.6],
              b,
              0.055,
              0.045,
              new T.Color(0xffffff),
              1.3,
            )
        }
      })
    },
  },
  grape: {
    lines: 2,
    spacing: 1.6,
    wobble: 0,
    jitter: 0,
    perennial: true,
    produce: 0x7b3fa0,
    // Grass alleys between two trellises.
    growing: ['#6f8a3c', '#5c4a2a', 84, ['#5f9c3c', '#78b34c', '#48802f', '#94c862', '#39682a']],
    ripe: [
      '#6f8a3c',
      '#5c4a2a',
      84,
      ['#4f8a36', '#6fa546', '#5b2f7c', '#3a6a2b', '#5f9a3e', '#6f3f92', '#2f5a26'],
    ],
    grow({ light, between, pick, tri, leaf, pole, spindle, fruit }, x, z, ripe) {
      const half = 0.8
      const wood = pick([0x8a6a48, 0x9a7a54])
      pole([x - half * 0.96, 0, z], [x - half * 0.96, 1.86, z], 0.045, wood)
      const trunk = pick(bark)
      pole([x, 0, z], [x + between(-0.08, 0.08), 0.82, z], 0.05, trunk, 0.034)
      pole([x - half, 0.8, z], [x + half, 0.84, z], 0.032, trunk)
      const wire = new T.Color(0xb8bcb8)
      for (const y of [1.28, 1.78])
        tri([x - half, y, z], [x - half, y + 0.02, z], [x + half, y + 0.01, z], wire)
      const n = light ? 30 : 62,
        size = light ? 1.4 : 1
      for (let i = 0; i < n; i++) {
        // Leaves spread over both faces and the top of the trellis.
        const t = (i + 0.5) / n,
          face = i % 2 ? 1 : -1
        leaf(
          [
            x - half + ((i * 0.618) % 1) * half * 2,
            0.82 + t * 0.98,
            z + face * between(0.02, 0.15),
          ],
          face * (Math.PI / 2) + between(-0.9, 0.9),
          between(0.22, 0.32) * size,
          between(0.04, 0.12),
          between(0.1, 0.24),
          0.115 * size,
          pick(
            ripe
              ? [0x4f9438, 0x66a844, 0x3f7f30, 0x86b64c]
              : [0x6cb246, 0x84c658, 0x56a03c, 0x9cd46c],
          ),
        )
      }
      fruit(() => {
        for (let i = 0; i < 8; i++) {
          const face = i % 2 ? 1 : -1
          const at: Point = [
            x - half + ((i + 0.5) / 8) * half * 2 + between(-0.06, 0.06),
            between(0.56, 0.96),
            z + face * between(0.24, 0.32),
          ]
          // Full bunches ripen purple. Until then they are small and green.
          if (ripe)
            spindle(at, 0.115, 0.36, 0, 0, pick([0x6b2f92, 0x8446ab, 0x4f2274, 0x9356b4]), 5, 0.7)
          else
            spindle(
              [at[0], at[1] + 0.18, at[2]],
              0.05,
              0.16,
              0,
              0,
              pick([0xc4e67c, 0xb0d868]),
              5,
              0.7,
            )
        }
      })
    },
  },
  apple: {
    lines: 2,
    spacing: 2.5,
    wobble: 0.08,
    jitter: 0.03,
    perennial: true,
    produce: 0xd9231f,
    growing: [
      '#7d9a44',
      '#3f6a2c',
      112,
      ['#5f9c40', '#76b050', '#48802f', '#f0d8df', '#39682a', '#69a648'],
      0.082,
      8,
    ],
    ripe: [
      '#7d9a44',
      '#33602a',
      112,
      ['#4a8a36', '#609f44', '#386f2c', '#d42a20', '#2c5a26', '#558f3c'],
      0.082,
      8,
    ],
    grow({ light, between, pick, leaf, pole, spindle, chip, fruit }, x, z, ripe) {
      const h = between(1.95, 2.2),
        r = between(0.78, 0.9)
      const a = between(0, tau)
      const trunk = pick(bark)
      pole([x, 0, z], [x, 1.5, z], 0.095, trunk, 0.055)
      for (let i = 0; i < 4; i++) {
        const b = a + i * 1.7
        pole(
          [x, 0.72 + i * 0.16, z],
          [x + Math.cos(b) * r * 0.62, 1.3 + i * 0.14, z + Math.sin(b) * r * 0.62],
          0.045,
          trunk,
          0.02,
        )
      }
      const greens = ripe
        ? [0x4c9038, 0x62a544, 0x3c7c30, 0x7ab452]
        : [0x62a846, 0x7cbe5a, 0x4f943c, 0x94cf6e]
      // Dark inner masses keep the crown closed. Leaves break up its outline.
      const shade = ripe ? [0x2f6a2a, 0x376f2e] : [0x427f34, 0x4a8a3a]
      for (let i = 0; i < 4; i++) {
        const b = a + i * 2.1,
          out = i === 3 ? 0 : r * 0.34
        spindle(
          [x + Math.cos(b) * out, i === 3 ? 1.2 : 0.92, z + Math.sin(b) * out],
          r * 0.58,
          i === 3 ? h - 1.15 : 1.02,
          0,
          0,
          pick(shade),
          6,
          0.48,
        )
      }
      // Evenly spread points on the crown, from the skirt to the top.
      const surface = (t: number, turn: number, out: number): Point => {
        const y = 1 - 1.7 * t,
          ring = Math.sqrt(Math.max(0, 1 - y * y)) * r * out
        return [x + Math.cos(turn) * ring, 1.52 + y * 0.72 * out, z + Math.sin(turn) * ring]
      }
      const n = light ? 44 : 92,
        size = light ? 1.4 : 1
      for (let i = 0; i < n; i++) {
        const b = a + i * 2.4
        leaf(
          surface((i + 0.5) / n, b, between(0.8, 0.94)),
          b + between(-0.7, 0.7),
          between(0.26, 0.38) * size,
          between(0.05, 0.14),
          between(0.08, 0.22),
          0.13 * size,
          pick(greens),
        )
      }
      fruit(() => {
        const turn = between(0, tau),
          count = light ? 10 : 16
        for (let i = 0; i < count; i++) {
          const b = turn + i * 2.4
          const at = surface((i + 1.5) / (count + 3), b, 1.08)
          if (ripe)
            spindle(
              [at[0], at[1] - 0.1, at[2]],
              0.115,
              0.2,
              0,
              0,
              pick([0xe0231c, 0xf23a28, 0xc7181c, 0xf0952c]),
              5,
              0.55,
            )
          else chip(at, b + 1.57, 0.1, 0.08, pick([0xffffff, 0xffe3ec, 0xffc9da]), 1)
        }
      })
    },
  },
}

export const produceColor = (crop: Crop) => looks[crop].produce

// Every plant of a kind has the same vertex count and plants are sorted along
// the row. Partly worked rows are therefore just a smaller draw range.
export function cropKit(light = false) {
  const cache = new Map<string, Planting>()
  function plantsFor(crop: Crop, ripe: boolean, sample = false) {
    const { lines, spacing, wobble = 0.05, jitter = 0.3, perennial, grow } = looks[crop]
    const seed = crop.length * 97
    const rand = random(seed + (ripe && !perennial ? 7 : 3))
    const between = (a: number, b: number) => a + rand() * (b - a)
    const shapes = shaper(rand, random(seed + 11), light)
    const plants: { x: number; pos: number[]; col: number[] }[] = []
    // A sample is a patch of about two metres by two and a half: a few lines
    // of up to three plants, or a single tree.
    const across = sample ? Math.min(3, Math.round(2.6 / spacing)) : Math.floor(length / spacing)
    const rows = sample ? Math.max(1, Math.round((2 * lines) / gap)) : lines
    // Slow renderers skip every other line. Trellises and orchards only have
    // two, so those keep their plants and draw fewer, larger leaves instead.
    for (let j = 0; j < rows; j += light && lines > 2 ? 2 : 1)
      for (let i = 0; i < across; i++) {
        const x = Math.min(length, Math.max(0, (i + 0.5 + between(-jitter, jitter)) * spacing))
        const z = ((j + 0.5) * gap) / lines - gap / 2 + between(-wobble, wobble)
        grow(shapes, x, z, ripe)
        plants.push({ x, ...shapes.take() })
      }
    plants.sort((a, b) => a.x - b.x)
    const each = plants[0].pos.length
    const vertices = new Float32Array(plants.length * each),
      colors = new Float32Array(vertices.length)
    plants.forEach((p, i) => {
      if (p.pos.length !== each) throw Error('Plants of one kind need equal vertex counts: ' + crop)
      vertices.set(p.pos, i * each)
      colors.set(p.col, i * each)
    })
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.BufferAttribute(vertices, 3))
    geometry.setAttribute('color', new T.BufferAttribute(colors, 3))
    geometry.computeVertexNormals()
    return { geometry, xs: plants.map((p) => p.x), each, rand }
  }
  function build(crop: Crop, ripe: boolean): Planting {
    const { geometry, xs, each, rand } = plantsFor(crop, ripe)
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
    const ground = ripe ? looks[crop].ripe : looks[crop].growing
    return {
      geometry,
      canopy: canopy(ground, looks[crop].lines, rand, light),
      height: ground[4] ?? 0.082,
      clip(from, to) {
        const a = from <= 0 ? 0 : index(from),
          b = to >= length ? xs.length : index(to)
        geometry.setDrawRange((a * each) / 3, (Math.max(0, b - a) * each) / 3)
      },
    }
  }
  return {
    // A small ripe patch for previews. It needs no canvas and belongs to the caller.
    sample(crop: Crop): T.BufferGeometry {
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
function canopy(ground: Ground, lines: number, rand: () => number, light: boolean) {
  const [soil, band, width, flecks, , clumps] = ground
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
    if (clumps) {
      // Widely spaced plants stay separate dots on the map.
      const step = 1024 / clumps
      c.globalAlpha = 0.55
      c.beginPath()
      for (let i = 0; i < clumps; i++) {
        c.moveTo((i + 0.95) * step, y)
        c.ellipse((i + 0.5) * step, y, Math.min(step * 0.45, width / 2), width * 0.45, 0, 0, tau)
      }
      c.fill()
      c.globalAlpha = 1
      for (let k = 0; k < 7800 / lines; k++) {
        const a = rand() * tau,
          r = Math.sqrt(rand()) / 2
        c.fillStyle = flecks[Math.floor(k / clumps) % flecks.length]
        c.fillRect(
          ((k % clumps) + 0.5) * step + Math.cos(a) * r * Math.min(step, width) - 3,
          y + Math.sin(a) * r * width - 2,
          3 + rand() * 6,
          2 + rand() * 5,
        )
      }
      continue
    }
    c.globalAlpha = 0.8
    c.fillRect(0, y - width * 0.38, 1024, width * 0.76)
    c.globalAlpha = 1
    for (let k = 0; k < 7800 / lines; k++) {
      c.fillStyle = flecks[k % flecks.length]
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
