import { parser } from '@lezer/python'
import {
  asCrop,
  IneligibleRow,
  MAX_CODE,
  needsWater,
  outstanding,
  nextPassMinutes,
  hasWide,
  tractors,
  plan,
  SHIFT_MINUTES,
  workRows,
  type Farm,
  type Program,
  type Step,
} from './farm.ts'
import { canDeliver, capacity, cropInfo, marketPrice, stored } from './market.ts'
import { member, pythonValues } from './pythonValues.ts'

// String-backed constants keep old saves and the bridge compatible. Give each
// script its own namespace instances, just like field, tractor and farm.
const namespaces = Object.entries(pythonValues)

export const library = `
from _bridge import _emit, _read, _start, _finish, _can_work
class _Constants:
    def __setattr__(self, name, value):
        raise AttributeError("Game constants are read-only.")
${namespaces
  .map(([name, ids]) =>
    [
      `class ${name}(_Constants):`,
      ...ids.map((id) => `    ${member(id)} = ${JSON.stringify(id)}`),
    ].join('\n'),
  )
  .join('\n')}
_line = 0
def _get(what, key=0):
    value = _read(what, key)
    if value is None:
        raise ValueError(_read("error", 0))
    return value
def _mark(n):
    global _line
    _line = n
def _send(kind, value="", crop=Crop.Wheat, pair=False):
    error = _emit(kind, str(value), _line, str(crop), pair)
    if error:
        raise ValueError(error)
class _Row:
    def __init__(self, i):
        self.index = i
    state = property(lambda self: _get("state", self.index))
    crop = property(lambda self: _get("crop", self.index) or None)
    ready_day = property(lambda self: _get("ready_day", self.index))
    is_ready = property(lambda self: self.state == RowState.Ripe)
    is_empty = property(lambda self: self.state in (RowState.Soil, RowState.Tilled))
    needs_water = property(lambda self: _get("dry", self.index))
    @property
    def moisture(self):
        if not _get("sensor"):
            raise ValueError("Buy a moisture sensor for this field to read row.moisture.")
        return _get("moisture", self.index)
class _Field:
    name = property(lambda self: _get("name"))
    index = property(lambda self: _get("index"))
    wide = property(lambda self: _get("wide"))
    sensor = property(lambda self: _get("sensor"))
    irrigation = property(lambda self: _get("irrigation"))
    greenhouse = property(lambda self: _get("greenhouse"))
    @property
    def rows(self):
        return [_Row(i) for i in range(_get("count"))]
class _Tractor:
    tool = property(lambda self: _get("tool"))
    model = property(lambda self: _get("model"))
    fuel = property(lambda self: _get("fuel"))
    fuel_per_pass = property(lambda self: _get("fuel_per_pass"))
    attach_minutes = property(lambda self: _get("attach_minutes"))
    pass_minutes = property(lambda self: _get("pass_minutes"))
    def attach(self, tool):
        _send("attach", tool)
    def work(self, row, crop=Crop.Wheat):
        _send("work", row.index, crop)
    def work_pair(self, row, crop=Crop.Wheat):
        _send("work", row.index, crop, True)
    def can_work(self, row, crop=Crop.Wheat, pair=False):
        return _can_work(row.index, str(crop), pair)
    def _use(self, tool, row, crop=Crop.Wheat):
        if self.tool != tool:
            self.attach(tool)
        self.work(row, crop)
    def cultivate(self, row):
        self._use(Attachment.Cultivator, row)
    def plant(self, row, crop=Crop.Wheat):
        if row.state == RowState.Soil:
            self.cultivate(row)
        self._use(Attachment.Seeder, row, crop)
    def harvest(self, row):
        self._use(Attachment.Harvester, row)
    def water(self, row):
        self._use(Attachment.Sprayer, row)
class _Farm:
    balance = property(lambda self: _get("balance"))
    day = property(lambda self: _get("day"))
    minutes_left = property(lambda self: _get("minutes_left"))
    storage_left = property(lambda self: _get("storage_left"))
    can_deliver = property(lambda self: _get("can_deliver"))
    due = property(lambda self: _get("due") or None)
    def stock(self, crop):
        return _get("stock", str(crop))
    def price(self, crop):
        return _get("price", str(crop))
    def need(self, crop):
        return _get("need", str(crop))
    def unlocked(self, crop):
        return _get("unlocked", str(crop))
    def sell(self, crop, count):
        _send("sell", count, crop)
    def deliver(self):
        _send("deliver")
    def buy(self, item):
        _send("buy", item)
    def expand(self):
        self.buy(Gear.Expand)
    def upgrade(self):
        self.buy(Gear.Turbo)
    def wait(self, days=1):
        if type(days) != int or not 1 <= days <= 30:
            raise ValueError("Wait between 1 and 30 days.")
        for day in range(days):
            _send("wait", 1)
            _morning()
def _print(*words, sep=" "):
    _send("print", sep.join(str(x) for x in words))
def _morning():
    original = _line
    for i in range(_get("fields")):
        source = _start(i)
        if not source:
            continue
        _mark(0)
        try:
            exec(source, _env())
        except Exception as e:
            import io, sys
            trace = io.StringIO()
            sys.print_exception(e, trace)
            _finish(trace.getvalue(), _line)
        else:
            _finish("", _line)
        _mark(original)
def _env():
    return {
        "field": _Field(), "tractor": _Tractor(), "farm": _Farm(), "print": _print, "_mark": _mark,
        ${namespaces.map(([name]) => `"${name}": ${name}()`).join(', ')}
    }
`

