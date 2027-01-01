import * as T from 'three'
import { gap, random } from './fieldWorld.ts'
import { harvesterNames, intake, type Harvester } from './harvesters.ts'
import { parkingBay } from './parking.ts'
import { modelParts, type Point } from './modelParts.ts'

const rubber = 0x20252a,
  tread = 0x30363a,
  iron = 0x404b53,
  steel = 0xb9c7c9,
  white = 0xfff4da,
  glass = 0x245168,
  amber = 0xffab0a,
  red = 0xd83924
const sides = [-1, 1]
const paint = {
  grain: 0x99bf27,
  corn: 0xe7a716,
  sunflower: 0xa2be29,
  pea: 0x509e63,
  carrot: 0xd73d22,
  sieve: 0xbc2934,
  beet: 0xffc326,
  lettuce: 0x3da483,
  tomato: 0xd74225,
  cotton: 0x328550,
  cane: 0xd34025,
  strawberry: 0xe6eae4,
  grape: 0x2271bb,
  apple: 0x3a9856,
}

// +X is forward. Each moving assembly has its own local pivot. Only build
// machines that visit this field, and batch the rigid parts of each one.
export function createHarvester(kind: Harvester) {
  const { box, tube, prism, place, beam, ball, finish, assembly, add } = modelParts(random(63))
  const body = new T.Group()
  body.name = harvesterNames[kind]
  const color = paint[kind]
  const wheels: { mount: T.Group; wheel: T.Mesh; r: number; steer: boolean }[] = []
  const mechanisms: ((distance: number) => void)[] = []
  const head = new T.Group()
  head.name = 'Pickup'
  body.add(head)

  // Draw each mechanism about its own pivot.
  function moving(name: string, at: Point, parent: T.Group, draw: () => void) {
    const mesh = assembly(name, draw)
    mesh.position.set(...at)
    parent.add(mesh)
    return mesh
  }

  function axle(x: number, track: number, radius: number, steer = false) {
    const wheel = assembly('Drive wheel', () => {
      place([0, 0, 0], [Math.PI / 2, 0, 0], () => {
        tube(0, -0.36, 0, 0.94, 0.72, rubber, 0.94, 24)
        tube(0, -0.38, 0, 0.66, 0.76, tread, 0.66, 24)
        tube(0, -0.39, 0, 0.54, 0.78, white)
        tube(0, -0.405, 0, 0.43, 0.81, color)
        tube(0, -0.45, 0, 0.22, 0.9, iron)
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4
          tube(0.31 * Math.cos(a), -0.42, 0.31 * Math.sin(a), 0.035, 0.84, steel, 0.035, 6)
        }
      })
      for (let i = 0; i < 18; i++)
        place([0, 0, 0], [0, 0, (i * Math.PI) / 9], () => {
          for (const s of sides)
            place([0, 0.91, s * 0.18], [0, s * 0.48, 0], () =>
              box(0, 0, 0, 0.135, 0.09, 0.45, tread),
            )
        })
    })
    for (const s of sides) {
      const mount = new T.Group()
      mount.position.set(x, radius, track * s)
      const tire = s === 1 ? wheel : wheel.clone()
      tire.scale.setScalar(radius)
      mount.add(tire)
      body.add(mount)
      wheels.push({ mount, wheel: tire, r: radius, steer })
    }
  }

  // Wrap bars around an open reel or a closed threshing cylinder.
  function reel(x: number, y: number, r: number, width: number, closed = false) {
    const drum = moving('Reel', [x, y, 0], head, () => {
      place([0, 0, 0], [Math.PI / 2, 0, 0], () =>
        tube(0, -width / 2, 0, closed ? r * 0.9 : 0.095, width, iron),
      )
      for (let i = 0; i < 6; i++)
        place([0, 0, 0], [0, 0, (i * Math.PI) / 3], () => {
          box(0, r - 0.05, 0, 0.065, 0.065, width, closed ? steel : rubber)
          for (const z of [-0.49, -0.16, 0.16, 0.49]) box(0, 0, width * z, 0.055, r, 0.055, iron)
          if (!closed)
            for (let j = -9; j <= 9; j++) box(0, r, (width * j) / 20, 0.025, 0.13, 0.022, tread)
        })
    })
    mechanisms.push((d) => (drum.rotation.z = -d / r))
  }

  // Conveyor with raised side cheeks and transverse cleats.
  function belt(from: Point, to: Point, width: number, rail = color) {
    const a = new T.Vector3(...from),
      b = new T.Vector3(...to)
    const v = b.clone().sub(a),
      len = v.length()
    place(from, [0, -Math.atan2(v.z, v.x), Math.asin(v.y / len)], () => {
      box(len / 2, -0.15, 0, len, 0.12, width, rubber)
      for (const s of sides) box(len / 2, -0.16, (s * width) / 2, len, 0.27, 0.09, rail)
      for (let i = 0.1; i < len; i += 0.24) box(i, -0.03, 0, 0.05, 0.055, width - 0.04, steel)
    })
  }
  function cab(x: number, y: number, z = 0) {
    // Sloping panoramic glass, gasket, corner pillars and overhanging visor.
    const outline: [number, number][] = [
      [-0.8, 0],
      [0.65, 0],
      [0.92, 1.22],
      [0.76, 1.45],
      [-0.72, 1.45],
    ]
    box(x, y - 0.18, z, 1.72, 0.25, 1.94, iron)
    prism(outline, x, y, z, 1.8, glass)
    for (const s of sides) {
      const side = z + s * 0.91
      beam([x + 0.65, y, side], [x + 0.93, y + 1.3, side], 0.085, rubber)
      beam([x - 0.78, y, side], [x - 0.73, y + 1.46, side], 0.12, rubber)
      box(x - 0.33, y, side, 0.055, 1.44, 0.05, iron)
      box(x, y + 0.04, side, 1.4, 0.09, 0.045, rubber)
      beam([x + 0.72, y + 1.31, side], [x + 0.82, y + 1.31, z + s * 1.22], 0.046, iron)
      box(x + 0.82, y + 1, z + s * 1.22, 0.1, 0.35, 0.17, rubber)
      box(x + 1.01, y + 1.4, z + s * 0.63, 0.13, 0.1, 0.42, white)
      box(x + 1.01, y + 1.4, z + s * 0.89, 0.13, 0.1, 0.09, amber)
      box(x - 0.58, y + 0.58, side, 0.19, 0.052, 0.08, steel)
      beam([x - 0.29, y + 1.04, side], [x + 0.8, y + 1.23, side], 0.067, 0x467c94, 0.025)
    }
    beam([x + 0.68, y + 0.05, z - 0.6], [x + 0.9, y + 1.08, z + 0.32], 0.035, rubber)
    box(x + 0.05, y + 1.42, z, 1.92, 0.12, 2, iron)
    box(x + 0.05, y + 1.54, z, 1.84, 0.12, 1.94, white)
    box(x - 0.12, y + 1.66, z, 0.85, 0.08, 1.1, color)
    tube(x - 0.53, y + 1.66, z + 0.72, 0.09, 0.16, amber)
  }
  function chassis() {
    axle(1.1, 1.29, 0.93)
    axle(-1.85, 1.29, 0.69, true)
    box(-0.45, 0.72, 0, 4.95, 0.86, 2.1, iron)
    box(-0.6, 1.51, 0, 5.2, 0.43, 2.5, color)
    for (const s of sides) {
      box(-1.35, 1.4, s * 1.33, 2.67, 0.16, 0.63, iron)
      for (let i = 0; i < 5; i++) box(-0.29, 0.34 + i * 0.25, s * 1.57, 0.48, 0.06, 0.31, steel)
      for (const dx of [-0.52, -0.06]) box(dx, 0.34, s * 1.68, 0.055, 1.91, 0.055, iron)
      box(-0.29, 2.23, s * 1.68, 0.52, 0.06, 0.06, amber)
      box(-3.21, 1.62, s * 0.92, 0.04, 0.15, 0.4, red)
      box(1.09, 1.88, s * 1.26, 1.7, 0.1, 0.89, color)
    }
    box(2.03, 1.53, 0, 0.1, 0.34, 1.9, rubber)
    for (let i = -5; i <= 5; i++) box(2.09, 1.53, i * 0.14, 0.045, 0.34, 0.045, iron)
    for (const s of sides) {
      box(2.05, 1.65, 1.04 * s, 0.1, 0.15, 0.34, white)
      box(2.05, 1.65, 1.24 * s, 0.1, 0.15, 0.09, amber)
      beam([1.37, 0.89, s * 0.86], [2.46, 0.54, s * 0.86], 0.16, iron)
    }
    box(-3.07, 1.51, 0, 0.27, 0.46, 2.5, iron)
    box(-3.22, 1.74, 0, 0.06, 0.085, 1.2, amber)
  }
  function bunker(x: number, y: number, z: number, w: number, h: number, d: number) {
    const wall: [number, number][] = [
      [-w * 0.33, 0],
      [w * 0.37, 0],
      [w / 2, h],
      [-w / 2, h],
    ]
    prism(wall, x, y, z, d, color)
    box(x, y + h, z, w, 0.07, d, iron)
    for (let i = -1; i <= 1; i++) box(x + i * w * 0.26, y + h + 0.065, z, 0.052, 0.044, d, steel)
    box(x, y + h + 0.065, z, w, 0.045, 0.05, steel)
    for (const s of sides) {
      box(x, y + h, z + (s * d) / 2, w, 0.15, 0.09, color)
      box(x + (s * w) / 2, y + h, z, 0.09, 0.15, d, color)
      for (let i = -1; i <= 1; i++)
        beam(
          [x + w * i * 0.25, y, z + (s * d) / 2],
          [x + w * i * 0.33, y + h, z + (s * d) / 2],
          0.065,
          white,
        )
    }
  }
  function engine(x: number, y: number, z: number, w: number, d: number) {
    box(x, y, z, w, 0.86, d, color)
    box(x, y + 0.86, z, w - 0.12, 0.08, d - 0.16, white)
    for (const s of sides) {
      box(x, y + 0.26, z + (s * d) / 2, w * 0.81, 0.45, 0.05, rubber)
      for (let i = -3; i <= 3; i++)
        box(x + (i * w) / 10, y + 0.27, z + s * (d / 2 + 0.03), 0.04, 0.44, 0.04, iron)
      box(x, y + 0.13, z + (s * d) / 2, w, 0.055, 0.055, white)
    }
    tube(x - 0.32, y + 0.91, z - d * 0.32, 0.115, 0.45, iron)
    tube(x - 0.32, y + 1.36, z - d * 0.32, 0.075, 0.23, rubber)
  }
  function crates(x: number, y: number, z: number, crop: number) {
    box(x, y, z, 0.9, 0.34, 0.7, 0xaf6931)
    for (const s of sides) box(x, y + 0.29, z + s * 0.34, 0.92, 0.095, 0.05, 0xf5bd69)
    for (let i = -1; i <= 1; i++)
      for (const j of sides) ball(x + i * 0.25, y + 0.34, z + 0.14 * j, 0.13, crop)
  }
  function combine() {
    chassis()
    cab(1.13, 2.1)
    engine(-2.31, 1.94, 0, 1.85, 2.45)
    bunker(-0.57, 1.94, 0, 2.05, 1.86, 2.86)
    // Folded unloading auger with a rubber spout.
    tube(-0.52, 1.96, 1.55, 0.19, 1.42, color)
    place([-0.52, 3.32, 1.55], [0, 0, Math.PI / 2], () => tube(0, 0, 0, 0.155, 3.49, color))
    tube(-3.98, 2.98, 1.55, 0.24, 0.48, rubber, 0.16)
    head.add(
      assembly('Feeder', () => {
        belt([2.6, 0.52, 0], [1.33, 1.41, 0], 1.54)
        const high = kind === 'sunflower' ? 0.53 : 0
        box(2.34, 0.22 + high, 0, 1.26, 0.21, 6.99, color)
        box(1.8, 0.4 + high, 0, 0.16, 0.68, 6.99, color)
        for (const s of sides) {
          prism(
            [
              [-0.65, 0],
              [1.05, 0],
              [0.12, 0.63],
              [-0.65, 0.91],
            ],
            2.33,
            0.22 + high,
            s * 3.47,
            0.12,
            color,
          )
          box(2.04, 0.66 + high, s * 3.54, 0.36, 0.11, 0.04, red)
        }
        if (kind === 'corn') {
          // Long tapered dividers guide the stalks into paired snapping rolls.
          for (let i = -4; i <= 4; i++) {
            const z = i * 0.79
            add(
              new T.CylinderGeometry(0.055, 0.375, 1.85, 8)
                .rotateZ(-Math.PI / 2 - 0.31)
                .translate(2.83, 0.65, z),
              color,
            )
            box(2.06, 0.76, z, 0.53, 0.43, 0.66, color)
            for (const s of sides)
              beam([2, 0.82, z + s * 0.3], [3.1, 0.37, z + s * 0.3], 0.1, rubber)
          }
        } else {
          for (let i = -10; i <= 10; i++) {
            const pan = kind === 'sunflower'
            box(
              3.02,
              0.27 + high,
              i * 0.32,
              pan ? 1.32 : 0.35,
              0.075,
              pan ? 0.25 : 0.11,
              pan ? color : steel,
            )
          }
          for (const s of sides)
            beam([1.74, 0.7 + high, s * 3.34], [2.76, 1.04 + high, s * 3.34], 0.12, iron)
        }
      }),
    )
    if (kind === 'corn') reel(2, 1.11, 0.22, 6.7, true)
    else reel(2.76, kind === 'sunflower' ? 1.57 : 1.04, 0.56, 6.64)
  }
  function roots() {
    const carrot = kind === 'carrot',
      beet = kind === 'beet'
    chassis()
    cab(1.06, 2.11, -0.39)
    if (beet) axle(-0.22, 1.31, 0.74, true)
    bunker(-1.35, 1.93, -0.18, 3.67, beet ? 1.88 : 1.41, 2.37)
    // Side elevator rises to the bunker lip.
    belt([1.67, 1.25, 1.48], [-1.85, beet ? 3.99 : 3.58, 1.48], 0.82)
    beam([-1.6, 1.6, 1.37], [-1.55, 3.28, 1.47], 0.19, iron)
    if (carrot) belt([-1.6, 3.54, 1.46], [-1.6, 4.16, 3.27], 0.89)
    if (beet) {
      const turbine = moving('Cleaning turbine', [-1.92, 2.1, -1.47], body, () => {
        place([0, 0, 0], [Math.PI / 2, 0, 0], () => tube(0, -0.12, 0, 0.78, 0.24, iron))
        for (let j = 0; j < 12; j++)
          place([0, 0, 0], [0, 0, (j * Math.PI) / 6], () =>
            box(0, 0, -0.15, 0.07, 0.72, 0.08, steel),
          )
      })
      mechanisms.push((d) => (turbine.rotation.z = d * 1.7))
    }
    head.add(
      assembly('Lifting shares', () => {
        box(2.06, 0.82, 0, 0.35, 0.31, 5.63, color)
        if (carrot) {
          for (let i = 0; i < 4; i++) {
            const z = (i - 1.5) * 1.32
            for (const s of sides) {
              belt([3.11, 0.33, z + s * 0.22], [1.94, 1.83, z + s * 0.22], 0.29)
              beam([3.47, 0.09, z + s * 0.49], [2.81, 0.62, z + s * 0.22], 0.085, steel)
            }
          }
        } else {
          belt([3, 0.22, 0], [1.72, 1.18, 0], 5.54)
          for (let i = -8; i <= 8; i++)
            beam([3.39, 0.08, i * 0.32], [2.8, 0.29, i * 0.32], 0.09, steel)
          if (beet) box(3.39, 0.75, 0, 0.67, 0.35, 5.73, color)
        }
      }),
    )
    if (carrot) reel(1.94, 1.83, 0.19, 5.44, true)
    else reel(3.12, beet ? 0.56 : 0.46, 0.29, 5.6, true)
  }
  function vegetables() {
    const pea = kind === 'pea',
      lettuce = kind === 'lettuce'
    if (lettuce) {
      axle(1.17, 1.41, 0.56)
      axle(-1.55, 1.41, 0.56, true)
      box(-0.26, 0.62, 0, 4.88, 0.52, 2.52, iron)
      box(-0.33, 1.14, 0, 4.94, 0.22, 3.95, color)
      for (const s of sides) {
        for (const x of [-2.5, 1.54]) box(x, 1.32, s * 1.81, 0.09, 1.98, 0.09, steel)
        box(-0.47, 2.05, s * 1.81, 4.12, 0.08, 0.08, steel)
        for (let i = 0; i < 4; i++) crates(-2 + i * 0.96, 1.36, s * 1.23, 0x93bf41)
      }
      box(-0.48, 3.28, 0, 4.46, 0.13, 4.03, white)
      for (let i = -2; i <= 2; i++) box(-0.48, 3.41, i * 0.72, 4.46, 0.055, 0.06, color)
      belt([1.5, 1.51, 0], [-2.65, 1.51, 0], 1.35)
      const blade = moving('Oscillating knife', [3.13, 0.14, 0], head, () => {
        box(0, 0, 0, 0.21, 0.055, 4.44, steel)
        for (let i = -10; i <= 10; i++) box(0.15, 0, i * 0.21, 0.18, 0.045, 0.095, iron)
      })
      mechanisms.push((d) => (blade.position.z = 0.1 * Math.sin(d * 12)))
    } else {
      chassis()
      cab(1.05, 2.13, -0.61)
      if (pea) {
        const drum = moving('Vining drum', [-1.47, 2.77, 0], body, () => {
          place([0, 0, 0], [0, 0, Math.PI / 2], () => {
            tube(0, -1.63, 0, 1.08, 3.26, iron)
            for (const y of [-1.57, -0.54, 0.54, 1.44]) tube(0, y, 0, 1.14, 0.12, color)
            for (let i = 0; i < 14; i++)
              place([0, 0, 0], [0, (i * Math.PI) / 7, 0], () =>
                box(1.08, -1.59, 0, 0.07, 3.18, 0.065, steel),
              )
          })
        })
        mechanisms.push((d) => (drum.rotation.x = d * 0.68))
        belt([1.85, 1.36, 0.97], [-1.64, 3.38, 1.45], 0.71)
      } else {
        engine(-2.39, 1.94, -0.4, 1.56, 1.76)
        belt([1.72, 1.98, 0.96], [-2.85, 1.98, 0.96], 1.05)
        belt([-2.47, 2.04, 1.41], [-2.47, 3.14, 3.39], 0.76)
        const tomatoes = moving('Sorting belt', [0, 0, 0], body, () => {
          for (let i = 0; i < 16; i++)
            ball(1.38 - i * 0.26, 2.11, 0.95 + Math.sin(i * 2) * 0.32, 0.105, red)
        })
        mechanisms.push((d) => (tomatoes.position.x = -T.MathUtils.euclideanModulo(d, 0.26)))
        reel(-0.85, 2.59, 0.64, 1.81, true)
        for (const s of sides) beam([-1.43, 1.89, s * 0.87], [-0.83, 2.68, s * 0.87], 0.15, color)
      }
    }
    head.add(
      assembly('Cutting conveyor', () => {
        belt([3.08, 0.21, 0], [1.3, lettuce ? 1.52 : 1.16, 0], lettuce ? 4.51 : 4.96)
        for (const s of sides) beam([3.31, 0.13, s * 2.35], [1.71, 1.22, s * 2.35], 0.11, color)
      }),
    )
    if (!lettuce) reel(2.88, 0.81, 0.39, 4.85, pea)
  }
  function industrial() {
    chassis()
    cab(1.13, 2.14)
    if (kind === 'cotton') {
      // Air ducts carry lint over the cab into the round module chamber.
      place([-2, 2.66, 0], [Math.PI / 2, 0, 0], () => {
        tube(0, -1.35, 0, 1.32, 2.7, color, 1.32, 24)
        tube(0, -1.38, 0, 1.04, 2.76, amber, 1.04, 24)
        tube(0, -1.4, 0, 0.91, 2.8, white, 0.91, 24)
      })
      box(-0.36, 1.94, 0, 0.94, 2.14, 2.68, color)
      for (const s of sides) {
        for (let i = 0; i < 3; i++) {
          const z = s * (1.12 + i * 0.34)
          beam([2.74, 1.23, z], [1.36, 3.64, z], 0.24, iron)
          beam([1.36, 3.64, z], [-0.4, 4.01, s * 0.94], 0.24, iron)
        }
        beam([-3.94, 0.74, s * 1.16], [-2.65, 1.41, s * 1.16], 0.19, color)
      }
      head.add(
        assembly('Spindle units', () => {
          box(2.11, 0.76, 0, 0.51, 0.29, 5.54, iron)
          for (let i = -3; i <= 3; i++) {
            const z = i * 0.8
            box(2.64, 0.34, z, 0.94, 1.07, 0.57, color)
            box(2.64, 1.41, z, 0.96, 0.09, 0.58, white)
            prism(
              [
                [0, 0],
                [0.79, 0],
                [0, 0.59],
              ],
              3.06,
              0.21,
              z,
              0.43,
              color,
            )
          }
        }),
      )
      const spindles = moving('Spindles', [3.07, 0.29, 0], head, () => {
        for (let i = -3; i <= 3; i++)
          for (const s of sides) tube(0, 0, i * 0.8 + s * 0.27, 0.093, 0.89, rubber, 0.093, 8)
      })
      mechanisms.push((d) => (spindles.position.y = 0.29 + 0.07 * Math.sin(d * 9)))
    } else {
      engine(-1.67, 1.93, 0, 2.7, 2.54)
      tube(-1.97, 2.72, 0, 0.83, 0.84, iron, 1.01)
      tube(-1.97, 3.56, 0, 1.08, 0.26, color)
      belt([-2.58, 1.54, 0.42], [-4.31, 3.89, 2.69], 0.93)
      tube(-4.3, 3.78, 2.69, 0.63, 0.56, iron)
      head.add(
        assembly('Cane dividers', () => {
          for (const s of sides) {
            beam([1.42, 1.21, s * 0.81], [3.16, 0.26, s * 1.34], 0.25, iron)
            add(
              new T.CylinderGeometry(0.32, 0.09, 2.56, 10)
                .rotateZ(0.77)
                .translate(2.78, 1.1, s * 1.33),
              color,
            )
            beam([1.72, 1.86, s * 0.74], [3.79, 3.04, s * 0.34], 0.16, color)
          }
          box(3.8, 3, 0, 0.72, 0.24, 1.83, color)
        }),
      )
      for (const s of sides) {
        const disc = moving('Base cutter', [3, 0.17, s * 0.66], head, () => {
          tube(0, 0, 0, 0.64, 0.09, steel)
          for (let i = 0; i < 4; i++)
            place([0, 0, 0], [0, (i * Math.PI) / 2, 0], () =>
              box(0.57, 0.04, 0, 0.29, 0.06, 0.19, iron),
            )
        })
        mechanisms.push((d) => (disc.rotation.y = s * d * 3))
      }
    }
  }
  function orchard() {
    axle(1.47, 0.82, 0.49)
    axle(-1.47, 0.82, 0.49, true)
    box(0, 0.51, 0, 4.52, 0.43, 1.43, color)
    box(0, 0.94, 0, 4.76, 0.15, 2.14, iron)
    engine(1.67, 1.09, 0, 1.06, 1.35)
    // The deck stays inside the alley. Four picking belts return apples
    // from two working heights to the bin filler at the back.
    for (const s of sides) {
      for (const x of [-1.24, 0.87]) box(x, 1.09, s * 0.86, 0.08, 1.49, 0.08, steel)
      box(-0.2, 2.55, s * 0.86, 2.23, 0.09, 0.09, amber)
      box(-0.2, 1.62, s * 0.86, 2.23, 0.07, 0.07, steel)
      box(-0.24, 2.02, s * 0.86, 0.09, 0.55, 0.08, steel)
      for (const level of [0, 1]) {
        const from: Point = [0.99 - level * 1.25, 1.5 + level * 1.02, s * 1.48]
        const to: Point = [-1.11, 1.86, s * 0.23]
        belt(from, to, 0.31)
        const fruit = moving('Picking belt', from, body, () => ball(0, 0.08, 0, 0.11, red))
        const a = new T.Vector3(...from),
          b = new T.Vector3(...to)
        mechanisms.push((d) =>
          fruit.position.lerpVectors(
            a,
            b,
            T.MathUtils.euclideanModulo(d * 0.37 + 0.3 * level + 0.17 * s, 1),
          ),
        )
      }
      crates(-1.79, 1.09, s * 0.39, red)
    }
    for (const x of [-1.22, 0.88]) box(x, 1.09, 0, 0.09, 1.52, 0.09, steel)
    box(-0.17, 2.55, 0, 2.19, 0.09, 0.09, amber)
    const turntable = moving('Bin filler', [-1.59, 1.68, 0], body, () => {
      tube(0, 0, 0, 0.38, 0.18, color)
      box(0.24, -0.05, 0, 0.55, 0.12, 0.21, iron)
    })
    mechanisms.push((d) => (turntable.rotation.y = d * 1.6))
  }
  function vineyard() {
    // Two open tunnels follow the trellises at +/- one quarter row.
    axle(1.64, 2.94, 0.73)
    axle(-1.63, 2.94, 0.73, true)
    box(0, 2.49, 0, 4.44, 0.31, 5.92, color)
    cab(1.26, 2.93)
    engine(-1.06, 2.79, 0, 2.1, 1.7)
    for (const s of sides) {
      const z = (s * gap) / 4
      bunker(-0.44, 2.8, z, 3.54, 1.07, 1.47)
      for (const x of [-1.62, 1.64]) box(x, 0.69, s * 2.88, 0.45, 1.96, 0.4, iron)
      box(0, 1.49, s * 2.92, 4.18, 1.14, 0.47, color)
      for (const side of sides) {
        const face = z + side * 0.68
        box(0, 0.52, face, 3.51, 1.98, 0.21, iron)
        box(0, 0.41, face, 3.68, 0.21, 0.61, amber)
        for (let i = -5; i <= 5; i++) box(i * 0.31, 0.58, face, 0.06, 0.13, 0.59, white)
        const rods = moving('Shaker rods', [0, 0, face], body, () => {
          for (let i = 0; i < 6; i++) {
            const y = 0.82 + i * 0.24
            for (const end of sides) beam([end * 1.42, y, 0], [0, y, -side * 0.33], 0.07, steel)
          }
        })
        mechanisms.push((d) => (rods.position.z = face + Math.sin(d * 9) * 0.11))
      }
    }
  }
  function berries() {
    axle(1.98, 2.43, 0.45)
    axle(-1.98, 2.43, 0.45, true)
    for (const s of sides) {
      box(0, 0.78, s * 2.43, 4.55, 0.41, 0.45, iron)
      for (const x of [-2, 2]) box(x, 0.49, s * 2.43, 0.26, 1.35, 0.24, steel)
      box(s * 2, 1.61, 0, 0.31, 0.18, 6.83, iron)
      for (let j = -2; j <= 2; j++) crates(j * 0.96, 1.89, s * 2.92, red)
    }
    box(0, 1.76, 0, 4.71, 0.15, 6.8, color)
    for (let i = -2; i <= 2; i++) {
      box(i * 0.88, 1.91, 0, 0.83, 0.055, 4.77, glass)
      for (let j = -3; j <= 3; j++) box(i * 0.88, 1.964, j * 0.61, 0.83, 0.01, 0.018, steel)
    }
    tube(1.94, 1.98, 0, 0.14, 0.29, amber)
    for (let i = 0; i < 6; i++) {
      const z = ((i - 2.5) * gap) / 6
      box(0, 1.45, z, 4.62, 0.16, 0.25, steel)
      for (const s of sides) {
        const arm = moving('Picking arm', [s * 0.98, 1.47, z], body, () => {
          beam([0, 0, 0], [s * 0.55, -0.48, 0], 0.14, white)
          beam([s * 0.55, -0.48, 0], [0, -0.95, 0], 0.12, steel)
          box(s * 0.55, -0.59, 0, 0.22, 0.22, 0.23, iron)
          tube(0, -1.15, 0, 0.1, 0.24, red)
          for (const j of sides) box(0, -1.29, j * 0.075, 0.05, 0.15, 0.035, rubber)
        })
        mechanisms.push((d) => (arm.rotation.z = 0.44 * Math.sin(d * 3 + i + s)))
      }
    }
  }

  switch (kind) {
    case 'grain':
    case 'corn':
    case 'sunflower':
      combine()
      break
    case 'carrot':
    case 'beet':
    case 'sieve':
      roots()
      break
    case 'pea':
    case 'lettuce':
    case 'tomato':
      vegetables()
      break
    case 'cotton':
    case 'cane':
      industrial()
      break
    case 'apple':
      orchard()
      break
    case 'grape':
      vineyard()
      break
    case 'strawberry':
      berries()
      break
  }
  body.add(finish('Chassis'))
  const wheelbase = wheels[0].mount.position.x - wheels[2].mount.position.x
  function drive(distance: number, curvature: number, lift: number, working: boolean) {
    for (const { wheel, mount, r, steer } of wheels) {
      wheel.rotation.z = -distance / r
      mount.rotation.y = steer ? Math.atan(curvature * wheelbase) : 0
    }
    head.position.y = lift * 0.32
    if (working) for (const animate of mechanisms) animate(distance)
  }
  return { body, drive }
}

