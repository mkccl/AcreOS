import {
  useMemo,
  useState,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useEffect,
  type Ref,
} from 'react'
import { flushSync } from 'react-dom'
import { editor, languages, MarkerSeverity, Range, Uri } from 'monaco-editor/editor'
import 'monaco-editor/features/register.all'
import 'monaco-editor/languages/definitions/python/register'
import 'monaco-editor/languages/definitions/typescript/register'
import {
  typescriptDefaults,
  ScriptTarget,
} from 'monaco-editor/languages/features/typescript/register'
import TypeScriptWorker from 'monaco-editor/languages/features/typescript/ts.worker?worker'
import { EditorSettings, binding, commands, readSettings } from './EditorSettings'
import { helperSources } from './prepare'
import { scriptTypes } from './scriptTypes'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import type { EditorHandle } from './Editor'
import { scriptKey, type Language } from './language'
import type { Program } from './farm'
import type { FleetContext } from './fleetCompletions'
import { jobAt, type JobLink } from './scriptCalls'
import type { Snapshot } from './debug'
import { diagnostic, suggestions } from './workspaceLanguage'

self.MonacoEnvironment = {
  getWorker: (_, label) => (label === 'typescript' ? new TypeScriptWorker() : new EditorWorker()),
}
typescriptDefaults.setCompilerOptions({
  target: ScriptTarget.ES2020,
  lib: ['lib.es2020.d.ts'],
  moduleDetection: 3, // Force module scope. Saved programs run independently.
  allowNonTsExtensions: true,
  skipLibCheck: true,
  noEmit: true,
})
typescriptDefaults.setDiagnosticsOptions({ onlyVisible: true })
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
    'editor.background': '#13152D',
    'editor.foreground': '#E7EEEA',
    'editor.lineHighlightBackground': '#202342',
    'editor.selectionBackground': '#414461',
    'editorCursor.foreground': '#FFD064',
    'editorLineNumber.foreground': '#788680',
    'editorWidget.background': '#242744',
    'editorWidget.border': '#555979',
    focusBorder: '#FFD064',
    'list.focusBackground': '#414461',
  },
})

