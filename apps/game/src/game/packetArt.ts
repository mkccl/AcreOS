import { pixelIcon, type IconName } from './packetIcons'
import { isRare, type Achievement, type AchievementId, type Tier } from './achievements'

// Packets and share cards are drawn once, here, so the picture a player copies is the one
// on screen. Distances are in units: a packet is 250 wide and a share card 1200 wide.
export const PACKET = { width: 250, height: 364 }
export const CARD = { width: 1200, height: 630 }
const INK = '#0e1023'
const DUSK = '#14132a'
const LIGHT = '#fff7db'

const foil: Record<Tier, [string, string]> = {
  Bronze: ['#cf8a54', '#9a5a2e'],
  Silver: ['#c4d2e4', '#8295b0'],
  Gold: ['#ffcf57', '#d08a22'],
  Legend: ['#d494ff', '#7a3dbb'],
  Oops: ['#ee6650', '#a3301f'],
}
type Look = {
  icon: string
  tag?: string
  body: string
  text: string
  shadow: string
  scene: Scene
}
// Sky, rays, near ground, furrows.
type Scene = readonly [string, string, string, string]
const scenes = {
  day: ['#8fd0f0', '#c9ecf5', '#6fae4a', '#4c8538'],
  dawn: ['#f6d77a', '#fbeeb4', '#5aa35c', '#37783f'],
  harvest: ['#ffb35c', '#ffe08a', '#c98a2c', '#96601d'],
  night: ['#2a1c5c', '#6a3f9c', '#3c3273', '#251d52'],
  dusk: ['#e9826a', '#f9b98a', '#7a5a8c', '#574070'],
  frost: ['#9fb8dd', '#d5e4f7', '#e6f0fa', '#b8cbe4'],
  storm: ['#5d6685', '#7f89a8', '#5f7556', '#475a44'],
  berry: ['#f4b6c8', '#fde2e6', '#6fae4a', '#4c8538'],
  drab: ['#b9b6a4', '#d3cfbc', '#8a7552', '#67553a'],
} satisfies Record<string, Scene>
const bodies = {
  blue: ['#3f86c6', LIGHT, '#1a3f6c'],
  navy: ['#2d4a8c', LIGHT, '#14234c'],
  green: ['#2c8a72', LIGHT, '#0f4034'],
  leaf: ['#4d8f3c', LIGHT, '#21481a'],
  red: ['#d8452f', LIGHT, '#6d1717'],
  wine: ['#8c2f55', LIGHT, '#451127'],
  orange: ['#d9772b', LIGHT, '#713408'],
  violet: ['#4b2a86', '#ffe28a', '#1f0d45'],
  midnight: ['#1f2b5c', '#ffe28a', '#0b1230'],
  steel: ['#4f6a88', LIGHT, '#22344a'],
  paper: ['#c9ab7c', '#33201a', '#dcc59c'],
} satisfies Record<string, [string, string, string]>

