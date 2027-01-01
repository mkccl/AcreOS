import assert from 'node:assert/strict'
import { test } from 'node:test'
import { history, redo, undo } from '@codemirror/commands'
import { Compartment, EditorState, type TransactionSpec } from '@codemirror/state'
import { keymap, type EditorView } from '@codemirror/view'

import { selectDraft, type EditorDrafts } from '../src/game/drafts.ts'
import {
  SearchQuery,
  closeSearchPanel,
  editorSearchExtension,
  findNext,
  findPrevious,
  formatMatchStatus,
  getSearchQuery,
  handleSearchPanelKeydown,
  openSearchPanel,
  replaceAll,
  replaceNext,
  searchKeymap,
  searchPanelOpen,
  setSearchQuery,
  summarizeMatches,
  toggleEditorSearch,
} from '../src/game/editorSearch.ts'
import { samplesFor } from '../src/game/scripts.ts'

type Harness = {
  view: EditorView
  focused: number
  setLocked: (locked: boolean) => void
  doc: () => string
  selectionText: () => string
}

function createHarness(doc: string, locked = false): Harness {
  const readOnly = new Compartment()
  const harness = {
    focused: 0,
    view: null as unknown as EditorView,
    setLocked(nextLocked: boolean) {
      harness.view.dispatch({
        effects: readOnly.reconfigure(EditorState.readOnly.of(nextLocked)),
      })
    },
    doc() {
      return harness.view.state.doc.toString()
    },
    selectionText() {
      const { from, to } = harness.view.state.selection.main
      return harness.view.state.sliceDoc(from, to)
    },
  }

  let state = EditorState.create({
    doc,
    extensions: [
      history(),
      editorSearchExtension(),
      keymap.of(searchKeymap),
      readOnly.of(EditorState.readOnly.of(locked)),
    ],
  })

  // Minimal EditorView-compatible test harness for running @codemirror/search commands in Node.
  const panelDom = {
    contains: (node: unknown) => node === panelDom,
    querySelector: () => null,
  }
  const view = {
    get state() {
      return state
    },
    root: { activeElement: panelDom },
    plugin() {
      return {
        panels: [{ spec: null, panel: { dom: panelDom } }],
        specs: [],
      }
    },
    focus() {
      harness.focused++
    },
    dispatch(...specs: readonly TransactionSpec[]) {
      state = state.update(...specs).state
    },
  } as unknown as EditorView

  harness.view = view
  return harness
}

function makeKeyEvent(
  key: string,
  options: {
    target?: unknown
    ctrlKey?: boolean
    metaKey?: boolean
    shiftKey?: boolean
    altKey?: boolean
  } = {},
) {
  let prevented = false
  let stopped = false
  const event = {
    key,
    code: key === 'Enter' ? 'Enter' : key === 'Escape' ? 'Escape' : `Key${key.toUpperCase()}`,
    keyCode:
      key === 'Enter'
        ? 13
        : key === 'Escape'
          ? 27
          : key.length === 1
            ? key.toUpperCase().charCodeAt(0)
            : 0,
    ctrlKey: !!options.ctrlKey,
    metaKey: !!options.metaKey,
    shiftKey: !!options.shiftKey,
    altKey: !!options.altKey,
    target: options.target ?? null,
    preventDefault() {
      prevented = true
    },
    stopPropagation() {
      stopped = true
    },
  } as unknown as KeyboardEvent
  return {
    event,
    get prevented() {
      return prevented
    },
    get stopped() {
      return stopped
    },
  }
}

test('search finds, counts, and navigates matches with wrap-around in Python and TypeScript daily scripts', () => {
  for (const language of ['python', 'typescript'] as const) {
    const script = samplesFor(language)['Daily routine']
    assert.ok(script.split('\n').length >= 30, `expected multi-line daily routine for ${language}`)

    const h = createHarness(script)
    assert.equal(searchPanelOpen(h.view.state), false)
    assert.equal(openSearchPanel(h.view), true)
    assert.equal(searchPanelOpen(h.view.state), true)

    const query = new SearchQuery({ search: 'Crop.Wheat', literal: true })
    h.view.dispatch({ effects: setSearchQuery.of(query) })

    const beforeNav = summarizeMatches(h.view.state, query)
    assert.ok(beforeNav.total >= 1, `expected Crop.Wheat match in ${language} daily routine`)
    assert.equal(beforeNav.current, 0)

    // Navigate forward through every match and verify wrap-around.
    const positions: number[] = []
    for (let i = 0; i < beforeNav.total; i++) {
      assert.equal(findNext(h.view), true)
      assert.equal(h.selectionText(), 'Crop.Wheat')
      const summary = summarizeMatches(h.view.state, query)
      assert.equal(summary.current, i + 1)
      assert.equal(formatMatchStatus(query, summary).text, `${i + 1}/${beforeNav.total}`)
      positions.push(h.view.state.selection.main.from)
    }

    if (beforeNav.total > 1) {
      // One more findNext wraps back to the first match.
      assert.equal(findNext(h.view), true)
      assert.equal(h.view.state.selection.main.from, positions[0])
      // findPrevious wraps from match 1 back to the last match.
      assert.equal(findPrevious(h.view), true)
      assert.equal(h.view.state.selection.main.from, positions[positions.length - 1])
    }

    assert.equal(toggleEditorSearch(h.view), true)
    assert.equal(searchPanelOpen(h.view.state), false)
  }
})

