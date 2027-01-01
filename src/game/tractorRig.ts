import { Box3, Vector2, type Object3D } from 'three'
import { tractors, type TractorModel } from './farm.ts'

// The A84 file also contains the shared hitch and cultivator. Only its Tractor
// subtree changes visibility. The other bodies carry scaled axle mounts and
// their own engine upgrades, and reuse the tire geometry and materials.
export function tractorRig(rig: Object3D, bodies: Object3D, turbo: Object3D) {
  const a84 = rig.getObjectByName('Tractor')!
  function assemble(model: TractorModel) {
    const { code } = tractors[model]
    const starter = model === 'a84'
    const body = starter ? a84 : bodies.getObjectByName(code)!
    const engine = starter ? turbo : body.getObjectByName(code + 'Turbo')!
    if (starter) body.add(engine)
    else rig.add(body)
    body.visible = false
    const wheels = ['Front', 'Rear'].flatMap((axle) =>
      ['L', 'R'].map((side) => {
        const front = axle === 'Front'
        const source = a84.getObjectByName('Wheel' + axle + side)!
        const wheel = starter ? source : source.clone()
        const mount = starter
          ? front
            ? source.parent!
            : source
          : body.getObjectByName(code + axle + side)!
        if (!starter) {
          wheel.position.set(0, 0, 0)
          mount.add(wheel)
        }
        const radius = (front ? 0.655 : 0.945) * mount.scale.x
        return { mount, wheel, front, radius }
      }),
    )
    const wheelbase = wheels[0].mount.position.x - wheels[2].mount.position.x
    // Measure the nose and half-width once, before the rig moves or gets contact shadows.
    const { max } = new Box3().setFromObject(body)
    const footprint = new Vector2(max.x, max.z)
    return { body, engine, wheels, wheelbase, footprint }
  }
  const fleet = { a84: assemble('a84'), compact: assemble('compact'), heavy: assemble('heavy') }
  let active = fleet.a84
  return {
    fleet,
    drive(model: TractorModel, upgraded: boolean, travel: number, curvature: number) {
      if (active !== fleet[model]) active.body.visible = false
      active = fleet[model]
      active.body.visible = true
      active.engine.visible = upgraded
      const angle = -Math.atan(curvature * active.wheelbase)
      for (const { mount, wheel, front, radius } of active.wheels) {
        wheel.rotation.z = -travel / radius
        if (front) mount.rotation.y = angle
      }
    },
  }
}
