import * as T from 'three'
import { produceColor } from './cropVisuals.ts'
import type { Step } from './farm.ts'
import { harvesterFleet } from './harvesterModels.ts'
import { intake } from './harvesters.ts'
import { MAX_EXTRA_MACHINES, harvesterId } from './machines.ts'
import { machineMotion, sceneTraffic, type FleetField, type Motion } from './machineScene.ts'
import { selectionRing } from './machinePicking.ts'
import type { Contact, fieldTractors } from './fieldTractor.ts'
import type { Activity } from './playback.ts'

const particles = {
  cultivator: { color: 0xe9bc89, size: 3, opacity: 0.43 },
  seeder: { color: 0xffe2a0, size: 2.6, opacity: 0.8 },
  harvester: { color: 0xf3c75c, size: 3.4, opacity: 0.85 },
  sprayer: { color: 0xc5ebff, size: 2.8, opacity: 0.75 },
}

function createDust() {
  const dustGeo = new T.BufferGeometry()
  const dustPos = new T.BufferAttribute(new Float32Array(162 * 3), 3)
  dustGeo.setAttribute('position', dustPos)
  const dust = new T.Points(
    dustGeo,
    new T.PointsMaterial({
      color: 0xe9bc89,
      size: 3,
      sizeAttenuation: false,
      opacity: 0.43,
      transparent: true,
      depthWrite: false,
    }),
  )
  dust.frustumCulled = false
  const dustLook = dust.material

  function draw(motion: Motion, field: FleetField, zoom: number) {
    const { harvester: primary, pose, step, t, open, pass } = motion
    const harvesting = !!primary
    const runningTool = primary || motion.from.tool === 'none' ? 'harvester' : motion.from.tool
    const work = step?.worked
    const active = pass > 0
    const target = work && field.rows[work[0]]
    dust.position.set(pose.x, 0, pose.z)
    dust.rotation.y = -pose.angle
    dust.visible = active && (!primary || !!intake(primary))
    if (work && dust.visible) {
      // Discs throw up soil while the coulters behind them drop seed.
      const opening = runningTool === 'seeder' && target?.state === 'soil'
      const look = particles[opening ? 'cultivator' : runningTool]
      dustLook.color.setHex(
        runningTool === 'harvester' && target?.crop ? produceColor(target.crop) : look.color,
      )
      dustLook.size = look.size * Math.min(1, 0.45 + zoom * 0.55)
      dustLook.opacity = look.opacity
      const width = harvesting ? 5.2 : 7 * (1 + open)
      for (let i = 0; i < dustPos.count; i++) {
        const a = (i * 0.618 + t * 5) % 1,
          across = ((Math.abs(Math.sin(i * 12.9898) * 4375.85) % 1) - 0.5) * width
        if (runningTool === 'sprayer' || (runningTool === 'seeder' && !(opening && i % 2))) {
          // Drops and seed fall from the implement.
          const top = runningTool === 'sprayer' ? 0.85 : 0.75
          dustPos.setXYZ(i, -3.92 - a * (0.5 + Math.sin(i * 8) * 0.4), top * (1 - a * a), across)
        } else {
          const high = runningTool === 'harvester' ? 1.15 : 0.1
          dustPos.setXYZ(
            i,
            (harvesting ? 3.1 : -4.3) - a * 2.7,
            high * (1 - a) + 0.1 + Math.sin(i * 8) ** 2 * a,
            across,
          )
        }
      }
      dustPos.needsUpdate = true
    }
  }
  return { dust, draw }
}

