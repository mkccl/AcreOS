import * as T from 'three'
import { modelParts } from './modelParts.ts'
import { aisleX, bayPitch, firstBayZ, parkingSlot, parkingRows } from './parking.ts'

const steel = 0x45535b,
  silver = 0xacbdbe,
  cream = 0xfff1cc,
  safety = 0xffb52b

// The apron grows by two bays at a time. Batch the fixed geometry for each
// pair so an extra rank of equipment only adds one draw call.
export function createParking(rand: () => number) {
  const { box, place, tube, finish } = modelParts(rand)
  const yard = new T.Group()
  yard.name = 'Harvester yard'

  // Paint two-digit stall numbers on the apron, readable from the aisle.
  function digit(x: number, z: number, value: number) {
    const segments = [
      'abcdef',
      'bc',
      'abdeg',
      'abcdg',
      'bcfg',
      'acdfg',
      'acdefg',
      'abc',
      'abcdefg',
      'abcdfg',
    ]
    for (const segment of segments[value]) {
      const i = 'agd'.indexOf(segment)
      if (i >= 0) box(x + (i - 1) * 0.62, 0.016, z, 0.15, 0.008, 0.79, cream)
      else {
        const top = segment === 'f' || segment === 'b'
        const right = segment === 'b' || segment === 'c'
        box(x + (top ? -0.31 : 0.31), 0.016, z + (right ? -0.32 : 0.32), 0.45, 0.008, 0.15, cream)
      }
    }
  }

  function stall(number: number) {
    const half = bayPitch / 2
    box(0, -0.16, 0, 13.8, 0.16, bayPitch - 0.04, number % 3 ? 0xb8b3a5 : 0xb0ac9f)
    // Slab joints, inset channel drain and painted threshold.
    box(0, 0, 0, 0.035, 0.004, bayPitch - 0.05, 0x88867b)
    box(6.6, 0, 0, 0.37, 0.006, bayPitch - 0.12, steel)
    for (let i = -18; i <= 18; i++) box(6.6, 0.006, i * 0.25, 0.35, 0.008, 0.08, silver)
    for (const side of [-1, 1]) {
      const z = side * (half - 0.32)
      box(0, 0, z, 12.35, 0.012, 0.13, cream)
      box(6.1, 0, side * (half - 1.05), 0.15, 0.012, 1.55, safety)
      // Rubber buffers with yellow reflectors sit behind the longest rear overhang.
      box(-5.45, 0, side * 1.65, 0.42, 0.25, 2.45, steel)
      for (const dz of [-0.74, 0.74]) box(-5.45, 0, side * 1.65 + dz, 0.44, 0.26, 0.45, safety)
      box(-6.48, 0, side * 3.65, 0.26, 1.19, 0.26, steel)
      box(-6.48, 0.92, side * 3.65, 0.28, 0.2, 0.28, safety)
    }
    for (const y of [0.42, 0.76]) box(-6.36, y, 0, 0.15, 0.16, bayPitch - 0.04, silver)
    box(5.34, 0, 0, 1.95, 0.016, 2.65, steel)
    digit(5.34, 0.51, Math.floor(number / 10))
    digit(5.34, -0.51, number % 10)
    if (number % 4 < 2) {
      // Shielded twin work lights on the outer edge leave the full aisle open.
      box(-6.36, 0, -4.25, 0.82, 0.58, 0.82, 0x88867b)
      tube(-6.36, 0.58, -4.25, 0.15, 5.2, steel, 0.09, 8)
      box(-5.97, 5.64, -4.25, 0.88, 0.14, 0.16, steel)
      box(-5.38, 5.59, -4.25, 0.72, 0.23, 1.56, steel)
      for (const z of [-4.62, -3.88]) box(-5.38, 5.55, z, 0.59, 0.075, 0.63, cream)
    }
  }

  function createRow(row: number) {
    for (let i = row * 2; i < row * 2 + 2; i++) {
      const bay = parkingSlot(i)
      place([bay.x, 0, bay.z], [0, -bay.angle, 0], () => stall(i + 1))
    }
    const z = firstBayZ + row * bayPitch
    for (const side of [-1, 1]) {
      box(aisleX, -0.013, z + (side * bayPitch) / 4, 0.13, 0.01, 2.15, cream)
      if (row % 2 === 0)
        place([aisleX + side * 3.35, -0.013, z], [0, side > 0 ? 0 : Math.PI, 0], () => {
          box(0, 0, 0, 0.3, 0.01, 2.6, cream)
          for (const dir of [-1, 1])
            place([dir * 0.4, 0, -0.91], [0, dir * 0.68, 0], () =>
              box(0, 0, 0, 0.29, 0.01, 1.36, cream),
            )
        })
    }
    const pair = finish('Harvester bays ' + (row * 2 + 1) + '–' + (row * 2 + 2))
    yard.add(pair)
    return pair
  }
  const rows = Array.from({ length: parkingRows }, (_, i) => createRow(i))
  function show(count: number) {
    while (rows.length < count) rows.push(createRow(rows.length))
    rows.forEach((row, i) => (row.visible = i < count))
  }
  return { yard, rows, show }
}
