import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

import { productInfo, products, type Product } from './industry.ts'

export const plantNames = Object.fromEntries(
  products.map((p) => [p, productInfo[p].plant]),
) as Record<Product, string>
export type Plant = Product
export const plantIds = products

type Point = [x: number, y: number, z: number]

const cream = 0xf1e7cf,
  concrete = 0xb9b3a5,
  rubber = 0x24292c,
  glass = 0x2c5266,
  steel = 0xc3cdd0,
  iron = 0x59646a,
  timber = 0x7a5634,
  amber = 0xf0a928

// Plants face +Z and the truck drives toward +X. Every model is one mesh with
// vertex colors, so each costs a single draw call.
export function industryModels(rand: () => number) {
  const material = new T.MeshLambertMaterial({ vertexColors: true })
  const tint = new T.Color()
  let parts: T.BufferGeometry[] = []

  function add(shape: T.BufferGeometry, color: number, faceted = false) {
    const geo = shape.index ? shape.toNonIndexed() : shape
    if (geo !== shape) shape.dispose()
    if (faceted) geo.computeVertexNormals()
    geo.deleteAttribute('uv')
    tint.setHex(color)
    const colors = new Float32Array(geo.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i)
    geo.setAttribute('color', new T.BufferAttribute(colors, 3))
    parts.push(geo)
    return geo
  }
  // Move and turn everything drawn inside as one piece.
  function place(at: Point, turn: Point, draw: () => void) {
    const start = parts.length
    draw()
    const matrix = new T.Matrix4().makeRotationFromEuler(new T.Euler(...turn)).setPosition(...at)
    for (const part of parts.slice(start)) part.applyMatrix4(matrix)
  }
  // Boxes, tubes and prisms all stand on y.
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number) =>
    add(new T.BoxGeometry(w, h, d).translate(x, y + h / 2, z), color)
  const tube = (
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    color: number,
    top = r,
    sides = 16,
  ) =>
    add(
      new T.CylinderGeometry(top, r, h, sides).rotateY(Math.PI / sides).translate(x, y + h / 2, z),
      color,
      sides < 13,
    )
  const ball = (x: number, y: number, z: number, r: number, color: number, flat = 1) =>
    add(
      new T.IcosahedronGeometry(r, 0)
        .rotateY(rand() * 6)
        .scale(1, flat, 1)
        .translate(x, y, z),
      color,
    )
  const dome = (x: number, y: number, z: number, r: number, color: number, flat = 1) =>
    add(
      new T.SphereGeometry(r, 18, 5, 0, Math.PI * 2, 0, Math.PI / 2)
        .scale(1, flat, 1)
        .translate(x, y, z),
      color,
    )
  function beam(from: Point, to: Point, h: number, color: number, w = h) {
    const a = new T.Vector3(...from),
      b = new T.Vector3(...to)
    const aim = new T.Matrix4().lookAt(b, a, T.Object3D.DEFAULT_UP)
    aim.setPosition(a.clone().add(b).divideScalar(2))
    add(new T.BoxGeometry(w, h, a.distanceTo(b)).applyMatrix4(aim), color)
  }
  function prism(
    outline: [number, number][],
    x: number,
    y: number,
    z: number,
    d: number,
    c: number,
  ) {
    const shape = new T.Shape(outline.map(([a, b]) => new T.Vector2(a, b)))
    const geo = new T.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false })
    add(geo.translate(x, y, z - d / 2), c)
  }
  // A pitched roof with its ridge along X, closed by two gable walls.
  function roof(
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    rise: number,
    color: number,
    wall: number,
  ) {
    place([x, y, z], [0, Math.PI / 2, 0], () =>
      prism(
        [
          [-d / 2, 0],
          [d / 2, 0],
          [0, rise],
        ],
        0,
        0,
        0,
        w,
        wall,
      ),
    )
    const pitch = Math.atan2(rise, d / 2),
      slope = Math.hypot(rise, d / 2) + 0.35
    for (const side of [-1, 1])
      place([x, y + rise + 0.06, z], [side * pitch, 0, 0], () =>
        box(0, -0.06, (side * slope) / 2, w + 0.6, 0.14, slope, color),
      )
    box(x, y + rise + 0.06, z, w + 0.64, 0.12, 0.34, color)
  }
  function windows(at: Point[], w: number, h: number, turn = 0, frame = cream) {
    for (const point of at)
      place(point, [0, turn, 0], () => {
        box(0, -0.09, 0, w + 0.2, h + 0.18, 0.12, frame)
        box(0, 0, 0.05, w, h, 0.07, glass)
        box(0, 0, 0.08, 0.06, h, 0.05, frame)
        box(0, h * 0.58, 0.08, w, 0.06, 0.05, frame)
        box(0, -0.16, 0.08, w + 0.34, 0.1, 0.2, frame)
      })
  }
  const arch = (w: number, h: number) => {
    const points: [number, number][] = [
      [-w / 2, 0],
      [w / 2, 0],
    ]
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI
      points.push([(Math.cos(a) * w) / 2, h - w / 2 + (Math.sin(a) * w) / 2])
    }
    return points
  }
  function pallet(x: number, y: number, z: number, w: number, d: number) {
    box(x, y, z, w, 0.06, d, timber)
    for (const side of [-1, 0, 1]) box(x + side * (w / 2 - 0.08), y, z, 0.12, 0.13, d, timber)
    box(x, y + 0.12, z, w, 0.05, d, 0xa57b4c)
  }
  function sack(x: number, y: number, z: number, color = 0xeadcb9) {
    const turn = (rand() - 0.5) * 0.4
    place([x, y, z], [0, turn, 0], () => {
      add(new T.SphereGeometry(0.36, 8, 5).scale(1.12, 0.5, 0.78).translate(0, 0.17, 0), color)
      box(0, 0.1, 0, 0.16, 0.24, 0.6, 0xb98a4e)
    })
  }
  function ladder(x: number, y: number, z: number, h: number) {
    for (const side of [-0.2, 0.2]) box(x + side, y, z, 0.05, h, 0.05, iron)
    for (let i = 0.25; i < h; i += 0.4) box(x, y + i, z, 0.4, 0.04, 0.04, iron)
  }
  function finish(name: string) {
    const mesh = new T.Mesh(mergeGeometries(parts), material)
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = true
    parts.forEach((part) => part.dispose())
    parts = []
    return mesh
  }

  const plants: Record<Plant, () => void> = {
    // A tower mill with cloth sails beside a brick packing house.
    flour() {
      const x = -1.9,
        z = -0.7,
        tile = 0x9a3f2b
      box(0, -0.1, 0, 9.4, 0.3, 8, concrete)
      tube(x, 0.2, z, 2.5, 0.9, 0xa39a88, 2.4, 12)
      tube(x, 1.1, z, 2.3, 6.2, 0xf3ead6, 1.6, 12)
      tube(x, 3.1, z, 2.62, 0.14, timber, 2.62, 12)
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6,
          b = a + Math.PI / 6
        const rail = (t: number, y: number): Point => [
          x + Math.sin(t) * 2.5,
          y,
          z + Math.cos(t) * 2.5,
        ]
        beam(rail(a, 3.2), rail(a, 3.9), 0.08, timber)
        beam(rail(a, 3.88), rail(b, 3.88), 0.07, timber)
        beam([x + Math.sin(a) * 2, 2.5, z + Math.cos(a) * 2], rail(a, 3.1), 0.1, timber)
      }
      tube(x, 7.25, z, 1.86, 0.26, cream, 1.86)
      dome(x, 7.5, z, 1.8, tile, 0.95)
      ball(x, 9.25, z, 0.2, amber)
      windows(
        [
          [x, 4.1, z + 1.98],
          [x, 5.8, z + 1.79],
        ],
        0.62,
        0.9,
      )
      prism(arch(1.15, 2), x, 0.2, z + 2.34, 0.2, 0xa39a88)
      prism(arch(0.86, 1.8), x, 0.2, z + 2.4, 0.2, 0x3e7059)
      // Wind shaft, hub and four latticed sails.
      beam([x, 7.7, z + 1], [x, 7.7, z + 2.9], 0.3, timber)
      for (let i = 0; i < 4; i++)
        place([x, 7.7, z + 2.78], [0, 0, 0.36 + (i * Math.PI) / 2], () => {
          box(1.85, -0.08, 0, 3.7, 0.16, 0.14, timber)
          box(2.25, 0.08, -0.03, 2.8, 0.82, 0.04, 0xfff6e0)
          for (let j = 0; j < 6; j++) box(0.9 + j * 0.54, 0.05, 0.02, 0.06, 0.9, 0.06, timber)
          box(2.25, 0.9, 0.02, 2.84, 0.07, 0.06, timber)
        })
      ball(x, 7.7, z + 2.95, 0.3, amber)
      // Packing house with a covered dock.
      const brick = 0xb96a4b
      box(2.45, 0.2, -0.9, 3.9, 2.5, 4.4, brick)
      box(2.45, 0.2, -0.9, 4, 0.4, 4.5, 0xa39a88)
      roof(2.45, 2.7, -0.9, 3.9, 4.4, 1.55, 0x55636b, brick)
      windows(
        [
          [4.42, 1.15, -2.2],
          [4.42, 1.15, -0.9],
          [4.42, 1.15, 0.4],
        ],
        0.66,
        0.95,
        Math.PI / 2,
      )
      windows([[4.42, 3, -0.9]], 0.5, 0.6, Math.PI / 2)
      box(2.5, 0.2, 1.33, 1.7, 1.95, 0.1, cream)
      box(2.5, 0.2, 1.37, 1.44, 1.8, 0.1, 0x3e7059)
      for (let i = 0; i < 4; i++) box(2.5, 0.55 + i * 0.4, 1.4, 1.44, 0.04, 0.1, 0x315b49)
      box(2.5, 0.2, 2.35, 3.5, 0.35, 1.9, 0xa39a88)
      beam([2.5, 2.6, 1.25], [2.5, 2.3, 2.95], 0.09, tile, 3.6)
      for (const side of [0.85, 4.15]) box(side, 0.55, 2.8, 0.1, 1.75, 0.1, timber)
      pallet(1.5, 0.55, 2.55, 1.3, 1)
      for (let i = 0; i < 5; i++)
        sack(1.16 + (i % 2) * 0.68, 0.72 + Math.floor(i / 2) * 0.3, 2.55 + (i % 2) * 0.05)
      for (let i = 0; i < 3; i++) sack(3.7, 0.56 + i * 0.3, 2.6)
    },

    // A pressing hall fed by a seed elevator, with three oil tanks.
    oil() {
      const wall = 0x5c8f6d,
        ribs = 0x76a885
      box(0, -0.1, 0, 9.6, 0.3, 8, concrete)
      box(-1.75, 0.2, -1.1, 5.5, 3.2, 5, wall)
      box(-1.75, 0.2, -1.1, 5.62, 0.5, 5.12, 0x8f8b80)
      for (let i = 0; i < 12; i++) box(-4.38 + i * 0.478, 0.7, -1.1, 0.13, 2.7, 5.1, ribs)
      for (let i = 0; i < 11; i++) box(-1.75, 0.7, -3.45 + i * 0.47, 5.6, 2.7, 0.13, ribs)
      roof(-1.75, 3.4, -1.1, 5.5, 5, 1.35, cream, wall)
      for (const x of [-1.9, 0.1]) {
        tube(x, 4.5, -1.1, 0.3, 0.55, steel)
        tube(x, 5.05, -1.1, 0.44, 0.2, iron, 0.06)
      }
      // Roller door and the golden drop sign.
      box(-1.85, 0.2, 1.42, 2.3, 2.45, 0.16, cream)
      box(-1.85, 0.2, 1.47, 2, 2.3, 0.14, 0xd9dedb)
      for (let i = 0; i < 7; i++) box(-1.85, 0.4 + i * 0.3, 1.5, 2, 0.05, 0.14, 0xa9b3b2)
      place([0.2, 2.1, 1.5], [0, 0, 0], () => {
        const drop = (r: number) =>
          Array.from({ length: 16 }, (_, i): [number, number] => {
            const a = (i / 16) * Math.PI * 2
            return [r * 0.86 * Math.sin(a) * Math.sin(a / 2), r * Math.cos(a)]
          })
        box(0, -0.86, 0, 1.34, 1.74, 0.1, 0x244a3c)
        prism(drop(0.68), 0, 0.05, 0.08, 0.1, amber)
        prism(drop(0.28), -0.12, -0.2, 0.13, 0.1, 0xffdf7a)
      })
      // Tanks share a catwalk and a feed pipe.
      for (const z of [-2.7, -0.3, 2.1]) {
        tube(3.5, 0.2, z, 1.16, 0.2, 0x8f8b80)
        tube(3.5, 0.4, z, 1.05, 4.3, 0xd5dddf)
        tube(3.5, 1.1, z, 1.07, 0.75, amber)
        for (const y of [2.6, 3.4, 4.2]) tube(3.5, y, z, 1.08, 0.07, 0x9aa7ab)
        tube(3.5, 4.7, z, 1.09, 0.5, 0xeef1ee, 0.25)
        tube(3.5, 5.2, z, 0.16, 0.25, iron)
        beam([2.1, 0.75, z], [3, 0.75, z], 0.18, amber)
        box(2.1, 0.6, z, 0.34, 0.34, 0.34, 0xc9452e)
      }
      beam([2.1, 0.75, -3], [2.1, 0.75, 2.4], 0.18, amber)
      beam([2.1, 0.75, -1.1], [1, 0.75, -1.1], 0.18, amber)
      box(3.5, 5.32, -0.3, 0.6, 0.07, 5.3, iron)
      for (const x of [3.22, 3.78]) {
        box(x, 5.9, -0.3, 0.05, 0.05, 5.3, amber)
        for (let i = 0; i < 6; i++) box(x, 5.39, -2.9 + i * 1.04, 0.05, 0.55, 0.05, amber)
      }
      ladder(3.5, 0.2, 3.22, 5.6)
      // Sunflower seed runs from the hopper up to the roof.
      for (const x of [-4, -2.9]) for (const z of [2.1, 3.2]) box(x, 0.2, z, 0.12, 1.3, 0.12, iron)
      tube(-3.45, 1, 2.65, 0.28, 0.95, steel, 1.05, 12)
      tube(-3.45, 1.95, 2.65, 1.08, 0.12, amber, 1.08, 12)
      tube(-3.45, 1.98, 2.65, 0.92, 0.34, 0x3b352f, 0.1, 9)
      box(-3.45, 0.2, 1.85, 0.56, 5.9, 0.42, steel)
      for (const y of [1.6, 3, 4.4]) box(-3.45, y, 1.85, 0.62, 0.1, 0.48, amber)
      box(-3.45, 5.8, 1.8, 0.84, 0.6, 0.72, amber)
      beam([-3.45, 0.95, 2.65], [-3.45, 0.75, 1.9], 0.3, iron)
      beam([-3.45, 5.95, 1.7], [-3, 4.65, -0.7], 0.3, steel)
      for (const [x, z] of [
        [0.75, 2.7],
        [1.35, 3.1],
        [0.65, 3.35],
      ]) {
        tube(x, 0.2, z, 0.29, 0.85, amber, 0.29, 14)
        for (const y of [0.42, 0.72]) tube(x, y, z, 0.31, 0.05, 0xb97616, 0.31, 14)
        tube(x, 1.04, z, 0.25, 0.03, 0xb97616, 0.25, 14)
      }
    },

    // Beet goes in at the front, white sugar fills the domed silo.
    sugar() {
      const wall = 0xe3e8e6,
        blue = 0x2f7fae,
        brick = 0xb4543a
      box(0, -0.1, 0, 12, 0.3, 9, concrete)
      box(-2.6, 0.2, -1.4, 6, 4.4, 5.4, wall)
      box(-2.6, 3.7, -1.4, 6.06, 0.42, 5.46, blue)
      box(-2.6, 4.6, -1.4, 6.2, 0.22, 5.6, 0xe9ece7)
      box(-3.9, 4.7, -2.3, 3.2, 2.7, 3.3, wall)
      box(-3.9, 6.5, -2.3, 3.26, 0.42, 3.36, blue)
      box(-3.9, 7.4, -2.3, 3.4, 0.2, 3.5, 0xe9ece7)
      for (let i = 0; i < 4; i++) box(-5.35 + i * 1.83, 0.2, 1.34, 0.22, 3.5, 0.14, 0xc7cfcf)
      windows(
        [
          [-4.43, 2.1, 1.3],
          [-2.6, 2.1, 1.3],
          [-0.77, 2.1, 1.3],
        ],
        1.15,
        1.1,
      )
      windows(
        [
          [-4.6, 5.3, -0.65],
          [-3.2, 5.3, -0.65],
        ],
        0.75,
        0.85,
      )
      windows(
        [
          [0.42, 2.1, -3],
          [0.42, 2.1, -1.4],
        ],
        0.9,
        1.1,
        Math.PI / 2,
      )
      for (const z of [-2.2, -0.3]) {
        box(-1, 4.82, z, 1.1, 0.6, 0.9, steel)
        tube(-1, 5.42, z, 0.34, 0.12, iron)
      }
      // The brick stack is the tallest thing on the farm.
      box(1.75, 0.2, -3.2, 1.7, 1.3, 1.7, brick)
      tube(1.75, 1.5, -3.2, 0.66, 9.3, brick, 0.43, 16)
      for (const y of [8.1, 9.3]) tube(1.75, y, -3.2, 0.52, 0.6, cream, 0.5, 16)
      tube(1.75, 10.8, -3.2, 0.56, 0.24, 0x7d3526, 0.56, 16)
      tube(1.75, 11.04, -3.2, 0.36, 0.02, rubber, 0.36, 16)
      // Sugar silo with a covered conveyor from the hall.
      tube(3.55, 0.2, 0.9, 2.3, 0.3, 0x9f9a8d)
      tube(3.55, 0.5, 0.9, 2.15, 3.5, 0xfaf8f0)
      for (let i = 0; i < 18; i++) {
        const a = (i * Math.PI) / 9
        box(3.55 + Math.sin(a) * 2.15, 0.5, 0.9 + Math.cos(a) * 2.15, 0.09, 3.5, 0.09, 0xd8dcd8)
      }
      tube(3.55, 3.2, 0.9, 2.21, 0.42, blue)
      dome(3.55, 4, 0.9, 2.2, 0xfffdf6, 0.78)
      tube(3.55, 5.6, 0.9, 0.5, 0.55, wall)
      tube(3.55, 6.15, 0.9, 0.58, 0.14, blue)
      beam([-2.4, 7, -1.9], [3.5, 5.95, 0.9], 0.62, wall, 0.7)
      beam([-2.4, 7.34, -1.9], [3.5, 6.29, 0.9], 0.08, blue, 0.84)
      ladder(3.55, 0.3, 3.2, 3.8)
      // Evaporators beside the beet bunker.
      for (const x of [-5.1, -3.7]) {
        tube(x, 0.2, 2.5, 0.64, 0.35, iron)
        tube(x, 0.55, 2.5, 0.56, 2.3, steel)
        tube(x, 1.5, 2.5, 0.58, 0.3, blue)
        dome(x, 2.85, 2.5, 0.56, 0xe4eaeb, 0.7)
        beam([x, 3.1, 2.5], [x, 3.6, 2.5], 0.16, iron)
        beam([x, 3.55, 2.56], [x, 3.55, 1.2], 0.16, iron)
      }
      box(-1, 0.2, 2.15, 3.5, 1, 0.18, 0xa8a294)
      for (const x of [-2.7, 0.7]) box(x, 0.2, 3.05, 0.18, 0.9, 1.9, 0xa8a294)
      for (let i = 0; i < 34; i++) {
        const near = rand(),
          x = -1 + (rand() - 0.5) * 2.9 * (1 - near * 0.3)
        ball(
          x,
          0.3 + (1 - near) * rand() * 0.75,
          2.45 + near * 1.35,
          0.2 + rand() * 0.11,
          [0xe5cfa4, 0xcfae7c, 0xf0dfbd][i % 3],
          1.2,
        )
      }
      beam([-0.2, 0.9, 2.7], [-0.2, 3.95, 1.1], 0.24, iron, 0.66)
      beam([-0.2, 1.05, 2.7], [-0.2, 4.1, 1.1], 0.06, 0xe5cfa4, 0.44)
    },

    // A stone cellar with a lookout tower, oak barrels and a vine arbor.
    wine() {
      const wall = 0xf0d6a8,
        stone = 0xc9ad83,
        tile = 0xbe5c3b,
        oak = 0x93602f
      const vine = [0x5c8a33, 0x79a63f, 0x456f2c]
      box(0, -0.1, 0, 10, 0.3, 8.4, 0xcdb592)
      box(-1.5, 0.2, -1.5, 5.8, 2.9, 4.4, wall)
      box(-1.5, 0.2, -1.5, 5.94, 0.55, 4.54, stone)
      roof(-1.5, 3.1, -1.5, 5.8, 4.4, 1.4, tile, wall)
      const pitch = Math.atan2(1.4, 2.2)
      for (const side of [-1, 1])
        place([-1.5, 4.56, -1.5], [side * pitch, 0, 0], () => {
          for (let i = 0; i < 13; i++)
            box(-3.06 + i * 0.51, 0.05, side * 1.48, 0.14, 0.1, 2.9, 0xd57a4f)
        })
      for (const x of [-3.15, -0.95]) {
        prism(arch(1.72, 2.3), x, 0.2, 0.72, 0.18, stone)
        prism(arch(1.4, 2.1), x, 0.2, 0.78, 0.18, 0x6a3a26)
        box(x, 0.2, 0.88, 0.05, 2.05, 0.04, 0x3d2117)
        for (const y of [0.55, 1.35]) box(x, y, 0.88, 1.36, 0.09, 0.05, 0x3a3532)
      }
      windows([[0.75, 1.5, 0.72]], 0.6, 0.95, 0, stone)
      for (const x of [0.28, 1.22]) box(x, 1.45, 0.78, 0.26, 1.05, 0.08, 0x7c2f4a)
      tube(-3.9, 4.1, -2.4, 0.3, 1.1, stone, 0.3, 4)
      box(-3.9, 5.15, -2.4, 0.66, 0.14, 0.66, tile)
      // Tower
      box(2.55, 0.2, -2.2, 2.3, 5.4, 2.3, wall)
      box(2.55, 0.2, -2.2, 2.44, 0.55, 2.44, stone)
      box(2.55, 4.05, -2.2, 2.42, 0.16, 2.42, stone)
      add(
        new T.ConeGeometry(1.95, 1.25, 4).rotateY(Math.PI / 4).translate(2.55, 6.2, -2.2),
        tile,
        true,
      )
      ball(2.55, 6.9, -2.2, 0.16, amber)
      for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 2])
        place([2.55, 4.4, -2.2], [0, turn, 0], () => {
          for (const x of [-0.45, 0.45]) prism(arch(0.56, 0.95), x, 0, 1.13, 0.1, 0x4a2c22)
        })
      windows([[3.68, 2.2, -2.2]], 0.55, 0.9, Math.PI / 2, stone)
      // Arbor, heavy with grapes.
      for (const x of [2.1, 4.5])
        for (const z of [0.1, 1.75, 3.4]) box(x, 0.2, z, 0.16, 2.25, 0.16, timber)
      for (const x of [2.1, 4.5]) box(x, 2.42, 1.75, 0.16, 0.16, 3.9, timber)
      for (let i = 0; i < 6; i++) box(3.3, 2.56, i * 0.7, 3, 0.1, 0.12, 0x93693f)
      for (let i = 0; i < 30; i++)
        ball(
          2 + rand() * 2.6,
          2.66 + rand() * 0.24,
          rand() * 3.6,
          0.3 + rand() * 0.22,
          vine[i % 3],
          0.6,
        )
      for (const x of [2.1, 4.5])
        for (let i = 0; i < 3; i++) ball(x, 0.7 + i * 0.65, 3.4, 0.24 + rand() * 0.12, vine[i], 1.2)
      for (let i = 0; i < 9; i++) {
        const x = 2.2 + (i % 3) * 1.1,
          z = 0.75 + Math.floor(i / 3) * 1.38
        ball(x, 2.28, z, 0.19, 0x8a4bb0)
        ball(x + 0.02, 2.06, z, 0.14, 0x6a3290)
        ball(x, 1.9, z, 0.09, 0x8a4bb0)
      }
      // Barrels lie across two rails, one stacked on the others.
      for (const z of [1.85, 2.75]) box(-3.1, 0.2, z, 3, 0.14, 0.14, timber)
      for (const [x, y] of [
        [-4, 0.78],
        [-3.1, 0.78],
        [-2.2, 0.78],
        [-3.55, 1.54],
        [-2.65, 1.54],
      ])
        place([x, y, 2.3], [Math.PI / 2, 0, 0], () => {
          tube(0, -0.62, 0, 0.36, 0.62, oak, 0.45, 12)
          tube(0, 0, 0, 0.45, 0.62, oak, 0.36, 12)
          for (const at of [-0.48, -0.04, 0.4]) tube(0, at, 0, 0.455, 0.08, iron, 0.455, 12)
          tube(0, 0.6, 0, 0.31, 0.04, 0xc08a4c, 0.31, 12)
        })
      for (const [x, z, h] of [
        [-4.5, 3.6, 2.6],
        [0.3, 3.5, 2.2],
      ]) {
        tube(x, 0.2, z, 0.3, 0.45, tile, 0.4, 10)
        tube(x, 0.6, z, 0.38, h, 0x47693a, 0.03, 8)
        tube(x, 0.6, z, 0.42, h * 0.45, 0x587d43, 0.2, 8)
      }
    },

    // North lights along a brick weaving shed, cotton in and bright cloth out.
    fabric() {
      const brick = 0xb0543e,
        trim = 0xf0dfc0,
        slate = 0x53616c,
        cloth = [0xe8604c, 0xf4b63a, 0x2c9aa6, 0x7c5bb5]
      box(0, -0.1, 0, 11, 0.3, 8.4, concrete)
      box(-1.1, 0.2, -1.2, 8.2, 3, 5.4, brick)
      box(-1.1, 0.2, -1.2, 8.34, 0.5, 5.54, 0x8d8a82)
      box(-1.1, 3.1, -1.2, 8.36, 0.2, 5.56, trim)
      for (let i = 0; i < 4; i++) {
        const x = -5.2 + i * 2.05
        prism(
          [
            [0, 0],
            [2.05, 0],
            [2.05, 1.5],
          ],
          x,
          3.3,
          -1.2,
          5.4,
          brick,
        )
        beam([x - 0.06, 3.36, -1.2], [x + 2.08, 4.92, -1.2], 0.12, slate, 5.7)
        box(x + 2.06, 3.42, -1.2, 0.06, 1.24, 5.1, 0xa9d5df)
        for (let j = 0; j < 7; j++) box(x + 2.09, 3.4, -3.75 + j * 0.85, 0.07, 1.3, 0.08, trim)
        box(x + 2.09, 4.02, -1.2, 0.07, 0.07, 5.1, trim)
      }
      for (let i = 0; i < 5; i++) box(-5.1 + i * 2, 0.2, 1.54, 0.3, 2.95, 0.2, 0xc2684e)
      windows(
        [
          [-4.1, 1.05, 1.5],
          [-2.1, 1.05, 1.5],
          [-0.1, 1.05, 1.5],
          [1.9, 1.05, 1.5],
        ],
        1.05,
        1.65,
        0,
        trim,
      )
      // Stair tower under a timber water tank.
      box(4.05, 0.2, -2.7, 2.1, 6.3, 2.2, brick)
      box(4.05, 6.3, -2.7, 2.3, 0.24, 2.4, trim)
      box(4.05, 3.2, -2.7, 2.2, 0.16, 2.3, trim)
      windows(
        [
          [4.05, 1.5, -1.6],
          [4.05, 4.2, -1.6],
        ],
        0.75,
        1.25,
        0,
        trim,
      )
      windows(
        [
          [5.1, 1.5, -2.7],
          [5.1, 4.2, -2.7],
        ],
        0.75,
        1.25,
        Math.PI / 2,
        trim,
      )
      for (const x of [3.5, 4.6])
        for (const z of [-3.25, -2.15]) box(x, 6.5, z, 0.13, 0.8, 0.13, iron)
      tube(4.05, 7.2, -2.7, 0.92, 1.3, 0x9a6a3e, 0.88, 16)
      for (const y of [7.4, 8.1]) tube(4.05, y, -2.7, 0.94, 0.08, iron, 0.94, 16)
      tube(4.05, 8.5, -2.7, 1.05, 0.55, slate, 0.05, 16)
      // Loading dock with strapped cotton bales.
      box(4.2, 0.2, 0.4, 2.2, 0.35, 3.8, 0x8d8a82)
      beam([3, 2.75, 0.3], [5.2, 2.4, 0.3], 0.1, slate, 3.2)
      for (const z of [-1, 1.7]) box(5.05, 0.55, z, 0.11, 1.9, 0.11, iron)
      for (const [x, y, z] of [
        [4.5, 0.55, -0.5],
        [4.5, 0.55, 0.7],
        [4.45, 1.25, 0.1],
        [4.5, 0.55, 1.8],
      ]) {
        box(x, y, z, 1, 0.7, 1.05, 0xfffaf0)
        for (const at of [-0.28, 0.28]) box(x, y - 0.005, z + at, 1.03, 0.72, 0.07, 0x4d8fb0)
      }
      // Dyed lengths dry on a rack in front.
      for (let i = 0; i < 4; i++) {
        const x = -4.5 + i * 1.55
        for (const side of [-0.66, 0.66]) box(x + side, 0.2, 3.2, 0.09, 2, 0.09, timber)
        box(x, 2.16, 3.2, 1.5, 0.09, 0.09, timber)
        box(x, 0.62, 3.27, 1.08, 1.62, 0.05, cloth[i])
        box(x, 1, 3.13, 1.08, 1.24, 0.05, cloth[i])
        box(x, 2.22, 3.2, 1.08, 0.05, 0.19, cloth[i])
        box(x, 0.84, 3.3, 1.08, 0.12, 0.02, 0xfff3d8)
      }
      pallet(2.5, 0.2, 3.1, 1.6, 1.2)
      cloth.forEach((color, i) =>
        place(
          [2.5, 0.56 + Number(i > 2) * 0.33, 2.72 + (i % 3) * 0.38 + Number(i > 2) * 0.19],
          [0, 0, Math.PI / 2],
          () => {
            tube(0, -0.7, 0, 0.19, 1.4, color, 0.19, 12)
            tube(0, -0.76, 0, 0.06, 1.52, 0xd9b88a, 0.06, 8)
          },
        ),
      )
    },
  }

  function createPlant(id: Plant) {
    plants[id]()
    return finish(plantNames[id])
  }

  // A cab-over box truck in the farm's green.
  function createTruck() {
    const green = 0x3f9150,
      lime = 0xa5da43,
      side = 1.2
    box(-0.1, 0.62, 0, 6.5, 0.24, 0.9, rubber)
    box(-1.05, 0.95, 0, 4.7, 2.35, side * 2, cream)
    box(-1.05, 0.86, 0, 4.76, 0.14, side * 2 + 0.05, iron)
    box(-1.05, 3.26, 0, 4.78, 0.1, side * 2 + 0.06, 0xd8cfb6)
    box(-1.05, 1.2, 0, 4.72, 0.3, side * 2 + 0.03, green)
    box(-1.05, 1.56, 0, 4.72, 0.08, side * 2 + 0.03, lime)
    for (const x of [-3.38, 1.28])
      for (const z of [-side, side]) box(x, 0.95, z, 0.09, 2.32, 0.09, 0xd8cfb6)
    // Farm mark on both sides: three furrowed peaks.
    for (const z of [-1, 1])
      for (const [x, h, color] of [
        [-1.75, 0.72, green],
        [-0.55, 0.9, lime],
        [-1.15, 1.16, green],
      ])
        prism(
          [
            [-h * 0.62, 0],
            [h * 0.62, 0],
            [0, h],
          ],
          x,
          1.86,
          z * (side + (x === -1.15 ? 0.03 : 0.01)),
          0.04,
          color,
        )
    box(-3.43, 1, 0, 0.05, 2.2, 0.05, iron)
    for (const z of [-0.18, 0.18]) box(-3.46, 1.2, z, 0.05, 1.7, 0.05, iron)
    for (const z of [-0.95, 0.95]) box(-3.44, 0.68, z, 0.08, 0.16, 0.34, 0xd33a2b)
    box(-3.4, 0.4, 0, 0.12, 0.14, 2.2, iron)
    // Cab
    prism(
      [
        [1.5, 0.62],
        [3.2, 0.62],
        [3.24, 1.5],
        [2.92, 2.62],
        [2.75, 2.72],
        [1.5, 2.72],
      ],
      0,
      0,
      0,
      2.2,
      green,
    )
    prism(
      [
        [1.95, 1.56],
        [3.08, 1.56],
        [2.82, 2.46],
        [1.95, 2.46],
      ],
      0,
      0,
      0,
      2.24,
      glass,
    )
    beam([3.26, 1.56, 0], [3, 2.5, 0], 0.06, glass, 1.92)
    box(1.78, 1.5, 0, 0.07, 1.1, 2.23, 0x317541)
    for (const z of [-1, 1]) {
      box(2.2, 1.36, z * 1.11, 0.24, 0.06, 0.05, rubber)
      box(2.98, 1.6, z * 1.3, 0.1, 0.55, 0.2, rubber)
      box(3, 2, z * 1.16, 0.06, 0.06, 0.3, rubber)
      box(3.24, 0.86, z * 0.82, 0.08, 0.24, 0.36, 0xfff3c4)
      box(3.24, 0.86, z * 1.05, 0.09, 0.24, 0.12, amber)
      box(1.35, 0.55, z * 0.85, 0.55, 0.34, 0.5, steel)
      box(2.62, 2.72, z * 0.8, 0.14, 0.1, 0.2, amber)
    }
    for (const y of [0.9, 1.06, 1.22]) box(3.22, y, 0, 0.08, 0.07, 1.1, rubber)
    box(3.24, 0.4, 0, 0.24, 0.3, 2.26, 0xdfe3df)
    beam([2.55, 2.74, 0], [1.6, 3.25, 0], 0.1, green, 1.9)
    box(1.72, 2.72, 0, 0.3, 0.42, 1.7, 0x317541)
    // Single front wheels and twin rear wheels.
    for (const x of [2.42, -2.05])
      for (const z of [-1, 1])
        place([x, 0.5, z * 0.94], [(z * Math.PI) / 2, 0, 0], () => {
          const width = x > 0 ? 0.34 : 0.6
          tube(0, 0.2 - width, 0, 0.5, width, rubber, 0.5, 20)
          tube(0, 0.2, 0, 0.29, 0.03, 0xdfe3df, 0.27, 14)
          tube(0, 0.22, 0, 0.11, 0.06, iron, 0.09, 10)
        })
    for (const z of [-1, 1]) {
      box(-2.05, 1.02, z * 0.95, 1.3, 0.06, 0.56, rubber)
      box(0.1, 0.5, z * 1.05, 2.6, 0.32, 0.06, steel)
    }
    return finish('Delivery truck')
  }

  return { createPlant, createTruck }
}
