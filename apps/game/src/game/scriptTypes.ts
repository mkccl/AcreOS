import { constantValue, gearAliases, member, pythonValues } from './pythonValues.ts'
import type { FleetRole } from './machineExamples.ts'
import type { Language } from './language.ts'

// The two guest runtimes expose the same objects. Keep one set of signatures,
// using TypeScript spelling here and emitting snake_case for MicroPython.
const objects = {
  RowData: `
    index: number
    seed: Crop | null
    previous: Crop | null
    soil: string
    fertility: number
    weeds: boolean
    crates: number
    perennial: boolean
    readyDay: number
    pickBy: number | null
    needsWater: boolean
    frostSafe: boolean
    moisture: number
    care: string | null
    completed: number
    workMinutes: number`,
  Size: `
    rows: number
    columns: number
    tiles: number`,
  Field: `
    size: Size
    sections: number
    site: string
    remote: boolean
    index: number
    name: string
    rows: Row[]
    wide: boolean
    drill: boolean
    sensor: boolean
    irrigation: boolean
    cratesPerRow: number
    greenhouse: boolean
    hasRipe(crop?: Crop): boolean
    needsWater: boolean
    hasSoil: boolean
    hasTilled: boolean`,
  Position: `
    row: number | null
    column: number | null
    tile: string | null
    isRowStart: boolean
    isRowEnd: boolean
    isFirstRow: boolean
    isLastRow: boolean`,
  Spot: `
    number: number
    tool: Attachment | null
    machine: string | null
    isFree: boolean`,
  Parking: `
    all: Spot[]
    get(number: number): Spot`,
  Tractor: `
    spot: Spot | null
    isParked: boolean
    position: Position
    row: Row
    route: Direction[]
    routeMinutes: number
    tool: Attachment | null
    model: TractorModel
    fuel: number
    fuelPerPass: number
    attachMinutes: number
    passMinutes: number
    inGarage: boolean
    inField: boolean
    travelMinutes: number
    changeMinutes: number
    move(target: MoveDirection | Row | Spot): void
    attach(tool?: Attachment): void
    detach(tool?: Attachment): void
    shuttle(crop: Crop, count: number): void
    driveToField(): void
    park(spot?: Spot | number): void
    work(row?: Row, crop?: Crop): void
    workPair(row?: Row, crop?: Crop): void
    canWork(row?: Row, crop?: Crop, pair?: boolean): boolean
    cultivate(row: Row): void
    plant(row: Row, crop?: Crop): void
    harvest(row: Row): void
    fertilize(row: Row): void
    weed(row: Row): void
    clear(row: Row): void
    water(row: Row): void`,
  Weather: `
    season: string
    seasonDay: number
    year: number
    rainExpected: boolean
    rainMoisture: number
    forecast(daysAhead?: number): boolean`,
  Order: `
    buyer: Buyer
    needs: Needs
    reward: number
    due: number
    available: boolean
    recurring: boolean`,
  EventData: `
    day: number
    daysLeft: number`,
  Farm: `
    events: EventInfo[]
    eventTonight(kind: FarmEvent): boolean
    canDeliverRush: boolean
    deliverRush(): void
    upkeep: number
    discount(item: Item): number
    netToday: number
    farmCount: number
    localLeft: number
    haulLeft: number
    autoHaul: boolean
    demand(item: Item): number
    margin(crop: Crop): number
    localStock(crop: Crop): number
    haulLimit(crop: Crop): number
    sowingNeed(crop: Crop): number
    readyFor(buyer: Buyer): boolean
    setRoute(auto: boolean): void
    haul(crop: Crop, count: number): void
    collect(): void
    balance: number
    day: number
    season: number
    rules: Rule[]
    codeLimit: number | null
    hasRule(rule: Rule): boolean
    waterUse(crop: Crop): number
    minutesLeft: number
    storageLeft: number
    storagePercent: number
    buyer: Buyer | null
    supplied(buyer: Buyer): boolean
    hasComputer: boolean
    orders: Order[]
    canAccept(buyer: Buyer): boolean
    accept(buyer: Buyer): void
    cancel(): void
    canDeliver: boolean
    due: number | null
    inSeason(crop: Crop): boolean
    affordableRows(crop: Crop): number
    harvest(crop: Crop): void
    canPlant(crop: Crop): boolean
    expiringTonight(item: Item): number
    expires(crop: Crop): number | null
    stock(item: Item): number
    surplus(item: Item): number
    price(item: Item, daysAhead?: number): number
    need(item: Item): number
    shortage(crop: Crop): number
    sowBy(crop: Crop): number | null
    unlocked(item: Item): boolean
    truckLeft: number
    target(item: Item): number
    hasPlant(product: Product): boolean
    canBuild(product: Product): boolean
    build(product: Product): void
    shipLimit(crop: Crop): number
    ship(crop: Crop, batches: number): void
    inTransit(product: Product): number
    inputs(product: Product): number
    processing(product: Product): number
    space(product: Product): number
    processLimit(product: Product): number
    process(product: Product, batches: number): void
    sell(item: Item, count: number): void
    deliver(): void
    buy(item: Gear): void
    hasHarvester(crop: Crop): boolean
    canBuyHarvester(crop: Crop): boolean
    buyHarvester(crop: Crop): void
    expand(): void
    upgrade(): void
    sleep(days?: number): void
    wait(days?: number): void`,
  Memory: `
    get(key: string, fallback?: any): any
    set(key: string, value: any): void`,
  Fields: `
    get(index: number): FieldPlan
    all: FieldPlan[]`,
  FieldPlan: `
    index: number
    name: string
    scheduled: boolean
    priority: number
    runPlan(): boolean
    hasRipe(crop?: Crop): boolean
    needsWater: boolean
    hasSoil: boolean
    hasTilled: boolean`,
  Machines: `
    all: MachinePlan[]
    tractors: MachinePlan[]
    harvesters: MachinePlan[]
    tractor(name?: string): MachinePlan
    harvester(name: string): MachinePlan`,
  MachinePlan: `
    id: string
    model: string
    field: string | null
    scripts: string[]
    scriptIds: Record<string, string>
    kind: string
    name: string
    fuel: number
    minutesLeft: number
    run(script: string, crop?: Crop, at?: string): boolean`,
  Machine: `
    id: string
    name: string
    kind: string
    fuel: number
    tank: number
    minutesLeft: number
    metres: number`,
  Job: 'crop: Crop',
  Harvester: `
    spot: Spot | null
    isParked: boolean
    position: Position
    row: Row
    route: Direction[]
    routeMinutes: number
    model: string
    fuelPerPass: number
    passMinutes: number
    inGarage: boolean
    inField: boolean
    travelMinutes: number
    move(target: MoveDirection | Row | Spot): void
    driveToField(): void
    park(spot?: Spot | number): void
    work(row?: Row): void
    canWork(row?: Row): boolean
    crops: Crop[]
    fuel: number
    minutesLeft: number
    metres: number
    canHarvest(row: Row): boolean
    harvest(rows: Row | Row[]): boolean`,
}

