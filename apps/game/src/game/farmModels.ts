import { cropKit } from './cropVisuals.ts'
import type { Header } from './crops.ts'
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const openerRadius = 0.32

// Share the farm's procedural models with the gallery. Each scene owns its
// geometry and materials, including the boxes shared by several machines.
export function farmModels(rand: () => number) {
  const boxGeo = new T.BoxGeometry()
  const mats = new Map<number, T.MeshStandardMaterial>()
  function box(
    parent: T.Object3D,
    col: number,
    x: number,
    y: number,
    z: number,
    a: number,
    h: number,
    w: number,
  ) {
    if (!mats.has(col)) mats.set(col, new T.MeshStandardMaterial({ color: col }))
    const m = new T.Mesh(boxGeo, mats.get(col))
    m.position.set(x, y, z)
    m.scale.set(a, h, w)
    parent.add(m)
    return m
  }
  // Sprayer: a poly tank on the hitch and a boom with drop nozzles.
  const tank = new T.Group(),
    boom = new T.Group()
  boom.name = 'boom'
  const poly = new T.Mesh(
    new T.CapsuleGeometry(0.56, 1.25, 6, 20).rotateX(Math.PI / 2),
    new T.MeshStandardMaterial({ color: 0xf2f1e6, roughness: 0.38 }),
  )
  poly.position.set(-2.94, 1.36, 0)
  tank.add(poly)
  box(tank, 0x2f86c9, -2.94, 1.36, 0, 1.16, 1.16, 0.26)
  box(tank, 0x23282b, -2.94, 1.97, 0, 0.42, 0.14, 0.42)
  for (const z of [-0.62, 0.62]) {
    box(tank, 0xd9481c, -2.95, 0.72, z, 1.5, 0.13, 0.13)
    box(tank, 0xd9481c, -3.62, 1.02, z, 0.13, 0.72, 0.13)
  }
  for (const y of [0.98, 1.36]) box(boom, 0xd9481c, -3.86, y, 0, 0.085, 0.085, 7.2)
  const fans: number[] = []
  for (let i = 0; i < 14; i++) {
    const z = (i - 6.5) * 0.52
    const strut = box(boom, 0xd9481c, -3.86, 1.17, z, 0.05, 0.62, 0.05)
    strut.rotation.x = i % 2 ? 0.88 : -0.88
    box(boom, 0x2f86c9, -3.9, 0.87, z, 0.1, 0.17, 0.1)
    fans.push(-3.92, 0.8, z, -4.02, 0.04, z - 0.36, -4.02, 0.04, z + 0.36)
    fans.push(-3.92, 0.8, z, -4.5, 0.04, z, -3.6, 0.04, z)
  }
  const mist = new T.Mesh(
    new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(fans, 3)),
    new T.MeshBasicMaterial({
      color: 0xd6f0ff,
      transparent: true,
      opacity: 0.42,
      side: T.DoubleSide,
      depthWrite: false,
    }),
  )
  mist.name = 'mist'
  boom.add(mist)

  // Direct drill: a ballasted toolbar and two offset gangs of notched discs
  // that open unprepared soil ahead of the seeder's own coulters.
  function createOpeners() {
    const openers = new T.Group()
    openers.name = 'openers'
    const frame = 0xcc3119,
      dark = 0x19232c,
      steel = 0x9aa9b0
    const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })
    function assemble(name: string) {
      const m = new T.Mesh(mergeGeometries(parts), material)
      m.name = name
      parts.forEach((g) => g.dispose())
      parts = []
      openers.add(m)
      return m
    }
    block(-2.5, 0.87, 0, 0.14, 0.14, 7.16, frame)
    for (const z of [-3.3, -1.95, 1.95, 3.3]) block(-2.68, 0.8, z, 0.4, 0.1, 0.12, dark)
    for (let i = 0; i < 6; i++) {
      const z = (i < 3 ? i - 3.3 : i - 1.7) * 0.98
      block(-2.5, 1.06, z, 0.3, 0.26, 0.56, 0xffb019)
      for (const side of [-0.16, 0.16]) block(-2.5, 1.065, z + side, 0.31, 0.27, 0.07, dark)
    }
    for (const z of [-3.45, -2.3, -1.15, 0, 1.15, 2.3, 3.45]) {
      block(-2.5, 0.59, z, 0.09, 0.52, 0.06, frame)
      block(-3.22, 0.47, z, 0.09, 0.32, 0.06, frame)
    }
    assemble('Opener_frame')
    const edge = new T.Shape()
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2,
        r = i % 3 ? openerRadius : openerRadius * 0.83
      if (i) edge.lineTo(Math.cos(a) * r, Math.sin(a) * r)
      else edge.moveTo(r, 0)
    }
    const disc = new T.ExtrudeGeometry(edge, { depth: 0.03, bevelEnabled: false })
    for (const [name, x, count] of [
      ['Openers_front', -2.5, 18],
      ['Openers_rear', -3.22, 17],
    ] as const) {
      for (let i = 0; i < count; i++) {
        const z = (i - (count - 1) / 2) * 0.4
        parts.push(paint(disc.clone().translate(0, 0, z - 0.015), steel))
        block(0, 0, z, 0.13, 0.13, 0.1, dark)
      }
      block(0, 0, 0, 0.06, 0.06, 7, dark)
      assemble(name).position.set(x, openerRadius, 0)
    }
    disc.dispose()
    return openers
  }

  // Static details share geometry and vertex colors.
  function scenery() {
    const merged = mergeGeometries(parts)
    const m = new T.Mesh(
      merged,
      new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }),
    )
    m.castShadow = m.receiveShadow = true
    parts.forEach((g) => g.dispose())
    parts = []
    return m
  }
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
  let parts: T.BufferGeometry[] = []
  const block = (x: number, y: number, z: number, w: number, h: number, d: number, c: number) =>
    parts.push(paint(new T.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), c))
  const rock = (x: number, y: number, z: number, r: number, c: number, flat = 0.75) =>
    parts.push(
      paint(
        new T.IcosahedronGeometry(r, 0)
          .rotateY(rand() * 6)
          .scale(1, flat, 1)
          .translate(x, y, z),
        c,
      ),
    )
  // These modules replace the reel on the same folding, seven-metre header.
  function createHeader(kind: Header) {
    const steel = 0xc3cdd0,
      rubber = 0x24292c
    const paintwork = { lifter: 0x2d90ae, picker: 0x40934a, cutter: 0xe9aa20 }[kind]
    block(-3.85, 0.94, 0, 0.62, 0.26, 7.16, paintwork)
    for (const side of [-1, 1]) {
      block(-3.65, 0.75, side * 3.48, 1.15, 0.57, 0.16, paintwork)
      block(-3.58, 1.08, side * 3.48, 0.7, 0.06, 0.17, steel)
    }
    if (kind === 'lifter') {
      // Open slatted web to drop soil between the lifted roots.
      for (let i = 0; i < 10; i++) {
        const x = -3.95 + i * 0.13
        block(x, 1.07 - i * 0.068, 0, 0.062, 0.065, 6.85, i % 2 ? rubber : steel)
      }
      for (let i = -10; i <= 10; i++) {
        const z = i * 0.32
        parts.push(
          paint(
            new T.BoxGeometry(1.48, 0.09, 0.12)
              .toNonIndexed()
              .rotateZ(-0.49)
              .translate(-3.14, 0.425, z),
            paintwork,
          ),
        )
      }
    } else if (kind === 'picker') {
      // Upright spindle housings with a narrow mouth for each cotton row.
      for (let i = 0; i < 9; i++) {
        const z = (i - 4) * 0.79
        block(-3.52, 1.17, z, 0.8, 1.08, 0.53, paintwork)
        block(-3.52, 1.72, z, 0.79, 0.09, 0.54, 0xfff3cf)
        for (const side of [-1, 1]) {
          parts.push(
            paint(
              new T.CylinderGeometry(0.13, 0.11, 0.9, 8)
                .toNonIndexed()
                .translate(-3.05, 0.84, z + side * 0.16),
              rubber,
            ),
          )
        }
      }
    } else {
      // A set of crop dividers leads tall cane into the cutting discs.
      for (let i = -4; i <= 4; i++) {
        const z = i * 0.8
        parts.push(
          paint(
            new T.ConeGeometry(0.22, 1.75, 8)
              .toNonIndexed()
              .rotateZ(-2.3)
              .translate(-3.38, 0.95, z),
            paintwork,
          ),
        )
        parts.push(
          paint(
            new T.CylinderGeometry(0.39, 0.39, 0.1, 12).toNonIndexed().translate(-2.9, 0.18, z),
            steel,
          ),
        )
      }
    }
    const module = scenery()
    module.name = kind
    return module
  }
  function tree(x: number, z: number, r: number, leaves: number[], trunk: number) {
    block(x, 1.18, z, 0.37, 2.78, 0.38, trunk)
    for (let k = 0; k < 12; k++)
      parts.push(
        paint(
          new T.IcosahedronGeometry(0.68 + rand() * 0.72, 0).translate(
            x + (rand() - 0.5) * r * 1.6,
            2.5 + rand() * 2.2,
            z + (rand() - 0.5) * r * 1.5,
          ),
          leaves[k % 4],
        ),
      )
  }
  function verge(colors: number[], depth = 5) {
    for (let i = 0; i < 120; i++)
      rock(rand() * 60 - 10, 0.06, -4 - rand() * depth, 0.055 + rand() ** 3 * 0.55, colors[i % 4])
  }
  const backdrops = [
    // North: a timber fence and a row of broadleaf trees.
    () => {
      for (let i = 0; i <= 24; i++) {
        const x = -16 + i * 3
        block(x, 0.665, -6.12, 0.185, 1.37, 0.19, 0x74502d)
        if (i < 24)
          for (const y of [0.42, 1.014]) block(x + 1.5, y, -6.05, 3, 0.135, 0.084, 0x9b7041)
        if (i % 3 === 0 && (x < -5 || x > 34))
          tree(
            x,
            -10 - rand() * 3,
            1.35 + rand() * 0.73,
            [0x485a25, 0x819539, 0x687d30, 0x415522],
            0x594129,
          )
      }
      verge([0x808631, 0x58722a, 0x94845a, 0x77832a])
    },
    // East: a creek with reeds, stones and silvery willows.
    () => {
      const bank = (width: number, y: number, c: number) => {
        const shape = new T.PlaneGeometry(100, width, 80, 1).rotateX(-Math.PI / 2).toNonIndexed()
        const p = shape.attributes.position
        for (let i = 0; i < p.count; i++)
          p.setZ(
            i,
            p.getZ(i) - 8 + Math.sin(p.getX(i) * 0.16) * 0.85 + Math.sin(p.getX(i) * 0.41) * 0.3,
          )
        shape.translate(20, y, 0)
        shape.computeVertexNormals()
        parts.push(paint(shape, c))
      }
      bank(5.6, -0.03, 0x8f8462)
      bank(4.2, -0.015, 0x3c7f8f)
      bank(2.1, -0.005, 0x4f98a5)
      const edge = (x: number) => -8 + Math.sin(x * 0.16) * 0.85 + Math.sin(x * 0.41) * 0.3
      for (let i = 0; i < 150; i++) {
        const x = rand() * 84 - 22,
          side = i % 2 ? 1 : -1
        const z = edge(x) + side * (2.1 + rand() * 0.6)
        if (i % 3) {
          const h = 0.7 + rand() * 0.9
          block(x, h / 2, z, 0.045, h, 0.045, i % 4 ? 0x6f9a3c : 0x8fb04b)
          if (i % 2) block(x, h, z, 0.1, 0.28, 0.1, 0x7a4a24)
        } else rock(x, 0.05, z, 0.16 + rand() * 0.42, i % 4 ? 0x9a9d97 : 0x7d837f)
      }
      for (let i = 0; i < 7; i++)
        tree(
          -13 + i * 10.5 + rand() * 3,
          -13.4 - rand() * 2,
          2.1,
          [0x6f9478, 0x8fb08a, 0x7fa381, 0x5b7f68],
          0x6a5a45,
        )
      verge([0x5f8a52, 0x7f9a86, 0x4a7446, 0x8d948d], 0.9)
    },
    // South: a dry-stone wall, slender cypresses and round bales.
    () => {
      for (let i = 0; i < 190; i++) {
        const low = i < 120
        const x = -17 + (low ? i * 0.61 : (i - 120) * 1.04) + rand() * 0.2
        rock(
          x,
          low ? 0.24 : 0.62,
          -6.1 + (rand() - 0.5) * 0.16,
          0.36 + rand() * 0.13,
          [0xc9b18d, 0xb59a76, 0xd8c4a0][i % 3],
          0.8,
        )
      }
      for (let i = 0; i < 15; i++) {
        const h = 5 + rand() * 2.6,
          x = -14 + i * 5 + rand(),
          z = -9.6 - rand() * 2.6
        block(x, 0.4, z, 0.26, 0.9, 0.26, 0x6b4a30)
        for (let k = 0; k < 3; k++)
          parts.push(
            paint(
              new T.ConeGeometry(0.86 - k * 0.16, h * 0.62, 9)
                .toNonIndexed()
                .translate(x, 0.5 + h * (0.28 + k * 0.2), z),
              [0x3f5a2c, 0x4b6833, 0x587739][k],
            ),
          )
      }
      for (const [x, z] of [
        [-9, -4.9],
        [31, -5],
        [33.2, -4.8],
        [48, -4.8],
      ])
        parts.push(
          paint(
            new T.CylinderGeometry(0.72, 0.72, 1.3, 18)
              .toNonIndexed()
              .rotateZ(Math.PI / 2)
              .translate(x, 0.7, z),
            0xd9ab4c,
          ),
        )
      verge([0xb98f4a, 0x8f8a3c, 0xc9a878, 0xa2803e])
    },
  ]

  // Drive-through workshop. Leave the near roof slope open like a cutaway,
  // so the hitch and folded implements stay visible under the follow camera.
  function createGarage() {
    const steel = 0x33404a,
      trim = 0xfff0cc,
      safety = 0xf6b534
    block(0, -0.12, 0, 15, 0.25, 12, 0xada99d)
    block(0, 2.45, -5.7, 14, 4.9, 0.2, 0x9e3022)
    for (let i = -22; i <= 22; i++) block(i * 0.31, 2.45, -5.56, 0.07, 4.9, 0.1, 0xc04931)
    block(0, 0.4, -5.44, 14, 0.8, 0.26, 0x726f68)
    block(0, 4.82, -5.4, 14.6, 0.26, 0.36, trim)
    block(0, 6.32, 0, 14.8, 0.18, 0.28, steel)
    // Corrugated metal roof and two clear doorways.
    for (let i = -18; i <= 18; i++) {
      const sheet = new T.BoxGeometry(0.405, 0.14, 6.34).toNonIndexed()
      parts.push(
        paint(sheet.rotateX(-0.25).translate(i * 0.4, 5.57, -3), i % 2 ? 0x586776 : 0x617482),
      )
    }
    for (const side of [-1, 1]) {
      const x = side * 6.8
      block(0, 0.018, side * 4.3, 14.8, 0.01, 0.13, safety)
      for (const end of [-1, 1]) {
        const z = end * 5.35
        block(x, 2.4, z, 0.24, 4.8, 0.24, steel)
        block(x, 0.7, z, 0.48, 1.4, 0.48, steel)
        for (let i = 0; i < 3; i++) block(x, 0.3 + i * 0.43, z, 0.5, 0.22, 0.5, safety)
        const beam = new T.BoxGeometry(0.26, 0.26, 6.27).toNonIndexed()
        parts.push(paint(beam.rotateX(end * 0.25).translate(x, 5.52, end * 3), trim))
      }
      block(x, 4.8, 0, 0.24, 0.2, 10.9, steel)
      block(x, 5.52, 0, 0.2, 1.5, 0.2, trim)
      block(side * 3.5, 3.26, -5.42, 4, 1.5, 0.16, steel)
      for (let i = -1; i <= 1; i++)
        block(side * 3.5 + i * 1.3, 3.26, -5.32, 1.18, 1.25, 0.07, 0x9dbdc3)
      for (let i = 0; i < 4; i++) block(side * 6.8, 0.022, i * 2 - 3, 0.2, 0.01, 1.15, trim)
    }
    // Workbench and drawer cabinets along the back wall.
    block(0, 1.1, -4.95, 8, 0.13, 1, 0xba8856)
    for (const x of [-3, 0, 3]) {
      block(x, 0.52, -4.95, 1.7, 1.04, 0.92, steel)
      for (let i = 0; i < 4; i++) {
        block(x, 0.22 + 0.22 * i, -4.47, 1.56, 0.18, 0.07, 0xc03827)
        block(x, 0.26 + 0.22 * i, -4.42, 0.74, 0.045, 0.06, trim)
      }
    }
    return scenery()
  }
  function createBackdrop(index: number) {
    backdrops[index % backdrops.length]()
    return scenery()
  }

  // The shop camera can circle the plot, so continue the pasture on all sides.
  function createPasture() {
    block(0, -0.1, 0, 120, 0.2, 120, 0x94ae48)
    for (let i = 0; i < 36; i++) {
      const angle = (i * Math.PI) / 18
      const x = Math.sin(angle),
        z = Math.cos(angle)
      rock(x * 41, -2, z * 41, 10 + rand() * 7, [0x628968, 0x689455, 0x769f50][i % 3], 0.52)
      if (i % 5 < 3) {
        const distance = 15 + rand() * 10
        tree(x * distance, z * distance, 1.6, [0x46682d, 0x98b337, 0x69902e, 0x7fa036], 0x654328)
      }
    }
    // A farm lane between the paddock and the neighbouring grain fields.
    const grain = cropKit(true).sample('wheat').center().scale(0.7, 0.62, 0.8)
    for (const side of [-1, 1]) {
      block(side * 5, 0, 0, 1.45, 0.012, 36, 0xcda569)
      block(0, 0, side * 10, 26, 0.48, 6, 0xc98e2e)
      for (let row = 0; row < 6; row++) {
        for (let x = -12; x < 13; x += 1.6) {
          parts.push(grain.clone().translate(x + rand() * 0.4, 0.33, side * (7.65 + row)))
        }
      }
      for (let i = -10; i <= 10; i++) {
        const z = side * 5.7
        block(i * 1.5, 0.36, z, 0.1, 0.74, 0.1, 0x825632)
        if (i < 10)
          for (const y of [0.26, 0.56]) block(i * 1.5 + 0.75, y, z, 1.5, 0.085, 0.06, 0xb8844a)
        rock(
          i * 1.5 + rand(),
          0.12,
          z - side * 0.3,
          0.2 + rand() * 0.48,
          i % 2 ? 0x648931 : 0x87a238,
        )
      }
    }
    grain.dispose()
    for (let i = 0; i < 420; i++) {
      const x = rand() * 8 - 4,
        z = rand() * 11 - 5.5
      if (Math.hypot(x, z) < 2.85) continue
      rock(x, 0, z, 0.05 + rand() * 0.15, i % 2 ? 0x85a13e : 0xa6b94a, 0.22)
      if (i % 4 === 0) {
        block(x, 0.055, z, 0.018, 0.11, 0.018, 0x608530)
        rock(x, 0.12, z, 0.047, i % 8 ? 0xffc124 : 0xfff6cf)
      }
    }
    return scenery()
  }

  function createYard() {
    const house = new T.Group(),
      silo = new T.Group(),
      station = new T.Group(),
      pump = new T.Group()
    function drum(top: number, bottom: number, height: number, y: number, color: number) {
      parts.push(
        paint(
          new T.CylinderGeometry(top, bottom, height, 28).toNonIndexed().translate(0, y, 0),
          color,
        ),
      )
    }
    drum(2.5, 2.5, 0.36, 0.18, 0xaaa79b)
    drum(2.22, 2.22, 5.2, 2.95, 0xb9c8ce)
    for (let i = 0; i < 13; i++) drum(2.24, 2.25, 0.08, 0.55 + i * 0.4, 0x81949d)
    drum(0.35, 2.43, 1.26, 6.16, 0xb93121)
    drum(0.42, 0.42, 0.22, 6.87, 0xe9e3cc)
    for (const x of [-0.28, 0.28]) block(x, 2.96, 2.31, 0.07, 5.4, 0.1, 0x4d5657)
    for (let i = 0; i < 14; i++) block(0, 0.48 + i * 0.39, 2.32, 0.59, 0.06, 0.07, 0x657376)
    silo.add(scenery())
    block(0, 0.12, 0, 13.2, 0.26, 4.9, 0xb9b3a5)
    for (const z of [-1.25, 1.25]) block(0, 0.42, z, 12.2, 0.42, 1.5, 0x5b3c22)
    for (let i = 0; i <= 6; i++) {
      const x = -6.3 + i * 2.1
      for (const s of [-1, 1]) {
        block(x, 1.2, s * 2.2, 0.1, 2, 0.1, 0xf4f3ec)
        const rafter = new T.BoxGeometry(0.1, 0.1, 2.5).toNonIndexed()
        parts.push(paint(rafter.rotateX(s * 0.5).translate(x, 2.74, s * 1.1), 0xf4f3ec))
      }
    }
    for (const s of [-1, 1])
      for (const y of [0.3, 1.2, 2.2]) block(0, y, s * 2.2, 12.7, 0.09, 0.09, 0xf4f3ec)
    block(0, 3.33, 0, 12.8, 0.13, 0.15, 0xf4f3ec)
    for (const x of [-6.3, 6.3]) block(x, 2.2, 0, 0.09, 0.09, 4.4, 0xf4f3ec)
    for (let i = 0; i < 44; i++) {
      const x = -5.7 + (i % 22) * 0.54,
        z = i < 22 ? -1.25 : 1.25
      rock(
        x,
        0.88,
        z + (rand() - 0.5) * 0.5,
        0.34 + rand() * 0.16,
        [0x5da238, 0x86bd45, 0x438431][i % 3],
        1,
      )
      if (i % 2) rock(x, 1.2, z + 0.16, 0.12, i % 4 === 1 ? 0xf0512d : 0xffb52e, 1)
    }
    house.add(scenery())
    const glass = new T.MeshStandardMaterial({
      color: 0xc9edf2,
      transparent: true,
      opacity: 0.3,
      roughness: 0.12,
      side: T.DoubleSide,
      depthWrite: false,
    })
    const pane = (w: number, h: number) => {
      const m = new T.Mesh(new T.PlaneGeometry(w, h), glass)
      house.add(m)
      return m
    }
    for (const s of [-1, 1]) {
      pane(12.6, 1.95).position.set(0, 1.22, s * 2.2)
      const roof = pane(12.6, 2.5)
      roof.position.set(0, 2.76, s * 1.1)
      roof.rotation.x = -Math.PI / 2 + s * 0.5
      const wall = pane(4.4, 1.95)
      wall.position.set(s * 6.3, 1.22, 0)
      wall.rotation.y = Math.PI / 2
    }
    // Drip irrigation: a tank and pump, one main and a line beside every row.
    const barrel = new T.Mesh(
      new T.CylinderGeometry(1.35, 1.35, 2.5, 28),
      new T.MeshStandardMaterial({ color: 0x3d93bd, roughness: 0.45 }),
    )
    barrel.position.y = 1.5
    const lid = new T.Mesh(
      new T.ConeGeometry(1.42, 0.42, 28),
      new T.MeshStandardMaterial({ color: 0xe9eef0, roughness: 0.5 }),
    )
    lid.position.y = 2.95
    pump.add(barrel, lid)
    box(pump, 0xb9b3a5, 0.5, 0.13, 0, 4.2, 0.26, 3.1)
    box(pump, 0xe9eef0, 0, 1.5, 0, 2.74, 0.12, 0.7)
    box(pump, 0xd9481c, 2, 0.6, 0, 0.8, 0.7, 0.8)
    // Moisture sensor: a solar mast plus one probe per row, amber when dry and
    // blue when wet.
    box(station, 0xe9eef0, 0, 1.7, 0, 0.13, 3.4, 0.13)
    const solar = box(station, 0x1f3e63, 0, 2.55, 0.42, 1.3, 0.07, 0.9)
    solar.rotation.x = 0.62
    box(station, 0xf4f3ec, 0, 1.55, 0.2, 0.6, 0.75, 0.34)
    box(station, 0x44bd7a, 0, 1.68, 0.39, 0.3, 0.2, 0.03)
    box(station, 0x2b3134, 0, 3.4, 0, 1.1, 0.06, 0.06)
    for (const x of [-0.55, 0.55]) box(station, 0xf4f3ec, x, 3.52, 0, 0.2, 0.2, 0.2)
    return { house, silo, station, pump, glass }
  }

  return {
    box,
    boxGeo,
    tank,
    boom,
    createOpeners,
    createYard,
    createBackdrop,
    createPasture,
    createGarage,
    createHeader,
  }
}
