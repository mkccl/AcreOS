import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export type Point = [x: number, y: number, z: number]

// Batch all rigid parts that move together into one vertex-coloured mesh.
export function modelParts(rand: () => number) {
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
  function finish(name: string) {
    const mesh = new T.Mesh(mergeGeometries(parts), material)
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = true
    parts.forEach((part) => part.dispose())
    parts = []
    return mesh
  }

  function assembly(name: string, draw: () => void) {
    const parent = parts
    parts = []
    draw()
    const mesh = finish(name)
    parts = parent
    return mesh
  }
  return { add, place, box, tube, ball, dome, beam, prism, finish, assembly }
}
