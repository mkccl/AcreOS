import { breakpointGutter, points, setPoints } from './breakpoints'
import { javascript, localCompletionSource as tsLocals } from '@codemirror/lang-javascript'
import { memo, useEffect, useLayoutEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { EditorState, Compartment, Prec, StateEffect, StateField } from '@codemirror/state'
import {
  EditorView,
  hoverTooltip,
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
import {
  history,
  historyField,
  defaultKeymap,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands'
import {
  type CompletionSource,
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
} from '@codemirror/autocomplete'
import { jobAt, type JobLink } from './scriptCalls'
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
  settings?: () => void
  commands?: () => void
  toggleSearch: () => void
}

const historyFields = { history: historyField }
export type EditorViews = Map<
  string,
  {
    state: ReturnType<EditorState['toJSON']>
    scroll: ReturnType<EditorView['scrollSnapshot']>
    language: Language
  }
>

const linksFx = StateEffect.define<JobLink[]>()
const jobMark = Decoration.mark({ class: 'scriptJobLink' })
const scriptLinks = StateField.define<JobLink[]>({
  create: () => [],
  update: (links, tr) =>
    tr.effects.find((e) => e.is(linksFx))?.value ?? (tr.docChanged ? [] : links),
  provide: (field) =>
    EditorView.decorations.from(field, (links) =>
      Decoration.set(links.map(({ from, to }) => jobMark.range(from, to))),
    ),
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
  EditorView.contentAttributes.of({ 'aria-readonly': String(locked) }),
]
export default memo(function Editor({
  ref,
  viewKey,
  views,
  save,
  filename,
  openFile,
  links,
  fleet,
  practice,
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
  viewKey: string
  views?: EditorViews
  save?: () => void
  filename?: string
  links: JobLink[]
  openFile?: (name: string, machineId?: string) => void
  fleet?: FleetContext
  practice?: boolean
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
  const onSave = useRef(save)
  onSave.current = save
  const open = useRef(openFile)
  open.current = openFile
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

  useLayoutEffect(() => {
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
    const extensions = [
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
      scriptLinks,
      hoverTooltip((view, pos) => {
        const job = jobAt(view.state.field(scriptLinks), pos)
        if (!job) return null
        return {
          pos: job.from,
          end: job.to,
          above: true,
          create() {
            const dom = document.createElement('span')
            dom.className = 'scriptJobTip'
            const name = document.createElement('strong')
            name.textContent = job.name
            dom.append(name, ' · Click to open')
            return { dom }
          },
        }
      }),
      EditorView.domEventHandlers({
        click(event, view) {
          if (
            event.button !== 0 ||
            event.shiftKey ||
            event.altKey ||
            view.state.readOnly ||
            !view.state.selection.main.empty ||
            !open.current ||
            !(event.target instanceof Element && event.target.closest('.scriptJobLink'))
          )
            return false
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
          if (pos == null) return false
          const links = view.state.field(scriptLinks)
          // The right half of the final character maps to the caret just past the link.
          const job = jobAt(links, pos) ?? jobAt(links, pos - 1)
          if (!job) return false
          open.current(job.name, job.machineId)
          return true
        },
      }),
      autocompletion({
        override: [
          (context) => helperCompletions(context, helperNames.current),
          (context) => fleetCompletions(context, currentFleet.current),
          gameCompletionsFor(role),
          farmCompletions(language, role, () => currentFleet.current, practice),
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
        {
          key: 'Mod-s',
          run: () => {
            if (!onSave.current) return false
            onSave.current()
            return true
          },
        },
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
    ]
    // Rebuild extensions for the current vehicle and file. Only reuse the
    // selection, undo stack and scroll position when the text still matches.
    const saved = views?.get(viewKey)
    const restore = saved?.language === language && saved.state.doc === code
    const v = new EditorView({
      parent: refEl.current!,
      state: restore
        ? EditorState.fromJSON(saved.state, { extensions }, historyFields)
        : EditorState.create({ doc: code, extensions }),
      scrollTo: restore ? saved.scroll : undefined,
    })
    // A remount before the first layout (including React Strict Mode) must
    // not replace the previous scroll snapshot with the initial top position.
    const initialDoc = v.state.doc
    let measured = !restore
    if (restore)
      v.requestMeasure({
        read: () => {
          measured = true
        },
      })
    editor.current = v
    if (role && !code && !locked) v.focus()
    v.dispatch({ effects: setPoints.of(breakpoints.get(key(code)) ?? []) })
    searchOpenChange.current?.(false)
    onReady()
    return () => {
      active = false
      if (measured || v.state.doc !== initialDoc) {
        views?.set(viewKey, {
          state: v.state.toJSON(historyFields),
          scroll: v.scrollSnapshot(),
          language,
        })
      }
      v.destroy()
      editor.current = null
    }
  }, [language, role, practice, viewKey, views])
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
    if (links.length || view.state.field(scriptLinks).length)
      view.dispatch({ effects: linksFx.of(links) })
  }, [links, language, role, practice])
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
