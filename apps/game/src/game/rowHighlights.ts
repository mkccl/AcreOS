import { SECTIONS } from './farm.ts'

/** Valid one-based row numbers, in field order and without repeats. */
export function highlightedRows(rows: readonly number[] | undefined, count: number) {
  return [...new Set(rows)]
    .filter((row) => Number.isInteger(row) && row >= 1 && row <= count)
    .sort((a, b) => a - b)
}

/**
 * Column for a row's badge: just inside the row's left end, or the nearest
 * point along the row that is clear of the screen edges and the HUD.
 * `transform` is the affine field-to-screen matrix, `y` the row's centre.
 */
export function badgeColumn(
  [a, b, c, d, e, f]: number[],
  y: number,
  width: number,
  height: number,
) {
  const start = Math.min(SECTIONS / 2, 26 / Math.hypot(a, b))
  const x0 = c * y + e
  const y0 = d * y + f
  function clip(left: number, top: number, right: number, bottom: number) {
    let from = start
    let to = SECTIONS - start
    for (const [origin, slope, min, max] of [
      [x0, a, left, right],
      [y0, b, top, bottom],
    ]) {
      if (Math.abs(slope) < 1e-6) {
        if (origin < min || origin > max) return
        continue
      }
      const p = (min - origin) / slope
      const q = (max - origin) / slope
      from = Math.max(from, Math.min(p, q))
      to = Math.min(to, Math.max(p, q))
    }
    if (from <= to) return from
  }
  return (
    clip(
      width * 0.2,
      Math.min(110, height * 0.2),
      width * 0.9,
      height - Math.min(140, height * 0.25),
    ) ??
    clip(20, 14, width - 20, height - 14) ??
    start
  )
}
