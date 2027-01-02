import { editor, languages, MarkerSeverity, Range, type IPosition } from 'monaco-editor/editor'
import workerUrl from '@typefox/pyright-browser/dist/pyright.worker.js?url'
import {
  BrowserMessageReader,
  BrowserMessageWriter,
  createProtocolConnection,
  InitializeRequest,
  InitializedNotification,
  DidOpenTextDocumentNotification,
  DidChangeTextDocumentNotification,
  PublishDiagnosticsNotification,
  CompletionRequest,
  DefinitionRequest,
  ReferencesRequest,
  RenameRequest,
  HoverRequest,
  SignatureHelpRequest,
  type Range as LspRange,
  type Location,
  type TextEdit,
} from 'vscode-languageserver-protocol/browser'

// Only the core stubs used by Python builtins are needed. Guest imports are disabled.
const stubs = import.meta.glob<string>(
  '/node_modules/pyright/dist/typeshed-fallback/stdlib/{builtins,typing,typing_extensions,types,_typeshed/__init__,collections/__init__,collections/abc,abc,sys,_collections_abc,enum,io,dataclasses,re,contextlib}.pyi',
  { query: '?raw', import: 'default', eager: true },
)
const stdlib = Object.fromEntries(
  Object.entries(stubs).map(([path, text]) => [
    path.slice(path.indexOf('/typeshed-fallback/')),
    text,
  ]),
)
const textDocument = { uri: 'file:///workspace/farm.py' }
const kinds = languages.CompletionItemKind
const completionKinds = [
  kinds.Text,
  kinds.Text,
  kinds.Method,
  kinds.Function,
  kinds.Constructor,
  kinds.Field,
  kinds.Variable,
  kinds.Class,
  kinds.Interface,
  kinds.Module,
  kinds.Property,
]
const documentation = (doc?: string | { value: string }) =>
  typeof doc === 'string' ? doc : doc?.value