// Keep cached bodies attached so the world's normal scene disposal owns them.
// A wide pass may have two different harvesters, or two of the same model.
export function harvesterFleet(
  parent: T.Group,
  onCreate: (model: T.Group, kind: Harvester) => void,
) {
  const parked = new T.Group()
  parked.name = 'Parked harvesters'
  const cache = new Map<string, ReturnType<typeof createHarvester>>()
  function machine(kind: Harvester, id: string, host: T.Group) {
    let model = cache.get(id)
    if (!model) {
      model = createHarvester(kind)
      cache.set(id, model)
      onCreate(model.body, kind)
    }
    const { body } = model
    if (body.parent !== host) host.add(body)
    body.visible = true
    return model
  }
  function park(kind: Harvester, id: string, bay: ReturnType<typeof parkingBay>) {
    const model = machine(kind, id, parked)
    model.body.position.set(bay.x, 0, bay.z)
    model.body.rotation.y = -bay.angle
    model.drive(0, 0, 0, false)
    return model.body
  }
  function deploy(
    primary: Harvester,
    secondary: Harvester | undefined,
    forward: boolean,
    host: T.Group,
    id: string,
    otherId: string,
  ) {
    const lead = machine(primary, id, host)
    lead.body.position.set(0, 0, 0)
    lead.body.rotation.y = 0
    if (!secondary) return [lead]
    const other = machine(secondary, otherId, host)
    other.body.position.set(intake(primary) - intake(secondary), 0, forward ? gap : -gap)
    other.body.rotation.y = 0
    return [lead, other]
  }
  function show(
    primary?: Harvester,
    secondary?: Harvester,
    forward = true,
    owned: readonly Harvester[] = [],
    away: readonly Harvester[] = [],
  ) {
    for (const model of cache.values()) model.body.visible = false
    for (const kind of owned) {
      if (kind === primary || kind === secondary || away.includes(kind)) continue
      park(kind, kind, parkingBay(kind))
    }
    return primary
      ? deploy(
          primary,
          secondary,
          forward,
          parent,
          primary,
          secondary === primary ? primary + '-pair' : (secondary ?? primary),
        )
      : []
  }
  return { show, parked, park, deploy }
}
