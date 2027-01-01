import { clockTime, money, position, STEP_LENGTH, type Farm, type Field } from './farm.ts'
import { processing, productInfo, products } from './industry.ts'
import { estates } from './logistics.ts'
import { cropInfo, crops } from './market.ts'
import type { Clip } from './playback.ts'

// Playback commits every clip that ends at the same instant in one go, so the
// farm never stops between them. Inspect those actions as a single moment.
export function momentAt(clips: Clip[], index: number) {
  const { end } = clips[index]
  let first = index
  let last = index
  while (clips[first - 1]?.end === end) first--
  while (clips[last + 1]?.end === end) last++
  return { first, last }
}

// `was` is only set when the value changed.
export type Value = { label: string; now: string; was?: string }
export type Total = { label: string; now: string; change: number; difference?: string }

function place(field: Field) {
  if (field.last === -1) return 'Garage'
  if (field.last === 'entrance') return 'Entrance'
  const row = field.last + 1
  const rows = field.lastPair ? 'Rows ' + row + '–' + (row + 1) : 'Row ' + row
  return rows + ' · ' + position(field) * STEP_LENGTH + ' m'
}

const facts: [string, (field: Field) => string][] = [
  ['Time', (field) => clockTime(field.minutes)],
  ['Fuel', (field) => field.fuel + ' L'],
  ['Position', place],
]
export const factLabels = facts.map(([label]) => label)

// Read the farm from the clips' own snapshots. Nothing is planned again.
export function inspectPlan(farm: Farm, clips: Clip[], index: number) {
  const { first, last } = momentAt(clips, index)
  const before = clips[first - 1]?.step.state ?? farm
  const after = clips[last].step.state
  const moment = clips.slice(first, last + 1)
  function total(label: string, was: number, now: number, format: (n: number) => string): Total {
    const change = now - was
    return {
      label,
      now: format(now),
      change,
      difference: change ? (change < 0 ? '−' : '+') + format(Math.abs(change)) : undefined,
    }
  }
  const totals = [total('Balance', before.balance, after.balance, money)]
  // Keep the starter dashboard small. A stock that just fell to zero must
  // still be visible on the action that moved, consumed or sold it.
  function stock(label: string, was = 0, now = 0, always = false) {
    if (always || was || now) totals.push(total(label, was, now, String))
  }
  for (const crop of crops) {
    const name = cropInfo[crop].name
    const home = after.depots.length ? 'Home · ' + name : name
    stock(home, before.stock[crop], after.stock[crop], cropInfo[crop].unlock < 3)
    after.depots.forEach((depot, site) => {
      stock(estates[site].name + ' · ' + name, before.depots[site]?.stock[crop], depot.stock[crop])
    })
  }
  for (const id of products) {
    const start = before.plants[id]
    const end = after.plants[id]
    if (!end) continue
    const name = productInfo[id].name
    stock(name + ' in transit', start?.incoming, end.incoming)
    stock(name + ' inputs', start?.inputs, end.inputs)
    stock(name + ' processing', start && processing(start), processing(end))
    stock(name, start?.stock, end.stock)
  }
  return {
    first,
    last,
    day: after.day,
    previousDay: before.day,
    totals,
    fields: after.fields.flatMap((field, id) => {
      // One clock and pose per machine. Using just the first action hides
      // simultaneous passes on the same field and can show the wrong fuel.
      const active = moment.filter((c) => c.step.field === id)
      const machines = active.filter((c) => c.step.machineId)
      return (machines.length ? machines : [active[0]]).map((clip) => {
        const { vehicle, machineName } = clip?.step ?? {}
        const previous = vehicle?.from ?? before.fields[id]
        return {
          name: machineName ? field.name + ' · ' + machineName : field.name,
          active: !!clip,
          added: !previous,
          values: facts.map(([label, read]): Value => {
            const now = read(vehicle?.to ?? field)
            const was = previous && read(previous)
            return { label, now, was: was === now ? undefined : was }
          }),
        }
      })
    }),
  }
}

// Announce only what changed. The tables hold the rest.
export function describe({ totals, fields }: ReturnType<typeof inspectPlan>) {
  const changes = [
    ...totals.filter((t) => t.difference).map((t) => [t.label, t.now, t.difference].join(' ')),
    ...fields.flatMap(({ name, added, values }) => {
      const changed = values.filter((v) => added || v.was !== undefined).map((v) => v.now)
      return changed.length ? [name + ' ' + changed.join(', ')] : []
    }),
  ]
  return changes.length ? changes.join('. ') + '.' : 'Time, fuel, position and stock unchanged.'
}

// Arrow keys already move between radio buttons. Add jumps for long plans.
export function jump(key: string, index: number, count: number) {
  switch (key) {
    case 'Home':
      return 0
    case 'End':
      return count - 1
    case 'PageUp':
      return Math.max(0, index - 10)
    case 'PageDown':
      return Math.min(count - 1, index + 10)
  }
}