function look(
  icon: string,
  body: keyof typeof bodies,
  scene: keyof typeof scenes,
  tag?: string,
): Look {
  const [fill, text, shadow] = bodies[body]
  return { icon, tag, body: fill, text, shadow, scene: scenes[scene] }
}
const looks: Record<AchievementId, Look> = {
  'first-delivery': look('/menu/wheat.svg', 'blue', 'day'),
  'double-digits': look('/menu/shop.png', 'orange', 'day', '×10'),
  'first-plant': look('/menu/production.png', 'steel', 'dawn'),
  'all-plants': look('/menu/flour.svg', 'navy', 'harvest', '×5'),
  riverbend: look('pixel:river', 'green', 'day'),
  empire: look('/shop/farm-thumb.webp', 'red', 'day', '×3'),
  legend: look('pixel:trophy', 'midnight', 'dusk'),
  furrow: look('/farm/rig.png', 'leaf', 'dawn'),
  'hands-off': look('/menu/programs.png', 'blue', 'dawn'),
  orchestra: look('/menu/fleet.png', 'red', 'harvest'),
  polyglot: look('languages', 'green', 'dawn'),
  helper: look('helper', 'steel', 'day'),
  memory: look('pixel:disk', 'orange', 'dusk'),
  'autonomous-week': look('/menu/programs.png', 'navy', 'harvest', '×7'),
  botanist: look('/menu/crops.png', 'leaf', 'day', '×20'),
  perennial: look('/menu/strawberry.svg', 'red', 'berry'),
  sommelier: look('/menu/wine.svg', 'wine', 'dusk'),
  couture: look('/menu/fabric.svg', 'navy', 'berry'),
  greenhouse: look('/shop/greenhouse-thumb.webp', 'green', 'frost'),
  fertility: look('/menu/corn.svg', 'leaf', 'harvest'),
  warehouse: look('/menu/stock.png', 'steel', 'day'),
  garage: look('/farm/h180.png', 'green', 'harvest'),
  machinery: look('/farm/harvesters/grain.webp', 'orange', 'harvest', '×14'),
  acres: look('/shop/field-thumb.webp', 'blue', 'dawn', '×84'),
  fortune: look('pixel:coins', 'green', 'harvest'),
  conveyor: look('/menu/contracts.png', 'navy', 'day', '×2'),
  frostproof: look('pixel:snowflake', 'blue', 'frost'),
  hatches: look('pixel:gale', 'steel', 'storm'),
  express: look('/menu/contracts.png', 'red', 'dusk', 'RUSH'),
  spotless: look('pixel:shield', 'midnight', 'dawn'),
  grandmaster: look('star', 'violet', 'night'),
  bailout: look('/menu/wheat.svg', 'paper', 'drab', 'AID'),
  umbrella: look('pixel:umbrella', 'paper', 'storm'),
  compost: look('/menu/lettuce.svg', 'paper', 'drab', 'PHEW'),
  crash: look('pixel:chart', 'paper', 'drab'),
  buzzer: look('pixel:clock', 'paper', 'dusk'),
}

type Context = CanvasRenderingContext2D
type Picture = HTMLCanvasElement | HTMLImageElement
export type Art = { icons: Record<AchievementId, Picture>; logo: Picture; sunset: Picture }

function sheet(width: number, height: number, draw: (c: Context) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  return canvas
}

async function image(src: string) {
  const picture = new Image()
  if (src.endsWith('.svg')) {
    // Firefox only draws an SVG onto a canvas when the file states its own size.
    const response = await fetch(src)
    if (!response.ok) throw Error('Missing artwork: ' + src)
    const svg = (await response.text()).replace(
      /viewBox="0 0 (\d+) (\d+)"/,
      (box, w, h) => `${box} width="${w * 16}" height="${h * 16}"`,
    )
    picture.src = 'data:image/svg+xml,' + encodeURIComponent(svg)
  } else picture.src = src
  await picture.decode()
  return picture
}

// Renders come with wide empty margins. Crop them so every icon fills its packet.
function trimmed(picture: Picture) {
  const { width, height } = picture
  const full = sheet(width, height, (c) => c.drawImage(picture, 0, 0))
  const { data } = full.getContext('2d')!.getImageData(0, 0, width, height)
  let [left, top, right, bottom] = [width, height, 0, 0]
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 24) continue
      left = Math.min(left, x)
      right = Math.max(right, x + 1)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y + 1)
    }
  return sheet(right - left, bottom - top, (c) => c.drawImage(full, -left, -top))
}

function star() {
  return sheet(26, 26, (c) => {
    const point = (i: number) => {
      const angle = (i * Math.PI) / 5 - Math.PI / 2
      const reach = i % 2 ? 5.2 : 11.6
      return [13 + reach * Math.cos(angle), 13.8 + reach * Math.sin(angle)] as const
    }
    const inside = (x: number, y: number) => {
      let hit = false
      for (let i = 0, j = 9; i < 10; j = i++) {
        const [ax, ay] = point(i)
        const [bx, by] = point(j)
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit
      }
      return hit
    }
    const filled = (x: number, y: number) => inside(x + 0.5, y + 0.5)
    for (let y = 0; y < 26; y++)
      for (let x = 0; x < 26; x++) {
        if (filled(x, y)) {
          const turn = (Math.atan2(y - 13.3, x - 12.5) + Math.PI * 2.5) % (Math.PI * 2)
          c.fillStyle = Math.floor(turn / (Math.PI / 5)) % 2 ? '#fff3a5' : '#f0a02c'
        } else if (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1))
          c.fillStyle = INK
        else continue
        c.fillRect(x, y, 1, 1)
      }
  })
}

