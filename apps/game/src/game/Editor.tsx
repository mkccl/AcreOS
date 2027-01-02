import { breakpointGutter, points, setPoints } from './breakpoints'
import { javascript, localCompletionSource as tsLocals } from '@codemirror/lang-javascript'
import { memo, useEffect, useImperativeHandle, useRef, type Ref } from 'react'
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
import { languages, scriptKey, type Language } from './language'
import { gameCompletionsFor, valueContext } from './gameCompletions.ts'
import { fleetCompletions, type FleetContext } from './fleetCompletions.ts'
import { farmCompletions, helperCompletions, rowArgument } from './completions'
import {
  editorSearchExtension,
  searchKeymap,
  searchPanelOpen,
  toggleEditorSearch,
} from './editorSearch'
import './editorSearch.css'

export type EditorHandle = {
  commands?: () => void
  toggleSearch: () => void
}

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
  EditorView.contentAttributes.of({ 'aria-readonly': String(locked) }),
]
export default memo(function Editor({
  ref,
  filename,
  fleet,
  helpers,
  language,
  code,
  change,
  locked,
  line,
  onReady,
  breakpoints,
  onSearchOpenChange,
}: {
  ref?: Ref<EditorHandle>
  filename?: string
  fleet?: FleetContext
  helpers?: string[]
  language: Language
  code: string
  change: (v: string) => void
  locked: boolean
  line: number
  onReady: () => void
  breakpoints: Map<string, number[]>
  onSearchOpenChange?: (open: boolean) => void
}) {
  const key = (value: string) => scriptKey(language, value, filename)
  const helperNames = useRef(helpers)
  helperNames.current = helpers
  const role = fleet?.role
  const currentFleet = useRef(fleet)
  currentFleet.current = fleet
  const refEl = useRef<HTMLDivElement>(null)
  const editor = useRef<EditorView | null>(null)
  const onEdit = useRef(change)
  onEdit.current = change
  const searchOpenChange = useRef(onSearchOpenChange)
  searchOpenChange.current = onSearchOpenChange

  useImperativeHandle(
    ref,
    () => ({
      toggleSearch() {
        if (editor.current) toggleEditorSearch(editor.current)
      },
    }),
    [],
  )

  useEffect(() => {
    let active = true
    let lastSearchOpen = false
    const syntax = language === 'python' ? python() : javascript({ typescript: true })
    // Keep local names in argument lists, but drop unrelated keywords and built-ins.
    const localSource = language === 'python' ? pythonLocals : tsLocals
    const native = EditorState.create({ extensions: [syntax] })
      .languageDataAt<CompletionSource>('autocomplete', 0)
      .map<CompletionSource>((source) => (context) => {
        if (context.matchBefore(/\.\w*$/)) return null
        const row = rowArgument(context, role)
        if (source === localSource) {
          const locals = localSource(context)
          if (!row || !locals) return locals
          return { ...locals, options: locals.options.filter((option) => option.label !== row) }
        }
        return row || valueContext(context) ? null : source(context)
      })
    const v = new EditorView({
      parent: refEl.current!,
      doc: code,
      extensions: [
        breakpointGutter,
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
          tabindex: '0',
          spellcheck: 'false',
        }),
        editorSearchExtension(),
        autocompletion({
          override: [
            (context) => helperCompletions(context, helperNames.current),
            (context) => fleetCompletions(context, currentFleet.current),
            gameCompletionsFor(role),
            farmCompletions(language, role, () => currentFleet.current),
            ...native,
          ],
          activateOnTypingDelay: 60,
          activateOnCompletion: (option) =>
            (option.type === 'method' && option.detail !== '()') || option.label === 'use',
          interactionDelay: 0,
        }),
        closeBrackets(),
        Prec.highest(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
        keymap.of([
          ...closeBracketsKeymap,
          // The game owns Mod-Enter for run/pause. CodeMirror would insert a blank line first.
          ...defaultKeymap.filter((binding) => binding.key !== 'Mod-Enter'),
          ...searchKeymap,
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
          if (!active) return
          if (u.docChanged || u.startState.field(points) !== u.state.field(points)) {
            const value = u.state.doc.toString()
            const lines = u.state.field(points)
            if (
              u.docChanged &&
              !u.transactions.some((tr) => tr.effects.some((e) => e.is(setPoints)))
            ) {
              breakpoints.delete(key(u.startState.doc.toString()))
              onEdit.current(value)
            }
            breakpoints.delete(key(value))
            if (lines.length) breakpoints.set(key(value), lines)
            if (breakpoints.size > 32) breakpoints.delete(breakpoints.keys().next().value!)
          }
          const open = searchPanelOpen(u.state)
          if (open !== lastSearchOpen) {
            lastSearchOpen = open
            searchOpenChange.current?.(open)
          }
        }),
      ],
    })
    editor.current = v
    v.dispatch({ effects: setPoints.of(breakpoints.get(key(code)) ?? []) })
    searchOpenChange.current?.(false)
    onReady()
    return () => {
      active = false
      v.destroy()
      editor.current = null
    }
  }, [language, role])
  useEffect(() => {
    const v = editor.current!
    if (v.state.doc.toString() !== code)
      v.dispatch({
        changes: { from: 0, to: v.state.doc.length, insert: code },
        effects: setPoints.of(breakpoints.get(key(code)) ?? []),
      })
  }, [code])
  useEffect(() => {
    const view = editor.current!
    if (view.state.readOnly === locked) return
    // Chromium can blur a focused contenteditable when its editability changes.
    // Leave focus alone if the player is using search, a dialog or a run control.
    const focused = view.root.activeElement === view.contentDOM
    view.dispatch({ effects: readOnly.reconfigure(config(locked)) })
    if (focused && view.root.activeElement === view.dom.ownerDocument.body)
      view.contentDOM.focus({ preventScroll: true })
  }, [locked])
  useEffect(() => {
    const v = editor.current!,
      n = line > 0 && line <= v.state.doc.lines ? line : 0
    v.dispatch({
      effects: [
        lineFx.of(n),
        ...(n
          ? [
              EditorView.scrollIntoView(v.state.doc.line(n).from, {
                y: 'nearest',
              }),
            ]
          : []),
      ],
    })
  }, [line, language])
  return <div ref={refEl} className="editor" />
})
