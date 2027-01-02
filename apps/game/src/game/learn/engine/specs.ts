import { dice, shuffle } from '../../seeds.ts'
import { concepts, courseCrops, type Concept, type ExerciseSpec } from '../types.ts'

const countOf = (layout: number[], value: number) => layout.filter((n) => n === value).length

function valid({ concept, variant, crop, layout, target }: ExerciseSpec) {
  const within = (max: number) => layout.every((n) => n >= 0 && n <= max)
  const quota = target >= 2 && target <= 4
  switch (concept) {
    case 'loops':
      return crop === 'wheat' && target === 0 && within(0)
    case 'conditions':
      return (
        target === 0 &&
        within(variant ? 2 : 1) &&
        countOf(layout, 1) >= 2 &&
        layout.includes(0) &&
        (!variant || layout.includes(2))
      )
    case 'counters':
      return quota && within(1) && layout.includes(0) && countOf(layout, 1) > target
    case 'filters':
      return (
        target >= 0 &&
        target <= 2 &&
        within(variant ? 5 : 2) &&
        countOf(layout, target) >= 2 &&
        layout.some((n) => n < 3 && n !== target) &&
        (!variant || layout.includes(target + 3))
      )
    case 'sorting':
      return (
        crop === 'potato' &&
        (target === 2 || target === 3) &&
        within(5) &&
        !layout.includes(0) &&
        new Set(layout).size === layout.length
      )
    case 'while':
      return (
        crop === 'wheat' &&
        quota &&
        within(variant) &&
        countOf(layout, 0) > target &&
        (!variant || layout.slice(0, target).includes(1))
      )
  }
}

export function readSpec(value: unknown): ExerciseSpec | undefined {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== 5
  )
    return
  const { concept, variant, crop, layout, target } = value as ExerciseSpec
  if (
    !['concept', 'variant', 'crop', 'layout', 'target'].every((key) => Object.hasOwn(value, key)) ||
    !concepts.includes(concept) ||
    (variant !== 0 && variant !== 1) ||
    !courseCrops.includes(crop) ||
    !Number.isInteger(target) ||
    !Array.isArray(layout) ||
    layout.length < 4 ||
    layout.length > 10
  )
    return
  const spec = { concept, variant, crop, layout: [...layout], target }
  if (spec.layout.every(Number.isInteger) && valid(spec)) return spec
}

export function specId({ concept, variant, crop, target, layout }: ExerciseSpec) {
  return [concept, variant, crop, target, ...layout].join('-')
}

export function introSpec(concept: Concept): ExerciseSpec {
  const base = { concept, variant: 0, crop: 'wheat', target: 0 } as const
  switch (concept) {
    case 'loops':
      return { ...base, layout: [0, 0, 0, 0, 0, 0] }
    case 'conditions':
      return { ...base, crop: 'corn', layout: [1, 0, 1, 1, 0, 0] }
    case 'counters':
      return { ...base, crop: 'carrot', target: 3, layout: [0, 1, 1, 0, 1, 1] }
    case 'filters':
      return { ...base, crop: 'soybean', layout: [0, 1, 2, 1, 0, 2, 0] }
    case 'sorting':
      return { ...base, crop: 'potato', target: 2, layout: [2, 5, 1, 4, 3] }
    case 'while':
      return { ...base, target: 3, layout: [0, 0, 0, 0, 0, 0] }
  }
}

const copies = (count: number, value = 0): number[] => Array(count).fill(value)

export function generateSpecs(
  concept: Concept,
  variant: 0 | 1,
  seed: string,
  count: number,
): ExerciseSpec[] {
  const roll = dice(seed, concept + variant)
  const sizes = shuffle([4, 5, 6, 7, 8, 9, 10], roll)
  return Array.from({ length: count }, (_, i): ExerciseSpec => {
    const base = { concept, variant, target: 0, crop: 'wheat' } as const
    const crop = courseCrops[roll(courseCrops.length)]
    const target = 2 + roll(3)
    const size = sizes[i % sizes.length]
    const mix = (required: number[], max: number) =>
      shuffle(
        [
          ...required,
          ...Array.from({ length: Math.max(0, size - required.length) }, () => roll(max + 1)),
        ],
        roll,
      )
    switch (concept) {
      case 'loops':
        return { ...base, layout: copies(size) }
      case 'conditions':
        return { ...base, crop, layout: variant ? mix([1, 1, 2, 0], 2) : mix([1, 1, 0], 1) }
      case 'counters':
        return { ...base, crop, target, layout: mix([0, ...copies(target + 1, 1)], 1) }
      case 'filters': {
        const soil = roll(3)
        const required = [soil, soil, (soil + 1) % 3]
        if (variant) required.push(soil + 3)
        return { ...base, crop, target: soil, layout: mix(required, variant ? 5 : 2) }
      }
      case 'sorting':
        return {
          ...base,
          crop: 'potato',
          target: 2 + roll(2),
          layout: shuffle([1, 2, 3, 4, 5], roll).slice(0, 4 + roll(2)),
        }
      case 'while': {
        const layout = copies(Math.max(size, target + 1 + variant))
        if (variant) layout[roll(target)] = 1
        return { ...base, target, layout }
      }
    }
  })
}

// Build contrasting pairs deliberately. In particular, two disjoint sets of
// eligible rows rule out *any* fixed choice of N rows for a planting quota.
export function hiddenSpecs(spec: ExerciseSpec): ExerciseSpec[] {
  const { concept, variant, target } = spec
  const field = (layout: number[], n = target) => ({ ...spec, layout, target: n })
  function alternatives(): ExerciseSpec[] {
    switch (concept) {
      case 'loops':
        return [4, 10, 7].map((n) => field(copies(n)))
      case 'conditions': {
        const extra = variant ? [2] : []
        return [
          field([0, 1, ...extra, 0, 1]),
          field([1, 0, 1, 0, 1, ...extra]),
          field([0, 0, ...extra, 1, 1, 1, 1]),
        ]
      }
      case 'counters': {
        const open = copies(target + 1, 1)
        const busy = copies(target + 1)
        return [
          field([...open, ...busy]),
          field([...busy, ...open]),
          field(open.flatMap(() => [1, 0])),
        ]
      }
      case 'filters': {
        const other = (target + 1) % 3
        const occupied = variant ? target + 3 : (target + 2) % 3
        return [
          field([target, other, target, occupied]),
          field([occupied, target, other, target, target]),
          field([other, occupied, target, target, other, target, target]),
        ]
      }
      case 'sorting':
        // Drop a different extreme so a fixed yield threshold cannot stand in for ranking.
        return [field([1, 4, 2, 3]), field([5, 2, 4, 3]), field([2, 3, 1, 5, 4])]
      case 'while':
        return [2, 3, 4]
          .filter((n) => n !== target)
          .map((n) => {
            const rows = copies(10 - n)
            if (variant) rows[n - 2] = 1
            return field(rows, n)
          })
    }
  }
  return alternatives().filter((next) => specId(next) !== specId(spec))
}