function languageTiles() {
  return sheet(240, 240, (c) => {
    c.textAlign = 'center'
    for (const [x, y, fill, text, color] of [
      [0, 10, '#2f6ea5', 'PY', LIGHT],
      [90, 80, '#ffd24f', 'TS', '#14315c'],
    ] as const) {
      c.fillStyle = INK
      c.fillRect(x, y, 150, 150)
      c.fillStyle = fill
      c.fillRect(x + 10, y + 10, 130, 130)
      c.fillStyle = color
      c.font = pixel(115)
      c.fillText(text, x + 75, y + 110)
    }
  })
}

function helperTile() {
  return sheet(260, 170, (c) => {
    c.fillStyle = INK
    c.fillRect(0, 0, 260, 170)
    c.fillStyle = '#262b4d'
    c.fillRect(10, 10, 240, 150)
    for (const [i, color] of ['#e5402f', '#ffd24f', '#7cc043'].entries()) {
      c.fillStyle = color
      c.fillRect(24 + i * 22, 24, 12, 12)
    }
    c.fillStyle = '#ffd24f'
    c.font = pixel(104)
    c.textAlign = 'center'
    c.fillText('use()', 130, 126)
  })
}

const pixel = (size: number) => `400 ${size}px "Jersey 10"`
const prose = (size: number) => `400 ${size}px "Geist Variable", sans-serif`

let loading: Promise<Art> | undefined
export function loadArt(): Promise<Art> {
  loading ??= (async () => {
    const files = [...new Set(Object.values(looks).map((l) => l.icon))].filter((icon) =>
      icon.startsWith('/'),
    )
    const [drawn, logo, sunset] = await Promise.all([
      Promise.all(
        files.map(async (file) => {
          const picture = await image(file)
          return [file, file.endsWith('.svg') ? picture : trimmed(picture)] as const
        }),
      ),
      image('/menu/acreos.svg'),
      image('/menu/sunset.png'),
      document.fonts.load(pixel(20)),
      document.fonts.load(prose(20)),
    ])
    const pictures = new Map<string, Picture>(drawn)
    pictures.set('star', star())
    pictures.set('languages', languageTiles())
    pictures.set('helper', helperTile())
    function picture(icon: string) {
      if (!pictures.has(icon))
        pictures.set(icon, pixelIcon(icon.slice('pixel:'.length) as IconName))
      return pictures.get(icon)!
    }
    const icons = Object.fromEntries(
      Object.entries(looks).map(([id, { icon }]) => [id, picture(icon)]),
    ) as Art['icons']
    return { icons, logo, sunset }
  })().catch((error) => {
    // Try again next time. A dropped connection must not blank the rack for good.
    loading = undefined
    throw error
  })
  return loading
}

function fitted(c: Context, picture: Picture, x: number, y: number, size: number) {
  const scale = size / Math.max(picture.width, picture.height)
  const [w, h] = [picture.width * scale, picture.height * scale]
  c.drawImage(picture, x + (size - w) / 2, y + (size - h) / 2, w, h)
}

const painted = new Map<Scene, HTMLCanvasElement>()
function scene(colors: Scene) {
  if (!painted.has(colors)) painted.set(colors, paintScene(colors))
  return painted.get(colors)!
}
function paintScene([sky, rays, ground, furrow]: Scene) {
  const [w, h, horizon] = [50, 44, 27]
  return sheet(w, h, (c) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const across = x - w / 2 + 0.5
        const ray = Math.floor(((Math.atan2(y - horizon - 1, across) + Math.PI) * 12) / Math.PI)
        const row = Math.floor((across / (y - horizon + 7)) * 3.2 + 100)
        c.fillStyle =
          y < horizon ? (ray % 2 ? rays : sky) : y > horizon && row % 2 ? ground : furrow
        c.fillRect(x, y, 1, 1)
      }
  })
}