export interface Runtime {
  registerJsModule(name: string, values: object): void
  runPython(code: string): unknown
}
export type RunOptions = { fieldId?: number; programs?: Program[] }
const waitError = 'Daily scripts cannot call farm.wait(). Each runs once per morning.'
export function prepare(source: string, scheduled = false) {
  if (!source.trim()) throw Error('Write a script or open an example first.')
  if (source.length > MAX_CODE) throw Error('Keep your script under 12,000 characters.')
  const lines = source.split('\n')
  const starts = new Map<number, number>()
  let line = 1
  let nextLine = source.indexOf('\n')
  parser.parse(source).iterate({
    enter({ type, from, to }) {
      const name = type.name,
        word = source.slice(from, to)
      while (nextLine !== -1 && from > nextLine) {
        line++
        nextLine = source.indexOf('\n', nextLine + 1)
      }
      if (type.isError) throw Error('Line ' + line + ' · Check Python syntax and indentation.')
      if (scheduled && name === 'MemberExpression' && /^farm\s*\.\s*wait$/.test(word))
        throw Error('Line ' + line + ' · ' + waitError)
      if (
        name === 'ImportStatement' ||
        name === 'ClassDefinition' ||
        (['VariableName', 'PropertyName'].includes(name) &&
          /^_.|^(exec|eval|globals|locals|getattr|setattr|delattr|open|vars|help|dir|compile|breakpoint)$/.test(
            word,
          ))
      )
        throw Error(
          'Line ' + line + ' · Use the built-in farm API. Imports and system access are disabled.',
        )
      if (
        name === 'ExpressionStatement' ||
        name === 'AssignStatement' ||
        name === 'UpdateStatement'
      ) {
        const prefix = source.slice(source.lastIndexOf('\n', from - 1) + 1, from)
        if (!prefix.trim() || prefix.trimEnd().endsWith(':')) starts.set(line, prefix.length)
      }
    },
  })
  // Keep physical line numbers intact in Python tracebacks.
  return lines
    .map((text, i) => {
      const start = starts.get(i + 1)
      if (start === undefined) return text
      return text.slice(0, start) + '_mark(' + (i + 1) + '); ' + text.slice(start)
    })
    .join('\n')
}

// The innermost user frame also identifies failures inside if/for conditions,
// where no command has run yet. Skip the built-in farm helpers in <stdin>.
function scriptError(trace: string, fallbackLine = 0) {
  const frame = [...trace.matchAll(/File "<string>", line (\d+)/g)].at(-1)
  const line = frame?.[1] ?? fallbackLine
  const message = trace.trim().split('\n').at(-1)?.slice(0, 200) || 'Script failed.'
  return (line ? 'Line ' + line + ' · ' : '') + message
}

