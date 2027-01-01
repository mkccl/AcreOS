import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Box3, BoxGeometry, Group, Mesh } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

import { loadModels } from '../src/components/models/catalog.ts'
import { fieldNames, names, tools } from '../src/game/farm.ts'
import { harvesterNames } from '../src/game/harvesters.ts'
import { industryModels, plantIds, plantNames } from '../src/game/industryModels.ts'
import { cropInfo, crops } from '../src/game/market.ts'

test('the gallery separates bundled machines and keeps their moving parts attached', async () => {
  const files = [
    '/models/tractors.glb',
    '/models/a84.glb',
    '/models/implements.glb',
    '/models/farmyard.glb',
  ]
  const { models, failed } = await loadModels(files, async (url) => {
    const data = await readFile(new URL('../public' + url, import.meta.url))
    return (await new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, '')).scene
  })
  assert.deepEqual(failed, [])
  assert.deepEqual(
    models.filter((m) => m.category === 'Harvesters').map((m) => m.name),
    Object.values(harvesterNames),
  )
  const byName = new Map(models.map((model) => [model.name, model.object]))
  for (const code of ['A84', 'C65', 'H180']) {
    const body = byName.get(code + ' tractor')
    assert.ok(body?.visible, code)
    for (const wheel of ['WheelFrontR', 'WheelFrontL', 'WheelRearR', 'WheelRearL']) {
      assert.ok(body.getObjectByName(wheel), code + ' ' + wheel)
    }
  }
  assert.ok(byName.get('Cultivator')?.getObjectByName('Cage_roller'))
  assert.ok(byName.get('Harvester')?.getObjectByName('Reel'))
  assert.ok(byName.get('Direct drill')?.getObjectByName('Openers_front'))
  assert.equal(byName.get('Seeder')?.getObjectByName('openers'), undefined)
  for (const name of [
    ...tools.map((tool) => names[tool]),
    ...crops.map((crop) => cropInfo[crop].name),
    ...fieldNames,
    'Direct drill',
    'Farmyard',
    'Greenhouse',
    'Root lifter',
    'Cotton picker',
    'Cane cutter',
    'Grain silo',
    'Irrigation pump',
    'Sensor station',
    'Flour mill',
    'Oil press',
    'Sugar factory',
    'Winery',
    'Textile mill',
    'Delivery truck',
  ]) {
    const object = byName.get(name)
    assert.ok(object, name)
    const bounds = new Box3().setFromObject(object, true)
    assert.ok(!bounds.isEmpty() && Number.isFinite(bounds.max.y), name)
  }
})

test('new files get previews even when another model cannot load', async () => {
  const files = ['/models/new-tractor.glb', '/models/broken.gltf']
  const scene = new Group().add(new Mesh(new BoxGeometry()))
  const { models, failed } = await loadModels(files, async (url) => {
    if (url === files[1]) throw new Error('Bad asset')
    return scene
  })
  assert.deepEqual(failed, [files[1]])
  assert.equal(models.find((m) => m.name === 'new tractor')?.object, scene)
  assert.ok(models.some((m) => m.name === 'Sprayer'))
})

test('each plant is one light mesh that fits its site', () => {
  const { createPlant, createTruck } = industryModels(() => 0.5)
  const models = [...plantIds.map((id) => createPlant(id)), createTruck()]
  assert.deepEqual(
    models.map((model) => model.name),
    [...Object.values(plantNames), 'Delivery truck'],
  )
  assert.equal(new Set(models.map((model) => model.material)).size, 1)
  for (const model of models) {
    const { position, normal, color } = model.geometry.attributes
    for (const { array } of [position, normal, color]) {
      assert.ok(array.every(Number.isFinite), model.name)
    }
    assert.ok(position.count / 3 < 5000, model.name)
    const { min, max } = new Box3().setFromObject(model)
    assert.ok(min.y > -0.2 && min.y < 0.05 && max.y < 12, model.name)
    assert.ok(Math.max(max.x, -min.x) <= 6.01 && Math.max(max.z, -min.z) <= 4.51, model.name)
  }
})