export type PacketState = 'earned' | 'sealed' | 'secret'
// Sealed packets keep the shape of the prize. Secret ones give nothing away.
export function drawPacket(
  c: Context,
  art: Art,
  a: Achievement,
  state: PacketState = 'earned',
  progress = 0,
) {
  const { width: w, height: h } = PACKET
  const look = looks[a.id]
  const earned = state === 'earned'
  const secret = state === 'secret'
  const [bright, dark] = secret ? ['#2b2e4d', '#191b33'] : foil[a.tier]
  const body = earned ? look.body : secret ? '#0b0c1a' : '#2f3459'
  const text = earned ? look.text : '#cdd0ea'
  c.save()
  c.textAlign = 'center'
  c.imageSmoothingEnabled = false
  c.fillStyle = body
  c.fillRect(0, 7, w, h - 14)
  if (!earned) c.globalAlpha = 0.55
  for (const [edge, teeth] of [
    [7, 0],
    [h - 29, h - 7],
  ]) {
    c.fillStyle = bright
    c.fillRect(0, edge, w, 22)
    c.fillStyle = dark
    for (let x = 0; x < w; x += 8) c.fillRect(x, edge, 4, 22)
    for (let x = 0; x < w; x += 16) c.fillRect(x, teeth, 8, 7)
  }
  c.globalAlpha = 1
  if (secret) {
    c.fillStyle = '#5f6392'
    c.font = pixel(200)
    c.fillText('?', w / 2, 245)
    c.restore()
    return
  }
  c.font = pixel(44)
  a.title.forEach((line, i) => {
    for (const [color, drop] of [
      [earned ? look.shadow : '#171a33', 2.5],
      [text, 0],
    ] as const) {
      c.fillStyle = color
      c.fillText(line, w / 2, (a.title.length > 1 ? 69 : 87) + i * 36 + drop, w - 16)
    }
  })
  const top = 121
  const bottom = earned ? h - 71 : h - 29
  c.fillStyle = earned ? text : '#4a4f78'
  c.fillRect(0, top, w, bottom - top)
  c.fillStyle = '#24284a'
  c.fillRect(0, top + 4, w, bottom - top - (earned ? 8 : 4))
  const size = 105
  const [x, y] = [(w - size) / 2, bottom - size - (progress ? 42 : 16)]
  if (earned) {
    c.drawImage(scene(look.scene), 0, top + 4, w, bottom - top - 8)
    c.imageSmoothingEnabled = true
    const icon = sheet(size * 4, size * 4, (i) => fitted(i, art.icons[a.id], 0, 0, size * 4))
    c.globalAlpha = 0.4
    c.drawImage(silhouette(icon), x, y + 4, size, size)
    c.globalAlpha = 1
    c.drawImage(icon, x, y, size, size)
    if (look.tag) tag(c, look.tag, x + size - 8, y + size - 12, a.tier === 'Oops')
    c.fillStyle = text
    c.font = pixel(26)
    c.fillText(a.stat, w / 2, h - 43, w - 16)
  } else {
    c.imageSmoothingEnabled = true
    const icon = sheet(size * 4, size * 4, (i) => fitted(i, art.icons[a.id], 0, 0, size * 4))
    c.globalAlpha = 0.7
    c.drawImage(silhouette(icon), x, y, size, size)
    c.globalAlpha = 1
    if (progress) {
      c.fillStyle = INK
      c.fillRect(24, bottom - 32, w - 48, 22)
      c.fillStyle = '#ffd064'
      c.fillRect(28, bottom - 28, (w - 56) * Math.min(1, progress), 14)
    }
  }
  c.restore()
}

const silhouette = (icon: HTMLCanvasElement) =>
  sheet(icon.width, icon.height, (c) => {
    c.drawImage(icon, 0, 0)
    c.globalCompositeOperation = 'source-in'
    c.fillStyle = INK
    c.fillRect(0, 0, icon.width, icon.height)
  })

function tag(c: Context, text: string, x: number, y: number, warning: boolean) {
  c.save()
  c.translate(x, y)
  c.rotate(-0.14)
  c.font = pixel(30)
  const w = c.measureText(text).width + 14
  c.fillStyle = INK
  c.fillRect(-w / 2 - 2, -17, w + 4, 32)
  c.fillStyle = warning ? '#e5402f' : '#ffd24f'
  c.fillRect(-w / 2, -15, w, 28)
  c.fillStyle = warning ? LIGHT : INK
  c.fillText(text, 0, 8)
  c.restore()
}