// Plan all commands before committing any. Each morning script has a fresh Python scope and
// a checkpoint, so a failed tractor cannot undo another tractor's passes or the day change.
export function compile(mp: Runtime, source: string, state: Farm, options: RunOptions = {}) {
  const code = prepare(source)
  const steps: Step[] = []
  const primary = options.fieldId ?? 0
  if (!state.fields[primary]) throw Error('Choose an owned field.')
  let fieldId = primary
  let readError = ''
  const commandLimit = 'Script exceeds 300 commands. Run fewer days at once.'
  let exceeded = false
  const manual = { refusal: '' }
  let morning: { program: Program; before: Farm; start: number; refusal: string } | undefined
  const prepared = new Map<Program, string>()
  function add(step: Step) {
    if (steps.length >= 300) {
      exceeded = true
      return
    }
    if (morning) step.program = morning.program.name
    steps.push(step)
    state = step.state
  }
  function finish(error: string, line: number) {
    if (!morning) return
    const { before, start, refusal } = morning
    const issue = error && scriptError(error, line)
    if (issue) {
      steps.length = start
      state = before
    }
    const blocked = refusal && !steps.slice(start).some((s) => s.kind === 'work')
    if (steps.length === start || blocked) {
      const text = issue || (blocked ? 'No passes · ' + refusal : 'No work this morning')
      add({ ...plan(state, 'notice', text, 0, fieldId), error: Boolean(issue || blocked) })
    }
    morning = undefined
    fieldId = primary
  }
  mp.registerJsModule('_bridge', {
    _read: (what: string, key: number | string) => {
      const field = state.fields[fieldId]
      const row = field.rows[Number(key)]
      try {
        switch (what) {
          case 'error':
            return readError
          case 'source':
            return code
          case 'fields':
            return state.fields.length
          case 'index':
            return field.id
          case 'count':
            return field.rows.length
          case 'name':
          case 'tool':
          case 'fuel':
          case 'sensor':
          case 'irrigation':
          case 'greenhouse':
            return field[what]
          case 'state':
          case 'moisture':
            return row[what]
          case 'crop':
            return row.crop ?? ''
          case 'ready_day':
            return row.readyDay
          case 'dry':
            return needsWater(row)
          case 'minutes_left':
            return SHIFT_MINUTES - field.minutes
          case 'pass_minutes':
            return nextPassMinutes(field)
          case 'model':
            return tractors[field.tractor].code
          case 'wide':
            return hasWide(field)
          case 'fuel_per_pass':
            return tractors[field.tractor].fuel
          case 'attach_minutes':
            return tractors[field.tractor].attach
          case 'day':
          case 'balance':
            return state[what]
          case 'storage_left':
            return capacity(state) - stored(state)
          case 'can_deliver':
            return canDeliver(state)
          case 'due':
            return state.contract?.due ?? 0
          case 'stock':
            return state.stock[asCrop(String(key))]
          case 'price':
            return marketPrice(asCrop(String(key)), state.day)
          case 'need':
            return outstanding(state, asCrop(String(key)))
          case 'unlocked':
            return state.served.length >= cropInfo[asCrop(String(key))].unlock
          default:
            throw Error('Unknown farm property.')
        }
      } catch (e) {
        // The bridge turns this into a catchable Python ValueError.
        readError = (e as Error).message
        return null
      }
    },
    _can_work: (i: number, crop: string, pair: boolean) => {
      try {
        workRows(state, state.fields[fieldId], i, asCrop(crop), pair)
        return true
      } catch (e) {
        if (e instanceof IneligibleRow) return false
        const run = morning ?? manual
        run.refusal ||= (e as Error).message
        return false
      }
    },
    _start: (id: number) => {
      const program = options.programs?.find((p) => p.fields.includes(id))
      if (!program || exceeded) return ''
      morning = { program, before: state, start: steps.length, refusal: '' }
      fieldId = id
      try {
        if (!prepared.has(program)) prepared.set(program, prepare(program.code, true))
        return prepared.get(program)!
      } catch (e) {
        finish((e as Error).message, 0)
        return ''
      }
    },
    _finish: finish,
    _emit: (kind: Step['kind'], value: string, line: number, crop: string, pair: boolean) => {
      if (exceeded) return commandLimit
      try {
        if (morning && kind === 'wait') throw Error(waitError)
        add(plan(state, kind, value, line, fieldId, crop, pair))
      } catch (e) {
        return (e as Error).message
      }
      return exceeded ? commandLimit : ''
    },
  })
  mp.runPython(library)
  try {
    // Only prepared code enters either execution scope. The bridge helpers stay private.
    mp.runPython('exec(_get("source"), _env())')
  } catch (e) {
    if (exceeded) throw Error(commandLimit)
    throw Error(scriptError(String(e)))
  }
  if (manual.refusal && !steps.some((s) => s.kind === 'work' && !s.program)) {
    add({ ...plan(state, 'notice', 'No passes · ' + manual.refusal, 0, primary), error: true })
  }
  if (exceeded) throw Error(commandLimit)
  return steps
}
