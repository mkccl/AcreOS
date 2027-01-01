import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { cropKit, headroom, produceColor, type Planting } from '../src/game/cropVisuals.ts'
import { gap, length } from '../src/game/fieldWorld.ts'
import { crops, type Crop } from '../src/game/market.ts'

// Canopies are painted on a 2D canvas, which Node lacks. Record the painting.
let painted: unknown[] = []
const context = new Proxy({} as Record<string | symbol, unknown>, {
  get:
    (_, name) =>
    (...args: unknown[]) => {
      painted.push(name, ...args)
    },
  set: (_, name, value) => {
    painted.push(name, value)
    return true
  },
})
Object.assign(globalThis, {
  document: { createElement: () => ({ getContext: () => context }) },
})

const stages = [false, true]
const perennials: Crop[] = ['strawberry', 'grape', 'apple']
const all = crops.flatMap((crop) => stages.map((ripe) => ({ crop, ripe })))
const positions = (p: Planting) => p.geometry.attributes.position.array as Float32Array
const total = (p: Planting) => p.geometry.attributes.position.count
function range(p: Planting, from: number, to: number) {
  p.clip(from, to)
  return { ...p.geometry.drawRange }
}
// Vertices per plant, found by revealing the row in small steps.
function stride(p: Planting) {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
  let each = total(p)
  for (let x = 0; x < length; x += 0.02) each = gcd(each, range(p, 0, x).count)
  return each
}

test('every crop grows in both stages without exceeding the cost of ripe corn', () => {
  const full = cropKit(),
    light = cropKit(true)
  const looks = new Set<string>()
  for (const { crop, ripe } of all) {
    const name = crop + (ripe ? ' ripe' : ' growing')
    const plants = { full: full.get(crop, ripe), light: light.get(crop, ripe) }
    for (const [quality, p] of Object.entries(plants)) {
      const triangles = total(p) / 3
      assert.ok(Number.isInteger(triangles) && triangles > 0, name)
      assert.ok(
        triangles <= (quality === 'full' ? 17808 : 8904),
        `${name} ${quality}: ${triangles}`,
      )
      for (const key of ['position', 'color', 'normal']) {
        const { array } = p.geometry.attributes[key]
        assert.equal(array.length, total(p) * 3)
        assert.ok(array.every(Number.isFinite), name + ' ' + key)
      }
      // Rows are culled by a fixed box, so no leaf may leave it.
      p.geometry.computeBoundingBox()
      const { min, max } = p.geometry.boundingBox!
      assert.ok(min.x > -1 && max.x < length + 1, name)
      assert.ok(min.y > -0.25 && max.y < headroom, name)
      assert.ok(min.z > -gap / 2 - 1 && max.z < gap / 2 + 1, name)
      assert.ok(p.height > 0 && p.height < max.y, name)
    }
    assert.ok(total(plants.light) < total(plants.full), name + ' must be cheaper in software')
    looks.add(positions(plants.full).slice(-90).join())
  }
  assert.equal(looks.size, crops.length * 2)
  assert.equal(new Set(crops.map(produceColor)).size, crops.length)
  full.dispose()
  light.dispose()
})

test('a pass reveals whole plants exactly once, wherever the tractor is', () => {
  for (const light of [false, true]) {
    const kit = cropKit(light)
    for (const { crop, ripe } of all) {
      const p = kit.get(crop, ripe),
        each = stride(p),
        xyz = positions(p)
      assert.ok(each >= 6 && each < total(p) / 20, crop)
      assert.deepEqual(range(p, 0, length), { start: 0, count: total(p) })
      assert.equal(range(p, 0, 0).count, 0)
      assert.equal(range(p, length, length).count, 0)
      for (let x = 0; x <= length; x += 1.7) {
        const before = range(p, 0, x),
          after = range(p, x, length)
        assert.equal(before.count, after.start, crop)
        assert.equal(before.count + after.count, total(p), crop)
        assert.equal(before.count % each, 0, crop)
      }
      // A slice of the row holds only plants rooted there.
      const { start, count } = range(p, 12, 20)
      assert.ok(count > 0, crop)
      for (let v = start; v < start + count; v += each) {
        let sum = 0
        for (let i = v; i < v + each; i++) sum += xyz[i * 3]
        assert.ok(sum / each > 11.5 && sum / each < 20.5, crop)
      }
    }
    kit.dispose()
  }
})

