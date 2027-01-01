import { memo, useEffect, useRef } from 'react'
import { EditorState, Compartment, StateEffect, StateField } from '@codemirror/state'
import {
  EditorView,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  Decoration,
  drawSelection,
} from '@codemirror/view'
import {
  HighlightStyle,
  syntaxHighlighting,
  indentUnit,
  bracketMatching,
} from '@codemirror/language'
import { python, pythonLanguage } from '@codemirror/lang-python'
import { tags } from '@lezer/highlight'
import { history, defaultKeymap, historyKeymap, indentWithTab } from '@codemirror/commands'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  completeFromList,
  ifNotIn,
} from '@codemirror/autocomplete'
import { member, pythonValues } from './pythonValues.ts'

const namespaces = completeFromList(
  Object.keys(pythonValues).map((label) => ({ label, type: 'enum' })),
)
const gameCompletions = ifNotIn(['String', 'FormatString', 'Comment'], (context) => {
  const prefix = context.matchBefore(/\b\w+\.\w*$/)
  if (prefix) {
    const [name] = prefix.text.split('.')
    if (!Object.hasOwn(pythonValues, name)) return null
    const ids = pythonValues[name as keyof typeof pythonValues]
    return {
      from: prefix.from + name.length + 1,
      options: ids.map((id) => ({ label: member(id), type: 'enum' })),
      validFor: /^\w*$/,
    }
  }
  // Show the choices even if the player doesn't know the namespace yet.
  const name = context.matchBefore(/\.state\s*(?:==|!=)\s*$/)
    ? 'RowState'
    : context.matchBefore(/(?:\btractor\.attach\(\s*|\btractor\.tool\s*(?:==|!=)\s*)$/)
      ? 'Attachment'
      : null
  if (!name) return namespaces(context)
  return {
    from: context.pos,
    options: pythonValues[name].map((id) => ({ label: name + '.' + member(id), type: 'enum' })),
  }
})

const lineFx = StateEffect.define<number>()
const current = StateField.define({
  create: () => 0,
  update: (n, tr) => tr.effects.find((e) => e.is(lineFx))?.value ?? (tr.docChanged ? 0 : n),
})
const theme = HighlightStyle.define([
  { tag: tags.comment, color: '#829089', fontStyle: 'italic' },
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword], color: '#d7a6fa' },
  { tag: [tags.string], color: '#c0df8a' },
  { tag: [tags.number, tags.bool], color: '#f9ba78' },
  { tag: [tags.propertyName], color: '#8ed4f3' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: '#91d6f7' },
  { tag: [tags.operator, tags.bracket], color: '#c2cecc' },
])
const readOnly = new Compartment()
const config = (locked: boolean) => [
  EditorState.readOnly.of(locked),
  EditorView.editable.of(!locked),
]
export default memo(function Editor({
  code,
  change,
  locked,
  line,
}: {
  code: string
  change: (v: string) => void
  locked: boolean
  line: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  useEffect(() => {
    const v = new EditorView({
      parent: ref.current!,
      doc: code,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        drawSelection(),
        history(),
        indentUnit.of('    '),
        bracketMatching(),
        python(),
        pythonLanguage.data.of({ autocomplete: gameCompletions }),
        syntaxHighlighting(theme),
        EditorView.theme({}, { dark: true }),
        EditorView.contentAttributes.of({ 'aria-label': 'Python script', spellcheck: 'false' }),
        autocompletion(),
        closeBrackets(),
        keymap.of([
          ...closeBracketsKeymap,
          ...completionKeymap,
          // The game owns Mod-Enter for run/pause. CodeMirror would insert a blank line first.
          ...defaultKeymap.filter((binding) => binding.key !== 'Mod-Enter'),
          ...historyKeymap,
          indentWithTab,
        ]),
        readOnly.of(config(locked)),
        current,
        EditorView.decorations.of((view) => {
          const n = view.state.field(current)
          return n > 0 && n <= view.state.doc.lines
            ? Decoration.set([
                Decoration.line({ class: 'executing' }).range(view.state.doc.line(n).from),
              ])
            : Decoration.none
        }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) change(u.state.doc.toString())
        }),
      ],
    })
    editor.current = v
    return () => {
      v.destroy()
      editor.current = null
    }
  }, [])
  useEffect(() => {
    const v = editor.current!
    if (v.state.doc.toString() !== code)
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: code } })
  }, [code])
  useEffect(() => {
    editor.current!.dispatch({ effects: readOnly.reconfigure(config(locked)) })
  }, [locked])
  useEffect(() => {
    const v = editor.current!,
      n = line > 0 && line <= v.state.doc.lines ? line : 0
    v.dispatch({
      effects: [
        lineFx.of(n),
        ...(n ? [EditorView.scrollIntoView(v.state.doc.line(n).from, { y: 'nearest' })] : []),
      ],
    })
  }, [line])
  return <div ref={ref} className="editor" />
})
