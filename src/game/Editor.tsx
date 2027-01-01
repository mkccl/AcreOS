import { javascript, localCompletionSource as tsLocals } from '@codemirror/lang-javascript'
import { memo, useEffect, useRef } from 'react'
import { EditorState, Compartment, Prec, StateEffect, StateField } from '@codemirror/state'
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
import { python, localCompletionSource as pythonLocals } from '@codemirror/lang-python'
import { tags } from '@lezer/highlight'
import { history, defaultKeymap, historyKeymap, indentWithTab } from '@codemirror/commands'
import {
  type CompletionSource,
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
} from '@codemirror/autocomplete'
import { languages, type Language } from './language'
import { gameCompletions, valueContext } from './gameCompletions.ts'
import { farmCompletions, rowArgument } from './completions'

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
  language,
  code,
  change,
  locked,
  line,
  onReady,
}: {
  language: Language
  code: string
  change: (v: string) => void
  locked: boolean
  line: number
  onReady: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  useEffect(() => {
    const syntax = language === 'python' ? python() : javascript({ typescript: true })
    // Keep local names in argument lists, but drop unrelated keywords and built-ins.
    const localSource = language === 'python' ? pythonLocals : tsLocals
    const native = EditorState.create({ extensions: [syntax] })
      .languageDataAt<CompletionSource>('autocomplete', 0)
      .map<CompletionSource>((source) => (context) => {
        if (context.matchBefore(/\.\w*$/)) return null
        const row = rowArgument(context)
        if (source === localSource) {
          const locals = localSource(context)
          if (!row || !locals) return locals
          return { ...locals, options: locals.options.filter((option) => option.label !== row) }
        }
        return row || valueContext(context) ? null : source(context)
      })
    const v = new EditorView({
      parent: ref.current!,
      doc: code,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        drawSelection(),
        history(),
        indentUnit.of(language === 'python' ? '    ' : '  '),
        bracketMatching(),
        syntax,
        syntaxHighlighting(theme),
        EditorView.theme({}, { dark: true }),
        EditorView.contentAttributes.of({
          'aria-label': languages[language].name + ' script',
          spellcheck: 'false',
        }),
        autocompletion({
          override: [gameCompletions, farmCompletions(language), ...native],
          activateOnTypingDelay: 60,
          activateOnCompletion: (option) => option.type === 'method' && option.detail !== '()',
          interactionDelay: 0,
        }),
        closeBrackets(),
        Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
        keymap.of([
          ...closeBracketsKeymap,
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
    onReady()
    return () => {
      v.destroy()
      editor.current = null
    }
  }, [language])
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
