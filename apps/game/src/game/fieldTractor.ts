import * as T from 'three'
import { openerRadius, type farmModels } from './farmModels.ts'
import { hasWide } from './farm.ts'
import { tractorRig } from './tractorRig.ts'
import { shuttleCapacity } from './logistics.ts'
import type { Motion } from './machineScene.ts'
import type { Implement } from './yard.ts'

export type Contact = (
  x: number,
  z: number,
  width: number,
  height: number,
  opacity: number,
  parent: T.Object3D,
) => T.Mesh

export const toolOffset = 3.6

// Build the expensive meshes once. Every rig shares those buffers, but owns
// its axle, hitch, deployable wings and cargo transforms.
export function fieldTractors(
  template: T.Group,
  bodies: T.Group,
  equipment: T.Group,
  { box, tank, boom, createOpeners }: ReturnType<typeof farmModels>,
  contact: Contact,
) {
  const tool = template.getObjectByName('Cultivator')!
  const hitchY = tool.position.y
  const drill = equipment.getObjectByName('Seeder')!
  // The Direct drill bolts onto the seeder, so its folding copies carry it too.
  drill.add(createOpeners())
  template.add(drill)
  const carrier = new T.Group()
  box(carrier, 0x36434a, -2.95, 0.78, 0, 1.24, 0.16, 3.08)
  carrier.name = 'Shuttle carrier'
  tank.name = 'Sprayer tank'
  for (let i = 0; i < shuttleCapacity; i++) {
    const crate = new T.Group()
    crate.position.set(-2.95, 0.86 + Math.floor(i / 3) * 0.74, ((i % 3) - 1) * 1.01)
    box(crate, 0x92512c, 0, 0.34, 0, 1.08, 0.68, 0.94)
    for (const y of [0.1, 0.55]) box(crate, 0xe7ac60, 0, y, 0, 1.12, 0.15, 0.98)
    carrier.add(crate)
  }
  template.add(tank, boom, carrier)
  // Wide implements are the same machines on half-width folding wings. Opened,
  // the three sections cover exactly two rows.
  // Only the middle section needs a hitch, so trim it from the outer frames.
  const outer = tool.clone()
  outer.getObjectByName('Cultivator_geometry')!.traverse((m) => {
    if (!(m instanceof T.Mesh)) return
    const geo = m.geometry.clone() as T.BufferGeometry
    const pos = geo.attributes.position,
      index = Array.from(geo.index!.array),
      kept: number[] = []
    for (let i = 0; i < index.length; i += 3) {
      const face = index.slice(i, i + 3)
      if (face.reduce((x, v) => x + pos.getX(v), 0) / 3 < -0.76) kept.push(...face)
    }
    geo.setIndex(kept)
    m.geometry = geo
  })
  for (const side of [-1, 1]) {
    const hinge = new T.Group(),
      wing = new T.Group()
    hinge.position.set(0, 0.85, side * 3.64)
    wing.position.set(0, -0.85, side * 1.83)
    wing.scale.z = 0.5
    wing.add(outer.clone(), drill.clone(), boom.clone())
    hinge.add(wing)
    template.add(hinge)
    hinge.name = 'Hinge ' + side
  }
  // The engine upgrade adds a hood intake, twin chrome stacks and a stripe.
  const turbo = new T.Group()
  const chrome = new T.MeshStandardMaterial({ color: 0xdfe5e8, metalness: 0.65, roughness: 0.24 })
  for (const z of [-0.2, 0.2]) box(turbo, 0xffa51f, 1.62, 2.055, z, 1.42, 0.022, 0.1)
  box(turbo, 0x1d2326, 1.5, 2.13, 0, 0.62, 0.17, 0.26)
  box(turbo, 0xffa51f, 1.83, 2.14, 0, 0.05, 0.13, 0.22)
  for (const z of [-0.8, 0.8]) {
    const stack = new T.Mesh(new T.CylinderGeometry(0.085, 0.085, 1.5, 14), chrome)
    stack.position.set(0.72, 2.35, z)
    turbo.add(stack)
    box(turbo, 0x1d2326, 0.72, 1.75, z, 0.24, 0.4, 0.24)
  }

  // A tool resting in the yard sits exactly where a hitched one would, so
  // picking it up or leaving it never jumps. The root marks its middle.
  function parkedTool(kind: Implement) {
    const root = new T.Group()
    const body = new T.Group()
    root.add(body)
    body.position.x = toolOffset
    const parts = kind === 'cultivator' ? [tool] : kind === 'seeder' ? [drill] : [tank, boom]
    for (const part of parts) body.add(part.clone())
    const openers = body.getObjectByName('openers')
    body.getObjectByName('mist')?.removeFromParent()
    if (kind === 'sprayer')
      for (const z of [-0.62, 0.62]) box(body, 0x23282b, -2.4, 0.36, z, 0.1, 0.72, 0.1)
    body.traverse((m) => {
      if (m instanceof T.Mesh) m.castShadow = m.receiveShadow = true
    })
    contact(-0.6, 0, 3.4, 9, 0.53, root)
    // Thin frames are hard to hit, so give the whole footprint a target.
    const target = new T.Mesh(new T.BoxGeometry(3.6, 1.8, 7.4), new T.MeshBasicMaterial())
    target.position.y = 0.9
    target.material.visible = false
    root.add(target)
    return {
      root,
      place(pose: { x: number; z: number; angle: number }, drilled: boolean) {
        root.visible = true
        root.position.set(
          pose.x - toolOffset * Math.cos(pose.angle),
          0,
          pose.z - toolOffset * Math.sin(pose.angle),
        )
        root.rotation.y = -pose.angle
        if (openers) openers.visible = drilled
      },
    }
  }

  return Object.assign(create, { parkedTool })

  function create() {
    const rig = template.clone()
    const carrier = rig.getObjectByName('Shuttle carrier')!
    const tank = rig.getObjectByName('Sprayer tank')!
    const wings = [-1, 1].map((side) => {
      const hinge = rig.getObjectByName('Hinge ' + side)!
      return { hinge, wing: hinge.children[0], side }
    })
    const sections = [rig, ...wings.map((w) => w.wing)].map((g, i) => {
      const part = (name: string) => g.getObjectByName(name)!
      return {
        folds: i > 0,
        tool: part('Cultivator'),
        drill: part('Seeder'),
        openers: part('openers'),
        discs: [part('Openers_front'), part('Openers_rear')],
        boom: part('boom'),
        roller: part('Cage_roller'),
        mist: part('mist'),
      }
    })
    const tractor = tractorRig(rig, bodies.clone(), turbo.clone())
    rig.traverse((m) => {
      if (m instanceof T.Mesh && m.name !== 'mist') {
        m.castShadow = true
        m.receiveShadow = true
        if (m.material.name === 'Cab glass') {
          m.material.transmission = 0
          m.material.color.setHex(0x244759)
        }
      }
    })
    contact(0, 0, 7, 3.6, 0.79, rig)
    const implementShade = contact(-4.3, 0, 3.4, 9, 0.53, rig)
    for (const { body, wheels } of Object.values(tractor.fleet)) {
      for (const { mount } of wheels)
        contact(
          mount.position.x,
          mount.position.z,
          2.25 * mount.scale.x,
          1.1 * mount.scale.z,
          0.83,
          body,
        )
    }

    function draw(motion: Motion) {
      const { pose, step, pass, t, travel, curvature, open, lift } = motion
      // Show the exchange halfway through hitching or unhitching.
      const f =
        (step?.kind === 'attach' || step?.kind === 'detach') && t >= 0.5 ? motion.to : motion.from
      const bare = f.tool === 'none' || f.tool === 'harvester'
      rig.visible = true
      rig.position.set(pose.x, 0, pose.z)
      rig.rotation.y = -pose.angle
      tractor.drive(f.tractor, f.turbo, travel, curvature)
      carrier.visible = step?.kind === 'shuttle'
      implementShade.visible = !bare || carrier.visible
      if (carrier.visible)
        carrier.children.forEach((crate, i) => {
          crate.visible = t < 0.5 && i < Number(step?.value)
        })
      for (const s of sections) {
        s.tool.visible = !carrier.visible && f.tool === 'cultivator'
        s.drill.visible = !carrier.visible && f.tool === 'seeder'
        s.openers.visible = f.drill
        s.boom.visible = !carrier.visible && f.tool === 'sprayer'
        s.tool.rotation.z = -lift * 0.17
        s.tool.position.y = hitchY + lift * 0.05
        s.drill.position.y = 0.36 * lift
        s.boom.position.y = 0.2 * lift
        s.roller.rotation.z = -travel / 0.244
        for (const gang of s.discs) gang.rotation.z = -travel / openerRadius
        s.mist.visible = pass > 0 && (!s.folds || open === 1)
      }
      tank.visible = !carrier.visible && f.tool === 'sprayer'
      for (const { hinge, side } of wings) {
        hinge.visible = !bare && hasWide(f)
        hinge.rotation.x = -side * 1.72 * (1 - open)
      }

      return tractor.fleet[f.tractor].footprint
    }
    return { rig, draw }
  }
}
