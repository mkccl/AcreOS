function ease(t: number, start: number, end: number) {
  const x = Math.max(0, Math.min(1, (t - start) / (end - start)))
  return x * x * (3 - 2 * x)
}

// All heights are measured down from the top of the frame. The far meadow
// meets the sky halfway down, even when the camera moves closer to the yard.
export function nightFrame(t: number) {
  const night = ease(t, 0.1, 0.45) - ease(t, 0.57, 0.94)
  const dawn = ease(t, 0.64, 1)
  const moon = Math.max(0, Math.min(1, (t - 0.24) / 0.54))
  return {
    zoom: ease(t, 0, 0.87),
    night,
    dawn,
    sunX: t < 0.5 ? 0.66 + t * 0.32 : 0.24 + (t - 0.68) * 0.36,
    sunY: 0.61 - 0.45 * (1 - ease(t, 0.01, 0.37) + dawn),
    moonX: 0.28 + moon * 0.44,
    moonY: 0.59 - 0.43 * Math.sin(Math.PI * moon),
  }
}

export type NightFrame = ReturnType<typeof nightFrame> & {
  sky: HTMLCanvasElement
  resized: boolean
  haze: string
}

export function paintSky(ctx: CanvasRenderingContext2D, t: number, aspect: number): NightFrame {
  const sky = ctx.canvas
  const w = Math.round(640 * Math.min(aspect, 2))
  const h = Math.round(w / aspect)
  const resized = sky.width !== w || sky.height !== h
  if (resized) {
    sky.width = w
    sky.height = h
  }
  const frame = nightFrame(t)
  const { night, dawn, sunX, sunY, moonX, moonY } = frame
  const color = (evening: number[], midnight: number[], morning: number[]) =>
    'rgb(' +
    evening
      .map((v, i) => Math.round((v + (morning[i] - v) * dawn) * (1 - night) + midnight[i] * night))
      .join(',') +
    ')'
  const haze = color([255, 164, 92], [57, 79, 133], [255, 213, 147])
  const gradient = ctx.createLinearGradient(0, 0, 0, h * 0.5)
  gradient.addColorStop(0, color([83, 80, 152], [8, 12, 42], [86, 157, 213]))
  gradient.addColorStop(0.58, color([240, 113, 104], [26, 40, 89], [255, 169, 140]))
  gradient.addColorStop(1, haze)
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#fffde4'
  for (let i = 1; i <= 105; i++) {
    const size = i % 7 === 0 ? 2 : 1
    ctx.globalAlpha = night * (0.65 + 0.35 * Math.sin(i + t * 21))
    ctx.fillRect(
      Math.floor(((i * 0.618) % 1) * w),
      Math.floor(((i * i * 0.1271) % 1) * h * 0.4),
      size,
      size,
    )
  }
  ctx.globalAlpha = 1
  const radius = Math.min(w * 0.085, h * 0.057)
  function disc(x: number, y: number, r: number, fill: string) {
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  function orb(x: number, y: number, r: number, light: string, fill: string) {
    ctx.globalAlpha = 1 - ease(y / h, 0.46, 0.56)
    const glow = ctx.createRadialGradient(x, y, r, x, y, r * 5)
    glow.addColorStop(0, light + 'aa')
    glow.addColorStop(0.34, light + '42')
    glow.addColorStop(1, light + '00')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
    disc(x, y, r, fill)
  }
  orb(sunX * w, sunY * h, radius, '#ffcb58', '#fff6b8')
  orb(moonX * w, moonY * h, radius * 0.8, '#98caff', '#eef6ff')
  for (const [x, y, r] of [
    [-0.28, -0.24, 0.2],
    [0.31, 0.13, 0.14],
    [-0.08, 0.36, 0.1],
  ])
    disc(moonX * w + x * radius, moonY * h + y * radius, r * radius, '#cedef5')
  ctx.globalAlpha = 1

  // Long, stepped wisps catch the last light as they drift across the sky.
  ctx.fillStyle = '#fff2bf'
  for (const [x, y, width] of [
    [0.08, 0.2, 0.24],
    [0.46, 0.31, 0.18],
    [0.82, 0.25, 0.28],
    [0.63, 0.13, 0.12],
  ]) {
    const left = Math.round((x - 0.16 * t) * w)
    const top = Math.round(y * h)
    const unit = Math.max(1, Math.round(h / 180))
    ctx.globalAlpha = 0.2 * (1 - night)
    ctx.fillRect(left, top, width * w, unit)
    ctx.fillRect(left + 0.16 * width * w, top - unit, 0.55 * width * w, unit)
    ctx.fillRect(left + 0.27 * width * w, top - 2 * unit, 0.22 * width * w, unit)
  }
  ctx.globalAlpha = 1
  return { ...frame, sky, resized, haze }
}