const snake = (name: string) => name.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())
function pythonType(type: string): string {
  const builtins: Record<string, string> = {
    'Record<string, string>': 'dict[str, str]',
    Needs: 'dict[Item, int]',
    number: 'int',
    string: 'str',
    boolean: 'bool',
    any: 'Any',
    void: 'None',
    null: 'None',
  }
  if (type.includes(' | ')) return type.split(' | ').map(pythonType).join(' | ')
  if (type.endsWith('[]')) return 'list[' + pythonType(type.slice(0, -2)) + ']'
  return builtins[type] ?? type
}

function pythonMember(line: string, position: boolean) {
  const [, name, params, type] = /^(\w+)(?:\((.*)\))?: (.+)$/.exec(line)!
  // Position is serialized from the simulation unchanged in both runtimes.
  if (params === undefined) return (position ? name : snake(name)) + ': ' + pythonType(type)
  const args = ['self']
  if (params)
    for (const param of params.split(', ')) {
      const [key, value] = param.split(': ')
      args.push(
        snake(key.replace('?', '')) +
          ': ' +
          pythonType(value) +
          (key.endsWith('?') ? ' = ...' : ''),
      )
    }
  return 'def ' + snake(name) + '(' + args.join(', ') + ') -> ' + pythonType(type) + ': ...'
}