type TabModel = { model: editor.ITextModel; view?: editor.ICodeEditorViewState | null }
type Props = {
  fallback: () => void
  links: JobLink[]
  openFile?: (name: string, machineId?: string) => void
  ref: Ref<EditorHandle>
  onReady: () => void
  language: Language
  code: string
  tab: string
  filename?: string
  helpers?: string[]
  fleet?: FleetContext
  practice?: boolean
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
        const { helpers, fleet, practice } = current()
        const options = await suggestions(code, pos, language, helpers, fleet, practice)
        return {
          suggestions: options.map(({ from, to, label, info, detail, type, text }) => {
            const method = type === 'method' || type === 'function'
            const call = method && !/^[ \t]*\(/.test(code.slice(pos))
            return {
              label,
              detail,
              documentation: info,
              filterText: type === 'file' && detail ? label + ' ' + detail : undefined,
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
              command:
                call && detail !== '()'
                  ? { id: 'editor.action.triggerParameterHints', title: 'Parameter hints' }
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
          current().practice,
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
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [settings, setSettings] = useState(readSettings)
  const [pythonError, setPythonError] = useState(false)
  const python = useRef<ReturnType<typeof import('./pyright').startPyright> | undefined>(undefined)
  const toggleBreakpoint = useRef<(n: number) => void>(() => {})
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
        settings: () => setOptionsOpen(true),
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
      lineNumbersMinChars: 3,
      scrollBeyondLastLine: false,
      padding: { top: 12, bottom: 12 },
      fixedOverflowWidgets: true,
      wordBasedSuggestions: 'off',
      colorDecorators: false, // A script ID like #ABCDEF is a job link.
      ariaLabel: 'Advanced script editor',
    })
    instance.current = view
    const items = [
      view.addAction({
        id: 'acre.settings',
        label: 'AcreOS · Editor settings',
        run: () => setOptionsOpen(true),
      }),
      ...providers('python', () => latest.current),
      ...providers('typescript', () => latest.current),
    ]
    return () => {
      items.forEach((item) => item.dispose())
      view.dispose()
      tabs.current.forEach((tab) => tab.model.dispose())
      tabs.current.clear()
      instance.current = null
    }
  }, [])

  useLayoutEffect(() => {
    const view = instance.current!
    view.updateOptions({
      fontSize: settings.fontSize,
      lineHeight: Math.round(settings.fontSize * 1.6),
      wordWrap: settings.wrap ? 'on' : 'off',
      minimap: { enabled: settings.minimap },
      stickyScroll: { enabled: settings.sticky },
      parameterHints: { enabled: settings.hints },
    })
    const action = (id: keyof typeof commands, run: () => void) =>
      view.addAction({
        id: 'acre.' + id,
        label: 'AcreOS · ' + commands[id],
        run,
        keybindings: binding(settings, id),
      })
    const actions = [
      action('run', () => latest.current.run()),
      action('preview', () => latest.current.preview()),
      action('api', () => latest.current.showApi()),
      action('breakpoint', () => toggleBreakpoint.current(view.getPosition()!.lineNumber)),
    ]
    if (props.save) actions.push(action('save', () => latest.current.save?.()))
    return () => actions.forEach((item) => item.dispose())
  }, [settings, !!props.save])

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
      const model = editor.createModel(
        code,
        language,
        Uri.file(
          '/scripts/' +
            (props.filename
              ? encodeURIComponent(tab) + '/' + encodeURIComponent(props.filename)
              : 'farm') +
            (language === 'python' ? '.py' : '.ts'),
        ),
      )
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
    toggleBreakpoint.current = toggle
    const items = [
      view.onMouseUp(({ event, target }) => {
        if (
          !event.leftButton ||
          event.shiftKey ||
          event.altKey ||
          !target.position ||
          target.type !== editor.MouseTargetType.CONTENT_TEXT ||
          !view.getSelection()?.isEmpty()
        )
          return
        // Monaco snaps the caret to the next column on the right half of a glyph.
        const pos = model.getOffsetAt(target.range?.getStartPosition() ?? target.position)
        const { links, openFile } = latest.current
        const job = jobAt(links, pos)
        if (job) openFile?.(job.name, job.machineId)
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
    latest.current.onReady()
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
    if (view.getValue() !== code.replace(/\r\n?/g, '\n')) {
      view.setValue(code)
      view.getModel()!.setEOL(editor.EndOfLineSequence.LF)
    }
  }, [code, tab, props.openTabs])
  useLayoutEffect(() => {
    instance.current!.updateOptions({ readOnly: locked })
  }, [locked])

  useLayoutEffect(() => {
    const view = instance.current!
    const model = view.getModel()!
    const links = view.createDecorationsCollection(
      props.links.map((job) => ({
        range: Range.fromPositions(model.getPositionAt(job.from), model.getPositionAt(job.to)),
        options: {
          inlineClassName: 'scriptJobLink',
          hoverMessage: { value: job.name + ' · Click to open' },
        },
      })),
    )
    return () => links.clear()
  }, [tab, props.links])

  const names = props.fleet?.fields.map((field) => field.name)
  const api = useMemo(
    () => scriptTypes(language, props.fleet?.role, names, props.practice),
    [language, props.fleet?.role, JSON.stringify(names), props.practice],
  )
  const helpers = helperSources(code, language, programs).join('\n')
  useEffect(() => {
    if (language !== 'typescript') return
    const uri = Uri.file('/acre.d.ts')
    const lib = typescriptDefaults.addExtraLib(api + '\n' + helpers, uri.toString())
    return () => {
      // Go to Definition may have materialized the previous declaration file.
      editor.getModel(uri)?.dispose()
      lib.dispose()
    }
  }, [api, language, helpers])

  useEffect(() => {
    if (language !== 'python') return
    const model = instance.current!.getModel()!
    let cancelled = false
    setPythonError(false)
    void import('./pyright')
      .then(({ startPyright }) => {
        if (cancelled) return
        python.current = startPyright(model, api, () => setPythonError(true))
        const { code, programs } = latest.current
        python.current.update(helperSources(code, 'python', programs).join('\n'))
      })
      .catch(() => {
        if (!cancelled) setPythonError(true)
      })
    return () => {
      cancelled = true
      python.current?.dispose()
      python.current = undefined
    }
  }, [tab, api, language])
  useEffect(() => python.current?.update(helpers), [helpers])

  useEffect(() => {
    const model = instance.current!.getModel()!
    const timer = window.setTimeout(() => {
      const error = diagnostic(
        code,
        language,
        programs,
        !!props.fleet && props.fleet.role !== 'global',
      )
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
  return (
    <>
      {optionsOpen && (
        <EditorSettings
          settings={settings}
          change={setSettings}
          canSave={!!props.save}
          close={() => setOptionsOpen(false)}
        />
      )}
      <div className="monacoHost" ref={host} />
      {language === 'python' && pythonError && (
        <span className="analysisWarning" role="status">
          Pyright unavailable · Game checks still active
        </span>
      )}
    </>
  )
}