test('case sensitivity, whole word, and literal matching respect SearchQuery options', () => {
  const doc = 'crop = Crop.Wheat\ncrop_plan = "wheat\\nline"\n# wheatfield\nwheat = 1\n'
  const h = createHarness(doc)
  openSearchPanel(h.view)

  const insensitive = new SearchQuery({
    search: 'wheat',
    caseSensitive: false,
    literal: true,
  })
  assert.equal(summarizeMatches(h.view.state, insensitive).total, 4)

  const sensitive = new SearchQuery({
    search: 'wheat',
    caseSensitive: true,
    literal: true,
  })
  assert.equal(summarizeMatches(h.view.state, sensitive).total, 3)

  const wholeWord = new SearchQuery({
    search: 'wheat',
    caseSensitive: true,
    wholeWord: true,
    literal: true,
  })
  assert.equal(summarizeMatches(h.view.state, wholeWord).total, 2)

  // Literal search matches literal "\n" text rather than actual line breaks.
  const literalEscape = new SearchQuery({ search: '\\n', literal: true })
  assert.equal(summarizeMatches(h.view.state, literalEscape).total, 1)

  const missing = new SearchQuery({ search: 'does_not_exist', literal: true })
  const missingStatus = formatMatchStatus(missing, summarizeMatches(h.view.state, missing))
  assert.deepEqual(missingStatus, {
    text: '0/0',
    announcement: 'No matches',
    empty: true,
  })
})

test('deliberate replace selects first when unselected, replaces one match at a time, and undoes cleanly', () => {
  const original = [
    'crop = Crop.Wheat',
    'tractor.work(row, Crop.Wheat)',
    'farm.sell(Crop.Wheat, 2)',
  ].join('\n')
  const h = createHarness(original)
  openSearchPanel(h.view)

  const query = new SearchQuery({
    search: 'Crop.Wheat',
    replace: 'Crop.Carrot',
    literal: true,
  })
  h.view.dispatch({ effects: setSearchQuery.of(query) })

  // First replaceNext while cursor is at 0 selects match 1 without editing yet (deliberate).
  assert.equal(replaceNext(h.view), true)
  assert.equal(h.doc(), original)
  assert.equal(h.selectionText(), 'Crop.Wheat')
  assert.equal(summarizeMatches(h.view.state, query).current, 1)

  // Second replaceNext replaces match 1 and advances selection to match 2.
  assert.equal(replaceNext(h.view), true)
  assert.equal(
    h.doc(),
    ['crop = Crop.Carrot', 'tractor.work(row, Crop.Wheat)', 'farm.sell(Crop.Wheat, 2)'].join('\n'),
  )
  assert.equal(h.selectionText(), 'Crop.Wheat')
  assert.equal(summarizeMatches(h.view.state, query).total, 2)

  // Undo reverts that replacement cleanly.
  assert.equal(undo(h.view), true)
  assert.equal(h.doc(), original)
})

test('replaceAll replaces every match across a 50+ line script and reverts in a single undo step', () => {
  const lines = Array.from({ length: 55 }, (_, i) =>
    i % 10 === 0 ? `tractor.work(field.rows[${i}], Crop.Wheat)` : `tractor.move(Direction.Right)`,
  )
  const original = lines.join('\n')
  const h = createHarness(original)
  openSearchPanel(h.view)

  const query = new SearchQuery({
    search: 'Crop.Wheat',
    replace: 'Crop.Corn',
    literal: true,
  })
  h.view.dispatch({ effects: setSearchQuery.of(query) })
  assert.equal(summarizeMatches(h.view.state, query).total, 6)

  assert.equal(replaceAll(h.view), true)
  assert.equal(h.doc().includes('Crop.Wheat'), false)
  assert.equal(h.doc().split('Crop.Corn').length - 1, 6)
  assert.equal(summarizeMatches(h.view.state, query).total, 0)

  // Single undo reverts all 6 replacements at once.
  assert.equal(undo(h.view), true)
  assert.equal(h.doc(), original)

  // Redo re-applies all 6 replacements.
  assert.equal(redo(h.view), true)
  assert.equal(h.doc().split('Crop.Corn').length - 1, 6)

  // Empty replacement string also works and can be undone.
  const clearQuery = new SearchQuery({
    search: 'Crop.Corn',
    replace: '',
    literal: true,
  })
  h.view.dispatch({ effects: setSearchQuery.of(clearQuery) })
  assert.equal(replaceAll(h.view), true)
  assert.equal(h.doc().includes('Crop.Corn'), false)
  assert.equal(undo(h.view), true)
  assert.equal(h.doc().split('Crop.Corn').length - 1, 6)
})