const golden = ['#fff495', '#ffdb57', '#ffbf3e', '#ff812b', '#a34c2d']
const broke = ['#ffd0bf', '#ff9f86', '#f0705a', '#c94536', '#6b1d20']
const cream = ['#fffdec', '#fffdec', '#ffebb0', '#f8c785', '#91584b']
// The banded, outlined lettering of the AcreOS logo. Draws one line and returns its width.
export function drawLettering(c: Context, a: Achievement, line: 0 | 1, size: number) {
  const colors = line === 0 ? cream : a.tier === 'Oops' ? broke : golden
  const text = a.title[line] ?? ''
  const baseline = size * 0.72
  c.font = pixel(size)
  const edge = size * 0.035
  c.fillStyle = DUSK
  for (const [dx, dy] of [
    [-edge, 0],
    [edge, 0],
    [0, -edge],
    [0, size * 0.1],
    [-edge, size * 0.06],
    [edge, size * 0.06],
  ])
    c.fillText(text, edge + dx, baseline + dy)
  c.fillStyle = colors[4]
  c.fillText(text, edge, baseline + size * 0.05)
  const bands = c.createLinearGradient(0, baseline - size * 0.56, 0, baseline)
  for (const [i, from, to] of [
    [0, 0, 0.2],
    [1, 0.2, 0.5],
    [2, 0.5, 0.75],
    [3, 0.75, 1],
  ]) {
    bands.addColorStop(from, colors[i])
    bands.addColorStop(to, colors[i])
  }
  c.fillStyle = bands
  c.fillText(text, edge, baseline)
  return c.measureText(text).width + edge * 2
}

function paragraph(c: Context, text: string, x: number, y: number, width: number, height: number) {
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? line + ' ' + word : word
    if (line && c.measureText(next).width > width) {
      c.fillText(line, x, y)
      y += height
      line = word
    } else line = next
  }
  c.fillText(line, x, y)
}

function seeded(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}

const soil = () =>
  sheet(200, 105, (c) => {
    const random = seeded(7)
    const dot = (x: number, y: number, color: string, w = 1, h = 1) => {
      c.fillStyle = color
      c.fillRect(Math.floor(x), Math.floor(y), w, h)
    }
    for (let y = 0; y < 105; y++) {
      const depth = y % 15
      dot(0, y, depth < 2 ? '#22120d' : depth < 5 ? '#5f3a23' : depth < 9 ? '#4c2c1c' : '#3b2217', 200)
    }
    for (let i = 0; i < 620; i++)
      dot(random() * 200, random() * 105, i % 2 ? '#6e4629' : '#2a170f', random() < 0.5 ? 1 : 2)
    for (let row = 0; row < 7; row++)
      for (let i = 0; i < 14; i++) {
        const x = 6 + i * 15 + (row % 2 ? 7 : 0)
        const y = row * 15
        dot(x, y, '#3f7a33', 1, 4)
        dot(x - 3, y - 2, '#7cc043', 3, 2)
        dot(x + 1, y - 3, '#9bdc55', 3, 2)
      }
  })

function packetAt(c: Context, art: Art, a: Achievement, x: number, y: number, width: number) {
  const scale = width / PACKET.width
  c.save()
  c.translate(x + width / 2, y + (PACKET.height * scale) / 2)
  c.rotate(-0.07)
  c.scale(scale, scale)
  c.translate(-PACKET.width / 2, -PACKET.height / 2)
  c.fillStyle = '#0e0b1499'
  c.fillRect(10, 18, PACKET.width, PACKET.height - 14)
  drawPacket(c, art, a)
  c.restore()
}

export type CardDetails = { when?: string; farm?: string; seed?: string }
// The landing site introduces the game to people who see only the picture. The address is
// fixed so that drawn cards match the pre-rendered ones in public/achievements.
const site = 'acreos.hivedale.com'

