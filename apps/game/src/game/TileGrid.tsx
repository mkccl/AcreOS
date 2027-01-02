import {
  memo,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { Grid3X3 } from 'lucide-react'
import { SECTIONS, STEP_LENGTH, tileLabel } from './farm'
import { badgeColumn, highlightedRows } from './rowHighlights'
import type { useSimulation } from './useSimulation'
import './tile-grid.css'

type Tile = { row: number; col: number }
const columns = Array.from({ length: SECTIONS }, (_, i) => i)
const hint = 'Tap a tile or use the arrow keys to inspect its row and column. Escape clears it.'

// Keep the numbers upright, including when the player orbits the field.
function align(group: SVGGElement, m: DOMMatrix, entrance: boolean) {
  group.setAttribute('transform', m.toString())
  m.e = m.f = 0
  const across = Math.hypot(m.a, m.b)
  const down = Math.hypot(m.c, m.d)
  const scale = Math.min(1, across / 22, down / 18)
  group.style.setProperty('--upright', m.inverse().scale(scale).toString())
  // Leave the tractor visible on the headland, or further back at the entrance.
  const offset = entrance ? 0.75 : 0.9 + (16 * scale) / across
  group.style.setProperty('--row-offset', `${-Math.min(offset, 62 / across)}px`)
  group.style.setProperty('--col-offset', `${-Math.min(0.65, 16 / down)}px`)
  group.classList.toggle('compactLabels', across < 32 || down < 24)
  group.classList.toggle('closeGrid', Math.min(across, down) > 90)
}

// Slide each badge along its row so its number stays on screen in close-up.
function alignHighlights(group: SVGGElement, transform: number[]) {
  // Measure before writing so camera movement does not force another layout.
  const { clientWidth, clientHeight } = group.ownerSVGElement!
  const m = new DOMMatrix(transform)
  group.setAttribute('transform', m.toString())
  m.e = m.f = 0
  const scale = Math.min(1, Math.max(0.7, Math.hypot(m.c, m.d) / 24))
  group.style.setProperty('--upright', m.inverse().scale(scale).toString())
  for (const badge of group.querySelectorAll<SVGGElement>('[data-row]')) {
    const y = Number(badge.dataset.row) - 0.5
    const x = badgeColumn(transform, y, clientWidth, clientHeight)
    badge.setAttribute('transform', `translate(${x} ${y})`)
  }
}

// In close-up both numbered edges can be outside the camera.
const GridLines = memo(function GridLines({ rows }: { rows: number }) {
  const indices = Array.from({ length: rows }, (_, i) => i)
  const lines = [
    ...[...columns, SECTIONS].map((i) => `M${i} 0V${rows}`),
    ...[...indices, rows].map((i) => `M0 ${i}H${SECTIONS}`),
  ].join(' ')
  return (
    <>
      <path d={lines} className="tileEdge" />
      <path d={lines} />
      <g className="tileNames">
        {indices.map((row) =>
          columns.map((col) => (
            <g key={row + '-' + col} transform={`translate(${col + 0.5} ${row + 0.82})`}>
              <text>{tileLabel(row, col)}</text>
            </g>
          )),
        )}
      </g>
    </>
  )
})

function axisLabel(axis: 'R' | 'C', i: number, active: boolean) {
  const row = axis === 'R'
  return (
    <g key={axis + i} transform={row ? `translate(0 ${i + 0.5})` : `translate(${i + 0.5} 0)`}>
      <g className={row ? 'rowLabel' : 'colLabel'} data-active={active}>
        <rect x="-15" y="-10" width="30" height="20" rx="5" />
        <text y="4">
          {axis}
          {i + 1}
        </text>
      </g>
    </g>
  )
}

export function useTileGrid(
  { field, grid, changeView, pickVehicle, sceneReady, fallback }: ReturnType<typeof useSimulation>,
  coachRows?: readonly number[],
) {
  const [enabled, setEnabled] = useState(false)
  const [picked, setPicked] = useState<Tile>()
  const [hovered, setHovered] = useState<Tile>()
  const plane = useRef<SVGGElement>(null)
  const highlights = useRef<SVGGElement>(null)
  const down = useRef<{ x: number; y: number }>(null)
  const rows = field.rows.length
  const tile = hovered ?? picked
  const entrance = field.last === 'entrance'
  const marked = sceneReady && !fallback ? highlightedRows(coachRows, rows) : []
  const markedKey = marked.join()

  useLayoutEffect(() => {
    setPicked(undefined)
    setHovered(undefined)
  }, [field.id, rows])

  useLayoutEffect(() => {
    if (!enabled && !markedKey) return
    // Keep camera updates off React's render path during playback. The world
    // has one projection listener, so the grid and row highlights share it.
    let last: number[] = []
    grid((transform) => {
      if (transform.every((n, i) => n === last[i])) return
      last = transform
      setHovered(undefined)
      if (highlights.current) alignHighlights(highlights.current, transform)
      if (plane.current) align(plane.current, new DOMMatrix(transform), entrance)
    })
    return () => grid()
  }, [enabled, grid, entrance, markedKey])

  function locate(event: PointerEvent) {
    const matrix = plane.current?.getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    const col = Math.floor(point.x)
    const row = Math.floor(point.y)
    if (col >= 0 && col < SECTIONS && row >= 0 && row < rows) return { row, col }
  }

  function navigate(event: KeyboardEvent) {
    if (!enabled || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    let { row, col } = tile ?? { row: 0, col: 0 }
    // With no selection, the first arrow starts at R1 C1.
    const step = tile ? 1 : 0
    switch (event.key) {
      case 'Escape':
        if (tile) {
          event.preventDefault()
          setHovered(undefined)
          setPicked(undefined)
        }
        return
      case 'Home':
        col = 0
        break
      case 'End':
        col = SECTIONS - 1
        break
      case 'ArrowUp':
        row -= step
        break
      case 'ArrowDown':
        row += step
        break
      case 'ArrowLeft':
        col -= step
        break
      case 'ArrowRight':
        col += step
        break
      default:
        return
    }
    event.preventDefault()
    setHovered(undefined)
    row = Math.min(rows - 1, Math.max(0, row))
    col = Math.min(SECTIONS - 1, Math.max(0, col))
    setPicked({ row, col })
    const group = plane.current!
    const svg = group.ownerSVGElement!
    const center = new DOMPoint(col + 0.5, row + 0.5).matrixTransform(group.getCTM()!)
    if (center.x < 0 || center.x > svg.clientWidth || center.y < 0 || center.y > svg.clientHeight)
      changeView('overview')
  }

  return {
    enabled,
    controls: {
      onPointerMoveCapture(event: PointerEvent) {
        const start = down.current
        if (start) {
          // Intercept tap jitter before MapControls handles pointermove on document.
          if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) {
            event.stopPropagation()
            return
          }
          down.current = null
        }
        if (!enabled || event.buttons || event.pointerType === 'touch') return
        const next = locate(event)
        if (next?.col !== hovered?.col || next?.row !== hovered?.row) setHovered(next)
      },
      onPointerLeave: () => setHovered(undefined),
      onPointerDown(event: PointerEvent) {
        down.current =
          event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY } : null
        setHovered(undefined)
      },
      onPointerUp(event: PointerEvent) {
        const start = down.current
        down.current = null
        if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 6) return
        if (pickVehicle(event.clientX, event.clientY) || !enabled) return
        const next = locate(event)
        setPicked(next?.row === picked?.row && next?.col === picked?.col ? undefined : next)
      },
      onPointerCancel: () => {
        down.current = null
      },
      ...(enabled && { tabIndex: 0, 'aria-description': hint, onKeyDown: navigate }),
    },
    button: (
      <button
        className="gridToggle"
        aria-label="Tile grid"
        aria-description={hint}
        title="Tile grid · Inspect rows and columns"
        aria-pressed={enabled}
        onKeyDown={navigate}
        onClick={(event) => {
          if (!enabled) changeView('overview')
          setPicked(!enabled && !event.detail ? { row: 0, col: 0 } : undefined)
          setHovered(undefined)
          setEnabled(!enabled)
        }}
      >
        <Grid3X3 />
        Grid
      </button>
    ),
    highlights: marked.length > 0 && (
      <svg
        className="rowHighlights"
        role="img"
        aria-label={`Highlighted in ${field.name}: row ${marked.join(', row ')}`}
      >
        <g ref={highlights}>
          {marked.map((row) => (
            <g key={row}>
              {['rowShade', 'rowGlow'].map((name) => (
                <rect
                  key={name}
                  className={name}
                  x="0"
                  y={row - 0.95}
                  width={SECTIONS}
                  height="0.9"
                />
              ))}
            </g>
          ))}
          {/* Keep every number above neighbouring strips. */}
          {marked.map((row) => (
            <g key={row} data-row={row}>
              <g className="rowBadge">
                <path d="M-16-12H16V-9H19V9H16V12H-16V9H-19V-9H-16Z" />
                <text y="5">R{row}</text>
              </g>
            </g>
          ))}
        </g>
      </svg>
    ),
    overlay: enabled && (
      <>
        <svg className="tileGrid" aria-hidden="true">
          <g ref={plane}>
            <GridLines rows={rows} />
            {tile && <rect className="tileFocus" x={tile.col} y={tile.row} width="1" height="1" />}
            {columns.map((i) => axisLabel('C', i, tile?.col === i))}
            {field.rows.map((_, i) => axisLabel('R', i, tile?.row === i))}
          </g>
        </svg>
        <output className="glass tileReadout" aria-live={hovered ? 'off' : 'polite'}>
          {tile ? (
            <>
              <b>
                Row {tile.row + 1} · Col {tile.col + 1}
              </b>
              <span>
                {tile.col * STEP_LENGTH}–{(tile.col + 1) * STEP_LENGTH} m
              </span>
            </>
          ) : (
            'Select a tile'
          )}
        </output>
      </>
    ),
  }
}
