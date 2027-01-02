import { member, pythonValues } from './pythonValues.ts'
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
  Tractor: `
    position: Position
    row: Row
    route: Direction[]
    routeMinutes: number
    tool: Attachment
    model: TractorModel
    fuel: number
    fuelPerPass: number
    attachMinutes: number
    passMinutes: number
    inGarage: boolean
    inField: boolean
    travelMinutes: number
    changeMinutes: number
    move(target: Direction | Row): void
    attach(tool: Attachment): void
    shuttle(crop: Crop, count: number): void
    driveToField(): void
    park(): void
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
    rainMoisture: number`,
  EventInfo: `
    kind: FarmEvent
    day: number
    daysLeft: number
    crop: Crop | null
    crates: number | null
    reward: number | null
    sowBy: number | null`,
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
    canAccept(buyer: Buyer): boolean
    accept(buyer: Buyer): void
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
    expand(): void
    upgrade(): void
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
    runPlan(): boolean`,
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
    number: 'int',
    string: 'str',
    boolean: 'bool',
    any: 'Any',
    void: 'None',
    null: 'None',
  }
  if (type.includes(' | ')) return type.split(' | ').map(pythonType).join(' | ')
  if (type.endsWith('[]')) return 'list[' + pythonType(type.slice(0, -2)) + ']'
  return builtins[type] ?? (Object.hasOwn(pythonValues, type) ? type + 'Value' : type)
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

export function scriptTypes(language: Language, role?: FleetRole, fields: string[] = []) {
  const py = language === 'python'
  const out = py ? ['from typing import Any, Literal'] : []
  for (const [group, ids] of Object.entries(pythonValues)) {
    const values = ids.filter(
      (id) => !(role === 'tractor' && group === 'Attachment' && id === 'harvester'),
    )
    const literals = values.map((value) => JSON.stringify(value))
    if (py) {
      out.push(group + 'Value = Literal[' + literals.join(', ') + ']', 'class ' + group + ':')
      values.forEach((value, i) =>
        out.push('    ' + member(value) + ': Literal[' + literals[i] + ']'),
      )
    } else {
      out.push('type ' + group + ' = ' + literals.join(' | '), 'declare const ' + group + ': {')
      values.forEach((value, i) => out.push('  readonly ' + member(value) + ': ' + literals[i]))
      out.push('}')
    }
  }
  out.push(py ? 'Item = CropValue | ProductValue' : 'type Item = Crop | Product')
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
    for (const line of lines) {
      if (
        role &&
        role !== 'global' &&
        (name === 'Farm' || name === 'Tractor') &&
        /^(wait|harvest)\(/.test(line)
      )
        continue
      const readonly = !line.includes('(') && !line.startsWith('priority:')
      out.push('    ' + (py ? pythonMember(line, position) : (readonly ? 'readonly ' : '') + line))
    }
    if (!py) out.push('}')
  }
  // The planner only exposes a crop on growing and ripe rows. Narrow both
  // state and readiness so a guarded waterUse(row.crop) is type-safe.
  out.push(
    py
      ? `class _Empty(RowData):
    state: Literal["soil", "tilled"]
    is_ready: Literal[False]
    is_empty: Literal[True]
    crop: None
class _Growing(RowData):
    state: Literal["growing"]
    is_ready: Literal[False]
    is_empty: Literal[False]
    crop: CropValue
class _Ripe(RowData):
    state: Literal["ripe"]
    is_ready: Literal[True]
    is_empty: Literal[False]
    crop: CropValue
Row = _Empty | _Growing | _Ripe`
      : `type Row = RowData & (
  | {readonly state: "soil" | "tilled", readonly isReady: false, readonly isEmpty: true, readonly crop: null}
  | {readonly state: "growing", readonly isReady: false, readonly isEmpty: false, readonly crop: Crop}
  | {readonly state: "ripe", readonly isReady: true, readonly isEmpty: false, readonly crop: Crop}
)`,
  )
  const globals = ['memory', 'field', 'farm', 'weather']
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