export function scriptTypes(
  language: Language,
  role?: FleetRole,
  fields: string[] = [],
  practice = false,
) {
  const py = language === 'python'
  const out = py ? ['from typing import Any, Literal', 'from enum import Enum'] : []
  for (const [group, ids] of Object.entries(pythonValues)) {
    const values = ids.filter(
      (id) =>
        !((role === 'tractor' || role === 'global') && group === 'Attachment' && id === 'harvester'),
    )
    // String enums keep a default argument or a list of crops typed as Crop.
    out.push(py ? 'class ' + group + '(str, Enum):' : 'declare enum ' + group + ' {')
    const entries = values.map((value) => [member(value), constantValue(group, value)])
    if (group === 'Gear') entries.push(...Object.entries(gearAliases))
    for (const [name, value] of entries)
      out.push('    ' + name + ' = ' + JSON.stringify(value) + (py ? '' : ','))
    if (!py) out.push('}')
  }
  out.push((py ? '' : 'type ') + 'Item = Crop | Product')
  // Only the items an order asks for are present.
  if (!py) out.push('type Needs = Partial<Record<Item, number>>')
  const directions = pythonValues.Direction.map((id) => JSON.stringify(id))
  out.push(
    py
      ? 'MoveDirection = Direction | Literal[' + directions.join(', ') + ']'
      : 'type MoveDirection = Direction | ' + directions.join(' | '),
  )
  for (const [name, text] of Object.entries(objects)) {
    const position = name === 'Position'
    out.push(
      py
        ? 'class ' + name + (position ? '(int)' : '') + ':'
        : 'type ' + name + ' = ' + (position ? 'number & ' : '') + '{',
    )
    const lines = text.trim().split(/\n\s*/)
    if (name === 'Fields') {
      for (const key of new Set(fields.map((f) => f.split(/\s+/)[0].toLowerCase())))
        if (/^[a-z]\w*$/.test(key) && !['get', 'all'].includes(key)) lines.push(key + ': FieldPlan')
    }
    for (let line of lines) {
      if (practice && name === 'Farm' && line.startsWith('harvest(')) continue
      if (name === 'Tractor') {
        if (role && line.startsWith('attach(')) line = 'attach(): void'
        if (role && line.startsWith('harvest(')) continue
        if (!role && /^(spot|isParked|detach)/.test(line)) continue
        if (!role) line = line.replace(' | Spot', '').replace('spot?: Spot | number', '')
      }
      if (
        role &&
        role !== 'global' &&
        (name === 'Farm' || name === 'Tractor') &&
        /^(sleep|wait|harvest)\(/.test(line)
      )
        continue
      const readonly = !line.includes('(') && !line.startsWith('priority:')
      out.push('    ' + (py ? pythonMember(line, position) : (readonly ? 'readonly ' : '') + line))
    }
    if (!py) out.push('}')
  }
  // Only rush orders have a crop, quantity and deadline.
  out.push(
    py
      ? `class _Rush(EventData):
    kind: Literal[FarmEvent.Rush]
    crop: Crop
    crates: int
    reward: int
    sow_by: int
class _WeatherEvent(EventData):
    kind: Literal[FarmEvent.Frost, FarmEvent.Gale]
    crop: None
    crates: None
    reward: None
    sow_by: None
EventInfo = _Rush | _WeatherEvent`
      : `type EventInfo = EventData & (
  | {readonly kind: FarmEvent.Rush, readonly crop: Crop, readonly crates: number, readonly reward: number, readonly sowBy: number}
  | {readonly kind: FarmEvent.Frost | FarmEvent.Gale, readonly crop: null, readonly crates: null, readonly reward: null, readonly sowBy: null}
)`,
  )
  // The planner only exposes a crop on growing and ripe rows. Narrow both
  // state and readiness so a guarded waterUse(row.crop) is type-safe.
  out.push(
    py
      ? `class _Empty(RowData):
    state: Literal[RowState.Soil, RowState.Tilled]
    is_ready: Literal[False]
    is_empty: Literal[True]
    crop: None
class _Growing(RowData):
    state: Literal[RowState.Growing]
    is_ready: Literal[False]
    is_empty: Literal[False]
    crop: Crop
class _Ripe(RowData):
    state: Literal[RowState.Ripe]
    is_ready: Literal[True]
    is_empty: Literal[False]
    crop: Crop
Row = _Empty | _Growing | _Ripe`
      : `type Row = RowData & (
  | {readonly state: RowState.Soil | RowState.Tilled, readonly isReady: false, readonly isEmpty: true, readonly crop: null}
  | {readonly state: RowState.Growing, readonly isReady: false, readonly isEmpty: false, readonly crop: Crop}
  | {readonly state: RowState.Ripe, readonly isReady: true, readonly isEmpty: false, readonly crop: Crop}
)`,
  )
  const globals = ['memory', 'field', 'farm', 'weather']
  if (role && role !== 'farm') globals.push('parking')
  if (!role || role === 'global' || role === 'tractor') globals.push('tractor')
  if (role === 'farm') globals.push('fields')
  if (role === 'global' || role === 'field') globals.push('machines')
  if (role === 'tractor' || role === 'harvester') globals.push('job', 'machine')
  if (role === 'harvester') globals.push('harvester')
  for (const key of globals) out.push((py ? '' : 'declare const ') + key + ': ' + member(key))
  if (py)
    out.push(
      'def use(name: str) -> None: ...',
      '__all__ = ' + JSON.stringify([...globals, ...Object.keys(pythonValues), 'use']),
    )
  else
    out.push(
      'declare function use(name: string): void',
      'declare function print(...values: unknown[]): void',
      'declare const console: { log: typeof print }',
    )
  return out.join('\n')
}
