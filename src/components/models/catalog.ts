import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

import { cropInfo, crops } from '../../game/market.ts'
import { fieldNames } from '../../game/farm.ts'
import { farmModels } from '../../game/farmModels.ts'
import { cropKit, random } from '../../game/fieldWorld.ts'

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
  files.forEach((url, i) => {
    const scene = scenes[i]
    if (!scene || new T.Box3().setFromObject(scene).isEmpty()) {
      failed.push(url)
      return
    }
    // The tractor and implements ship in two bundles. Keep moving parts
    // (wheels, roller and reel) with the machine they belong to.
    if (url === '/models/a84.glb') {
      const tractor = scene.getObjectByName('Tractor')
      const cultivator = scene.getObjectByName('Cultivator')
      if (!tractor || !cultivator) {
        add('A84 tractor', 'Machinery', scene)
        return
      }
      tractor.traverse((part) => {
        if (part instanceof T.Mesh && part.material.name === 'Cab glass') {
          part.material.transmission = 0
          part.material.color.setHex(0x244759)
        }
      })
      add('A84 tractor', 'Machinery', tractor, 0.81, 0.29)
      add('Cultivator', 'Machinery', cultivator, -1.05, 0.48)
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

  const { tank, boom, createYard, createBackdrop } = farmModels(random(501))
  add('Sprayer', 'Machinery', new T.Group().add(tank, boom), -1.05)
  const { house, silo, station, pump } = createYard()
  add('Greenhouse', 'Structures', house)
  add('Grain silo', 'Structures', silo)
  add('Irrigation pump', 'Structures', pump)
  add('Sensor station', 'Structures', station)

  const kit = cropKit()
  const leaves = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  for (const crop of crops) {
    add(cropInfo[crop].name, 'Crops', new T.Mesh(kit.sample(crop), leaves), 0.44, 0.24)
  }
  fieldNames.forEach((name, i) => add(name, 'Scenery', createBackdrop(i), 0.78, 0.52))

  const order = ['Machinery', 'Structures', 'Crops', 'Scenery', 'Other']
  models.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category))
  return { models, failed }
}
