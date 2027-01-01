import * as T from 'three'

// Grid controls handle taps. Only use the ray test here to advertise
// selectable equipment to mouse users, at most once per animation frame.
export function machineHover(
  canvas: HTMLCanvasElement,
  hit: (x: number, y: number) => T.Object3D | undefined,
) {
  let pending = 0
  function clearHover() {
    if (pending) cancelAnimationFrame(pending)
    pending = 0
    canvas.style.cursor = ''
  }
  function move(e: PointerEvent) {
    if (e.pointerType === 'mouse' && !e.buttons && !pending)
      pending = requestAnimationFrame(() => {
        pending = 0
        canvas.style.cursor = hit(e.clientX, e.clientY) ? 'pointer' : ''
      })
  }
  canvas.addEventListener('pointerdown', clearHover)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerleave', clearHover)
  return () => {
    clearHover()
    canvas.removeEventListener('pointerdown', clearHover)
    canvas.removeEventListener('pointermove', move)
    canvas.removeEventListener('pointerleave', clearHover)
  }
}

// Four broken arcs frame the selected machine without tinting its materials.
// The dark trim stays readable on gravel as well as over pale ripe grain.
export function selectionRing() {
  const marker = new T.Group()
  const color = new T.MeshBasicMaterial({
    color: 0xffe269,
    transparent: true,
    opacity: 0.97,
    depthWrite: false,
  })
  const edge = new T.MeshBasicMaterial({
    color: 0x332209,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  })
  const sweep = Math.PI * 0.29
  for (const [i, material] of [edge, color].entries()) {
    const arc = new T.RingGeometry(3.12 + i * 0.085, 3.5 - i * 0.085, 24, 1, -sweep / 2, sweep)
    for (let side = 0; side < 4; side++) {
      const mesh = new T.Mesh(arc, material)
      mesh.rotation.set(-Math.PI / 2, 0, Math.PI * (side / 2 + 0.25))
      mesh.renderOrder = 8 + i
      marker.add(mesh)
    }
  }
  return marker
}