test('read-only playback locks out replace and replaceAll while still allowing find navigation', () => {
  const original = 'tractor.work(row, Crop.Wheat)\nfarm.sell(Crop.Wheat, 1)\n'
  const h = createHarness(original, true)
  openSearchPanel(h.view)

  const query = new SearchQuery({
    search: 'Crop.Wheat',
    replace: 'Crop.Carrot',
    literal: true,
  })
  h.view.dispatch({ effects: setSearchQuery.of(query) })

  // Navigation works in read-only mode.
  assert.equal(findNext(h.view), true)
  assert.equal(h.selectionText(), 'Crop.Wheat')
  assert.equal(summarizeMatches(h.view.state, query).current, 1)

  // Replace and replaceAll must refuse to edit read-only playback code.
  assert.equal(replaceNext(h.view), false)
  assert.equal(replaceAll(h.view), false)
  assert.equal(h.doc(), original)

  // Unlocking after playback allows replace without losing the search query.
  h.setLocked(false)
  assert.equal(getSearchQuery(h.view.state).search, 'Crop.Wheat')
  assert.equal(replaceNext(h.view), true)
  assert.equal(h.doc(), 'tractor.work(row, Crop.Carrot)\nfarm.sell(Crop.Wheat, 1)\n')

  // Re-locking blocks undo as well as further replaces.
  h.setLocked(true)
  assert.equal(replaceAll(h.view), false)
  undo(h.view)
  assert.equal(h.doc(), 'tractor.work(row, Crop.Carrot)\nfarm.sell(Crop.Wheat, 1)\n')
})