// Shader uniforms are allocated once. Only tractors standing on the crop
// need a footprint, and all models use their measured width and nose length.
function plantPress(foliage: T.MeshLambertMaterial) {
  const count = { value: 0 }
  const capacity = MAX_EXTRA_MACHINES + 1
  const press = { value: Array.from({ length: capacity }, () => new T.Vector4()) }
  const footprint = { value: Array.from({ length: capacity }, () => new T.Vector2()) }
  const wind = { value: 0 }
  foliage.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { press, footprint, wind, pressCount: count })
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform int pressCount;
         uniform vec4 press[${capacity}];
         uniform vec2 footprint[${capacity}];
         uniform float wind;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec2 groundPosition = (modelMatrix * vec4(transformed, 1.0)).xz;
        for (int i = 0; i < pressCount; i++) {
          vec2 away = groundPosition - press[i].xy;
          vec2 local = vec2(dot(away, press[i].zw), dot(away, vec2(-press[i].w, press[i].z)));
          float under = (1.0 - smoothstep(0.0, 0.35, abs(local.y) - footprint[i].y))
            * (1.0 - smoothstep(0.0, 0.5, local.x - footprint[i].x)) * smoothstep(-3.6, -2.6, local.x);
          transformed.y *= 1.0 - 0.9 * under;
        }
        // A gale bends tall crops the most.
        float bend = wind * max(transformed.y, 0.0) * (0.55 + 0.15 * sin(transformed.x * 1.7));
        transformed.x += bend;
        transformed.y *= 1.0 - 0.25 * wind;`,
      )
  }
  return {
    reset(gale: boolean) {
      wind.value = gale ? 1 : 0
      count.value = 0
    },
    add({ pose }: Motion, size: T.Vector2) {
      if (pose.x < -5 || pose.x > 45) return
      const i = count.value++
      press.value[i].set(pose.x, pose.z, Math.cos(pose.angle), Math.sin(pose.angle))
      footprint.value[i].copy(size)
    },
  }
}

export function fieldVehicles(
  scene: T.Scene,
  createTractor: ReturnType<typeof fieldTractors>,
  contact: Contact,
  foliage: T.MeshLambertMaterial,
) {
  const tracks = plantPress(foliage)
  const marker = selectionRing()
  const roots = new Map<T.Object3D, string>()
  const motion = new Map<string, ReturnType<typeof machineMotion>>()
  // Pool by maximum simultaneous demand. Changing fields or switching
  // models doesn't require a fresh GLTF, geometry or particle buffer.
  const tractors = [createTractor()]
  const tractor = tractors[0].rig
  scene.add(tractor)
  const dust: ReturnType<typeof createDust>[] = []
  const hosts: T.Group[] = []
  const harvesters = harvesterFleet(new T.Group(), (body, kind) => {
    contact(0, 0, 7, kind === 'apple' ? 2.5 : 4.7, 0.72, body)
  })
  scene.add(harvesters.parked, marker)
  const working = new Map<number, Motion>()
  const tools = new Map<string, ReturnType<typeof createTractor.parkedTool>>()
  function draw(
    field: FleetField,
    step: Step | undefined,
    t: number,
    activities: Activity[],
    zoom: number,
    gale: boolean,
  ) {
    const traffic = sceneTraffic(field, step, t, activities)
    roots.clear()
    working.clear()
    tracks.reset(gale)
    harvesters.show()
    let tractorIndex = 0
    let hostIndex = 0
    let dustIndex = 0
    let moving = false
    const frames = traffic.units.map((unit) => {
      let advance = motion.get(unit.id)
      if (!advance) {
        advance = machineMotion()
        motion.set(unit.id, advance)
      }
      return advance(unit, field.ownedHarvesters)
    })
    for (const frame of frames) {
      const { id, harvester, pose, travel, curvature, lift, pass, secondary } = frame
      moving ||= frame.moving
      if (harvester) {
        if (!hosts[hostIndex]) {
          hosts.push(new T.Group())
          scene.add(hosts[hostIndex])
        }
        const host = hosts[hostIndex++]
        host.position.set(pose.x, 0, pose.z)
        host.rotation.y = -pose.angle
        const pairId = secondary && secondary !== harvester ? harvesterId(secondary) : id + '-pair'
        const models = harvesters.deploy(
          harvester,
          secondary,
          Math.cos(pose.angle) > 0,
          host,
          id,
          pairId,
        )
        for (const model of models) model.drive(travel, curvature, lift, pass > 0)
        roots.set(models[0].body, id)
        if (models[1] && secondary) roots.set(models[1].body, harvesterId(secondary))
      } else {
        if (!tractors[tractorIndex]) {
          tractors.push(createTractor())
          scene.add(tractors[tractorIndex].rig)
        }
        const tractor = tractors[tractorIndex++]
        tracks.add(frame, tractor.draw(frame))
        roots.set(tractor.rig, id)
      }
      if (frame.step?.worked) {
        for (const row of frame.step.worked) working.set(row, frame)
        if (!dust[dustIndex]) {
          dust.push(createDust())
          scene.add(dust[dustIndex].dust)
        }
        dust[dustIndex++].draw(frame, field, zoom)
      }
    }
    for (let i = tractorIndex; i < tractors.length; i++) tractors[i].rig.visible = false
    for (let i = dustIndex; i < dust.length; i++) dust[i].dust.visible = false
    for (const { id, kind, bay } of traffic.parked) {
      if (frames.some((frame) => frame.secondary && harvesterId(frame.secondary) === id)) continue
      roots.set(harvesters.park(kind, id, bay), id)
    }
    for (const tool of tools.values()) tool.root.visible = false
    for (const { tool, bay } of traffic.tools) {
      let model = tools.get(tool.id)
      if (!model) {
        model = createTractor.parkedTool(tool.tool)
        tools.set(tool.id, model)
        scene.add(model.root)
      }
      model.place(bay, field.drill)
      roots.set(model.root, tool.id)
    }
    // A selected parked combine is a valid camera target too. If a machine is
    // working on another farm follow the local job until the machine returns.
    const selected = field.selectedMachineId
    const tracked = frames.find((frame) => frame.id === selected)
    const home =
      traffic.parked.find((p) => p.id === selected) ??
      traffic.tools
        .filter((t) => t.tool.id === selected)
        .map((t) => {
          const { x, z } = tools.get(t.tool.id)!.root.position
          return { bay: { x, z, angle: t.bay.angle } }
        })[0]
    const focus = tracked ?? frames.find((frame) => frame.id === traffic.focus) ?? frames[0]
    const pose = home?.bay ?? focus.pose
    marker.visible = !!(tracked || home)
    if (marker.visible) {
      marker.position.set(pose.x, 0.08, pose.z)
      marker.rotation.y = -pose.angle
      marker.scale.set(
        home || focus.harvester ? 1.48 : 1.25,
        1,
        home || focus.harvester ? 1.05 : 0.86,
      )
    }
    return {
      rows: traffic.rows,
      pose,
      moving,
      focus,
      working,
      target: [...roots].find(([, id]) => id === (selected ?? focus.id))?.[0] ?? tractor,
    }
  }
  return { draw, roots, tractor }
}
