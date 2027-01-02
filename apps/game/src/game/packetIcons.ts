// Pixel icons the game had no artwork for. Letters are colors, dots are empty, and an
// outline is added around the shape.
const INK = '#0e1023'
const colors: Record<string, string> = {
  w: '#fff7db',
  g: '#c3cbdc',
  d: '#7d88a6',
  k: '#262b4d',
  y: '#ffd24f',
  Y: '#fff3a5',
  o: '#d98a22',
  r: '#e5402f',
  R: '#a3261c',
  b: '#3f86c6',
  B: '#2a5c94',
  c: '#a9dcf5',
  n: '#a5693a',
  N: '#6f4223',
  l: '#7cc043',
  L: '#4c8538',
}
const maps = {
  trophy: `
..yyyyyyyyyy..
yyyYYyyyyooyyy
y.yYyyyyyyo..y
y.yYyyyyyyo..y
yyyYyyyyyyoyyy
..yYyyyyyyo...
...yYyyyyo....
....yyyyo.....
.....yyo......
......yo......
......yo......
....yyyyoo....
...NnnnnnnN...
...NnnnnnnN...`,
  umbrella: `
.......y........
.....rrwwrr.....
...rrrwwwwrrr...
..rrrrwwwwrrrR..
.rrrrwwwwwwrrrR.
.rrrrwwwwwwrrrR.
rrrrrwwwwwwrrrRR
r..rr..ww..rr..R
.......nN.......
.......nN.......
.......nN.......
.......nN..n....
.......nN..n....
........nnn.....`,
  disk: `
bbbbbbbbbbbb..
bbgggggkkgbbb.
bbgggggkkgbbbb
bbgggggkkgbbbb
bbgggggggggbbb
bbbbbbbbbbbbbb
bBbbbbbbbbbbBb
bbwwwwwwwwwwbb
bbwddddddddwbb
bbwwwwwwwwwwbb
bbwdddddwwwwbb
bbwwwwwwwwwwbb
bbwwwwwwwwwwbb
BBBBBBBBBBBBBB`,
  gale: `
..gggwwwwwwwww..
.gwwwwwwwwwwwww.
..dddgggggggg...
...ggwwwwwwwww..
....gwwwwwwww...
......dddggg....
.....gwwwwww....
......gwwwww....
.......ddg......
......gwwww.....
.......gww......
........dg......
.......gww......
........g.......`,
  river: `
llllllllccbbblll
lLlllllccbbbblll
llllllccbbbbllLl
lllllccbbbbBllll
NNNNNNNNNNNNNNNN
nnnnnnnnnnnnnnnn
NnnNnnNnnNnnNnnN
nnnnnnnnnnnnnnnn
NNNNNNNNNNNNNNNN
lllcbbbbBlllllll
llcbbbbBlllllLll
lccbbbbBllllllll
lcbbbbBllLllllll
ccbbbBllllllllll`,
  chart: `
ww..............
ww.rr...........
ww.rrr..........
ww..rrr..rr.....
ww...rrrrrrr....
ww....rrr.rrr...
ww.....r...rrr..
ww..........rrr.
ww.......r...rrr
ww.......rr..rrr
ww.......rrrrrrr
ww........rrrrrr
wwwwwwwwwwwwwwww
wwwwwwwwwwwwwwww`,
  shield: `
yyyyyyyyyyyyyy
ybbbbbbbbbbbBo
ybbbbbbbbbbwBo
ybbbbbbbbbwwBo
ybbbbbbbbwwbBo
ybwbbbbbwwbbBo
ybwwbbbwwbbbBo
ybbwwbwwbbbbBo
.ybbwwwbbbbBo.
.ybbbwbbbbbBo.
..ybbbbbbbBo..
...ybbbbbBo...
....ybbbBo....
.....yooo.....`,
  coins: `
..........YYYY..
.........YyyyyY.
.........oyyyyo.
.........YooooY.
.....YYYYoyyyyo.
....YyyyyYooooY.
....oyyyyoyyyyo.
....YooooYooooY.
YYYYoyyyyoyyyyo.
yyyyYooooYooooY.
yyyyoyyyyoyyyyo.
ooooYooooYooooY.
yyyyoyyyyoyyyyo.
ooooooooooooooo.`,
}
export type IconName = keyof typeof maps | 'snowflake' | 'clock'

export function pixelIcon(name: IconName): HTMLCanvasElement {
  const cells = name === 'snowflake' ? snowflake() : name === 'clock' ? clock() : parse(maps[name])
  const width = Math.max(...Array.from(cells.keys(), (key) => key % 64)) + 2
  const height = Math.max(...Array.from(cells.keys(), (key) => Math.floor(key / 64))) + 2
  const canvas = document.createElement('canvas')
  // Whole multiples keep every pixel sharp when the packet scales the icon.
  const scale = 10
  canvas.width = width * scale
  canvas.height = height * scale
  const c = canvas.getContext('2d')!
  const fill = (key: number, color: string) => {
    c.fillStyle = color
    c.fillRect((key % 64) * scale, Math.floor(key / 64) * scale, scale, scale)
  }
  for (const key of cells.keys()) for (const near of [-1, 1, -64, 64]) fill(key + near, INK)
  for (const [key, color] of cells) fill(key, color)
  return canvas
}

// One number per cell, 64 to a row, leaving a free cell on every side for the outline.
const cell = (x: number, y: number) => (y + 1) * 64 + x + 1

function parse(map: string) {
  const cells = new Map<number, string>()
  map
    .trim()
    .split('\n')
    .forEach((line, y) =>
      [...line].forEach((letter, x) => {
        if (letter !== '.') cells.set(cell(x, y), colors[letter])
      }),
    )
  return cells
}

function snowflake() {
  const cells = new Map<number, string>()
  const [middle, reach] = [9, 9]
  const spokes = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ]
  const dot = (x: number, y: number, color: string) => cells.set(cell(middle + x, middle + y), color)
  for (const [dx, dy] of spokes)
    for (const side of [-1, 1]) {
      const long = dx && dy ? reach - 3 : reach
      for (let i = 0; i <= long; i++) dot(dx * i * side, dy * i * side, i > long - 3 ? '#fff7db' : '#a9dcf5')
      if (dx && dy) continue
      for (const n of [1, 2])
        for (const turn of [-1, 1])
          dot((dx * (4 + n) + dy * n * turn) * side, (dy * (4 + n) + dx * n * turn) * side, '#fff7db')
    }
  return cells
}

function clock() {
  const cells = new Map<number, string>()
  const middle = 8
  for (let y = 0; y <= 16; y++)
    for (let x = 0; x <= 16; x++) {
      const distance = Math.hypot(x - middle, y - middle)
      if (distance < 8.5) cells.set(cell(x, y + 2), distance < 6.3 ? '#fff7db' : '#e5402f')
    }
  for (const x of [6, 7, 8, 9, 10]) cells.set(cell(x, 0), '#a3261c')
  for (let i = 0; i < 5; i++) cells.set(cell(middle, middle + 2 - i), '#262b4d')
  for (let i = 1; i < 4; i++) cells.set(cell(middle + i, middle + 2 + i), '#262b4d')
  for (const [x, y] of [
    [8, 2],
    [14, 8],
    [8, 14],
    [2, 8],
  ])
    cells.set(cell(x, y + 2), '#a3261c')
  return cells
}