// One isolated document per active script. The prefix is analysis-only and must
// never appear in a rename, diagnostic, draft, or the code sent to MicroPython.
export function startPyright(model: editor.ITextModel, api: string, failed: () => void) {
  const worker = new Worker(workerUrl)
  const connection = createProtocolConnection(
    new BrowserMessageReader(worker),
    new BrowserMessageWriter(worker),
  )
  const items: { dispose(): void }[] = []
  let disposed = false,
    ready = false,
    version = 0,
    offset = 0,
    helpers = ''
  let lastText = ''
  const timeout = window.setTimeout(fail, 15000)
  function sync() {
    if (!ready || disposed || model.isDisposed()) return
    const prefix = 'from acre import *\n' + (helpers ? helpers + '\n' : '')
    const text = prefix + model.getValue()
    if (text === lastText) return
    lastText = text
    offset = prefix.split('\n').length - 1
    version++
    if (version === 1)
      void connection.sendNotification(DidOpenTextDocumentNotification.type, {
        textDocument: { ...textDocument, version, languageId: 'python', text },
      })
    else
      void connection.sendNotification(DidChangeTextDocumentNotification.type, {
        textDocument: { ...textDocument, version },
        contentChanges: [{ text }],
      })
  }
  function params(position: IPosition) {
    return {
      textDocument,
      position: { line: position.lineNumber - 1 + offset, character: position.column - 1 },
    }
  }
  function range({ start, end }: LspRange) {
    return new Range(
      start.line + 1 - offset,
      start.character + 1,
      end.line + 1 - offset,
      end.character + 1,
    )
  }
  function locations(matches: Location[]) {
    return matches
      .filter((m) => m.uri === textDocument.uri && m.range.start.line >= offset)
      .map((m) => ({ uri: model.uri, range: range(m.range) }))
  }
  function stale(v: number) {
    return disposed || version !== v
  }
  function dispose() {
    if (disposed) return
    disposed = true
    window.clearTimeout(timeout)
    for (const item of items) item.dispose()
    connection.dispose()
    worker.terminate()
    if (!model.isDisposed()) editor.setModelMarkers(model, 'pyright', [])
  }
  function fail() {
    if (disposed) return
    dispose()
    failed()
  }
  worker.onerror = fail
  connection.onNotification(PublishDiagnosticsNotification.type, (report) => {
    if (disposed || report.uri !== textDocument.uri || report.version !== version) return
    // Pyright emits a separate unknown-member diagnostic for every row variant.
    const markers = new Map<string, editor.IMarkerData>()
    for (const d of report.diagnostics) {
      if (d.range.start.line < offset) continue
      const message = d.message.replace(/for type "_(Empty|Growing|Ripe)"/g, 'for type "Row"')
      const span = range(d.range)
      markers.set(span.toString() + message, {
        ...span,
        message,
        source: 'Pyright',
        severity:
          d.severity === 1
            ? MarkerSeverity.Error
            : d.severity === 2
              ? MarkerSeverity.Warning
              : MarkerSeverity.Info,
      })
    }
    editor.setModelMarkers(model, 'pyright', [...markers.values()])
  })
  connection.listen()
  worker.postMessage({ type: 'browser/boot', mode: 'foreground' })
  void connection
    .sendRequest(InitializeRequest.type, {
      rootUri: 'file:///workspace',
      processId: null,
      capabilities: {
        textDocument: {
          publishDiagnostics: { versionSupport: true },
          hover: { contentFormat: ['markdown', 'plaintext'] },
        },
      },
      initializationOptions: {
        files: { ...stdlib, '/typings/.keep': '', '/workspace/acre.pyi': api },
      },
    })
    .then(async () => {
      if (disposed) return
      await connection.sendNotification(InitializedNotification.type, {})
      if (disposed) return
      window.clearTimeout(timeout)
      ready = true
      sync()
      items.push(
        model.onDidChangeContent(sync),
        languages.registerCompletionItemProvider('python', {
          triggerCharacters: ['.'],
          async provideCompletionItems(doc, pos, _, token) {
            if (doc !== model) return
            const v = version
            const result = await connection.sendRequest(CompletionRequest.type, params(pos), token)
            if (!result || stale(v)) return
            const word = model.getWordUntilPosition(pos)
            const edit = new Range(pos.lineNumber, word.startColumn, pos.lineNumber, word.endColumn)
            const entries = Array.isArray(result) ? result : result.items
            return {
              incomplete: !Array.isArray(result) && result.isIncomplete,
              suggestions: entries
                .filter((item) => !item.additionalTextEdits && !item.label.startsWith('_'))
                .map((item) => ({
                  label: item.label,
                  insertText: item.insertText ?? item.label,
                  detail: item.detail,
                  kind: completionKinds[item.kind ?? 0] ?? kinds.Text,
                  range: edit,
                  sortText: '1' + (item.sortText ?? item.label),
                })),
            }
          },
        }),
        languages.registerHoverProvider('python', {
          async provideHover(doc, pos, token) {
            if (doc !== model) return
            const v = version
            const hover = await connection.sendRequest(HoverRequest.type, params(pos), token)
            if (!hover || stale(v)) return
            const values = Array.isArray(hover.contents) ? hover.contents : [hover.contents]
            return { contents: values.map((value) => ({ value: documentation(value) ?? '' })) }
          },
        }),
        languages.registerSignatureHelpProvider('python', {
          signatureHelpTriggerCharacters: ['(', ','],
          signatureHelpRetriggerCharacters: [')'],
          async provideSignatureHelp(doc, pos, token) {
            if (doc !== model) return
            const v = version
            const result = await connection.sendRequest(
              SignatureHelpRequest.type,
              params(pos),
              token,
            )
            if (!result || stale(v)) return
            return {
              dispose() {},
              value: {
                activeSignature: result.activeSignature ?? 0,
                activeParameter: result.activeParameter ?? 0,
                signatures: result.signatures.map((s) => ({
                  label: s.label,
                  documentation: documentation(s.documentation),
                  parameters: (s.parameters ?? []).map((p) => ({
                    label: p.label,
                    documentation: documentation(p.documentation),
                  })),
                })),
              },
            }
          },
        }),
        languages.registerDefinitionProvider('python', {
          async provideDefinition(doc, pos, token) {
            if (doc !== model) return
            const v = version
            const result = await connection.sendRequest(DefinitionRequest.type, params(pos), token)
            if (!result || stale(v)) return
            return locations(
              Array.isArray(result)
                ? result.map((m) =>
                    'uri' in m ? m : { uri: m.targetUri, range: m.targetSelectionRange },
                  )
                : [result],
            )
          },
        }),
        languages.registerReferenceProvider('python', {
          async provideReferences(doc, pos, context, token) {
            if (doc !== model) return
            const v = version
            const result = await connection.sendRequest(
              ReferencesRequest.type,
              { ...params(pos), context },
              token,
            )
            if (result && !stale(v)) return locations(result)
          },
        }),
        languages.registerRenameProvider('python', {
          async provideRenameEdits(doc, pos, newName, token) {
            if (doc !== model) return
            if (!/^[\p{ID_Start}][\p{ID_Continue}]*$/u.test(newName))
              return {
                edits: [],
                rejectReason: 'Choose a Python identifier starting with a letter.',
              }
            const v = version
            const result = await connection.sendRequest(
              RenameRequest.type,
              { ...params(pos), newName },
              token,
            )
            if (stale(v)) return
            const changes: TextEdit[] = [...(result?.changes?.[textDocument.uri] ?? [])]
            for (const change of result?.documentChanges ?? []) {
              if ('textDocument' in change && change.textDocument.uri === textDocument.uri)
                changes.push(...change.edits)
            }
            if (!changes.length || changes.some((c) => c.range.start.line < offset))
              return {
                edits: [],
                rejectReason: 'Only symbols defined in this script can be renamed.',
              }
            return {
              edits: changes.map((c) => ({
                resource: model.uri,
                versionId: model.getVersionId(),
                textEdit: { range: range(c.range), text: c.newText },
              })),
            }
          },
        }),
      )
    })
    .catch(fail)
  return {
    dispose,
    update(source: string) {
      helpers = source
      sync()
    },
  }
}
