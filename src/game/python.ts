import { parser } from '@lezer/python'
import { plan, type Farm, type Step } from './farm.ts'
export const library = `
from _bridge import _emit, _get
def _send(kind, value, line):
    error = _emit(kind, value, line)
    if error:
        raise ValueError(error)
class _Row:
    def __init__(self, i):
        self.index = i
    @property
    def state(self):
        return _get("state", self.index)
class _Field:
    @property
    def rows(self):
        return [_Row(i) for i in range(_get("count",0))]
class _Tractor:
    def attach(self, tool):
        _send("attach", str(tool), _line)
    def work(self, row):
        _send("work", str(row.index), _line)
class _Farm:
    def wait(self, days=1):
        _send("wait", str(days), _line)
    def expand(self):
        _send("expand", "", _line)
    def upgrade(self):
        _send("upgrade", "", _line)
    @property
    def balance(self):
        return _get("balance", 0)
    @property
    def day(self):
        return _get("day", 0)
def print(*words, sep=" "):
    _send("print", sep.join(str(x) for x in words), _line)
_line=0
def _mark(n):
    global _line
    _line=n
field=_Field()
tractor=_Tractor()
farm=_Farm()
`
export interface Runtime {
  registerJsModule(name: string, values: object): void
  runPython(code: string): unknown
}
export function compile(mp: Runtime, source: string, state: Farm) {
  if (!source.trim()) throw Error('Write a script or open an example first.')
  if (source.length > 12000) throw Error('Keep your script under 12,000 characters.')
  const steps: Step[] = []
  const lines = source.split('\n')
  const starts = new Map<number, number>()
  parser.parse(source).iterate({
    enter({ type, from, to }) {
      const name = type.name,
        word = source.slice(from, to)
      const line = source.slice(0, from).split('\n').length
      if (type.isError) throw Error('Line ' + line + ' · Check Python syntax and indentation.')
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
      if (name === 'ExpressionStatement' || name === 'AssignStatement' || name === 'UpdateStatement') {
        const prefix = source.slice(source.lastIndexOf('\n', from - 1) + 1, from)
        if (!prefix.trim()) starts.set(line, prefix.length)
      }
    },
  })
  // Keep physical line numbers intact in Python tracebacks.
  const code = lines
    .map((l, i) =>
      starts.has(i + 1) ? l.slice(0, starts.get(i + 1)) + '_mark(' + (i + 1) + '); ' + l.trimStart() : l,
    )
    .join('\n')
  let failure = ''
  mp.registerJsModule('_bridge', {
    _get: (what: string, i: number) =>
      what === 'state'
        ? state.rows[i]
        : what === 'count'
          ? state.rows.length
          : what === 'day'
            ? state.day
            : state.balance,
    _emit: (kind: Step['kind'], value: string, line: number) => {
      if (failure) return failure
      try {
        if (steps.length >= 300) throw Error('Script exceeds 300 commands.')
        const step = plan(state, kind, value, line)
        steps.push(step)
        state = step.state
      } catch (e) {
        failure = 'Line ' + line + ' · ' + (e as Error).message
      }
      return failure
    },
  })
  mp.runPython(library)
  try {
    mp.runPython(code)
  } catch (e) {
    const msg = String(e).trim(),
      line = msg.match(/line (\d+)/)
    throw Error(
      failure || (line ? 'Line ' + line[1] + ' · ' : '') + msg.split('\n').at(-1)?.slice(0, 200),
    )
  }
  if (failure) throw Error(failure)
  return steps
}
