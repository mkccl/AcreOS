import { useImperativeHandle, useLayoutEffect, useRef, useEffect, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { editor, languages, KeyCode, KeyMod, MarkerSeverity, Range } from 'monaco-editor/editor'
import 'monaco-editor/features/register.all'
import 'monaco-editor/languages/definitions/python/register'
import 'monaco-editor/languages/definitions/typescript/register'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import type { EditorHandle } from './Editor'
import { scriptKey, type Language } from './language'
import type { Program } from './farm'
import type { FleetContext } from './fleetCompletions'
import type { Snapshot } from './debug'
import { diagnostic, suggestions } from './workspaceLanguage'

self.MonacoEnvironment = { getWorker: () => new EditorWorker() }
editor.defineTheme('acre', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '829089', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'D7A6FA' },
    { token: 'string', foreground: 'C0DF8A' },
    { token: 'number', foreground: 'F9BA78' },
  ],
  colors: {
    'editor.background': '#121718',
    'editor.foreground': '#E7EEEA',
    'editor.lineHighlightBackground': '#1B2424',
    'editor.selectionBackground': '#344E47',
    'editorCursor.foreground': '#BCED78',
    'editorLineNumber.foreground': '#788680',
    'editorWidget.background': '#1C2425',
    'editorWidget.border': '#374643',
    focusBorder: '#9EC76B',
    'list.focusBackground': '#35493A',
  },
})

type TabModel = { model: editor.ITextModel; view?: editor.ICodeEditorViewState | null }
type Props = {
  ref: Ref<EditorHandle>
  language: Language
  code: string
  tab: string
  filename?: string
  helpers?: string[]
  fleet?: FleetContext
  openTabs: string[]
  programs: Program[]
  change: (code: string) => void
  locked: boolean
  line: number
  debug?: Snapshot
  breakpoints: Map<string, number[]>
  run: () => void
  preview: () => void
  save?: () => void
  fields?: { id: number; name: string }[]
  choose?: (id: number) => void
  showApi: () => void
}

