import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

import { cropInfo, crops } from '../../game/market.ts'
import { createHarvester } from '../../game/harvesterModels.ts'
import { harvesterIds } from '../../game/harvesters.ts'
import { tractorRig } from '../../game/tractorRig.ts'
import { fieldNames, tractorModels, tractors } from '../../game/farm.ts'
import { farmModels } from '../../game/farmModels.ts'
import { industryModels, plantIds, plantNames } from '../../game/industryModels.ts'
import { headerNames } from '../../game/growing.ts'
import { cropKit } from '../../game/cropVisuals.ts'
import { random } from '../../game/fieldWorld.ts'

export interface FarmModel {
  name: string
  category: string
  object: T.Object3D
  angle: number
  elevation: number
}

async function loadScene(url: string) {
  return (await new GLTFLoader().loadAsync(url)).scene
}

export async function loadModels(files: string[], load = loadScene) {
  const models: FarmModel[] = []
  const failed: string[] = []
  function add(name: string, category: string, object: T.Object3D, angle = 0.6, elevation = 0.38) {
    models.push({ name, category, object, angle, elevation })
  }

  const scenes = await Promise.all(files.map((url) => load(url).catch(() => null)))
  const bodiesUrl = '/models/tractors.glb'
  const bodies = scenes[files.indexOf(bodiesUrl)]
  if (files.includes(bodiesUrl) && (!bodies || !scenes[files.indexOf('/models/a84.glb')])) {
    failed.push(bodiesUrl)
  }

  files.forEach((url, i) => {
    if (url === bodiesUrl) return
    const scene = scenes[i]
    if (!scene || new T.Box3().setFromObject(scene).isEmpty()) {
      failed.push(url)
      return
    }
    if (url === '/models/a84.glb') {
      function addTractor(code: string, body: T.Object3D) {
        body.traverse((part) => {
          if (part instanceof T.Mesh && part.material.name === 'Cab glass') {
            part.material.transmission = 0
            part.material.color.setHex(0x244759)
          }
        })
        add(code + ' tractor', 'Machinery', body, 0.81, 0.29)
      }

      // The C65 and H180 share the A84's wheels. Assemble the same mounts
      // as the game, keeping the original A84 intact if a bundle is broken.
      if (bodies) {
        try {
          const { fleet } = tractorRig(scene.clone(), bodies, new T.Group())
          for (const model of tractorModels) {
            const { body, engine } = fleet[model]
            body.visible = true
            engine.removeFromParent()
            addTractor(tractors[model].code, body)
          }
        } catch {
          failed.push(bodiesUrl)
        }
      }
      if (!bodies || failed.includes(bodiesUrl)) {
        addTractor(tractors.a84.code, scene.getObjectByName('Tractor') ?? scene)
      }
      const cultivator = scene.getObjectByName('Cultivator')
      if (cultivator) add('Cultivator', 'Machinery', cultivator, -1.05, 0.48)
    } else if (url === '/models/implements.glb') {
      const header = scene.getObjectByName('Harvester')
      const seeder = scene.getObjectByName('Seeder')
      if (!header || !seeder) {
        add('Implements', 'Machinery', scene)
        return
      }
      const reel = scene.getObjectByName('Reel')
      if (reel) header.add(reel)
      add('Seeder', 'Machinery', seeder, -1.05)
      add('Harvester', 'Machinery', header, 1.1, 0.46)
    } else if (url === '/models/farmyard.glb') {
      add('Farmyard', 'Scenery', scene, 0.6, 0.72)
    } else {
      const name = url
        .slice('/models/'.length)
        .replace(/\.gl(?:b|tf)$/i, '')
        .replace(/[-_]/g, ' ')
      add(name, 'Other', scene)
    }
  })

  const { tank, boom, createOpeners, createYard, createBackdrop, createHeader } = farmModels(
    random(501),
  )
  const seeder = models.find((model) => model.name === 'Seeder')
  if (seeder) {
    add(
      'Direct drill',
      'Machinery',
      new T.Group().add(seeder.object.clone(), createOpeners()),
      -0.5,
    )
  }
  add('Sprayer', 'Machinery', new T.Group().add(tank, boom), -1.05)
  for (const id of ['lifter', 'picker', 'cutter'] as const) {
    add(headerNames[id], 'Machinery', createHeader(id), 1.1, 0.46)
  }
  for (const kind of harvesterIds) {
    const { body } = createHarvester(kind)
    add(body.name, 'Harvesters', body, 0.76, kind === 'strawberry' ? 0.21 : 0.39)
  }
  const { createPlant, createTruck } = industryModels(random(77))
  add('Delivery truck', 'Machinery', createTruck(), 0.81, 0.29)
  const { house, silo, station, pump } = createYard()
  add('Greenhouse', 'Structures', house)
  add('Grain silo', 'Structures', silo)
  add('Irrigation pump', 'Structures', pump)
  add('Sensor station', 'Structures', station)
  for (const id of plantIds) add(plantNames[id], 'Structures', createPlant(id))

  const kit = cropKit()
  const leaves = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  for (const crop of crops) {
    add(cropInfo[crop].name, 'Crops', new T.Mesh(kit.sample(crop), leaves), 0.44, 0.24)
  }
  fieldNames.forEach((name, i) => add(name, 'Scenery', createBackdrop(i), 0.78, 0.52))

  const order = ['Machinery', 'Harvesters', 'Structures', 'Crops', 'Scenery', 'Other']
  models.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category))
  return { models, failed }
}
