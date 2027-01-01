import { StateEffect, StateField, type ChangeDesc, type Text } from '@codemirror/state'
import { gutter, GutterMarker, keymap, EditorView } from '@codemirror/view'

export function moveBreakpoints(lines: number[], changes: ChangeDesc, before: Text, after: Text) {
  const mapped = new Set<number>()
  for (const n of lines) {
    const line = before.line(n)
    const start = changes.mapPos(line.from, 1)
    if (line.to > line.from && start === changes.mapPos(line.to, -1)) continue
    mapped.add(after.lineAt(start).number)
  }
  return [...mapped]
}
export const setPoints = StateEffect.define<number[]>()
export const points = StateField.define<number[]>({
  create: () => [],
  update(lines, tr) {
    const set = tr.effects.find((e) => e.is(setPoints))
    if (set) return set.value
    return tr.docChanged ? moveBreakpoints(lines, tr.changes, tr.startState.doc, tr.newDoc) : lines
  },
})
function toggle(view: EditorView, pos: number) {
  if (view.state.readOnly) return true
  const n = view.state.doc.lineAt(pos).number
  const lines = view.state.field(points)
  view.dispatch({
    effects: [
      setPoints.of(lines.includes(n) ? lines.filter((i) => i !== n) : [...lines, n]),
      EditorView.announce.of(
        'Breakpoint ' + (lines.includes(n) ? 'removed' : 'set') + ' on line ' + n,
      ),
    ],
  })
  return true
}
class Dot extends GutterMarker {
  active: boolean
  constructor(active: boolean) {
    super()
    this.active = active
  }
  toDOM() {
    const span = document.createElement('span')
    span.textContent = '●'
    span.className = this.active ? 'enabled' : ''
    span.title = (this.active ? 'Remove' : 'Set') + ' breakpoint (F9)'
    return span
  }
}
const on = new Dot(true),
  off = new Dot(false)
export const breakpointGutter = [
  points,
  gutter({
    class: 'cm-breakpoints',
    lineMarker: (view, line) =>
      view.state.field(points).includes(view.state.doc.lineAt(line.from).number) ? on : off,
    lineMarkerChange: (u) => u.startState.field(points) !== u.state.field(points),
    domEventHandlers: { mousedown: (view, line) => toggle(view, line.from) },
  }),
  keymap.of([{ key: 'F9', run: (view) => toggle(view, view.state.selection.main.head) }]),
]