test('picking a perennial removes its fruit and leaves the plant in place', () => {
  for (const light of [false, true]) {
    const kit = cropKit(light)
    for (const crop of perennials) {
      const laden = kit.get(crop, true),
        picked = kit.get(crop, false)
      // Vines on the two trellises stand side by side and appear as a pair.
      const beside = crop === 'grape' ? 2 : 1
      const a = stride(laden) / beside,
        b = stride(picked) / beside
      assert.equal(total(laden) / a, total(picked) / b, crop + ' keeps every plant')
      const shared = Math.min(a, b) / 2
      for (let i = 0; i < total(laden) / a; i++)
        assert.deepEqual(
          positions(laden).slice(i * a * 3, (i * a + shared) * 3),
          positions(picked).slice(i * b * 3, (i * b + shared) * 3),
          crop,
        )
      // Picked plants behind the header meet laden ones ahead without a gap.
      for (const x of [0, 9.3, 25, length])
        assert.equal(
          range(picked, 0, x).count / b + range(laden, x, length).count / a,
          total(laden) / a,
          crop,
        )
    }
    kit.dispose()
  }
})

test('plantings are deterministic, built once and released with the kit', () => {
  for (const light of [false, true]) {
    const first = cropKit(light),
      second = cropKit(light)
    let released = 0
    for (const { crop, ripe } of all) {
      painted = []
      const a = first.get(crop, ripe),
        art = painted
      painted = []
      assert.equal(first.get(crop, ripe), a)
      assert.equal(painted.length, 0, 'A cached planting must not repaint its canopy')
      const b = second.get(crop, ripe)
      assert.notEqual(a.geometry, b.geometry)
      assert.deepEqual(positions(a), positions(b), crop)
      assert.deepEqual(a.geometry.attributes.color.array, b.geometry.attributes.color.array, crop)
      assert.deepEqual(art, painted, crop)
      a.geometry.addEventListener('dispose', () => released++)
      a.canopy.addEventListener('dispose', () => released++)
    }
    const before = first.get('apple', true)
    first.dispose()
    assert.equal(released, all.length * 2)
    first.dispose()
    assert.equal(released, all.length * 2)
    assert.notEqual(first.get('apple', true), before)
    first.dispose()
    second.dispose()
  }
})

test('gallery samples are small ripe patches that need no canvas', () => {
  const { document } = globalThis
  Reflect.deleteProperty(globalThis, 'document')
  try {
    for (const light of [false, true]) {
      const kit = cropKit(light)
      for (const crop of crops) {
        const patch = kit.sample(crop)
        const { position, color, normal } = patch.attributes
        for (const { array, count } of [position, color, normal]) {
          assert.equal(count, position.count)
          assert.ok(count > 0 && array.every(Number.isFinite), crop)
        }
        assert.ok(position.count / 3 <= 500, crop + ': ' + position.count / 3)
        patch.computeBoundingBox()
        const { min, max } = patch.boundingBox!
        assert.ok(max.x - min.x < 4 && max.z - min.z < 4 && max.y < headroom, crop)
        // The caller owns it, so the kit must not hand it out twice or keep it.
        const again = kit.sample(crop)
        assert.notEqual(again, patch)
        assert.deepEqual(again.attributes.position.array, position.array, crop)
        let released = 0
        patch.addEventListener('dispose', () => released++)
        kit.dispose()
        assert.equal(released, 0)
        patch.dispose()
        again.dispose()
      }
    }
  } finally {
    Object.assign(globalThis, { document })
  }
})

test('every crop has a pixel icon on the shared 24 px grid', async () => {
  const seen = new Set<string>()
  for (const crop of crops) {
    const svg = await readFile(new URL(`../public/menu/${crop}.svg`, import.meta.url), 'utf8')
    assert.match(svg, /^<svg [^>]*viewBox="0 0 24 24" shape-rendering="crispEdges">/, crop)
    assert.match(svg, /<path fill="#100f25"/, crop + ' needs the shared dark outline')
    assert.ok(svg.trimEnd().endsWith('</svg>') && !/<(script|image|use)|href/.test(svg), crop)
    seen.add(svg)
  }
  assert.equal(seen.size, crops.length)
})
