import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { gear, tractorModels, type Purchase } from '../src/game/farm.ts'
import { farmModels } from '../src/game/farmModels.ts'
import { random } from '../src/game/fieldWorld.ts'
import { outdoors } from '../src/game/shopScenes.ts'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
async function bounds(name: string) {
  const data = await readFile(new URL('../public/shop/' + name + '.glb', import.meta.url))
  const { scene } = await loader.parseAsync(Uint8Array.from(data).buffer, '')
  return new Box3().setFromObject(scene, true)
}

test('every physical shop listing has a standalone 3D model grounded in the inspection area', async () => {
  for (const item of [...tractorModels, ...(Object.keys(gear) as Purchase[])]) {
    if (item === 'workspace') continue
    const box = await bounds(item)
    const size = box.getSize(new Vector3())
    assert.ok(size.x > 0 && size.y > 0 && size.z > 0, item)
    assert.ok(Math.abs(box.min.y) < 0.1, item)
    // An accidentally included room would dwarf the item and break framing.
    assert.ok(size.length() < 9, item)
  }
})

test('farm plots and permanent buildings use open land, machinery uses the service bay', async () => {
  for (const item of ['field', 'farm', 'silo', 'warehouse', 'expand', 'greenhouse'] as const) {
    assert.equal(outdoors(item), true, item)
  }
  for (const item of [
    ...tractorModels,
    'turbo',
    'sensor',
    'irrigation',
    'wide',
    'drill',
    'lifter',
    'picker',
    'cutter',
  ] as const) {
    assert.equal(outdoors(item), false, item)
  }
  const pasture = farmModels(random(57)).createPasture()
  assert.ok(pasture.geometry.attributes.position.array.every(Number.isFinite))
  for (const box of [new Box3().setFromObject(pasture), await bounds('garage')]) {
    assert.ok(box.containsPoint(new Vector3(0, 0, 0)))
    assert.ok(box.max.x > 8 && box.min.x < -8)
  }
})