function packetCard(c: Context, art: Art, a: Achievement, { when, farm, seed }: CardDetails) {
  const look = looks[a.id]
  c.imageSmoothingEnabled = false
  c.drawImage(soil(), 0, 0, CARD.width, CARD.height)
  c.imageSmoothingEnabled = true
  packetAt(c, art, a, 120, 46, 368)
  c.translate(820, 320)
  c.rotate(0.026)
  c.translate(-270, -240)
  c.fillStyle = '#1b0e0b99'
  c.fillRect(14, 16, 540, 480)
  c.fillStyle = '#f2e3bd'
  c.fillRect(0, 0, 540, 480)
  c.fillStyle = foil[a.tier][0]
  c.fillRect(0, 0, 540, 36)
  c.fillStyle = '#33201a'
  c.font = prose(27)
  paragraph(c, a.earned, 36, 88, 468, 38)
  const rows = [
    ...(farm ? [['Grown at', farm]] : []),
    ...(when ? [['Picked', when]] : []),
    ...(farm ? [] : [['Kind', a.shelf]]),
    ['Grade', a.tier],
  ]
  rows.forEach(([label, value], i) => {
    const y = 176 + i * 60
    c.fillRect(36, y, 468, 4)
    c.font = pixel(36)
    c.textAlign = 'left'
    c.fillText(label, 36, y + 41)
    c.textAlign = 'right'
    c.fillText(value, 504, y + 41, 320)
  })
  c.fillStyle = look.body
  c.fillRect(36, 364, 468, 92)
  c.fillStyle = look.text
  c.textAlign = 'left'
  c.font = pixel(32)
  if (seed) {
    c.fillText('Plant this farm', 58, 403)
    c.fillText(site, 58, 435)
    c.textAlign = 'right'
    c.font = pixel(seed.length > 8 ? 40 : 72)
    c.fillText(seed, 482, seed.length > 8 ? 422 : 434, 220)
  } else c.fillText(site, 58, 420)
}

function goldenCard(c: Context, art: Art, a: Achievement, { when, farm, seed }: CardDetails) {
  const { width, height } = CARD
  const scale = Math.max(width / art.sunset.width, height / art.sunset.height)
  const [w, h] = [art.sunset.width * scale, art.sunset.height * scale]
  c.drawImage(art.sunset, (width - w) / 2, (height - h) / 2, w, h)
  if (a.tier === 'Oops') {
    // Safari has no canvas filters, so the storm is blended in.
    c.globalCompositeOperation = 'saturation'
    c.fillStyle = '#80808099'
    c.fillRect(0, 0, width, height)
    c.globalCompositeOperation = 'multiply'
    c.fillStyle = '#7d7ea8'
    c.fillRect(0, 0, width, height)
    c.globalCompositeOperation = 'source-over'
    c.strokeStyle = '#a9c4ff4d'
    c.lineWidth = 2
    c.beginPath()
    for (let x = -60; x < width + 200; x += 46) {
      c.moveTo(x + 168, 0)
      c.lineTo(x, height)
    }
    c.stroke()
  }
  const shade = c.createLinearGradient(0, 0, width, 0)
  shade.addColorStop(0, '#14132acc')
  shade.addColorStop(0.44, '#14132a66')
  shade.addColorStop(0.62, '#14132a00')
  const floor = c.createLinearGradient(0, height * 0.72, 0, height)
  floor.addColorStop(0, '#14132a00')
  floor.addColorStop(0.7, '#14132ae0')
  for (const fill of [shade, floor]) {
    c.fillStyle = fill
    c.fillRect(0, 0, width, height)
  }
  packetAt(c, art, a, 58, 62, 318)
  for (const line of [0, 1] as const) {
    c.save()
    c.translate(430, 50 + line * 112)
    // Long titles shrink to stay on the card.
    c.font = pixel(128)
    const widest = Math.max(...a.title.map((text) => c.measureText(text).width))
    drawLettering(c, a, line, 128 * Math.min(1, 720 / widest))
    c.restore()
  }
  c.fillStyle = LIGHT
  c.shadowColor = DUSK
  c.shadowBlur = 8
  c.font = prose(26)
  paragraph(c, a.earned, 436, 326, 270, 36)
  c.font = pixel(38)
  c.fillText([farm, farm ? when?.toLowerCase() : when].filter(Boolean).join(', '), 436, 556, 440)
  c.fillText(seed ? 'Plant this farm: ' + seed : site, 436, 594, 440)
  c.shadowBlur = 0
  const logo = 142
  c.drawImage(art.logo, 1014, 560, logo, (logo * art.logo.height) / art.logo.width)
}

export function drawCard(c: Context, art: Art, a: Achievement, details: CardDetails) {
  c.save()
  if (isRare(a)) goldenCard(c, art, a, details)
  else packetCard(c, art, a, details)
  c.restore()
}