function providers(language: Language, current: () => Props) {
  const kind = languages.CompletionItemKind
  return [
    languages.registerCompletionItemProvider(language, {
      triggerCharacters: ['.', '(', ',', '"'],
      async provideCompletionItems(model, position) {
        const code = model.getValue()
        const pos = model.getOffsetAt(position)
        const options = await suggestions(code, pos, language, current().helpers, current().fleet)
        return {
          suggestions: options.map(({ from, to, label, info, detail, type, text }) => {
            const method = type === 'method' || type === 'function'
            const call = method && !/^[ \t]*\(/.test(code.slice(pos))
            return {
              label,
              detail,
              documentation: info,
              kind:
                type === 'file'
                  ? kind.File
                  : method
                    ? kind.Method
                    : type === 'constant'
                      ? kind.Constant
                      : kind.Property,
              range: Range.fromPositions(model.getPositionAt(from), model.getPositionAt(to)),
              insertText: text ?? label + (call ? (detail === '()' ? '()' : '($0)') : ''),
              insertTextRules: call
                ? languages.CompletionItemInsertTextRule.InsertAsSnippet
                : undefined,
              sortText: '0' + label,
            }
          }),
        }
      },
    }),
    languages.registerHoverProvider(language, {
      async provideHover(model, position) {
        const word = model.getWordAtPosition(position)
        if (!word) return
        const range = new Range(
          position.lineNumber,
          word.startColumn,
          position.lineNumber,
          word.endColumn,
        )
        const start = model.getOffsetAt(range.getStartPosition())
        const code = model.getValue()
        const debug = current().debug
        const variable =
          !debug?.script &&
          code[start - 1] !== '.' &&
          debug?.variables.find(([name]) => name === word.word)
        if (variable) return { range, contents: [{ value: '    ' + variable.join(' = ') }] }
        const options = await suggestions(
          code,
          start + word.word.length,
          language,
          current().helpers,
          current().fleet,
        )
        const item = options.find((o) => o.label === word.word)
        if (!item?.info) return
        return {
          range,
          contents: [{ value: '    ' + item.label + (item.detail ?? '') }, { value: item.info }],
        }
      },
    }),
  ]
}

export default function MonacoEditor(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<editor.IStandaloneCodeEditor | null>(null)
  const tabs = useRef(new Map<string, TabModel>())
  const latest = useRef(props)
  latest.current = props
  useImperativeHandle(
    props.ref,
    () => {
      function trigger(action: string) {
        instance.current?.focus()
        instance.current?.trigger('toolbar', action, null)
      }
      const find = () => trigger('actions.find')
      return {
        toggleSearch: find,
        commands: () => trigger('editor.action.quickCommand'),
      }
    },
    [],
  )

  useLayoutEffect(() => {
    const view = editor.create(host.current!, {
      model: null,
      automaticLayout: true,
      theme: 'acre',
      glyphMargin: true,
      fontFamily: '"JetBrains Mono Variable", monospace',
      fontSize: 14,
      lineHeight: 23,
      minimap: { enabled: false },
      lineNumbersMinChars: 3,
      scrollBeyondLastLine: false,
      padding: { top: 12, bottom: 12 },
      fixedOverflowWidgets: true,
      wordWrap: 'on',
      stickyScroll: { enabled: false },
      ariaLabel: 'Advanced script editor',
    })
    instance.current = view
    const action = (id: string, label: string, run: () => void, key?: number) =>
      view.addAction({
        id: 'acre.' + id,
        label: 'AcreOS · ' + label,
        run,
        keybindings: key ? [KeyMod.CtrlCmd | key] : [],
      })
    const items = [
      ...providers('python', () => latest.current),
      ...providers('typescript', () => latest.current),
      action('run', 'Run or pause script', () => latest.current.run(), KeyCode.Enter),
      action('preview', 'Preview script', () => latest.current.preview()),
      action('api', 'Show API reference', () => latest.current.showApi()),
    ]
    if (props.save)
      items.push(
        action('save', 'Save and schedule script', () => latest.current.save?.(), KeyCode.KeyS),
      )
    return () => {
      items.forEach((item) => item.dispose())
      view.dispose()
      tabs.current.forEach((tab) => tab.model.dispose())
      tabs.current.clear()
      instance.current = null
    }
  }, [])

  const { tab, language, code, line, breakpoints, locked, programs } = props
  useLayoutEffect(() => {
    const view = instance.current!
    if (!props.fields) return
    const entries = props.fields.map((field) =>
      view.addAction({
        id: 'acre.field.' + field.id,
        label: 'AcreOS · Switch to ' + field.name,
        run: () => latest.current.choose?.(field.id),
      }),
    )
    return () => entries.forEach((entry) => entry.dispose())
  }, [props.fields])

  useLayoutEffect(() => {
    const view = instance.current!
    let entry = tabs.current.get(tab)
    if (!entry) {
      const model = editor.createModel(code, language)
      // Keep offsets and breakpoint keys aligned with CodeMirror, even on Windows.
      model.setEOL(editor.EndOfLineSequence.LF)
      model.updateOptions({ tabSize: language === 'python' ? 4 : 2, insertSpaces: true })
      entry = { model }
      tabs.current.set(tab, entry)
    }
    const { model } = entry
    view.setModel(model)
    if (entry.view) view.restoreViewState(entry.view)
    view.focus()
    const dots = view.createDecorationsCollection()
    const key = () => scriptKey(language, model.getValue(), props.filename)
    let previous = key()
    function display() {
      dots.set(
        (breakpoints.get(previous) ?? []).map((n) => ({
          range: new Range(n, 1, n, 1),
          options: {
            glyphMarginClassName: 'acreBreakpoint',
            stickiness: editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          },
        })),
      )
    }
    function store(lines: number[]) {
      breakpoints.delete(previous)
      previous = key()
      if (lines.length) breakpoints.set(previous, lines)
      else breakpoints.delete(previous)
      if (breakpoints.size > 32) breakpoints.delete(breakpoints.keys().next().value!)
      display()
    }
    function toggle(n: number) {
      if (latest.current.locked) return
      const lines = breakpoints.get(previous) ?? []
      store(lines.includes(n) ? lines.filter((i) => i !== n) : [...lines, n])
    }
    display()
    const items = [
      view.addAction({
        id: 'acre.breakpoint',
        label: 'AcreOS · Toggle breakpoint',
        keybindings: [KeyCode.F9],
        run: () => toggle(view.getPosition()!.lineNumber),
      }),
      view.onMouseDown(({ target }) => {
        if (target.type === editor.MouseTargetType.GUTTER_GLYPH_MARGIN && target.position)
          toggle(target.position.lineNumber)
      }),
      view.onDidChangeModelContent((event) => {
        if (event.isFlush || event.isEolChange) {
          previous = key()
          display()
          return
        }
        store([...new Set(dots.getRanges().map((r) => r.startLineNumber))])
        // Monaco dispatches outside React. A shortcut immediately after a paste
        // must run or save the new text, even before the next paint.
        flushSync(() => latest.current.change(model.getValue()))
      }),
    ]
    return () => {
      items.forEach((item) => item.dispose())
      entry.view = view.saveViewState()
      dots.clear()
      view.setModel(null)
    }
  }, [tab, language, breakpoints])

  useLayoutEffect(() => {
    for (const [key, entry] of tabs.current) {
      if (key !== tab && !props.openTabs.includes(key)) {
        entry.model.dispose()
        tabs.current.delete(key)
      }
    }
    const view = instance.current!
    if (view.getValue() !== code) {
      view.setValue(code)
      view.getModel()!.setEOL(editor.EndOfLineSequence.LF)
    }
  }, [code, tab, props.openTabs])
  useLayoutEffect(() => {
    instance.current!.updateOptions({ readOnly: locked })
  }, [locked])

  useEffect(() => {
    const model = instance.current!.getModel()!
    const timer = window.setTimeout(() => {
      const error = diagnostic(code, language, programs, !!props.fleet)
      editor.setModelMarkers(
        model,
        'acre',
        error
          ? [
              {
                severity: MarkerSeverity.Error,
                message: error.message,
                startLineNumber: error.line,
                endLineNumber: error.line,
                startColumn: 1,
                endColumn: model.getLineMaxColumn(error.line),
              },
            ]
          : [],
      )
    }, 250)
    return () => window.clearTimeout(timer)
  }, [code, tab, language, programs, props.fleet?.role])

  useLayoutEffect(() => {
    const view = instance.current!
    if (!line || line > view.getModel()!.getLineCount()) return
    const highlight = view.createDecorationsCollection([
      {
        range: new Range(line, 1, line, 1),
        options: { isWholeLine: true, className: 'acreExecuting' },
      },
    ])
    view.revealLineInCenterIfOutsideViewport(line)
    return () => highlight.clear()
  }, [line, tab])
  return <div className="monacoHost" ref={host} />
}