test('search panel keydown preserves Mod+Enter run shortcut, navigates on Enter/Shift+Enter, closes on Escape, and supports undo on buttons', () => {
  // Official searchKeymap must never claim Mod-Enter.
  assert.equal(
    searchKeymap.some((binding) => binding.key === 'Mod-Enter'),
    false,
  )

  const original = 'Crop.Wheat\nCrop.Wheat\n'
  const h = createHarness(original)
  openSearchPanel(h.view)
  h.view.dispatch({
    effects: setSearchQuery.of(
      new SearchQuery({
        search: 'Crop.Wheat',
        replace: 'Crop.Carrot',
        literal: true,
      }),
    ),
  })

  const searchField = { name: 'search' } as HTMLInputElement
  const replaceField = { name: 'replace' } as HTMLInputElement
  const replaceBtn = { name: 'replace' } as HTMLButtonElement
  const fields = { searchField, replaceField }

  // Ctrl+Enter and Cmd+Enter must pass straight through to Game.tsx without finding or replacing.
  for (const target of [searchField, replaceField, replaceBtn]) {
    for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
      const ev = makeKeyEvent('Enter', { target, ...mod })
      assert.equal(handleSearchPanelKeydown(h.view, ev.event, fields), false)
      assert.equal(ev.prevented, false)
    }
  }
  assert.equal(h.doc(), original)
  assert.equal(h.selectionText(), '')

  // Enter navigates forward; Shift+Enter navigates backward.
  const next1 = makeKeyEvent('Enter', { target: searchField })
  assert.equal(handleSearchPanelKeydown(h.view, next1.event, fields), true)
  assert.equal(next1.prevented, true)
  assert.equal(h.view.state.selection.main.from, 0)

  const next2 = makeKeyEvent('Enter', { target: searchField })
  assert.equal(handleSearchPanelKeydown(h.view, next2.event, fields), true)
  assert.equal(h.view.state.selection.main.from, 11)

  const prev = makeKeyEvent('Enter', { target: searchField, shiftKey: true })
  assert.equal(handleSearchPanelKeydown(h.view, prev.event, fields), true)
  assert.equal(h.view.state.selection.main.from, 0)

  // Shift+Enter in replace field does not accidentally replace.
  const shiftReplace = makeKeyEvent('Enter', {
    target: replaceField,
    shiftKey: true,
  })
  assert.equal(handleSearchPanelKeydown(h.view, shiftReplace.event, fields), false)
  assert.equal(h.doc(), original)

  // Plain Enter in replace field replaces the currently selected match.
  const doReplace = makeKeyEvent('Enter', { target: replaceField })
  assert.equal(handleSearchPanelKeydown(h.view, doReplace.event, fields), true)
  assert.equal(doReplace.prevented, true)
  assert.equal(h.doc(), 'Crop.Carrot\nCrop.Wheat\n')

  // Read-only blocks Enter in replace field too.
  h.setLocked(true)
  const lockedReplace = makeKeyEvent('Enter', { target: replaceField })
  assert.equal(handleSearchPanelKeydown(h.view, lockedReplace.event, fields), true)
  assert.equal(h.doc(), 'Crop.Carrot\nCrop.Wheat\n')
  h.setLocked(false)

  // Ctrl+Z inside search/replace inputs leaves native input undo alone.
  const inputUndo = makeKeyEvent('z', { target: searchField, ctrlKey: true })
  assert.equal(handleSearchPanelKeydown(h.view, inputUndo.event, fields), false)
  assert.equal(h.doc(), 'Crop.Carrot\nCrop.Wheat\n')

  // Ctrl+Z on a panel button undoes the editor replacement.
  const buttonUndo = makeKeyEvent('z', { target: replaceBtn, ctrlKey: true })
  assert.equal(handleSearchPanelKeydown(h.view, buttonUndo.event, fields), true)
  assert.equal(buttonUndo.prevented, true)
  assert.equal(h.doc(), original)

  // Escape closes search panel, stops propagation, and does not lose panel state.
  const esc = makeKeyEvent('Escape', { target: searchField })
  assert.equal(handleSearchPanelKeydown(h.view, esc.event, fields), true)
  assert.equal(esc.prevented, true)
  assert.equal(esc.stopped, true)
  assert.equal(searchPanelOpen(h.view.state), false)
  // closeSearchPanel is already idempotent when called again.
  assert.equal(closeSearchPanel(h.view), false)
})

test('switching drafts between farm.py and farm.ts isolates search state and never edits the wrong draft', () => {
  const pyStarter = 'crop = Crop.Wheat\ntractor.work(row, Crop.Wheat)\n'
  const tsStarter = 'const crop = Crop.Wheat\ntractor.work(row, Crop.Wheat)\n'

  let drafts: EditorDrafts = {
    language: 'python',
    code: pyStarter,
    otherDrafts: { typescript: { code: tsStarter } },
  }

  // Edit farm.py via search replaceAll.
  const pyHarness = createHarness(drafts.code)
  openSearchPanel(pyHarness.view)
  pyHarness.view.dispatch({
    effects: setSearchQuery.of(
      new SearchQuery({
        search: 'Crop.Wheat',
        replace: 'Crop.Carrot',
        literal: true,
      }),
    ),
  })
  assert.equal(replaceAll(pyHarness.view), true)
  drafts = { ...drafts, code: pyHarness.doc(), loadedScript: false }

  // Switch to farm.ts: TS draft stays untouched and gets a fresh closed search state.
  drafts = selectDraft(drafts, 'typescript', tsStarter)
  assert.equal(drafts.language, 'typescript')
  assert.equal(drafts.code, tsStarter)
  assert.equal(
    drafts.otherDrafts?.python?.code,
    'crop = Crop.Carrot\ntractor.work(row, Crop.Carrot)\n',
  )

  const tsHarness = createHarness(drafts.code)
  assert.equal(searchPanelOpen(tsHarness.view.state), false)
  openSearchPanel(tsHarness.view)
  tsHarness.view.dispatch({
    effects: setSearchQuery.of(
      new SearchQuery({
        search: 'Crop.Wheat',
        replace: 'Crop.Corn',
        literal: true,
      }),
    ),
  })
  assert.equal(replaceAll(tsHarness.view), true)
  drafts = { ...drafts, code: tsHarness.doc(), loadedScript: false }

  // Switch back to farm.py: Python still has Carrot, TS kept Corn.
  drafts = selectDraft(drafts, 'python', pyStarter)
  assert.equal(drafts.code, 'crop = Crop.Carrot\ntractor.work(row, Crop.Carrot)\n')
  assert.equal(
    drafts.otherDrafts?.typescript?.code,
    'const crop = Crop.Corn\ntractor.work(row, Crop.Corn)\n',
  )
})
