export type Acceleration = 'likely' | 'software' | 'unknown'

// Only inspect the context actually drawing the field. Privacy settings may
// suppress or sanitize the renderer, and WebGL can run entirely on the CPU.
export function acceleration(gl: WebGLRenderingContext): Acceleration {
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    if (!info) return 'unknown'
    const name = gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
    if (typeof name !== 'string') return 'unknown'
    if (/swiftshader|llvmpipe|softpipe|software|basic render driver|\bwarp\b|lavapipe/i.test(name))
      return 'software'
    if (
      /nvidia|geforce|radeon|amd |intel|apple (gpu|[am]\d)|adreno|mali|powervr|xclipse/i.test(name)
    )
      return 'likely'
  } catch {
    // Diagnostic access is optional.
  }
  return 'unknown'
}

const budgets = [
  { scale: 1.5, pixels: 1_600_000 },
  { scale: 1, pixels: 750_000 },
  { scale: 0.75, pixels: 300_000 },
  { scale: 0.55, pixels: 160_000 },
]

// Judge sustained motion, ignoring pauses, idle views and isolated hitches.
// Keep reductions for this session so the buffer doesn't oscillate mid-pass.
export function graphicsQuality(status: Acceleration) {
  let level = status === 'software' ? 2 : 0
  let previous = 0
  let slow = 0
  return {
    get shadows() {
      return level === 0
    },
    ratio(width: number, height: number, dpr: number) {
      const { scale, pixels } = budgets[level]
      return Math.min(dpr, scale, Math.sqrt(pixels / (width * height)))
    },
    sample(now: number) {
      if (level === budgets.length - 1) return false
      const elapsed = previous ? now - previous : 0
      previous = now
      if (elapsed > 1500 || !now || !elapsed) slow = 0
      else if (elapsed > 38) slow++
      else slow = Math.max(0, slow - 1)
      if (slow < 8) return false
      slow = 0
      level++
      return true
    },
  }
}
